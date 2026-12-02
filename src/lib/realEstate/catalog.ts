/**
 * Real Estate OS — Developer / Project / Unit catalog domain (spec §4 "Project/developer data", §6).
 * Pure, persistence-free rules used by the future catalog API, admin review and Smart Import:
 *  - normalizeUnit: raw source row → canonical unit; unknown is null, never 0; no fabricated keys, prices or dates.
 *  - review state machine for admin approval (draft → pending_review → approved/rejected → archived).
 *  - diffUnit: reviewable change set between the published revision and a newly observed one.
 *  - projectUnitForTenant: explicit allowlisted projection with freshness label; internal fields never leak.
 */
import { parseAmount, toAsciiDigits } from "./leadImport";

export const UNIT_STATUSES = ["available", "reserved", "sold", "unavailable", "unknown"] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];
export const CONSTRUCTION_STATUSES = ["planned", "under_construction", "ready", "completed"] as const;
export type ConstructionStatus = (typeof CONSTRUCTION_STATUSES)[number];
export const UNIT_CATEGORIES = ["apartment", "villa", "land", "commercial"] as const;
export type UnitCategory = (typeof UNIT_CATEGORIES)[number];
export const AREA_UNITS = ["sqm", "sqft"] as const;
export type AreaUnit = (typeof AREA_UNITS)[number];

export interface CatalogUnit {
  sourceUnitKey: string;
  category: UnitCategory | null;
  floor: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area: number | null;
  areaUnit: AreaUnit | null;
  /** Decimal string to avoid float drift; null = unknown. */
  priceAmount: string | null;
  currency: string | null;
  status: UnitStatus;
  observedAt: string;
  confirmedAt: string | null;
}

export interface UnitIssue { field: string; code: string }

const STATUS_ALIASES: Record<string, UnitStatus> = {
  available: "available", "for sale": "available", موجود: "available", فروشی: "available", satılık: "available", müsait: "available",
  reserved: "reserved", رزرو: "reserved", "رزرو شده": "reserved", rezerve: "reserved",
  sold: "sold", فروخته: "sold", "فروخته شده": "sold", "فروش رفته": "sold", satıldı: "sold", satildi: "sold",
  unavailable: "unavailable", "not available": "unavailable", ناموجود: "unavailable",
};
const CATEGORY_ALIASES: Record<string, UnitCategory> = {
  apartment: "apartment", flat: "apartment", آپارتمان: "apartment", daire: "apartment",
  villa: "villa", ویلا: "villa", land: "land", زمین: "land", arsa: "land",
  commercial: "commercial", shop: "commercial", office: "commercial", تجاری: "commercial", dükkan: "commercial",
};
const CURRENCY_ALIASES: Record<string, string> = {
  "€": "EUR", eur: "EUR", euro: "EUR", یورو: "EUR", "$": "USD", usd: "USD", dollar: "USD", دلار: "USD",
  "£": "GBP", gbp: "GBP", pound: "GBP", "₺": "TRY", try: "TRY", tl: "TRY", لیر: "TRY", aed: "AED", irr: "IRR", ریال: "IRR",
};

const clean = (v: unknown) => (v === undefined || v === null ? "" : toAsciiDigits(String(v)).trim());

function parseInt0(v: unknown): number | null {
  const s = clean(v);
  if (!/^-?\d+$/.test(s)) return null;
  return Number(s);
}

/** Exact decimal string ("1250000", "1250000.5"); null if unknown or not positive. */
export function parseDecimal(v: unknown): string | null {
  const n = parseAmount(clean(v) || undefined);
  if (n === null || !(n > 0)) return null;
  return String(n);
}

export function parseCurrency(v: unknown): string | null {
  const s = clean(v).toLowerCase();
  if (!s) return null;
  if (CURRENCY_ALIASES[s]) return CURRENCY_ALIASES[s];
  return /^[a-z]{3}$/.test(s) ? s.toUpperCase() : null;
}

