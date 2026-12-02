import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { GET as getSite, PUT as putSite } from "@/app/api/real-estate/site/route";
import { POST as createLink, GET as listLinks } from "@/app/api/real-estate/share-links/route";
import { DELETE as revokeLink } from "@/app/api/real-estate/share-links/[id]/route";
import { GET as publicSite } from "@/app/api/public/real-estate/site/[slug]/route";
import { GET as publicShare } from "@/app/api/public/real-estate/share/[token]/route";
import { POST as publicLead } from "@/app/api/public/real-estate/lead/route";

// Synthetic tenants only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Real Estate P2 public site, share links, consent leads", () => {
  const users: string[] = [], orgs: string[] = [];
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}`, "content-type": "application/json" });
  let ipN = 0;
  const pub = (url: string, body?: unknown) => new NextRequest(`https://aifekr.test${url}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${++ipN}`, "user-agent": "vitest" }, body: body ? JSON.stringify(body) : undefined });
  const p = <T,>(v: T) => ({ params: Promise.resolve(v) });

  async function tenant(flags: string[]) {
    const u = await prisma.user.create({ data: { name: "RE", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Biz", slug: `re-${randomUUID()}` } });
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    for (const key of flags) await prisma.organizationFeatureFlag.create({ data: { organizationId: org.id, key, enabled: true } });
    const prop = (extra: object = {}) => prisma.property.create({ data: { userId: u.id, businessId: biz.id, title: "Synthetic flat", listingType: "sell", price: 150000n, currency: "EUR", address: "Secret street 7", city: "Kyrenia", bedrooms: 2, ...extra } });
    return { u, biz, org, prop };
  }
  const put = (uid: string, body: object) => putSite(new NextRequest("https://aifekr.test/api/real-estate/site", { method: "PUT", headers: auth(uid), body: JSON.stringify(body) }));
  const link = (uid: string, body: object) => createLink(new NextRequest("https://aifekr.test/api/real-estate/share-links", { method: "POST", headers: auth(uid), body: JSON.stringify(body) }));

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    const biz = await prisma.businessWorkspace.findMany({ where: { organizationId: { in: orgs } }, select: { id: true } });
    const ids = biz.map((b) => b.id);
    await prisma.outboxEvent.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.consentRecord.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.propertyShareLink.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.agentSite.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("site flag off → agent APIs 404", async () => {
    const Off = await tenant(["realestate.portal"]);
    expect((await getSite(new NextRequest("https://aifekr.test/x", { headers: auth(Off.u.id) }))).status).toBe(404);
  });

  it("full flow: site setup, public listing allowlist, share link lifecycle, consent lead, tenant isolation", async () => {
    const A = await tenant(["realestate.portal", "realestate.site"]);
    const B = await tenant(["realestate.portal", "realestate.site"]);
    const slug = `syn-${randomUUID().slice(0, 8)}`;
    expect((await put(A.u.id, { slug: "admin", displayName: "A" })).status).toBe(400);
    expect((await put(A.u.id, { slug, displayName: "Synthetic Agent", publicPhone: "+905330000000" })).status).toBe(200);
    expect((await put(B.u.id, { slug, displayName: "B" })).status).toBe(409); // slug belongs to A

    const avail = await A.prop();
    await A.prop({ status: "sold", title: "Sold one" });
    await A.prop({ lifecycle: "draft", title: "Draft one" });

    // Unpublished → public 404.
    expect((await publicSite(pub(`/api/public/real-estate/site/${slug}`), p({ slug }))).status).toBe(404);
    await put(A.u.id, { slug, displayName: "Synthetic Agent", publicPhone: "+905330000000", published: true });
    const site = await (await publicSite(pub(`/api/public/real-estate/site/${slug}`), p({ slug }))).json();
    expect(site.agent).toMatchObject({ displayName: "Synthetic Agent", phone: "+905330000000", policyVersion: "v1" });
    expect(site.properties.map((x: { id: string }) => x.id)).toEqual([avail.id]);
    expect(JSON.stringify(site)).not.toContain("Secret street");

    // Share link: only public listings; token returned once; B cannot share A's property.
    const sold = await prisma.property.findFirstOrThrow({ where: { userId: A.u.id, status: "sold" } });
    expect((await link(A.u.id, { propertyId: sold.id })).status).toBe(409);
    expect((await link(B.u.id, { propertyId: avail.id })).status).toBe(404);
    const created = await (await link(A.u.id, { propertyId: avail.id, expiresInDays: 7 })).json();
    expect(created.path).toBe(`/s/${created.token}`);
    expect(await prisma.propertyShareLink.count({ where: { tokenHash: created.token } })).toBe(0); // raw token never stored
    const shared = await (await publicShare(pub(`/api/public/real-estate/share/x`), p({ token: created.token }))).json();
    expect(shared.property).toMatchObject({ id: avail.id, price: "150000", currency: "EUR" });
    expect(JSON.stringify(shared)).not.toContain("Secret street");
    const listed = await (await listLinks(new NextRequest(`https://aifekr.test/x?propertyId=${avail.id}`, { headers: auth(A.u.id) }))).json();
    expect(listed.links[0]).toMatchObject({ state: "active", viewCount: 1 });
    expect(JSON.stringify(listed)).not.toContain(created.token);

    // Lead via share link: consent required, stored with evidence, outbox queued, nothing sent.
    const lead = { token: created.token, name: "Synthetic Buyer", phone: "05330000099", country: "TR", policyVersion: "v1" };
    expect((await publicLead(pub("/api/public/real-estate/lead", lead))).status).toBe(400);
    expect((await publicLead(pub("/api/public/real-estate/lead", { ...lead, consentInquiry: true, website: "bot" }))).status).toBe(200);
    expect(await prisma.crmContact.count({ where: { userId: A.u.id } })).toBe(0); // honeypot wrote nothing
    expect((await publicLead(pub("/api/public/real-estate/lead", { ...lead, consentInquiry: true, consentMarketing: true }))).status).toBe(201);
    const contact = await prisma.crmContact.findFirstOrThrow({ where: { userId: A.u.id } });
    expect(contact).toMatchObject({ businessId: A.biz.id, phone: "+905330000099", source: "public_form" });
    const consents = await prisma.consentRecord.findMany({ where: { crmContactId: contact.id } });
    expect(consents.map((c) => c.purpose).sort()).toEqual(["inquiry", "marketing"]);
    expect(consents[0].evidence).not.toContain("10.0.0.");
    expect(await prisma.outboxEvent.count({ where: { businessId: A.biz.id, topic: "realestate.lead.public" } })).toBe(1);
    // Same phone again via the site → same contact, inquiry consent only.
    expect((await publicLead(pub("/api/public/real-estate/lead", { slug, name: "Synthetic Buyer", phone: "+905330000099", consentInquiry: true, policyVersion: "v1" }))).status).toBe(201);
    expect(await prisma.crmContact.count({ where: { userId: A.u.id } })).toBe(1);
    expect(await prisma.crmContact.count({ where: { userId: B.u.id } })).toBe(0);

    // Revoke → share 404 and leads through it refused; B cannot revoke A's link.
    expect((await revokeLink(new NextRequest("https://aifekr.test/x", { method: "DELETE", headers: auth(B.u.id) }), p({ id: created.id }))).status).toBe(404);
    expect((await revokeLink(new NextRequest("https://aifekr.test/x", { method: "DELETE", headers: auth(A.u.id) }), p({ id: created.id }))).status).toBe(200);
    expect((await publicShare(pub("/x"), p({ token: created.token }))).status).toBe(404);
    expect((await publicLead(pub("/api/public/real-estate/lead", { ...lead, consentInquiry: true }))).status).toBe(404);

    // Turning the org flag off hides the public site immediately.
    await prisma.organizationFeatureFlag.updateMany({ where: { organizationId: A.org.id, key: "realestate.site" }, data: { enabled: false } });
    expect((await publicSite(pub(`/x`), p({ slug }))).status).toBe(404);
  });
});
