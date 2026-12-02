import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { POST as importLeads } from "@/app/api/real-estate/leads/import/route";
import { POST as rollback } from "@/app/api/real-estate/imports/[id]/rollback/route";
import { GET as match } from "@/app/api/real-estate/match/route";
import { GET as status } from "@/app/api/real-estate/status/route";

// Synthetic tenants only. Run with: RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Real Estate OS P1 routes", () => {
  const orgs: string[] = [], users: string[] = [];
  const csv = "Name,Mobile,City,Budget,Currency,Bedrooms\nSynthetic One,09120000101,Kyrenia,160000,EUR,2\nSynthetic Dup,+989120000101,Kyrenia,1,EUR,1\nNo Phone,,Kyrenia,1,EUR,1\n";

  async function tenant(flags: string[]) {
    const u = await prisma.user.create({ data: { name: "RE Test", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "RE Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "RE Biz", slug: `re-${randomUUID()}`, realEstateType: "INDEPENDENT_AGENT" } });
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    for (const key of flags) await prisma.organizationFeatureFlag.create({ data: { organizationId: org.id, key, enabled: true } });
    return { u, biz };
  }
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}` });
  function form(userId: string, fields: Record<string, string>) {
    const fd = new FormData();
    fd.set("file", new File([csv], "leads.csv", { type: "text/csv" }));
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return new NextRequest("https://aifekr.test/api/real-estate/leads/import", { method: "POST", headers: auth(userId), body: fd });
  }

  let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>, Off: Awaited<ReturnType<typeof tenant>>;
  beforeAll(async () => {
    if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required");
    A = await tenant(["realestate.portal", "realestate.import"]);
    B = await tenant(["realestate.portal", "realestate.import"]);
    Off = await tenant([]);
  });
  afterAll(async () => {
    await prisma.importBatch.deleteMany({ where: { userId: { in: users } } });
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("is invisible when the flag is off", async () => {
    expect((await importLeads(form(Off.u.id, {}))).status).toBe(404);
  });

  it("preview writes nothing and classifies rows", async () => {
    const r = await importLeads(form(A.u.id, { country: "IR" }));
    const body = await r.json();
    expect(body.counts).toEqual({ create: 1, update: 0, skip: 1, error: 1 });
    expect(await prisma.crmContact.count({ where: { userId: A.u.id } })).toBe(0);
  });

  it("commit is idempotent, creates no consent, match works, other tenant is isolated, rollback removes", async () => {
    const key = randomUUID();
    const first = await (await importLeads(form(A.u.id, { country: "IR", mode: "commit", idempotencyKey: key }))).json();
    expect(first.counts.create).toBe(1);
    const again = await (await importLeads(form(A.u.id, { country: "IR", mode: "commit", idempotencyKey: key }))).json();
    expect(again.replayed).toBe(true);
    expect(await prisma.crmContact.count({ where: { userId: A.u.id } })).toBe(1);
    expect(await prisma.consentRecord.count({ where: { businessId: A.biz.id } })).toBe(0);

    const contact = await prisma.crmContact.findFirstOrThrow({ where: { userId: A.u.id } });
    expect(contact.phone).toBe("+989120000101");
    await prisma.property.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Synthetic flat", listingType: "sell", price: 150000n, currency: "EUR", address: "Synthetic street", city: "Kyrenia", bedrooms: 2 } });
    await prisma.property.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Sold flat", listingType: "sell", price: 150000n, currency: "EUR", address: "x", city: "Kyrenia", bedrooms: 2, status: "sold" } });
    const m = await (await match(new NextRequest(`https://aifekr.test/api/real-estate/match?contactId=${contact.id}`, { headers: auth(A.u.id) }))).json();
    expect(m.matches).toHaveLength(1);
    expect(m.matches[0]).toMatchObject({ title: "Synthetic flat", score: 100 });

    // Tenant B cannot see A's contact or batch.
    expect((await match(new NextRequest(`https://aifekr.test/api/real-estate/match?contactId=${contact.id}`, { headers: auth(B.u.id) }))).status).toBe(404);
    const rbReq = (uid: string) => new NextRequest(`https://aifekr.test/api/real-estate/imports/${first.batchId}/rollback`, { method: "POST", headers: auth(uid) });
    expect((await rollback(rbReq(B.u.id), { params: Promise.resolve({ id: first.batchId }) })).status).toBe(404);

    const rb = await (await rollback(rbReq(A.u.id), { params: Promise.resolve({ id: first.batchId }) })).json();
    expect(rb.removed).toBe(1);
    expect(await prisma.crmContact.count({ where: { userId: A.u.id } })).toBe(0);
  });
  it("status endpoint: 404 when portal flag off, counts scoped to the caller's own business", async () => {
    const req = (uid: string) => new NextRequest("https://aifekr.test/api/real-estate/status", { headers: auth(uid) });
    expect((await status(req(Off.u.id))).status).toBe(404);
    await prisma.crmContact.create({ data: { userId: B.u.id, businessId: B.biz.id, name: "Synthetic B lead", phone: "+905330000201" } });
    await prisma.property.create({ data: { userId: B.u.id, businessId: B.biz.id, title: "B published", listingType: "sell", price: 100000n, currency: "EUR", address: "x", city: "Kyrenia", lifecycle: "published" } });
    await prisma.property.create({ data: { userId: B.u.id, businessId: B.biz.id, title: "B draft", listingType: "sell", price: 100000n, currency: "EUR", address: "x", city: "Kyrenia", lifecycle: "draft" } });
    const b = await (await status(req(B.u.id))).json();
    expect(b.business).toEqual({ name: "RE Biz", realEstateType: "INDEPENDENT_AGENT" });
    expect(b.flags["realestate.portal"]).toBe(true);
    expect(b.today).toMatchObject({ leads: 1, newLeads7d: 1, properties: 2, available: 1 });
    // A tenant with no data of its own sees zero, never B's rows.
    const fresh = await tenant(["realestate.portal"]);
    const f = await (await status(req(fresh.u.id))).json();
    expect(f.today).toMatchObject({ leads: 0, newLeads7d: 0, properties: 0, available: 0 });
    expect(f.lastImport).toBeNull();
  });
});
