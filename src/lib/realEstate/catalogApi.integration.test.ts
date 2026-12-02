import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { GET as tenantCatalog } from "@/app/api/real-estate/catalog/route";
import { GET as adminList, POST as adminCreate } from "@/app/api/admin/real-estate/catalog/route";
import { POST as review } from "@/app/api/admin/real-estate/catalog/review/route";
import { POST as grant } from "@/app/api/admin/real-estate/catalog/grants/route";

// Synthetic data only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Real Estate catalog API", () => {
  const users: string[] = [], orgs: string[] = [], devs: string[] = [];
  const auth = (id: string, role = "USER") => ({ cookie: `token=${signToken({ userId: id, role, plan: "FREE" })}`, "content-type": "application/json" });
  const post = (fn: (r: NextRequest) => Promise<Response>, uid: string, body: unknown, role = "ADMIN") =>
    fn(new NextRequest("https://aifekr.test/api/x", { method: "POST", headers: auth(uid, role), body: JSON.stringify(body) }));

  async function user(role = "USER") {
    const u = await prisma.user.create({ data: { name: "Syn", email: `re-${randomUUID()}@test.invalid`, role: role as never } });
    users.push(u.id);
    return u;
  }
  async function tenant(flags: string[]) {
    const u = await user();
    const org = await prisma.organization.create({ data: { name: "Org", slug: `re-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Biz", slug: `re-${randomUUID()}` } });
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    for (const key of flags) await prisma.organizationFeatureFlag.create({ data: { organizationId: org.id, key, enabled: true } });
    return { u, biz };
  }

  let A1: { id: string }, A2: { id: string };
  beforeAll(async () => {
    if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required");
    A1 = await user("ADMIN"); A2 = await user("ADMIN");
  });
  afterAll(async () => {
    await prisma.catalogProject.deleteMany({ where: { developerId: { in: devs } } });
    await prisma.catalogDeveloper.deleteMany({ where: { id: { in: devs } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("admin endpoints refuse non-admins", async () => {
    const u = await user();
    expect((await post(adminCreate, u.id, { kind: "developer", name: "X" }, "USER")).status).toBe(403);
    expect((await adminList(new NextRequest("https://aifekr.test/x", { headers: auth(u.id) }))).status).toBe(403);
  });

  it("full flow: draft → four-eyes approval → grant → tenant sees allowlisted, fresh-only availability", async () => {
    const dev = (await (await post(adminCreate, A1.id, { kind: "developer", name: "Synthetic Builders" })).json()).developer;
    devs.push(dev.id);
    const proj = (await (await post(adminCreate, A1.id, { kind: "project", developerId: dev.id, name: "Synthetic Residence", city: "Kyrenia", constructionStatus: "bogus" })).json()).project;
    expect(proj.constructionStatus).toBeNull();

    const confirmed = new Date().toISOString();
    const sub = await (await post(adminCreate, A1.id, { kind: "units", projectId: proj.id, rows: [
      { unitKey: "A-1", price: "۱۵۰,۰۰۰", currency: "€", status: "موجود", bedrooms: "2", confirmedAt: confirmed },
      { unitKey: "A-2", status: "sold" },
      { price: "1" },
    ] })).json();
    expect(sub).toMatchObject({ ok: true, created: 2, changed: 0 });
    expect(sub.issues).toContainEqual({ row: 3, issues: [{ field: "unitKey", code: "missing" }, { field: "currency", code: "missing_for_price" }] });
    const dup = await post(adminCreate, A1.id, { kind: "units", projectId: proj.id, rows: [{ unitKey: "Z" }, { unitKey: "Z" }] });
    expect(dup.status).toBe(422);

    // Tenant with flag but no grant / unapproved project sees nothing.
    const T = await tenant(["realestate.portal", "realestate.catalog"]);
    const read = async (uid: string) => tenantCatalog(new NextRequest("https://aifekr.test/api/real-estate/catalog", { headers: auth(uid) }));
    await post(grant, A1.id, { businessId: T.biz.id, projectId: proj.id });
    expect((await (await read(T.u.id)).json()).projects).toEqual([]);

    // Review rules: self-approval blocked, reject needs reason, invalid transition refused.
    for (const [kind, id] of [["developer", dev.id], ["project", proj.id]]) {
      expect((await post(review, A1.id, { kind, id, to: "approved" })).status).toBe(409); // draft → approved invalid
      expect((await post(review, A1.id, { kind, id, to: "pending_review" })).status).toBe(200);
      expect((await post(review, A1.id, { kind, id, to: "approved" })).status).toBe(403);
      expect((await post(review, A2.id, { kind, id, to: "rejected" })).status).toBe(400);
      expect((await post(review, A2.id, { kind, id, to: "approved" })).status).toBe(200);
    }
    // Units not yet approved → unknown, no price.
    let body = await (await read(T.u.id)).json();
    expect(body.projects).toHaveLength(1);
    expect(body.projects[0].units.find((u: { sourceUnitKey: string }) => u.sourceUnitKey === "A-1")).toMatchObject({ status: "unknown", priceAmount: null });

    const revs = await prisma.catalogUnitRevision.findMany({ where: { unit: { projectId: proj.id } } });
    for (const r of revs) expect((await post(review, A2.id, { kind: "revision", id: r.id, to: "approved" })).status).toBe(200);
    expect((await post(review, A2.id, { kind: "revision", id: revs[0].id, to: "approved" })).status).toBe(409);

    body = await (await read(T.u.id)).json();
    const a1 = body.projects[0].units.find((u: { sourceUnitKey: string }) => u.sourceUnitKey === "A-1");
    expect(a1).toMatchObject({ status: "available", priceAmount: "150000", currency: "EUR", freshness: "fresh" });
    expect(Object.keys(a1).sort()).toEqual(["area", "areaUnit", "bathrooms", "bedrooms", "category", "confirmedAt", "currency", "floor", "freshness", "listedStatus", "priceAmount", "sourceUnitKey", "status"]);
    // A-2 had no confirmation: sold stays sold (not advertised), available-but-unconfirmed would be unknown.
    expect(body.projects[0].units.find((u: { sourceUnitKey: string }) => u.sourceUnitKey === "A-2").status).toBe("sold");

    // Missing from next scan → unknown, never sold; unchanged rows create no revision.
    const again = await (await post(adminCreate, A1.id, { kind: "units", projectId: proj.id, rows: [{ unitKey: "A-2", status: "sold" }] })).json();
    expect(again).toMatchObject({ unchanged: 1, missing: ["A-1"] });
    body = await (await read(T.u.id)).json();
    expect(body.projects[0].units.find((u: { sourceUnitKey: string }) => u.sourceUnitKey === "A-1").status).toBe("unknown");

    // Other tenant without grant and tenant with flag off.
    const O = await tenant(["realestate.portal", "realestate.catalog"]);
    expect((await (await read(O.u.id)).json()).projects).toEqual([]);
    const Off = await tenant(["realestate.portal"]);
    expect((await read(Off.u.id)).status).toBe(404);

    // Revoke hides it.
    expect((await (await post(grant, A1.id, { businessId: T.biz.id, projectId: proj.id, revoke: true })).json()).revoked).toBe(1);
    expect((await (await read(T.u.id)).json()).projects).toEqual([]);
  });
});
