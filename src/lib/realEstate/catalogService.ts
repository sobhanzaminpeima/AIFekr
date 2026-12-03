/**
 * Real Estate OS — catalog persistence (admin review + tenant read). Pure rules live in ./catalog.ts.
 * Unit data only changes when an admin approves a revision (four-eyes); tenants see approved,
 * explicitly granted projects through the allowlisted projection only.
 */
import { prisma } from "@/lib/db/prisma";
import {
  normalizeUnit, findDuplicateKeys, diffUnit, missingUnitKeys, reviewTransition, projectUnitForTenant,
  REVIEW_STATES, type CatalogUnit, type ReviewState, type RawUnitRow, type UnitIssue,
} from "./catalog";

export const isReviewState = (s: unknown): s is ReviewState => typeof s === "string" && (REVIEW_STATES as readonly string[]).includes(s);

type UnitRow = { sourceUnitKey: string; category: string | null; floor: number | null; bedrooms: number | null; bathrooms: number | null; area: number | null; areaUnit: string | null; priceAmount: string | null; currency: string | null; status: string; observedAt: Date; confirmedAt: Date | null };

export function rowToUnit(r: UnitRow): CatalogUnit {
  return {
    sourceUnitKey: r.sourceUnitKey, category: r.category as CatalogUnit["category"], floor: r.floor, bedrooms: r.bedrooms,
    bathrooms: r.bathrooms, area: r.area, areaUnit: r.areaUnit as CatalogUnit["areaUnit"], priceAmount: r.priceAmount,
    currency: r.currency, status: r.status as CatalogUnit["status"], observedAt: r.observedAt.toISOString(),
    confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : null,
  };
}

/**
 * Submits observed unit rows for a project as pending revisions. Nothing visible to tenants changes here.
 * Units missing from this scan get `missingSince` (never marked sold).
 */
export async function submitUnitRows(projectId: string, rows: RawUnitRow[], actorId: string, source: string, observedAt = new Date()) {
  const issues: { row: number; issues: UnitIssue[] }[] = [];
  const units: CatalogUnit[] = [];
  const unitIssues = new Map<CatalogUnit, UnitIssue[]>();
  rows.forEach((raw, i) => {
    const { unit, issues: iss } = normalizeUnit(raw, observedAt);
    if (iss.length) issues.push({ row: i + 1, issues: iss });
    if (unit) { units.push(unit); if (iss.length) unitIssues.set(unit, iss); }
  });
  const duplicates = findDuplicateKeys(units);
  if (duplicates.length) return { ok: false as const, code: "duplicate_unit_keys", duplicates, issues };

  const existing = await prisma.catalogUnit.findMany({ where: { projectId } });
  const byKey = new Map(existing.map((u) => [u.sourceUnitKey, u]));
  let created = 0, changed = 0, unchanged = 0;
  for (const u of units) {
    const rowIssues = unitIssues.get(u);
    let row = byKey.get(u.sourceUnitKey);
    const changes = row ? diffUnit(rowToUnit(row), u) : null;
    if (row && changes && changes.length === 0) {
      unchanged++;
      if (row.missingSince) await prisma.catalogUnit.update({ where: { id: row.id }, data: { missingSince: null } });
      continue;
    }
    if (!row) { row = await prisma.catalogUnit.create({ data: { projectId, sourceUnitKey: u.sourceUnitKey } }); created++; }
    else changed++;
    await prisma.catalogUnitRevision.create({
      data: { unitId: row.id, snapshot: JSON.stringify(u), changes: changes ? JSON.stringify(changes) : null, issues: rowIssues ? JSON.stringify(rowIssues) : null, source, submittedBy: actorId },
    });
  }
  const missing = missingUnitKeys(existing.map(rowToUnit), units);
  if (missing.length) await prisma.catalogUnit.updateMany({ where: { projectId, sourceUnitKey: { in: missing }, missingSince: null }, data: { missingSince: observedAt } });
  await prisma.catalogProject.update({ where: { id: projectId }, data: { lastSyncedAt: observedAt } });
  return { ok: true as const, created, changed, unchanged, missing, issues };
}

