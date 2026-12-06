import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";

const auth = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));
vi.mock("@/lib/auth/middleware", () => ({
  requireAuth: async () => auth.user,
  unauthorizedResponse: () => NextResponse.json({ error: "unauthorized" }, { status: 401 }),
}));
vi.mock("@/lib/i18n/server", () => ({ getServerLang: async () => "en" }));
vi.mock("@/lib/crm/workspace", () => ({
  resolveCrmWorkspace: async (id: string) => ({ workspaceUserId: id, actingUserId: id, isAgentRestricted: false, businessId: null, crmPlan: "SOLO", crmRole: "OWNER" }),
  hasCrmAccess: () => true,
  businessFilter: () => ({}),
}));
import { POST as addCheque, GET as listCheques } from "./cheques/route";
import { PATCH as patchCheque } from "./cheques/[id]/route";
import { POST as addAsset } from "./fixed-assets/route";
import { POST as assetAction } from "./fixed-assets/[id]/route";
import { POST as applyPack } from "./tax-rates/pack/route";
import { POST as importData } from "./import/route";

const owner = `fin456-${Date.now()}`;
const json = (url: string, method: string, body?: unknown) => new NextRequest(`https://aifekr.com${url}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const p = (id: string) => ({ params: Promise.resolve({ id }) });
const balance = async (code: string) => {
  const lines = await prisma.accountingJournalEntryLine.findMany({ where: { entry: { workspaceUserId: owner }, account: { code } } });
  return Math.round(lines.reduce((s, l) => s + l.debit - l.credit, 0) * 100) / 100;
};

beforeAll(async () => {
  await prisma.user.create({ data: { id: owner } });
  await prisma.accountingWorkspaceSetting.create({ data: { scopeKey: `${owner}:`, workspaceUserId: owner, mode: "retail", baseCurrency: "GBP", updatedBy: owner } });
  auth.user = { id: owner, role: "USER" };
});
afterAll(async () => {
  await prisma.accountingCheque.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingFixedAsset.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.stockMovement.deleteMany({ where: { userId: owner } });
  await prisma.crmProduct.deleteMany({ where: { userId: owner } });
  await prisma.accountingTaxRate.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingVendor.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.crmContact.deleteMany({ where: { userId: owner } });
  await prisma.accountingJournalEntryLine.deleteMany({ where: { entry: { workspaceUserId: owner } } });
  await prisma.accountingJournalEntry.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingAccount.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingWorkspaceSetting.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.user.deleteMany({ where: { id: owner } });
});

it("received cheque: register, bounce, then clear", async () => {
  const r = await addCheque(json("/api/accounting/cheques", "POST", { direction: "received", number: "A1", amount: 100, currency: "GBP", dueDate: "2026-12-20", partyName: "Guest" }));
  expect(r.status).toBe(200);
  const c = (await r.json()).cheque;
  expect(await balance("1150")).toBe(100);
  expect((await patchCheque(json("", "PATCH", { status: "bounced" }), p(c.id))).status).toBe(200);
  expect(await balance("1150")).toBe(0);
  expect((await patchCheque(json("", "PATCH", { status: "cleared" }), p(c.id))).status).toBe(200);
  expect(await balance("1000")).toBe(100);
  expect((await patchCheque(json("", "PATCH", { status: "bounced" }), p(c.id))).status).toBe(409);
  const list = await (await listCheques(json("/api/accounting/cheques", "GET"))).json();
  expect(list.cheques.length).toBe(1);
});

it("fixed asset: buy, catch up depreciation, dispose with gain/loss", async () => {
  const r = await addAsset(json("/api/accounting/fixed-assets", "POST", { name: "Sofa", category: "furniture", cost: 1200, usefulLifeMonths: 12, purchaseDate: "2026-08-10", paidWith: "cash" }));
  expect(r.status).toBe(200);
  const a = (await r.json()).asset;
  expect(await balance("1500")).toBe(1200);
  expect(await balance("1590")).toBe(-300); // Sep, Oct, Nov
  expect((await assetAction(json("", "POST", { action: "depreciate" }), p(a.id))).status).toBe(200);
  expect(await balance("1590")).toBe(-300); // idempotent
  const d = await assetAction(json("", "POST", { action: "dispose", proceeds: 1000, date: "2026-12-05" }), p(a.id));
  expect(d.status).toBe(200);
  expect(await balance("1500")).toBe(0);
  expect(await balance("1590")).toBe(0);
  expect(await balance("4900")).toBe(-100);
});

it("tax pack is applied once", async () => {
  const first = await (await applyPack(json("", "POST", { country: "GB" }))).json();
  expect(first.added).toBeGreaterThan(0);
  const again = await (await applyPack(json("", "POST", { country: "GB" }))).json();
  expect(again.added).toBe(0);
});

it("import accounts, parties and items", async () => {
  const text = "Code\tAccount name\tDebit\tCredit\n1000\tCash\t500\t0\nX9\tOld loan\t0\t200";
  const prev = await (await importData(json("", "POST", { kind: "accounts", text, action: "preview" }))).json();
  expect(prev.rows.length).toBe(2);
  const before = await balance("3900");
  const ap = await importData(json("", "POST", { kind: "accounts", text, action: "apply", types: { [prev.rows[1].line]: "liability" } }));
  const apj = await ap.json(); expect(ap.status, JSON.stringify(apj)).toBe(200);
  expect(await balance("3900")).toBe(before - 300);
  await importData(json("", "POST", { kind: "accounts", text, action: "apply", types: { [prev.rows[1].line]: "liability" } }));
  expect(await balance("3900")).toBe(before - 300); // same file twice posts once
  const pr = await (await importData(json("", "POST", { kind: "parties", text: "Name\tPhone\nAli\t0912\nAli\t0912", action: "apply" }))).json();
  expect(pr.customers).toBe(1);
  const it2 = await (await importData(json("", "POST", { kind: "items", text: "Name\tQty\tCost\nSoap\t10\t2", action: "apply" }))).json();
  expect(it2.created).toBe(1);
  expect((await prisma.crmProduct.findFirstOrThrow({ where: { userId: owner, name: "Soap" } })).stockQty).toBe(10);
});
