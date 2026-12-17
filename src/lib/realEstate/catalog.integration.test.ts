import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { normalizeUnit, projectUnitForTenant, type CatalogUnit } from "./catalog";

// Synthetic catalog data only. Run with:
// RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate (after prisma migrate deploy)
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("Real Estate catalog schema (migration 20261202150000)", () => {
  const developers: string[] = [];
  const tag = () => `syn-${randomUUID()}`;

  async function project() {
    const dev = await prisma.catalogDeveloper.create({ data: { name: "Synthetic Developer", slug: tag() } });
    developers.push(dev.id);
    const proj = await prisma.catalogProject.create({
      data: { developerId: dev.id, name: "Synthetic Residence", slug: tag(), city: "Kyrenia", sourceKind: "csv" },
    });
    return { dev, proj };
  }

  beforeAll(() => {
    if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("catalog integration tests run only against file:./vitest.db");
  });

  afterAll(async () => {
    await prisma.catalogProject.deleteMany({ where: { developerId: { in: developers } } });
    await prisma.catalogDeveloper.deleteMany({ where: { id: { in: developers } } });
  });

  it("defaults to draft review state and unknown unit status; unknown price stays NULL (never 0)", async () => {
    const { dev, proj } = await project();
    expect(dev.reviewState).toBe("draft");
    expect(proj.reviewState).toBe("draft");
    const unit = await prisma.catalogUnit.create({ data: { projectId: proj.id, sourceUnitKey: "A-101" } });
    expect(unit.status).toBe("unknown");
    expect(unit.priceAmount).toBeNull();
    expect(unit.bedrooms).toBeNull();
    expect(unit.missingSince).toBeNull();
  });

  it("enforces one unit per (project, sourceUnitKey) but allows the same key in another project", async () => {
    const a = await project(), b = await project();
    await prisma.catalogUnit.create({ data: { projectId: a.proj.id, sourceUnitKey: "B-1" } });
    await expect(prisma.catalogUnit.create({ data: { projectId: a.proj.id, sourceUnitKey: "B-1" } })).rejects.toThrow();
    await expect(prisma.catalogUnit.create({ data: { projectId: b.proj.id, sourceUnitKey: "B-1" } })).resolves.toBeTruthy();
  });

  it("stores a normalized unit and its revision round-trip with exact decimal price", async () => {
    const { proj } = await project();
    const { unit: n } = normalizeUnit({ unitKey: "C-۲۰۳", price: "۱,۲۵۰,۰۰۰", currency: "€", status: "موجود", bedrooms: "۲" }, new Date("2026-12-01T00:00:00Z"));
    expect(n).not.toBeNull();
    const u = n as CatalogUnit;
    const row = await prisma.catalogUnit.create({
      data: { projectId: proj.id, sourceUnitKey: u.sourceUnitKey, priceAmount: u.priceAmount, currency: u.currency, status: u.status, bedrooms: u.bedrooms, observedAt: new Date(u.observedAt) },
    });
    const rev = await prisma.catalogUnitRevision.create({ data: { unitId: row.id, snapshot: JSON.stringify(u), source: "csv" } });
    expect(rev.reviewState).toBe("pending_review");
    const back = await prisma.catalogUnit.findUniqueOrThrow({ where: { id: row.id }, include: { revisions: true } });
    expect(back.sourceUnitKey).toBe("C-203");
    expect(back.priceAmount).toBe("1250000");
    expect(back.currency).toBe("EUR");
    expect(back.status).toBe("available");
    expect(back.revisions).toHaveLength(1);
    expect(JSON.parse(back.revisions[0].snapshot).priceAmount).toBe("1250000");
  });

  it("cannot delete a developer that still has projects (Restrict); unit delete cascades revisions", async () => {
    const { dev, proj } = await project();
    const unit = await prisma.catalogUnit.create({ data: { projectId: proj.id, sourceUnitKey: "D-1" } });
    await prisma.catalogUnitRevision.create({ data: { unitId: unit.id, snapshot: "{}", source: "manual" } });
    await expect(prisma.catalogDeveloper.delete({ where: { id: dev.id } })).rejects.toThrow();
    await prisma.catalogUnit.delete({ where: { id: unit.id } });
    expect(await prisma.catalogUnitRevision.count({ where: { unitId: unit.id } })).toBe(0);
  });

  it("grants are unique per (business, project) and only active grants expose units through the allowlisted projection", async () => {
    const { proj } = await project();
    await prisma.catalogProject.update({ where: { id: proj.id }, data: { reviewState: "approved" } });
    await prisma.catalogUnit.create({
      data: { projectId: proj.id, sourceUnitKey: "E-1", status: "available", priceAmount: "300000", currency: "EUR", confirmedAt: new Date("2026-11-01T00:00:00Z") },
    });
    const bizA = tag(), bizB = tag();
    await prisma.tenantCatalogGrant.create({ data: { businessId: bizA, projectId: proj.id, grantedBy: "synthetic-admin" } });
    await expect(prisma.tenantCatalogGrant.create({ data: { businessId: bizA, projectId: proj.id, grantedBy: "synthetic-admin" } })).rejects.toThrow();
    await prisma.tenantCatalogGrant.create({ data: { businessId: bizB, projectId: proj.id, grantedBy: "synthetic-admin", revokedAt: new Date() } });

    const visible = async (businessId: string) =>
      prisma.catalogUnit.findMany({
        where: { project: { reviewState: "approved", grants: { some: { businessId, revokedAt: null } } } },
      });
    expect(await visible(bizB)).toHaveLength(0);
    const rows = await visible(bizA);
    expect(rows).toHaveLength(1);
    const view = projectUnitForTenant(
      { ...rows[0], category: null, areaUnit: null, status: "available", observedAt: rows[0].observedAt.toISOString(), confirmedAt: rows[0].confirmedAt?.toISOString() ?? null },
      new Date("2026-12-02T00:00:00Z"),
    );
    // Confirmed a month ago → stale → availability downgraded to unknown; internal ids never serialized.
    expect(view.status).toBe("unknown");
    expect(view.freshness).toBe("stale");
    expect(Object.keys(view)).not.toContain("id");
    expect(Object.keys(view)).not.toContain("projectId");
  });
});
