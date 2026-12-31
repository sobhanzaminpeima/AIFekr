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
  canReadCrm: () => true,
  hasCrmAccess: () => true,
  businessFilter: () => ({}),
}));
import { GET as readProfile, PUT as saveProfile } from "../document-profile/route";
import { POST as create } from "./route";
import { PUT as update, DELETE as remove } from "./[id]/route";
import { POST as pay } from "./[id]/payments/route";
import { POST as convert } from "./[id]/convert/route";
import { POST as share } from "./[id]/share/route";
import { GET as publicView } from "../../public/invoice/[token]/route";
import { GET as finance } from "../contacts/[id]/finance/route";

const owner = `inv-owner-${Date.now()}`, other = owner + "-b";
let contactId = "";
const json = (url: string, method: string, body?: unknown) => new NextRequest(`https://aifekr.com${url}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const p = (id: string) => ({ params: Promise.resolve({ id }) });
const balance = async (code: string) => {
  const lines = await prisma.accountingJournalEntryLine.findMany({ where: { entry: { workspaceUserId: owner }, account: { code } } });
  return Math.round(lines.reduce((s, l) => s + l.debit - l.credit, 0) * 100) / 100;
};

beforeAll(async () => {
  await prisma.user.createMany({ data: [{ id: owner }, { id: other }] });
  contactId = (await prisma.crmContact.create({ data: { userId: owner, name: "Guest One" } })).id;
  await prisma.accountingWorkspaceSetting.create({ data: { scopeKey: `${owner}:`, workspaceUserId: owner, mode: "str_host", baseCurrency: "GBP", updatedBy: owner } });
});
afterAll(async () => {
  const ids = (await prisma.crmInvoice.findMany({ where: { userId: { in: [owner, other] } }, select: { id: true } })).map((i) => i.id);
  await prisma.crmInvoicePayment.deleteMany({ where: { invoiceId: { in: ids } } });
  await prisma.crmInvoiceRevision.deleteMany({ where: { invoiceId: { in: ids } } });
  await prisma.crmInvoiceItem.deleteMany({ where: { invoiceId: { in: ids } } });
  await prisma.crmInvoice.deleteMany({ where: { id: { in: ids } } });
  await prisma.accountingJournalEntryLine.deleteMany({ where: { entry: { workspaceUserId: owner } } });
  await prisma.accountingJournalEntry.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingAccount.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.crmDeal.deleteMany({ where: { userId: owner } });
  await prisma.crmStage.deleteMany({ where: { pipeline: { userId: owner } } });
  await prisma.crmPipeline.deleteMany({ where: { userId: owner } });
  await prisma.crmActivity.deleteMany({ where: { userId: owner } });
  await prisma.crmContact.deleteMany({ where: { userId: { in: [owner, other] } } });
  await prisma.accountingWorkspaceSetting.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.user.deleteMany({ where: { id: { in: [owner, other] } } });
});

it("two accounts can both have INV-YYYY-0001", async () => {
  auth.user = { id: other, role: "USER" };
  const c2 = (await prisma.crmContact.create({ data: { userId: other, name: "X" } })).id;
  const r = await create(json("/api/crm/invoices", "POST", { contactId: c2, items: [{ description: "a", quantity: 1, unitPrice: 1 }] }));
  expect(r.status).toBe(200);
  auth.user = { id: owner, role: "USER" };
  const r2 = await create(json("/api/crm/invoices", "POST", { contactId, items: [{ description: "a", quantity: 1, unitPrice: 1 }] }));
  expect(r2.status).toBe(200);
  expect((await r.json()).invoice.invoiceNumber).toBe((await r2.json()).invoice.invoiceNumber);
});

it("quote → invoice → partial + final payment keeps the books balanced", async () => {
  auth.user = { id: owner, role: "USER" };
  const profile = { name: "Sample Ltd", industry: "Services", terms: "On receipt" };
  expect((await saveProfile(json("/x", "PUT", profile))).status).toBe(200);
  expect(await (await readProfile(json("/x", "GET"))).json()).toMatchObject(profile);
  const q = (await (await create(json("/api/crm/invoices", "POST", { contactId, kind: "quote", currency: "GBP", items: [{ description: "3 nights", quantity: 3, unitPrice: 100 }] }))).json()).invoice;
  expect(q.invoiceNumber).toMatch(/^QUO-/);
  expect((await pay(json("/x", "POST", { amount: 10 }), p(q.id))).status).toBe(409); // quotes take no money
  expect((await convert(json("/x", "POST"), p(q.id))).status).toBe(409);
  for (const status of ["sent", "accepted"]) {
    expect((await update(json("/x", "PUT", { status }), p(q.id))).status).toBe(200);
  }
  const results = await Promise.all([1, 2].map(() => convert(json("/x", "POST"), p(q.id))));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  const inv = (await results.find(r => r.ok)!.json()).invoice;
  expect(inv).toMatchObject({ status: "draft", amountPaid: 0, convertedFromId: q.id, dueDate: null, total: 300 });
  expect(await prisma.crmActivity.count({ where: { contactId, content: { contains: inv.invoiceNumber } } })).toBe(1);
  expect(await prisma.accountingJournalEntry.count({ where: { workspaceUserId: owner } })).toBe(0);
  expect((await remove(json("/x", "DELETE"), p(inv.id))).status).toBe(409);
  expect(JSON.parse(inv.documentSnapshot).company.name).toBe("Sample Ltd");
  await saveProfile(json("/x", "PUT", { ...profile, name: "Updated Ltd" }));
  expect(JSON.parse(inv.documentSnapshot).customer.name).toBe("Guest One");
  await prisma.crmContact.update({ where: { id: contactId }, data: { name: "Revised" } });
  const historical = await prisma.crmInvoice.findUniqueOrThrow({ where: { id: q.id } });
  expect(JSON.parse(historical.documentSnapshot!).company.name).toBe("Sample Ltd");
  expect(JSON.parse(historical.documentSnapshot!).customer.name).toBe("Guest One");
  expect(inv.invoiceNumber).toMatch(/^INV-/);
  expect(inv.currency).toBe("GBP");
  expect((await convert(json("/x", "POST"), p(q.id))).status).toBe(409); // only once

  expect((await update(json("/x", "PUT", { status: "sent" }), p(inv.id))).status).toBe(200);
  expect(await balance("1200")).toBe(300);
  expect(await balance("4000")).toBe(-300);

  const r1 = await (await pay(json("/x", "POST", { amount: 120, method: "bank" }), p(inv.id))).json();
  expect(r1).toMatchObject({ amountPaid: 120, status: "partial" });
  expect((await pay(json("/x", "POST", { amount: 500 }), p(inv.id))).status).toBe(409); // more than owed
  expect((await update(json("/x", "PUT", { status: "cancelled" }), p(inv.id))).status).toBe(409);
  expect((await remove(json("/x", "DELETE"), p(inv.id))).status).toBe(409);

  const r2 = await (await update(json("/x", "PUT", { status: "paid" }), p(inv.id))).json(); // pays the remaining 180
  expect(r2.invoice.amountPaid).toBe(300);
  expect(await balance("1000")).toBe(300);
  expect(await balance("1200")).toBe(0);
  expect(await prisma.crmInvoicePayment.count({ where: { invoiceId: inv.id } })).toBe(2);
  expect((await prisma.crmContact.findUnique({ where: { id: contactId } }))!.totalSpent).toBe(300);

  // retrying the same "paid" changes nothing
  await update(json("/x", "PUT", { status: "paid" }), p(inv.id));
  expect(await balance("1000")).toBe(300);
});

it("draft paid directly still books the revenue; amended totals post the difference", async () => {
  auth.user = { id: owner, role: "USER" };
  const before1000 = await balance("1000"), before4000 = await balance("4000");
  const d = (await (await create(json("/api/crm/invoices", "POST", { contactId, currency: "GBP", items: [{ description: "fee", quantity: 1, unitPrice: 50 }] }))).json()).invoice;
  await pay(json("/x", "POST", { amount: 50 }), p(d.id));
  expect(await balance("4000")).toBe(before4000 - 50);
  expect(await balance("1000")).toBe(before1000 + 50);

  const s = (await (await create(json("/api/crm/invoices", "POST", { contactId, currency: "GBP", items: [{ description: "fee", quantity: 1, unitPrice: 80 }] }))).json()).invoice;
  await update(json("/x", "PUT", { status: "sent" }), p(s.id));
  const r = await update(json("/x", "PUT", { items: [{ description: "fee", quantity: 1, unitPrice: 100 }] }), p(s.id));
  expect(r.status).toBe(200);
  expect(await balance("4000")).toBe(before4000 - 150);
  expect((await update(json("/x", "PUT", { status: "draft" }), p(s.id))).status).toBe(409);
  await update(json("/x", "PUT", { status: "cancelled" }), p(s.id));
  expect(await balance("4000")).toBe(before4000 - 50);
});

it("public link shows only that document and dies when revoked", async () => {
  auth.user = { id: owner, role: "USER" };
  const d = (await (await create(json("/api/crm/invoices", "POST", { contactId, notes: "INTERNAL", paymentInstructions: "IBAN GB00", items: [{ description: "x", quantity: 1, unitPrice: 10 }] }))).json()).invoice;
  expect((await share(json("/x", "POST"), p(d.id))).status).toBe(409); // drafts not shared
  await update(json("/x", "PUT", { status: "sent" }), p(d.id));
  const { token } = await (await share(json("/x", "POST"), p(d.id))).json();
  const view = await (await publicView(json(`/api/public/invoice/${token}`, "GET"), { params: Promise.resolve({ token }) })).json();
  expect(view.invoice).toMatchObject({ total: 10, balance: 10, paymentInstructions: "IBAN GB00" });
  expect(JSON.stringify(view)).not.toContain("INTERNAL");
  expect(view.qr).toMatch(/^data:image\/png/);
  auth.user = { id: other, role: "USER" };
  expect((await share(json("/x", "DELETE"), p(d.id))).status).toBe(404);
  auth.user = { id: owner, role: "USER" };
  const { DELETE: revoke } = await import("./[id]/share/route");
  await revoke(json("/x", "DELETE"), p(d.id));
  expect((await publicView(json("/x", "GET"), { params: Promise.resolve({ token }) })).status).toBe(404);
});

it("customer finance sums open money", async () => {
  auth.user = { id: owner, role: "USER" };
  const f = await (await finance(json("/x", "GET"), p(contactId))).json();
  const gbp = f.balances.find((b: { currency: string }) => b.currency === "GBP");
  expect(gbp).toMatchObject({ invoiced: 350, paid: 350, outstanding: 0 }) // 300 quote-invoice + the 50 paid draft (the cancelled one is excluded);
  auth.user = { id: other, role: "USER" };
  expect((await finance(json("/x", "GET"), p(contactId))).status).toBe(404);
});

it("an invoice in another currency is converted into the books' currency", async () => {
  auth.user = { id: owner, role: "USER" };
  const before = await balance("1200");
  const inv = (await (await create(json("/api/crm/invoices", "POST", { contactId, currency: "GBP", items: [{ description: "x", quantity: 1, unitPrice: 50 }] }))).json()).invoice;
  await prisma.accountingWorkspaceSetting.update({ where: { scopeKey: `${owner}:` }, data: { baseCurrency: "IRT" } });
  try {
    const r = await (await update(json("/x", "PUT", { status: "sent" }), p(inv.id))).json();
    const added = Math.round((await balance("1200")) - before);
    // Either converted at a real rate (much more than 50 Toman) or refused with a warning -- never 50 raw.
    if (r.ledgerWarning) expect(added).toBe(0);
    else expect(added).toBeGreaterThan(1000);
  } finally {
    await prisma.accountingWorkspaceSetting.update({ where: { scopeKey: `${owner}:` }, data: { baseCurrency: "GBP" } });
  }
});

it("an invoice created from a deal keeps the deal's currency, whatever the form sent", async () => {
  auth.user = { id: owner, role: "USER" };
  const pipeline = await prisma.crmPipeline.create({ data: { userId: owner, name: "Sales" } });
  const stage = await prisma.crmStage.create({ data: { pipelineId: pipeline.id, name: "Won", order: 1 } });
  const deal = await prisma.crmDeal.create({ data: { userId: owner, contactId, pipelineId: pipeline.id, stageId: stage.id, title: "Flat", value: 12960, currency: "GBP" } });
  const r = await create(json("/api/crm/invoices", "POST", { contactId, dealId: deal.id, currency: "IRT", items: [{ description: "Fee", quantity: 1, unitPrice: 12960 }] }));
  expect(r.status).toBe(200);
  const { invoice } = await r.json();
  expect(invoice.currency).toBe("GBP");
  expect(invoice.total).toBe(12960);
});
