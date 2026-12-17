import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { GET as briefing, POST as dismiss } from "@/app/api/real-estate/briefing/route";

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

  const post = async (uid: string, body: unknown) => dismiss(new NextRequest("https://aifekr.test/api/real-estate/briefing", { method: "POST", headers: { ...auth(uid), "content-type": "application/json" }, body: JSON.stringify(body) }));

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    await prisma.realEstateBriefingDismissal.deleteMany({ where: { businessId: { in: bizs } } });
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

  it("dismiss/snooze are personal, server-counted, resurface on new work, and restorable", async () => {
    const A = await tenant(["realestate.portal"]), B = await tenant(["realestate.portal"]);
    const scope = { userId: A.u.id, businessId: A.biz.id };
    const lead = await prisma.crmContact.create({ data: { ...scope, name: "Synthetic Lead 2", phone: "+905330000302", status: "lead", source: "public_form" } });
    await prisma.inboxConversation.create({ data: { businessId: A.biz.id, ownerUserId: A.u.id, crmContactId: lead.id, channel: "web_form", unread: 1 } });
    await prisma.crmTask.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Overdue 1", dueDate: new Date(Date.now() - 86_400_000) } });
    const codes = (b: { insights: { code: string }[] }) => b.insights.map((i) => i.code);

    // Validation and fail-closed cases.
    expect((await post(A.u.id, { code: "nope", action: "dismiss" })).status).toBe(400);
    expect((await post(A.u.id, { code: "overdue_followups", action: "snooze", days: 90 })).status).toBe(400);
    expect((await post(A.u.id, { code: "stale_inventory", action: "dismiss" })).status).toBe(409); // not in the briefing
    const Off = await tenant([]);
    expect((await post(Off.u.id, { code: "overdue_followups", action: "dismiss" })).status).toBe(404);

    // A teammate's own dismissal on the same business never hides anything from this user.
    await prisma.realEstateBriefingDismissal.create({ data: { businessId: A.biz.id, userId: `teammate-${randomUUID()}`, code: "new_public_leads", mode: "snooze", countAtAction: 1, until: new Date(Date.now() + 86_400_000) } });

    // Dismiss: hidden at the same count; the stored count is the server's (client-sent count ignored).
    let res = await post(A.u.id, { code: "unanswered_messages", action: "dismiss", count: 999 });
    expect(res.status).toBe(200);
    let b = await res.json();
    expect(codes(b)).not.toContain("unanswered_messages");
    expect(codes(b)).toContain("new_public_leads");
    expect(b.hidden).toEqual([expect.objectContaining({ code: "unanswered_messages", mode: "dismiss" })]);
    const row = await prisma.realEstateBriefingDismissal.findUnique({ where: { businessId_userId_code: { businessId: A.biz.id, userId: A.u.id, code: "unanswered_messages" } } });
    expect(row?.countAtAction).toBe(1);

    // Snooze 3 days: stays hidden even when more overdue work appears.
    expect((await post(A.u.id, { code: "overdue_followups", action: "snooze", days: 3 })).status).toBe(200);
    await prisma.crmTask.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Overdue 2", dueDate: new Date(Date.now() - 86_400_000) } });
    b = await (await get(A.u.id)).json();
    expect(codes(b)).not.toContain("overdue_followups");
    const until = Date.parse(b.hidden.find((h: { code: string }) => h.code === "overdue_followups").until);
    expect(until - Date.now()).toBeGreaterThan(2.9 * 86_400_000);

    // A new unread conversation raises the count above the dismissed one → the insight comes back.
    const lead2 = await prisma.crmContact.create({ data: { ...scope, name: "Synthetic Lead 3", phone: "+905330000303", status: "lead" } });
    await prisma.inboxConversation.create({ data: { businessId: A.biz.id, ownerUserId: A.u.id, crmContactId: lead2.id, channel: "web_form", unread: 1 } });
    b = await (await get(A.u.id)).json();
    expect(codes(b)).toContain("unanswered_messages");

    // Restore clears the snooze; other tenant has no rows.
    b = await (await post(A.u.id, { code: "overdue_followups", action: "restore" })).json();
    expect(codes(b)).toContain("overdue_followups");
    expect(b.hidden.map((h: { code: string }) => h.code)).not.toContain("overdue_followups");
    expect(await prisma.realEstateBriefingDismissal.count({ where: { businessId: B.biz.id } })).toBe(0);
  });
});
