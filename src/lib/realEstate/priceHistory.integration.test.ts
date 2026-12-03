import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { PATCH as patchVoiceProperty } from "@/app/api/voice-agent/properties/[id]/route";

// Synthetic tenants only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("property price history", () => {
  const users: string[] = [], orgs: string[] = [];
  const auth = (id: string) => ({ cookie: `token=${signToken({ userId: id, role: "USER", plan: "FREE" })}`, "content-type": "application/json" });
  async function tenant() {
    const u = await prisma.user.create({ data: { name: "RE", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Biz", slug: `re-${randomUUID()}` } });
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    const prop = await prisma.property.create({ data: { userId: u.id, businessId: biz.id, title: "Synthetic flat", listingType: "sell", price: BigInt(145000), currency: "EUR", address: "" } });
    return { u, biz, prop };
  }
  const patch = (uid: string, id: string, body: unknown) =>
    patchVoiceProperty(new NextRequest(`https://aifekr.test/api/voice-agent/properties/${id}`, { method: "PATCH", headers: auth(uid), body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  const revisions = (propertyId: string) => prisma.propertyPriceRevision.findMany({ where: { propertyId }, orderBy: { observedAt: "asc" } });

  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  afterAll(async () => {
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("price edit stores baseline + new price; later edits append; non-price edits add nothing", async () => {
    const A = await tenant();
    expect((await patch(A.u.id, A.prop.id, { title: "Renamed" })).status).toBe(200);
    expect(await revisions(A.prop.id)).toEqual([]);

    expect((await patch(A.u.id, A.prop.id, { price: 139000 })).status).toBe(200);
    let r = await revisions(A.prop.id);
    expect(r.map((x) => [x.price, x.sourceRef, x.availability])).toEqual([[BigInt(145000), "baseline", "available"], [BigInt(139000), null, "available"]]);
    expect(r[1]).toMatchObject({ businessId: A.biz.id, actorId: A.u.id, source: "manual", currency: "EUR" });

    expect((await patch(A.u.id, A.prop.id, { status: "sold" })).status).toBe(200);
    r = await revisions(A.prop.id);
    expect(r).toHaveLength(3);
    expect(r[2]).toMatchObject({ availability: "sold", price: BigInt(139000) });

    expect((await patch(A.u.id, A.prop.id, { price: 139000, status: "sold" })).status).toBe(200);
    expect(await revisions(A.prop.id)).toHaveLength(3);
  });

  it("other tenant cannot edit (404) and no revision is written; invalid price writes nothing", async () => {
    const A = await tenant(), B = await tenant();
    expect((await patch(B.u.id, A.prop.id, { price: 1 })).status).toBe(404);
    expect((await patch(A.u.id, A.prop.id, { price: -5 })).status).toBe(400);
    expect(await revisions(A.prop.id)).toEqual([]);
    expect((await prisma.property.findUnique({ where: { id: A.prop.id } }))?.price).toBe(BigInt(145000));
  });
});
