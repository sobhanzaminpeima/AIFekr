import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { GET as briefing } from "@/app/api/real-estate/briefing/route";

// Synthetic tenants only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Business Doctor briefing", () => {
  const users: string[] = [], orgs: string[] = [], bizs: string[] = [];
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}` });
  async function tenant(flags: string[]) {
    const u = await prisma.user.create({ data: { name: "RE", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Biz", slug: `re-${randomUUID()}`, timezone: "Europe/Istanbul" } });
    bizs.push(biz.id);
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    for (const key of flags) await prisma.organizationFeatureFlag.create({ data: { organizationId: org.id, key, enabled: true } });
    return { u, biz };
  }
  const get = async (uid: string) => briefing(new NextRequest("https://aifekr.test/api/real-estate/briefing", { headers: auth(uid) }));

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    await prisma.inboxConversation.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.crmTask.deleteMany({ where: { userId: { in: users } } });
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("empty business: no invented insights, only setup actions; flag off 404", async () => {
    const E = await tenant(["realestate.portal"]);
    const b = await (await get(E.u.id)).json();
    expect(b.insights).toEqual([]);
    expect(b.setup).toEqual(["add_property", "import_leads", "publish_site"]);
    expect(b.timezone).toBe("Europe/Istanbul");
    const Off = await tenant([]);
    expect((await get(Off.u.id)).status).toBe(404);
  });

  it("counts come from the caller's own data with source and range; other tenant unaffected", async () => {
    const A = await tenant(["realestate.portal"]), B = await tenant(["realestate.portal"]);
    const scope = { userId: A.u.id, businessId: A.biz.id };
    const lead = await prisma.crmContact.create({ data: { ...scope, name: "Synthetic Lead", phone: "+905330000301", status: "lead", source: "public_form", customFields: JSON.stringify({ realEstate: { city: "Kyrenia", budgetMax: 160000, currency: "EUR" } }) } });
    await prisma.property.create({ data: { ...scope, title: "Fresh flat", listingType: "sell", price: 150000n, currency: "EUR", address: "x", city: "Kyrenia" } });
    await prisma.property.create({ data: { ...scope, title: "Old flat", listingType: "sell", price: 999999n, currency: "EUR", address: "x", city: "Nicosia", updatedAt: new Date(Date.now() - 40 * 86_400_000) } });
    await prisma.crmTask.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Call back", dueDate: new Date(Date.now() - 86_400_000) } });
    await prisma.crmTask.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Done one", dueDate: new Date(Date.now() - 86_400_000), status: "done" } });
    await prisma.inboxConversation.create({ data: { businessId: A.biz.id, ownerUserId: A.u.id, crmContactId: lead.id, channel: "web_form", unread: 2 } });

    const b = await (await get(A.u.id)).json();
    const by = Object.fromEntries(b.insights.map((i: { code: string }) => [i.code, i]));
    expect(by.unanswered_messages).toMatchObject({ count: 1, priority: "high", href: "/crm?tab=inbox" });
    expect(by.overdue_followups.count).toBe(1);
    expect(by.new_public_leads.count).toBe(1);
    expect(by.new_public_leads.range.from).not.toBeNull();
    expect(by.unassigned_leads.count).toBe(1);
    expect(by.strong_matches.count).toBe(1);
    expect(by.stale_inventory.count).toBe(1);
    expect(b.insights[0].priority).toBe("high");
    for (const i of b.insights) expect(i.source).toBeTruthy();
    expect(b.setup).toEqual(["publish_site"]);

    const other = await (await get(B.u.id)).json();
    expect(other.insights).toEqual([]);
  });
});