function parseIso(v: unknown): string | null {
  const s = clean(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface RawUnitRow { [field: string]: unknown }

/**
 * Normalizes one source row. Returns issues instead of guessing: a missing unit key is an error (we never invent
 * one); an unrecognized status becomes "unknown" (never "available"); a missing price stays null.
 */
export function normalizeUnit(row: RawUnitRow, observedAt: Date): { unit: CatalogUnit | null; issues: UnitIssue[] } {
  const issues: UnitIssue[] = [];
  const key = clean(row.unitKey ?? row.unit ?? row.code);
  if (!key) issues.push({ field: "unitKey", code: "missing" });

  const statusRaw = clean(row.status).toLowerCase();
  const status = STATUS_ALIASES[statusRaw] ?? "unknown";
  if (statusRaw && status === "unknown") issues.push({ field: "status", code: "unrecognized" });

  const catRaw = clean(row.category ?? row.type).toLowerCase();
  const category = CATEGORY_ALIASES[catRaw] ?? null;
  if (catRaw && !category) issues.push({ field: "category", code: "unrecognized" });

  const priceAmount = parseDecimal(row.price);
  if (clean(row.price) && !priceAmount) issues.push({ field: "price", code: "invalid" });
  const currency = parseCurrency(row.currency);
  if (priceAmount && !currency) issues.push({ field: "currency", code: "missing_for_price" });

  const areaRaw = clean(row.area);
  const area = areaRaw ? parseAmount(areaRaw) : null;
  const unitRaw = clean(row.areaUnit).toLowerCase().replace(/[²2]/g, "").replace(/^m$/, "sqm").replace(/^ft$/, "sqft");
  const areaUnit = (AREA_UNITS as readonly string[]).includes(unitRaw) ? (unitRaw as AreaUnit) : area ? "sqm" : null;
  if (area !== null && !clean(row.areaUnit)) issues.push({ field: "areaUnit", code: "assumed_sqm" });

  if (!key) return { unit: null, issues };
  return {
    unit: {
      sourceUnitKey: key,
      category,
      floor: parseInt0(row.floor),
      bedrooms: parseInt0(row.bedrooms),
      bathrooms: parseInt0(row.bathrooms),
      area: area && area > 0 ? area : null,
      areaUnit: area && area > 0 ? areaUnit : null,
      priceAmount,
      currency: priceAmount ? currency : null,
      status,
      observedAt: observedAt.toISOString(),
      confirmedAt: parseIso(row.confirmedAt),
    },
    issues,
  };
}

/** Flags duplicate source unit keys within one source batch (never silently merged). */
export function findDuplicateKeys(units: CatalogUnit[]): string[] {
  const seen = new Set<string>(), dup = new Set<string>();
  for (const u of units) (seen.has(u.sourceUnitKey) ? dup : seen).add(u.sourceUnitKey);
  return [...dup];
}

// ── Admin review state machine ──────────────────────────────────────────────
export const REVIEW_STATES = ["draft", "pending_review", "approved", "rejected", "archived"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];
const TRANSITIONS: Record<ReviewState, ReviewState[]> = {
  draft: ["pending_review", "archived"],
  pending_review: ["approved", "rejected", "draft"],
  approved: ["archived", "pending_review"],
  rejected: ["draft", "archived"],
  archived: [],
};
export function canTransition(from: ReviewState, to: ReviewState): boolean {
  return TRANSITIONS[from].includes(to);
}
/** Rejecting requires a reason; approving requires a reviewer distinct from the submitter (four-eyes). */
export function reviewTransition(
  from: ReviewState, to: ReviewState, opts: { actorId: string; submittedBy?: string | null; reason?: string },
): { ok: true } | { ok: false; code: string } {
  if (!canTransition(from, to)) return { ok: false, code: "invalid_transition" };
  if (to === "rejected" && !opts.reason?.trim()) return { ok: false, code: "reason_required" };
  if (to === "approved" && opts.submittedBy && opts.submittedBy === opts.actorId) return { ok: false, code: "self_approval" };
  return { ok: true };
}

// ── Diffs between published and newly observed revisions ────────────────────
export interface UnitChange { field: keyof CatalogUnit; from: unknown; to: unknown }
const DIFF_FIELDS: (keyof CatalogUnit)[] = ["priceAmount", "currency", "status", "bedrooms", "bathrooms", "area", "areaUnit", "floor", "category"];

/**
 * Change set for admin review. A unit that is missing from a new source scan is NOT treated as sold
 * (spec: "missing row not sold") — callers mark it stale instead; see `missingUnitKeys`.
 */
export function diffUnit(published: CatalogUnit, observed: CatalogUnit): UnitChange[] {
  return DIFF_FIELDS.filter((f) => published[f] !== observed[f]).map((f) => ({ field: f, from: published[f], to: observed[f] }));
}
export function missingUnitKeys(published: CatalogUnit[], observed: CatalogUnit[]): string[] {
  const now = new Set(observed.map((u) => u.sourceUnitKey));
  return published.filter((u) => !now.has(u.sourceUnitKey)).map((u) => u.sourceUnitKey);
}

// ── Tenant / public projection ──────────────────────────────────────────────
export type Freshness = "fresh" | "stale" | "unconfirmed";
export function freshnessOf(unit: Pick<CatalogUnit, "confirmedAt" | "observedAt">, now: Date, slaHours = 72): Freshness {
  const ref = unit.confirmedAt ?? null;
  if (!ref) return "unconfirmed";
  return now.getTime() - new Date(ref).getTime() <= slaHours * 3600_000 ? "fresh" : "stale";
}

export interface TenantUnitView {
  sourceUnitKey: string; category: UnitCategory | null; floor: number | null; bedrooms: number | null; bathrooms: number | null;
  area: number | null; areaUnit: AreaUnit | null; priceAmount: string | null; currency: string | null;
  status: UnitStatus; confirmedAt: string | null; freshness: Freshness;
  /** The status as written in the source (e.g. developer price list), shown with confirmedAt as "per list of <date>". */
  listedStatus: UnitStatus;
}

/**
 * Explicit allowlist: only these keys are ever serialized, so internal fields on the stored row (commission,
 * confidential discounts, developer contacts, raw source paths) cannot leak even if added later.
 * Stale/unconfirmed availability is downgraded to "unknown" — never advertised as live stock.
 */
export function projectUnitForTenant(unit: CatalogUnit & Record<string, unknown>, now: Date, slaHours = 72): TenantUnitView {
  const freshness = freshnessOf(unit, now, slaHours);
  return {
    sourceUnitKey: unit.sourceUnitKey,
    category: unit.category,
    floor: unit.floor,
    bedrooms: unit.bedrooms,
    bathrooms: unit.bathrooms,
    area: unit.area,
    areaUnit: unit.areaUnit,
    priceAmount: unit.priceAmount,
    currency: unit.currency,
    status: unit.status === "available" && freshness !== "fresh" ? "unknown" : unit.status,
    confirmedAt: unit.confirmedAt,
    freshness,
    listedStatus: unit.status,
  };
}
