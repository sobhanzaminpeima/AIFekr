import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { GET as weekly } from "@/app/api/real-estate/briefing/weekly/route";
import { buildWeeklyReport, type CountMetric, type MoneyMetric, type RateMetric } from "./weeklyReport";
import type { RealEstateContext } from "./context";

// Synthetic tenants only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Business Doctor weekly report", () => {
  const users: string[] = [], orgs: string[] = [], bizs: string[] = [];
  const DAY = 86_400_000;
  const ago = (d: number) => new Date(Date.now() - d * DAY);
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}` });
  async function tenant(flags: string[]) {
    const u = await prisma.user.create({ data: { name: "RE", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Biz", slug: `re-${randomUUID()}`, timezone: "Asia/Nicosia" } });
    bizs.push(biz.id);
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    for (const key of flags) await prisma.organizationFeatureFlag.create({ data: { organizationId: org.id, key, enabled: true } });
    return { u, biz };
  }
  const get = async (uid: string) => weekly(new NextRequest("https://aifekr.test/api/real-estate/briefing/weekly", { headers: auth(uid) }));

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    await prisma.dealCommissionMilestone.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.inboxConversation.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.propertyViewing.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmDeal.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmStage.deleteMany({ where: { pipeline: { userId: { in: users } } } });
    await prisma.crmPipeline.deleteMany({ where: { userId: { in: users } } });
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("flag off 404; empty business: zero counts with no baseline, null rate, no money", async () => {
    const Off = await tenant([]);
    expect((await get(Off.u.id)).status).toBe(404);
    const E = await tenant(["realestate.portal"]);
    const r = await (await get(E.u.id)).json();
    expect(r.timezone).toBe("Asia/Nicosia");
    expect(r.omitted).toEqual([]);
    const by = Object.fromEntries(r.metrics.map((m: { code: string }) => [m.code, m]));
    expect((by.new_leads as CountMetric).trend).toEqual({ current: 0, previous: 0, delta: 0, changePct: null, baseline: "no_baseline" });
    expect((by.first_reply_rate as RateMetric).current).toEqual({ numerator: 0, denominator: 0, percent: null });
    expect((by.commission_received as MoneyMetric).byCurrency).toEqual([]);
    expect(Date.parse(r.previous.to)).toBe(Date.parse(r.current.from));
  });

  it("this week vs last week from the caller's own data; recorded vs estimate; other tenant unaffected", async () => {
    const A = await tenant(["realestate.portal"]), B = await tenant(["realestate.portal"]);
    const scope = { userId: A.u.id, businessId: A.biz.id };
    const lead = (name: string, createdAt: Date, source?: string) => prisma.crmContact.create({ data: { ...scope, name, phone: `+90533${Math.floor(Math.random() * 1e7)}`, status: "lead", source, createdAt } });
    // Leads: 3 this week (2 public), 2 last week (1 public), 1 older (ignored).
    const l1 = await lead("Synthetic 1", ago(1), "public_form");
    const l2 = await lead("Synthetic 2", ago(2), "public_form");
    await lead("Synthetic 3", ago(3));
    const l4 = await lead("Synthetic 4", ago(8), "public_form");
    await lead("Synthetic 5", ago(9));
    await lead("Synthetic 6", ago(20));
    // Viewings: 1 completed this week, 1 cancelled this week (ignored), 2 completed last week.
    const prop = await prisma.property.create({ data: { ...scope, title: "Synthetic flat", listingType: "sell", price: 150000n, currency: "EUR", address: "x", city: "Kyrenia" } });
    const view = (status: string, at: Date) => prisma.propertyViewing.create({ data: { ...scope, propertyId: prop.id, status, scheduledAt: at } });
    await view("completed", ago(2)); await view("cancelled", ago(2)); await view("completed", ago(10)); await view("completed", ago(11));
    // Deals: 1 won this week, 1 won last week, 1 open.
    const pl = await prisma.crmPipeline.create({ data: { ...scope, name: "Sales" } });
    const st = await prisma.crmStage.create({ data: { pipelineId: pl.id, name: "New", order: 0 } });
    const deal = (status: string, wonAt: Date | null) => prisma.crmDeal.create({ data: { ...scope, contactId: l1.id, pipelineId: pl.id, stageId: st.id, title: "Synthetic deal", value: 100000, status, wonAt } });
    const d1 = await deal("won", ago(1)); await deal("won", ago(9)); await deal("open", null);
    // Conversations: 2 this week (1 has an approved reply, 1 only a draft), 1 last week with a reply.
    const conv = async (contactId: string, at: Date, reply: string | null) => {
      const c = await prisma.inboxConversation.create({ data: { businessId: A.biz.id, ownerUserId: A.u.id, crmContactId: contactId, channel: "web_form", createdAt: at } });
      await prisma.inboxMessage.create({ data: { conversationId: c.id, direction: "in", body: "Hi", status: "received" } });
      if (reply) await prisma.inboxMessage.create({ data: { conversationId: c.id, direction: "out", body: "Hello", status: reply } });
    };
    await conv(l1.id, ago(1), "approved"); await conv(l2.id, ago(2), "draft"); await conv(l4.id, ago(8), "sent");
    // Commission: received EUR this week (2 rows) + GBP last week; expected EUR due in 10 days (estimate); cancelled ignored.
    const ms = (data: object) => prisma.dealCommissionMilestone.create({ data: { businessId: A.biz.id, workspaceUserId: A.u.id, dealId: d1.id, label: "x", createdBy: A.u.id, amount: 0, ...data } });
    await ms({ amount: 3000, currency: "EUR", status: "received", receivedAt: ago(1) });
    await ms({ amount: 1500, currency: "EUR", status: "received", receivedAt: ago(2) });
    await ms({ amount: 2000, currency: "GBP", status: "received", receivedAt: ago(9) });
    await ms({ amount: 5000, currency: "EUR", status: "expected", dueDate: new Date(Date.now() + 10 * DAY) });
    await ms({ amount: 9999, currency: "EUR", status: "cancelled", dueDate: new Date(Date.now() + 5 * DAY) });

    const r = await (await get(A.u.id)).json();
    const by = Object.fromEntries(r.metrics.map((m: { code: string }) => [m.code, m]));
    expect(by.new_leads.trend).toEqual({ current: 3, previous: 2, delta: 1, changePct: 50, baseline: "ok" });
    expect(by.new_public_leads.trend).toMatchObject({ current: 2, previous: 1, changePct: 100 });
    expect(by.viewings_completed.trend).toMatchObject({ current: 1, previous: 2, delta: -1, changePct: -50 });
    expect(by.deals_won.trend).toMatchObject({ current: 1, previous: 1, delta: 0, changePct: 0 });
    expect(by.conversations_started.trend).toMatchObject({ current: 2, previous: 1 });
    expect(by.first_reply_rate).toMatchObject({ current: { numerator: 1, denominator: 2, percent: 50 }, previous: { numerator: 1, denominator: 1, percent: 100 }, deltaPoints: -50 });
    expect(by.commission_received).toMatchObject({ kind: "recorded", byCurrency: [{ currency: "EUR", current: 4500, previous: 0 }, { currency: "GBP", current: 0, previous: 2000 }] });
    expect(by.commission_expected).toMatchObject({ kind: "estimate", byCurrency: [{ currency: "EUR", current: 5000, previous: null }] });
    for (const m of r.metrics) { expect(m.source).toBeTruthy(); expect(m.href).toMatch(/^\/crm\?tab=/); }

    const other = await (await get(B.u.id)).json();
    for (const m of other.metrics) if (m.unit === "count") expect(m.trend.current + m.trend.previous).toBe(0);
    expect(other.metrics.find((m: { code: string }) => m.code === "commission_received").byCurrency).toEqual([]);

    // A restricted agent of A's workspace: own assigned/owned work only; team-wide and earnings metrics omitted.
    const agent = await prisma.user.create({ data: { name: "Agent", email: `re-${randomUUID()}@test.invalid` } });
    users.push(agent.id);
    await prisma.crmContact.update({ where: { id: l1.id }, data: { assignedToId: agent.id } });
    const ctx = { userId: agent.id, org: { businessId: A.biz.id }, crm: { workspaceUserId: A.u.id, actingUserId: agent.id, isAgentRestricted: true } } as unknown as RealEstateContext;
    const ra = await buildWeeklyReport(ctx);
    const rb = Object.fromEntries(ra.metrics.map((m) => [m.code, m]));
    expect(ra.omitted).toEqual(["conversations_started", "first_reply_rate", "commission_received", "commission_expected"]);
    expect(Object.keys(rb).sort()).toEqual(["deals_won", "new_leads", "new_public_leads", "viewings_completed"]);
    expect((rb.new_leads as CountMetric).trend).toMatchObject({ current: 1, previous: 0 });
    expect((rb.deals_won as CountMetric).trend).toMatchObject({ current: 0, previous: 0 });
  });
});
