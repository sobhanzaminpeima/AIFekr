import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let reply = "";
vi.mock("@/lib/ai/router", () => ({
  routedStreamChat: async (_m: unknown, _s: unknown, onChunk: (t: string) => void, onProvider?: (p: unknown) => void) => { onProvider?.({ id: "mock" }); onChunk(reply); },
}));

import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { POST as parse } from "@/app/api/accounting/voice/route";
import { PUT as decide } from "@/app/api/accounting/voice/[id]/route";

let owner = "";
const req = (url: string, method: string, body: unknown) => new NextRequest(`http://localhost${url}`, { method, headers: { cookie: `token=${signToken({ userId: owner, role: "USER", plan: "BUSINESS" })}`, origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  owner = (await prisma.user.create({ data: { email: `voice-${Date.now()}@example.test`, passwordHash: "x", plan: "BUSINESS", crmPlan: "SOLO", credits: 1000 } })).id;
});
afterAll(async () => {
  await prisma.siteSetting.deleteMany({ where: { key: "accounting_voice_enabled" } });
  const entries = await prisma.accountingJournalEntry.findMany({ where: { workspaceUserId: owner }, select: { id: true } });
  await prisma.accountingJournalEntryLine.deleteMany({ where: { entryId: { in: entries.map((e) => e.id) } } });
  await prisma.accountingJournalEntry.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingExpense.deleteMany({ where: { workspaceUserId: owner } }).catch(() => {});
  await prisma.accountingAiProposal.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.accountingAccount.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.auditLog.deleteMany({ where: { actorId: owner } });
  await prisma.user.delete({ where: { id: owner } }).catch(() => {});
});

it("drafts an expense, posts it exactly once, and refuses a second confirm", async () => {
  reply = JSON.stringify({ intent: "expense", amount: 20, currency: "USD", date: "2026-12-07", accountCode: null, description: "fuel" });
  const r = await parse(req("/api/accounting/voice", "POST", { text: "paid 20 dollars for fuel today" }));
  expect(r.status).toBe(200);
  const { draft, proposalId } = await r.json();
  expect(draft.fields.amount).toBe(20);
  expect(draft.fields.currency).toBe("USD");
  expect(draft.missing).toContain("accountCode");
  expect(await prisma.accountingJournalEntry.count({ where: { workspaceUserId: owner } })).toBe(0);

  const incomplete = await decide(req(`/api/accounting/voice/${proposalId}`, "PUT", { action: "confirm", fields: {} }), params(proposalId));
  expect(incomplete.status).toBe(422);

  const account = draft.candidates.accounts[0].code;
  const ok = await decide(req(`/api/accounting/voice/${proposalId}`, "PUT", { action: "confirm", fields: { accountCode: account } }), params(proposalId));
  expect(ok.status).toBe(200);
  const again = await decide(req(`/api/accounting/voice/${proposalId}`, "PUT", { action: "confirm", fields: { accountCode: account } }), params(proposalId));
  expect(again.status).toBe(409);
  expect(await prisma.accountingJournalEntry.count({ where: { workspaceUserId: owner } })).toBe(1);
});

it("never accepts an amount the sentence did not contain", async () => {
  reply = JSON.stringify({ intent: "expense", amount: 999, currency: "USD", date: "2026-12-07" });
  const r = await parse(req("/api/accounting/voice", "POST", { text: "paid for fuel in dollars" }));
  const { draft } = await r.json();
  expect(draft.fields.amount).toBeNull();
  expect(draft.missing).toContain("amount");
});

it("never takes a currency the sentence did not say", async () => {
  reply = JSON.stringify({ intent: "expense", amount: 50, currency: "EUR", date: "2026-12-07" });
  const { draft } = await (await parse(req("/api/accounting/voice", "POST", { text: "paid 50 for parking" }))).json();
  expect(draft.fields.currency).toBeNull();
});

it("reject discards without posting", async () => {
  reply = JSON.stringify({ intent: "expense", amount: 5, currency: "USD", date: "2026-12-07" });
  const { proposalId } = await (await parse(req("/api/accounting/voice", "POST", { text: "paid 5 dollars snacks" }))).json();
  expect((await decide(req(`/api/accounting/voice/${proposalId}`, "PUT", { action: "reject" }), params(proposalId))).status).toBe(200);
  expect((await decide(req(`/api/accounting/voice/${proposalId}`, "PUT", { action: "confirm", fields: {} }), params(proposalId))).status).not.toBe(200);
  expect(await prisma.accountingJournalEntry.count({ where: { workspaceUserId: owner } })).toBe(1);
});

it("kill switch turns the feature off", async () => {
  await prisma.siteSetting.upsert({ where: { key: "accounting_voice_enabled" }, create: { key: "accounting_voice_enabled", value: "false" }, update: { value: "false" } });
  expect((await parse(req("/api/accounting/voice", "POST", { text: "paid 5 dollars" }))).status).toBe(503);
});

it("links a spoken expense to the named property", async () => {
  await prisma.siteSetting.deleteMany({ where: { key: "accounting_voice_enabled" } });
  const prop = await prisma.property.create({ data: { userId: owner, title: "Villa Kyrenia", address: "Kyrenia 12", listingType: "rent", price: BigInt(1) } as never });
  reply = JSON.stringify({ intent: "expense", amount: 1000, currency: "TRY", date: "2026-12-07", description: "cleaning supplies", propertyQuery: "house Kyrenia" });
  const { draft, proposalId } = await (await parse(req("/api/accounting/voice", "POST", { text: "1000 لیر برای لوازم شوینده خانه Kyrenia" }))).json();
  expect(draft.fields.currency).toBe("TRY");
  expect(draft.fields.propertyId).toBe(prop.id);
  const ok = await decide(req(`/api/accounting/voice/${proposalId}`, "PUT", { action: "confirm", fields: { accountCode: draft.candidates.accounts[0].code } }), params(proposalId));
  expect(ok.status).toBe(200);
  const { result } = await ok.json();
  expect((await prisma.accountingExpense.findUnique({ where: { id: result.id } }))?.propertyId).toBe(prop.id);
  await prisma.accountingExpense.deleteMany({ where: { workspaceUserId: owner } });
  await prisma.property.delete({ where: { id: prop.id } });
});
