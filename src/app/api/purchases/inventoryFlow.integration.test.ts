import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";

const auth = vi.hoisted(() => ({ user: null as null | { id: string; role: string }, agent: false }));
vi.mock("@/lib/auth/middleware", () => ({
  requireAuth: async () => auth.user,
  unauthorizedResponse: () => NextResponse.json({ error: "unauthorized" }, { status: 401 }),
}));
vi.mock("@/lib/i18n/server", () => ({ getServerLang: async () => "en" }));
vi.mock("@/lib/crm/workspace", () => ({
  resolveCrmWorkspace: async (id: string) => ({ workspaceUserId: id, actingUserId: id, isAgentRestricted: auth.agent, businessId: null, crmPlan: "SOLO", crmRole: auth.agent ? "AGENT" : "OWNER" }),
  canReadCrm: () => true, hasCrmAccess: () => true,
  businessFilter: () => ({}),
}));
import { POST as createPo, GET as listPo } from "./route";
import { PATCH as patchPo, DELETE as deletePo } from "./[id]/route";
import { POST as receive } from "./[id]/receive/route";
import { GET as overview } from "../inventory/route";
import { POST as move, GET as card } from "../inventory/movements/route";
import { POST as createInvoice } from "../crm/invoices/route";
import { PUT as updateInvoice } from "../crm/invoices/[id]/route";
import { payExpense } from "@/lib/accounting/expenses";