export type ReviewKind = "developer" | "project" | "revision";

/** Applies a review transition; approving a unit revision copies its snapshot onto the unit. */
export async function reviewItem(kind: ReviewKind, id: string, to: ReviewState, actorId: string, reason?: string) {
  const note = reason?.trim() || null;
  if (kind === "revision") {
    const rev = await prisma.catalogUnitRevision.findUnique({ where: { id } });
    if (!rev) return { ok: false as const, code: "not_found" };
    const t = reviewTransition(rev.reviewState as ReviewState, to, { actorId, submittedBy: rev.submittedBy, reason });
    if (!t.ok) return t;
    return prisma.$transaction(async (tx) => {
      // Re-check state inside the transaction so two reviewers cannot both apply.
      const upd = await tx.catalogUnitRevision.updateMany({ where: { id, reviewState: rev.reviewState }, data: { reviewState: to, reviewedBy: actorId, reviewNote: note, reviewedAt: new Date() } });
      if (upd.count !== 1) return { ok: false as const, code: "conflict" };
      if (to === "approved") {
        const s = JSON.parse(rev.snapshot) as CatalogUnit;
        await tx.catalogUnit.update({
          where: { id: rev.unitId },
          data: {
            category: s.category, floor: s.floor, bedrooms: s.bedrooms, bathrooms: s.bathrooms, area: s.area, areaUnit: s.areaUnit,
            priceAmount: s.priceAmount, currency: s.currency, status: s.status, observedAt: new Date(s.observedAt),
            confirmedAt: s.confirmedAt ? new Date(s.confirmedAt) : null, missingSince: null,
          },
        });
      }
      return { ok: true as const };
    });
  }
  const model = kind === "developer" ? prisma.catalogDeveloper : prisma.catalogProject;
  const item = await (model as typeof prisma.catalogDeveloper).findUnique({ where: { id } });
  if (!item) return { ok: false as const, code: "not_found" };
  const t = reviewTransition(item.reviewState as ReviewState, to, { actorId, submittedBy: item.submittedBy, reason });
  if (!t.ok) return t;
  const upd = await (model as typeof prisma.catalogDeveloper).updateMany({ where: { id, reviewState: item.reviewState }, data: { reviewState: to, reviewedBy: actorId, reviewNote: note } });
  return upd.count === 1 ? { ok: true as const } : { ok: false as const, code: "conflict" };
}

/** Tenant view: approved projects of approved developers, explicitly granted to this business and not revoked. */
export const MARKET_CATEGORIES = ["off_plan", "new_build", "resale", "rental"] as const;
export type MarketCategory = (typeof MARKET_CATEGORIES)[number];
export const isMarketCategory = (v: unknown): v is MarketCategory => typeof v === "string" && (MARKET_CATEGORIES as readonly string[]).includes(v);

function parseImages(v: string | null): string[] {
  try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string" && /^https:\/\//.test(x)).slice(0, 30) : []; } catch { return []; }
}

