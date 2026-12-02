/**
 * Real Estate OS — transparent lead ↔ property matching (spec §7).
 * Hard constraints exclude; soft preferences score. Every result carries reasons and mismatches.
 * No protected traits, no inferred wealth: only the lead's stated preferences are used.
 */

export interface LeadPreferences {
  city?: string; propertyType?: string; budgetMin?: number; budgetMax?: number; currency?: string; bedrooms?: number; purpose?: string;
}
export interface MatchableProperty {
  id: string; title: string; city: string | null; propertyType: string; listingType: string;
  price: bigint | number; currency: string; bedrooms: number | null; status: string; lifecycle: string; updatedAt: Date;
}
/**
 * A machine-readable explanation; the UI localizes it from `code` + `values` (no English prose in the API).
 * Codes: price_within_budget, price_above_budget, price_below_range, city_match, city_mismatch,
 * type_match, type_mismatch, bedrooms_match, bedrooms_mismatch, currency_mismatch, price_unknown,
 * city_unknown, bedrooms_unknown.
 */
export interface MatchReason { code: string; values?: Record<string, string | number> }
export interface MatchResult {
  propertyId: string; score: number; reasons: MatchReason[]; mismatches: MatchReason[]; uncertain: MatchReason[]; updatedAt: string;
}

const SELLABLE = new Set(["available"]);
const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();

export function parsePreferences(customFields: string | null | undefined): LeadPreferences {
  try { const p = JSON.parse(customFields || "{}")?.realEstate; return p && typeof p === "object" ? p : {}; } catch { return {}; }
}

/** Returns null when a hard constraint fails (unavailable, unpublished, currency/budget conflict). */
export function scoreMatch(lead: LeadPreferences, p: MatchableProperty): MatchResult | null {
  if (!SELLABLE.has(p.status) || p.lifecycle !== "published") return null;
  const reasons: MatchReason[] = [], mismatches: MatchReason[] = [], uncertain: MatchReason[] = [];
  let score = 0, weight = 0;
  const price = Number(p.price);

  if (lead.budgetMax !== undefined || lead.budgetMin !== undefined) {
    weight += 40;
    if (!lead.currency || lead.currency !== p.currency) uncertain.push({ code: "currency_mismatch", values: { wanted: lead.currency ?? "", currency: p.currency } });
    else if (!(price > 0)) uncertain.push({ code: "price_unknown" });
    else {
      if (lead.budgetMax !== undefined && price > lead.budgetMax * 1.1) return null; // hard: >10% over budget
      if (lead.budgetMax !== undefined && price > lead.budgetMax) { score += 20; mismatches.push({ code: "price_above_budget", values: { price, currency: p.currency, budgetMax: lead.budgetMax } }); }
      else if (lead.budgetMin !== undefined && price < lead.budgetMin * 0.7) { score += 15; mismatches.push({ code: "price_below_range", values: { price, currency: p.currency, budgetMin: lead.budgetMin! } }); }
      else { score += 40; reasons.push({ code: "price_within_budget", values: { price, currency: p.currency } }); }
    }
  }
  if (lead.city) {
    weight += 25;
    if (!p.city) uncertain.push({ code: "city_unknown" });
    else if (norm(p.city) === norm(lead.city)) { score += 25; reasons.push({ code: "city_match", values: { city: p.city } }); }
    else mismatches.push({ code: "city_mismatch", values: { city: p.city, wanted: lead.city } });
  }
  if (lead.propertyType) {
    weight += 20;
    if (norm(p.propertyType) === norm(lead.propertyType)) { score += 20; reasons.push({ code: "type_match", values: { type: p.propertyType } }); }
    else mismatches.push({ code: "type_mismatch", values: { type: p.propertyType, wanted: lead.propertyType } });
  }
  if (lead.bedrooms !== undefined) {
    weight += 15;
    if (p.bedrooms === null) uncertain.push({ code: "bedrooms_unknown" });
    else if (p.bedrooms === lead.bedrooms) { score += 15; reasons.push({ code: "bedrooms_match", values: { bedrooms: p.bedrooms } }); }
    else if (Math.abs(p.bedrooms - lead.bedrooms) === 1) { score += 7; mismatches.push({ code: "bedrooms_mismatch", values: { bedrooms: p.bedrooms, wanted: lead.bedrooms } }); }
    else mismatches.push({ code: "bedrooms_mismatch", values: { bedrooms: p.bedrooms, wanted: lead.bedrooms } });
  }
  if (weight === 0) return null; // no stated preferences → no claim of a match
  return { propertyId: p.id, score: Math.round((score / weight) * 100), reasons, mismatches, uncertain, updatedAt: p.updatedAt.toISOString() };
}

export function rankProperties(lead: LeadPreferences, props: MatchableProperty[], limit = 10): MatchResult[] {
  return props.map((p) => scoreMatch(lead, p)).filter((m): m is MatchResult => !!m && m.score > 0)
    .sort((a, b) => b.score - a.score || a.uncertain.length - b.uncertain.length).slice(0, limit);
}