const owner = `stk-owner-${Date.now()}`, other = owner + "-b";
let soap = "", towel = "", contactId = "";
const json = (url: string, method: string, body?: unknown) => new NextRequest(`https://aifekr.com${url}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const p = (id: string) => ({ params: Promise.resolve({ id }) });
const balance = async (code: string) => {
  const lines = await prisma.accountingJournalEntryLine.findMany({ where: { entry: { workspaceUserId: owner }, account: { code } } });
  return Math.round(lines.reduce((s, l) => s + l.debit - l.credit, 0) * 100) / 100;
};
const qty = async (id: string) => (await prisma.crmProduct.findUniqueOrThrow({ where: { id } })).stockQty;

beforeAll(async () => {
  await prisma.user.createMany({ data: [{ id: owner }, { id: other }] });
  soap = (await prisma.crmProduct.create({ data: { userId: owner, name: "Soap", price: 3, trackStock: true, reorderLevel: 5 } })).id;
  towel = (await prisma.crmProduct.create({ data: { userId: owner, name: "Towel", price: 20 } })).id;
  contactId = (await prisma.crmContact.create({ data: { userId: owner, name: "Shop customer" } })).id;
  // A GBP business: its books are kept in GBP, so GBP bills and invoices post unconverted.
  await prisma.accountingWorkspaceSetting.create({ data: { scopeKey: `${owner}:`, workspaceUserId: owner, mode: "retail", baseCurrency: "GBP", updatedBy: owner } });
});
afterAll(async () => {
  const inv = (await prisma.crmInvoice.findMany({ where: { userId: owner }, select: { id: true } })).map((i) => i.id);
  await prisma.crmInvoicePayment.deleteMany({ where: { invoiceId: { in: inv } } });
  await prisma.crmInvoiceRevision.deleteMany({ where: { invoiceId: { in: inv } } });
  await prisma.crmInvoiceItem.deleteMany({ where: { invoiceId: { in: inv } } });
  await prisma.crmInvoice.deleteMany({ where: { id: { in: inv } } });
  await prisma.stockMovement.deleteMany({ where: { userId: { in: [owner, other] } } });
  await prisma.purchaseOrder.deleteMany({ where: { userId: { in: [owner, other] } } });
  await prisma.accountingExpense.deleteMany({ where: { workspaceUserId: { in: [owner, other] } } });
  await prisma.accountingVendor.deleteMany({ where: { workspaceUserId: { in: [owner, other] } } });
  await prisma.accountingJournalEntryLine.deleteMany({ where: { entry: { workspaceUserId: owner } } });
  await prisma.accountingJournalEntry.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingAccount.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.crmProduct.deleteMany({ where: { userId: { in: [owner, other] } } });
  await prisma.accountingWorkspaceSetting.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.crmContact.deleteMany({ where: { userId: { in: [owner, other] } } });
  await prisma.user.deleteMany({ where: { id: { in: [owner, other] } } });
});

it("agents and strangers are kept out", async () => {
  auth.user = null;
  expect((await listPo(json("/api/purchases", "GET"))).status).toBe(401);
  auth.user = { id: owner, role: "USER" }; auth.agent = true;
  expect((await overview(json("/api/inventory", "GET"))).status).toBe(403);
  auth.agent = false;
});

it("opening stock, purchase, sale, edit and cancel keep stock and books in step", async () => {
  auth.user = { id: owner, role: "USER" };
  // Opening: 10 soap at 1.00 -> Dr 1300 10 / Cr 3000 10
  expect((await move(json("/x", "POST", { type: "opening", productId: soap, quantity: 10, unitCost: 1 }))).status).toBe(200);
  expect(await qty(soap)).toBe(10);
  expect(await balance("1300")).toBe(10);
  // Untracked product cannot get stock
  expect((await move(json("/x", "POST", { type: "opening", productId: towel, quantity: 1, unitCost: 1 }))).status).toBe(400);

  // Order 10 soap at 2.00 + 2 towels (untracked) from a new supplier
  const po = (await (await createPo(json("/x", "POST", { vendorName: "Cash & Carry", currency: "GBP", items: [{ productId: soap, description: "Soap", quantity: 10, unitCost: 2 }, { productId: towel, description: "Towel", quantity: 2, unitCost: 8 }] }))).json()).order;
  expect(po.number).toBe("PO-0001");
  expect(po.total).toBe(36);
  expect((await patchPo(json("/x", "PATCH", { status: "received" }), p(po.id))).status).toBe(409); // only via /receive
  expect((await patchPo(json("/x", "PATCH", { status: "ordered" }), p(po.id))).status).toBe(200);
  const r = await (await receive(json("/x", "POST", { expenseAccount: "5420" }), p(po.id))).json();
  expect(r.bills.map((b: { accountCode: string; amount: number }) => [b.accountCode, b.amount]).sort()).toEqual([["1300", 20], ["5420", 16]]);
  expect((await receive(json("/x", "POST"), p(po.id))).status).toBe(409); // never twice
  expect((await deletePo(json("/x", "DELETE"), p(po.id))).status).toBe(409);
  expect(await qty(soap)).toBe(20);
  expect((await prisma.crmProduct.findUniqueOrThrow({ where: { id: soap } })).costPrice).toBe(1.5);

  // Paying the stock bill books it: Dr 1300 20 / Cr 1000 20
  const stockBill = r.bills.find((b: { accountCode: string }) => b.accountCode === "1300");
  await payExpense(stockBill.id, owner);
  expect(await balance("1300")).toBe(30);

  // Sell 4 soap: stock leaves only when the invoice is issued, COGS 4 x 1.5 = 6
  const inv = (await (await createInvoice(json("/x", "POST", { contactId, currency: "GBP", items: [{ productId: soap, description: "Soap", quantity: 4, unitPrice: 3 }] }))).json()).invoice;
  expect(await qty(soap)).toBe(20);
  expect((await updateInvoice(json("/x", "PUT", { status: "sent" }), p(inv.id))).status).toBe(200);
  expect(await qty(soap)).toBe(16);
  expect(await balance("5050")).toBe(6);
  // Edit to 6 pieces -> 2 more leave
  expect((await updateInvoice(json("/x", "PUT", { items: [{ productId: soap, description: "Soap", quantity: 6, unitPrice: 3 }] }), p(inv.id))).status).toBe(200);
  expect(await qty(soap)).toBe(14);
  expect(await balance("5050")).toBe(9);
  // Cancel -> everything returns at the cost it left at
  expect((await updateInvoice(json("/x", "PUT", { status: "cancelled" }), p(inv.id))).status).toBe(200);
  expect(await qty(soap)).toBe(20);
  expect(await balance("5050")).toBe(0);
  expect(await balance("1300")).toBe(30);

  // Shrinkage: 3 broken -> Dr 5900 4.5 / Cr 1300 4.5, reason required
  expect((await move(json("/x", "POST", { type: "adjust", productId: soap, quantity: -3 }))).status).toBe(400);
  expect((await move(json("/x", "POST", { type: "adjust", productId: soap, quantity: -3, note: "broken" }))).status).toBe(200);
  expect(await balance("1300")).toBe(25.5);

  const ov = await (await overview(json("/api/inventory", "GET"))).json();
  expect(ov.items).toHaveLength(1);
  expect(ov.items[0].value).toBe(25.5);
  const c = await (await card(json(`/api/inventory/movements?productId=${soap}`, "GET"))).json();
  expect(c.movements[0].balance).toBe(17);

  const list = await (await listPo(json("/api/purchases", "GET"))).json();
  expect(list.vendors[0].owed).toEqual([{ currency: "GBP", amount: 16 }]);
});

it("another account cannot touch these orders or products", async () => {
  auth.user = { id: other, role: "USER" };
  const po = (await prisma.purchaseOrder.findFirstOrThrow({ where: { userId: owner } })).id;
  expect((await patchPo(json("/x", "PATCH", { notes: "x" }), p(po))).status).toBe(404);
  expect((await move(json("/x", "POST", { type: "opening", productId: soap, quantity: 1, unitCost: 1 }))).status).toBe(400);
  expect((await createPo(json("/x", "POST", { vendorName: "V", items: [{ productId: soap, description: "s", quantity: 1, unitCost: 1 }] }))).status).toBe(404);
});
