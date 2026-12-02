import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { GET as listAuto, POST as createAuto } from "@/app/api/real-estate/automations/route";
import { PATCH as patchAuto } from "@/app/api/real-estate/automations/[id]/route";
import { GET as ledger, POST as addMilestone } from "@/app/api/real-estate/commission/route";
import { PATCH as moveMilestone } from "@/app/api/real-estate/commission/[id]/route";
import { runRealEstateAutomations } from "./automation";

// Synthetic tenants only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("automation templates + commission ledger", () => {
  const users: string[] = [], orgs: string[] = [], bizs: string[] = [];
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}` });
  const req = (url: string, uid: string, method = "GET", body?: unknown) =>
    new NextRequest(`https://aifekr.test${url}`, { method, headers: { ...auth(uid), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const p = (id: string) => ({ params: Promise.resolve({ id }) });
  async function tenant(flags = ["realestate.portal"]) {
    const u = await prisma.user.create({ data: { name: "RE", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Biz", slug: `re-${randomUUID()}` } });
    bizs.push(biz.id);
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    for (const key of flags) await prisma.organizationFeatureFlag.create({ data: { organizationId: org.id, key, enabled: true } });
    return { u, biz, org };
  }
  async function deal(t: { u: { id: string }; biz: { id: string } }, extra: Record<string, unknown> = {}) {
    const scope = { userId: t.u.id, businessId: t.biz.id };
    const c = await prisma.crmContact.create({ data: { ...scope, name: "Synthetic Buyer", status: "lead" } });
    const pl = await prisma.crmPipeline.create({ data: { ...scope, name: "Sales" } });
    const st = await prisma.crmStage.create({ data: { pipelineId: pl.id, name: "New", order: 0 } });
    return prisma.crmDeal.create({ data: { ...scope, contactId: c.id, pipelineId: pl.id, stageId: st.id, title: "Villa sale", value: 200000, status: "won", commissionRate: 3, updatedAt: new Date(Date.now() - 20 * 86_400_000), ...extra } });
  }

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    await prisma.realEstateAutomationRun.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.dealCommissionMilestone.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.crmAutomationRule.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmTask.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmDeal.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmStage.deleteMany({ where: { pipeline: { userId: { in: users } } } });
    await prisma.crmPipeline.deleteMany({ where: { userId: { in: users } } });
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("templates create one internal task per subject, only for the owning business, and respect the flag", async () => {
    const A = await tenant(), B = await tenant(), Off = await tenant();
    for (const t of [A, B, Off]) await prisma.property.create({ data: { userId: t.u.id, businessId: t.biz.id, title: "Old flat", listingType: "sell", price: 100000n, address: "x", city: "Kyrenia", updatedAt: new Date(Date.now() - 60 * 86_400_000) } });
    expect((await createAuto(req("/api/real-estate/automations", A.u.id, "POST", { template: "bogus" }))).status).toBe(400);
    const made = await (await createAuto(req("/api/real-estate/automations", A.u.id, "POST", { template: "re.stale_listing", delay: 30 }))).json();
    // Same template again updates rather than duplicating.
    await createAuto(req("/api/real-estate/automations", A.u.id, "POST", { template: "re.stale_listing", delay: 45 }));
    await createAuto(req("/api/real-estate/automations", Off.u.id, "POST", { template: "re.stale_listing" }));
    await prisma.organizationFeatureFlag.updateMany({ where: { organizationId: Off.org.id }, data: { enabled: false } });

    await runRealEstateAutomations();
    await runRealEstateAutomations();
    const tasksA = await prisma.crmTask.findMany({ where: { userId: A.u.id } });
    expect(tasksA).toHaveLength(1);
    expect(tasksA[0]).toMatchObject({ businessId: A.biz.id, autoGenerated: true });
    expect(await prisma.crmTask.count({ where: { userId: { in: [B.u.id, Off.u.id] } } })).toBe(0);

    const list = await (await listAuto(req("/api/real-estate/automations", A.u.id))).json();
    expect(list.rules).toHaveLength(1);
    expect(list.rules[0]).toMatchObject({ delay: 45, tasksLast30d: 1 });
    // B cannot touch A's rule.
    expect((await patchAuto(req(`/api/real-estate/automations/${made.rule.id}`, B.u.id, "PATCH", { isActive: false }), p(made.rule.id))).status).toBe(404);
  });

  it("commission milestones: scoped, forward-only, and keep the deal's payment status in step", async () => {
    const A = await tenant(), B = await tenant();
    const d = await deal(A);
    expect((await addMilestone(req("/api/real-estate/commission", B.u.id, "POST", { dealId: d.id, label: "Deposit", amount: 100 }))).status).toBe(404);
    expect((await addMilestone(req("/api/real-estate/commission", A.u.id, "POST", { dealId: d.id, label: "", amount: 100 }))).status).toBe(400);
    const m1 = (await (await addMilestone(req("/api/real-estate/commission", A.u.id, "POST", { dealId: d.id, label: "Deposit", amount: 2000 }))).json()).milestone;
    await addMilestone(req("/api/real-estate/commission", A.u.id, "POST", { dealId: d.id, label: "Completion", amount: 4000 }));

    expect((await moveMilestone(req(`/api/real-estate/commission/${m1.id}`, B.u.id, "PATCH", { status: "received" }), p(m1.id))).status).toBe(404);
    const r = await (await moveMilestone(req(`/api/real-estate/commission/${m1.id}`, A.u.id, "PATCH", { status: "received" }), p(m1.id))).json();
    expect(r.summary).toMatchObject({ agreed: 6000, received: 2000, outstanding: 4000, paymentStatus: "partial" });
    expect((await prisma.crmDeal.findUnique({ where: { id: d.id } }))?.commissionPaymentStatus).toBe("partial");
    expect((await moveMilestone(req(`/api/real-estate/commission/${m1.id}`, A.u.id, "PATCH", { status: "expected" }), p(m1.id))).status).toBe(409);

    const L = await (await ledger(req("/api/real-estate/commission", A.u.id))).json();
    expect(L.deals).toHaveLength(1);
    expect(L.totals).toMatchObject({ agreed: 6000, received: 2000, outstanding: 4000 });
    expect((await (await ledger(req("/api/real-estate/commission", B.u.id))).json()).deals).toEqual([]);
  });
});
