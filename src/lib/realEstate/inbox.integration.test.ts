import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { PUT as putSite } from "@/app/api/real-estate/site/route";
import { POST as publicLead } from "@/app/api/public/real-estate/lead/route";
import { GET as listInbox } from "@/app/api/real-estate/inbox/route";
import { GET as getConv, POST as actConv } from "@/app/api/real-estate/inbox/[id]/route";
import { GET as cron } from "@/app/api/cron/realestate-outbox/route";
import { processOutbox, backoffMs } from "./outbox";

// Synthetic tenants only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Real Estate inbox + outbox worker", () => {
  const users: string[] = [], orgs: string[] = [], bizs: string[] = [];
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}`, "content-type": "application/json" });
  const p = <T,>(v: T) => ({ params: Promise.resolve(v) });
  async function tenant(flags: string[]) {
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
  const all = ["realestate.portal", "realestate.site", "realestate.inbox"];

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.inboxConversation.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.outboxEvent.deleteMany({ where: { OR: [{ businessId: { in: bizs } }, { topic: "test.unknown" }] } });
    await prisma.consentRecord.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.agentSite.deleteMany({ where: { businessId: { in: bizs } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("public lead → inbox conversation + one idempotent notification; drafts need approval; tenants isolated", async () => {
    const A = await tenant(all), B = await tenant(all), Off = await tenant(["realestate.portal", "realestate.site"]);
    const slug = `syn-${randomUUID().slice(0, 8)}`;
    await putSite(new NextRequest("https://aifekr.test/x", { method: "PUT", headers: auth(A.u.id), body: JSON.stringify({ slug, displayName: "Synthetic Agent", published: true }) }));
    const lead = (msg: string) => publicLead(new NextRequest("https://aifekr.test/x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.1.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify({ slug, name: "Synthetic Buyer", phone: "+905330000111", consentInquiry: true, policyVersion: "v1", message: msg }) }));
    expect((await lead("Is it still available?")).status).toBe(201);
    expect((await lead("Second question")).status).toBe(201);

    const list = await (await listInbox(new NextRequest("https://aifekr.test/x", { headers: auth(A.u.id) }))).json();
    expect(list.conversations).toHaveLength(1);
    expect(list.conversations[0]).toMatchObject({ channel: "web_form", unread: 2, contact: { name: "Synthetic Buyer" }, last: { body: "Second question", direction: "in" } });
    const id = list.conversations[0].id;

    // Worker: notifications once per event, re-running does nothing more.
    expect(await cron(new NextRequest("https://aifekr.test/x"))).toHaveProperty("status", 401);
    await processOutbox();
    await processOutbox();
    expect(await prisma.notification.count({ where: { userId: A.u.id, type: "realestate_lead" } })).toBe(2);
    expect(await prisma.outboxEvent.count({ where: { businessId: A.biz.id, status: "done" } })).toBe(2);

    // Other tenant and flag-off tenant cannot read it.
    expect((await getConv(new NextRequest("https://aifekr.test/x", { headers: auth(B.u.id) }), p({ id }))).status).toBe(404);
    expect((await listInbox(new NextRequest("https://aifekr.test/x", { headers: auth(Off.u.id) }))).status).toBe(404);
    expect((await (await listInbox(new NextRequest("https://aifekr.test/x", { headers: auth(B.u.id) }))).json()).conversations).toEqual([]);

    // Opening marks read; messages in order; nothing sendable while no channel is live.
    const conv = await (await getConv(new NextRequest("https://aifekr.test/x", { headers: auth(A.u.id) }), p({ id }))).json();
    expect(conv.messages.map((m: { body: string }) => m.body)).toEqual(["Is it still available?", "Second question"]);
    expect(conv.sendable).toBe(false);
    expect((await prisma.inboxConversation.findUniqueOrThrow({ where: { id } })).unread).toBe(0);

    const act = (uid: string, b: object) => actConv(new NextRequest("https://aifekr.test/x", { method: "POST", headers: auth(uid), body: JSON.stringify(b) }), p({ id }));
    expect((await act(A.u.id, { action: "draft", body: "  " })).status).toBe(400);
    const draft = (await (await act(A.u.id, { action: "draft", body: "Yes, available. Viewing Saturday?" })).json()).message;
    expect(draft).toMatchObject({ direction: "out", status: "draft" });
    expect((await act(B.u.id, { action: "approve", messageId: draft.id })).status).toBe(404);
    expect(await (await act(A.u.id, { action: "approve", messageId: draft.id })).json()).toEqual({ ok: true, sent: false, reason: "channel_unavailable" });
    expect(await prisma.inboxMessage.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({ status: "approved", approvedBy: A.u.id });
    expect((await act(A.u.id, { action: "approve", messageId: draft.id })).status).toBe(404); // not a draft any more
    expect((await act(A.u.id, { action: "close" })).status).toBe(200);
    expect((await (await listInbox(new NextRequest("https://aifekr.test/x?status=closed", { headers: auth(A.u.id) }))).json()).conversations).toHaveLength(1);
  });

  it("unknown topics retry with backoff and end as dead", async () => {
    const ev = await prisma.outboxEvent.create({ data: { topic: "test.unknown", payload: "{}", idempotencyKey: `t-${randomUUID()}` } });
    let now = new Date();
    for (let i = 1; i <= 5; i++) {
      await processOutbox(50, now);
      now = new Date(now.getTime() + backoffMs(i) + 1000);
    }
    const after = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(after).toMatchObject({ status: "dead", attempts: 5 });
    expect(after.lastError).toContain("no_handler");
  });
});
