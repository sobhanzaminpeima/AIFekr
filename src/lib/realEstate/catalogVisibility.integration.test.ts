import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { adoptCatalogProject, tenantCatalog } from "./catalogService";

// Synthetic data only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("catalog visibility and filters", () => {
  const devIds: string[] = [];
  const biz = `biz-${randomUUID()}`, other = `biz-${randomUUID()}`;
  async function project(dev: string, devState: string, p: { state: string; visibility: string; category: string; grant?: string }) {
    let d = await prisma.catalogDeveloper.findFirst({ where: { name: dev } });
    if (!d) { d = await prisma.catalogDeveloper.create({ data: { name: dev, slug: `d-${randomUUID()}`, reviewState: devState } }); devIds.push(d.id); }
    const pr = await prisma.catalogProject.create({ data: { developerId: d.id, name: `${dev} ${p.category} ${p.visibility}`, slug: `p-${randomUUID()}`, reviewState: p.state, visibility: p.visibility, marketCategory: p.category, images: JSON.stringify(["https://cdn.test/a.jpg", "javascript:alert(1)"]) } });
    if (p.grant) await prisma.tenantCatalogGrant.create({ data: { businessId: p.grant, projectId: pr.id, grantedBy: "t" } });
    return pr;
  }
  beforeAll(() => { if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required"); });
  const users: string[] = [];
  afterAll(async () => {
    await prisma.property.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.catalogProject.deleteMany({ where: { developerId: { in: devIds } } });
    await prisma.catalogDeveloper.deleteMany({ where: { id: { in: devIds } } });
  });

  it("shows open-to-all and granted approved projects only, filtered by company and category", async () => {
    const A = `Alpha ${randomUUID()}`, B = `Beta ${randomUUID()}`, P = `Pending ${randomUUID()}`;
    await project(A, "approved", { state: "approved", visibility: "all", category: "off_plan" });
    await project(A, "approved", { state: "approved", visibility: "all", category: "resale" });
    await project(B, "approved", { state: "approved", visibility: "granted", category: "off_plan", grant: biz });
    await project(B, "approved", { state: "pending_review", visibility: "all", category: "off_plan" });
    await project(P, "pending_review", { state: "approved", visibility: "all", category: "off_plan" });

    const mine = (await tenantCatalog(biz)).filter((p) => [A, B, P].includes(p.developer));
    expect(mine).toHaveLength(3);
    expect(mine.every((p) => p.images.length === 1 && p.images[0].startsWith("https://"))).toBe(true);
    const theirs = (await tenantCatalog(other)).filter((p) => [A, B, P].includes(p.developer));
    expect(theirs.map((p) => p.developer)).toEqual([A, A]);
    expect((await tenantCatalog(biz, new Date(), { developer: A, category: "resale" })).map((p) => p.marketCategory)).toEqual(["resale"]);
  });

  it("copies a visible project into the business's properties once, and refuses one it cannot see", async () => {
    const u = await prisma.user.create({ data: { name: "RE", email: `re-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const D = `Gamma ${randomUUID()}`;
    const open = await project(D, "approved", { state: "approved", visibility: "all", category: "off_plan" });
    await prisma.catalogUnit.createMany({ data: [
      { projectId: open.id, sourceUnitKey: "A1", bedrooms: 2, area: 90, priceAmount: "250000", currency: "GBP", status: "available", confirmedAt: new Date() },
      { projectId: open.id, sourceUnitKey: "A2", bedrooms: 1, area: 60, priceAmount: "150000", currency: "GBP", status: "sold", confirmedAt: new Date() },
    ] });
    const hidden = await project(D, "approved", { state: "approved", visibility: "granted", category: "resale", grant: other });
    const scope = { workspaceUserId: u.id, businessId: biz };
    const r = await adoptCatalogProject(scope, open.id);
    expect(r.ok && !r.existed).toBe(true);
    const prop = await prisma.property.findFirstOrThrow({ where: { id: r.ok ? r.propertyId : "" } });
    expect(prop).toMatchObject({ catalogProjectId: open.id, businessId: biz, listingType: "sell", marketCategory: "off_plan", currency: "GBP", price: 250000n, bedrooms: 2, areaSqm: 90, status: "available" });
    expect(JSON.parse(prop.images!)).toEqual(["https://cdn.test/a.jpg"]);
    const again = await adoptCatalogProject(scope, open.id);
    expect(again.ok && again.existed && again.propertyId === prop.id).toBe(true);
    expect(await adoptCatalogProject(scope, hidden.id)).toEqual({ ok: false, code: "not_found" });
    await prisma.catalogUnit.deleteMany({ where: { projectId: open.id } });
  });
});