function parseDocs(v: string | null): { name: string; url: string }[] {
  try {
    const a = JSON.parse(v || "[]");
    return Array.isArray(a) ? a.filter((d) => d && typeof d.name === "string" && typeof d.url === "string" && /^https:\/\//.test(d.url)).slice(0, 20).map((d) => ({ name: String(d.name).slice(0, 120), url: d.url })) : [];
  } catch { return []; }
}

/** Approved projects this business may see: explicitly granted ones plus those an admin opened to every business. */
export async function tenantCatalog(businessId: string, now = new Date(), filter: { developer?: string; category?: MarketCategory } = {}) {
  const projects = await prisma.catalogProject.findMany({
    where: {
      reviewState: "approved", developer: { reviewState: "approved", ...(filter.developer ? { name: filter.developer } : {}) },
      ...(filter.category ? { marketCategory: filter.category } : {}),
      OR: [{ visibility: "all" }, { grants: { some: { businessId, revokedAt: null } } }],
    },
    include: { developer: { select: { name: true } }, units: { orderBy: { sourceUnitKey: "asc" } } },
    orderBy: [{ developer: { name: "asc" } }, { name: "asc" }], take: 500,
  });
  return projects.map((p) => ({
    id: p.id, name: p.name, developer: p.developer.name, city: p.city, district: p.district, country: p.country,
    marketCategory: p.marketCategory, description: p.description, images: parseImages(p.images), documents: parseDocs(p.documents),
    constructionStatus: p.constructionStatus, deliveryDate: p.deliveryDate ? p.deliveryDate.toISOString() : null,
    lastSyncedAt: p.lastSyncedAt ? p.lastSyncedAt.toISOString() : null,
    units: p.units.map((u) => projectUnitForTenant({ ...rowToUnit(u), status: u.missingSince ? "unknown" : (u.status as CatalogUnit["status"]) }, now)),
  }));
}

const PROPERTY_CURRENCIES = ["IRT", "IRR", "USD", "GBP", "EUR", "TRY"];

/**
 * Copies an approved catalog project the business can see into its own Properties, so the agent can publish it on
 * their public page or share it. Only tenant-visible fields are copied (same projection as the catalog view).
 * Price = lowest available unit price when the price list states a currency; otherwise 0 (on request), never guessed.
 * Idempotent per business: a second call returns the existing copy.
 */
export async function adoptCatalogProject(scope: { workspaceUserId: string; businessId: string }, projectId: string, now = new Date()) {
  const p = (await tenantCatalog(scope.businessId, now)).find((x) => x.id === projectId);
  if (!p) return { ok: false as const, code: "not_found" };
  const title = `${p.name} — ${p.developer}`.slice(0, 200);
  const existing = await prisma.property.findFirst({ where: { userId: scope.workspaceUserId, businessId: scope.businessId, OR: [{ catalogProjectId: p.id }, { title }] } });
  if (existing) {
    // Copies made before the link existed get it now, so their public page can show the price list.
    if (!existing.catalogProjectId) await prisma.property.update({ where: { id: existing.id }, data: { catalogProjectId: p.id } });
    return { ok: true as const, propertyId: existing.id, existed: true };
  }
  const priced = p.units
    .filter((u) => (u.status === "available" || u.listedStatus === "available") && u.priceAmount && u.currency && PROPERTY_CURRENCIES.includes(u.currency))
    .sort((a, b) => Number(a.priceAmount) - Number(b.priceAmount));
  const cheapest = priced[0];
  const villas = p.units.filter((u) => u.category === "villa").length;
  const beds = p.units.map((u) => u.bedrooms).filter((b): b is number => b !== null);
  const sold = p.units.length > 0 && p.units.every((u) => u.status === "sold");
  const property = await prisma.property.create({
    data: {
      userId: scope.workspaceUserId, businessId: scope.businessId, title, catalogProjectId: p.id,
      listingType: p.marketCategory === "rental" ? "rent" : "sell",
      marketCategory: p.marketCategory, propertyType: villas > p.units.length / 2 ? "villa" : "apartment",
      price: cheapest ? BigInt(Math.round(Number(cheapest.priceAmount))) : BigInt(0),
      currency: cheapest?.currency ?? "EUR",
      address: [p.district, p.city, p.country].filter(Boolean).join(", ") || p.name,
      city: p.city ?? p.district ?? undefined,
      bedrooms: cheapest?.bedrooms ?? (beds.length ? Math.min(...beds) : undefined),
      areaSqm: cheapest?.area ? Math.round(cheapest.area) : undefined,
      description: [p.description, `سازنده: ${p.developer}`].filter(Boolean).join("\n\n").slice(0, 8000),
      images: JSON.stringify(p.images),
      status: sold ? "sold" : "available",
    },
  });
  return { ok: true as const, propertyId: property.id, existed: false };
}
