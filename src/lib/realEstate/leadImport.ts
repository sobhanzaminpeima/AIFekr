/**
 * Real Estate OS — lead spreadsheet import (pure logic, no DB).
 * Rules (spec §4): preserve the original phone, invalid values go to review, duplicates are detected
 * by exact normalized identity inside one tenant only, and importing never implies marketing consent.
 */

export const LEAD_FIELDS = ["name", "phone", "email", "city", "propertyType", "budgetMin", "budgetMax", "currency", "bedrooms", "purpose", "notes"] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];

const ALIASES: Record<LeadField, string[]> = {
  name: ["name", "full name", "fullname", "customer", "نام", "نام و نام خانوادگی", "مشتری", "ad soyad", "isim"],
  phone: ["phone", "mobile", "tel", "telephone", "whatsapp", "تلفن", "موبایل", "شماره", "شماره تماس", "telefon"],
  email: ["email", "e-mail", "mail", "ایمیل", "e-posta"],
  city: ["city", "location", "area", "شهر", "منطقه", "şehir"],
  propertyType: ["property type", "type", "propertytype", "نوع ملک", "نوع"],
  budgetMin: ["budget min", "min budget", "budgetmin", "حداقل بودجه"],
  budgetMax: ["budget", "budget max", "max budget", "budgetmax", "بودجه", "حداکثر بودجه", "bütçe"],
  currency: ["currency", "ارز", "واحد پول", "para birimi"],
  bedrooms: ["bedrooms", "beds", "rooms", "خواب", "تعداد خواب", "oda"],
  purpose: ["purpose", "goal", "هدف", "کاربری"],
  notes: ["notes", "note", "comment", "توضیحات", "یادداشت", "not"],
};

const CURRENCIES = new Set(["IRT", "IRR", "USD", "EUR", "GBP", "TRY", "AED"]);

/** Country calling codes the user can pick as default context for local numbers. */
export const COUNTRY_CODES: Record<string, string> = { IR: "98", TR: "90", AE: "971", CY: "357", DE: "49", GB: "44", US: "1" };

const norm = (s: string) => s.trim().toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ");

/** Maps spreadsheet headers to lead fields. Unknown headers are reported, never guessed. */
export function mapHeaders(headers: string[]): { mapping: Record<string, LeadField>; unmapped: string[] } {
  const mapping: Record<string, LeadField> = {};
  const unmapped: string[] = [];
  const used = new Set<LeadField>();
  for (const h of headers) {
    const field = LEAD_FIELDS.find((f) => !used.has(f) && ALIASES[f].includes(norm(h)));
    if (field) { mapping[h] = field; used.add(field); } else unmapped.push(h);
  }
  return { mapping, unmapped };
}

/** Converts Persian/Arabic-Indic digits to ASCII. */
export function toAsciiDigits(s: string): string {
  return s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** Normalizes to E.164-style "+<digits>" using the chosen country for local numbers; null if not plausible. */
export function normalizePhone(raw: string | undefined, country: string): string | null {
  if (!raw) return null;
  let s = toAsciiDigits(raw).trim();
  const plus = s.startsWith("+") || s.startsWith("00");
  s = s.replace(/\D/g, "");
  if (!s) return null;
  if (plus) s = s.replace(/^00/, "");
  else {
    const cc = COUNTRY_CODES[country];
    if (!cc) return null;
    if (s.startsWith("0")) s = cc + s.replace(/^0+/, "");
    else if (!s.startsWith(cc)) s = cc + s;
  }
  return s.length >= 8 && s.length <= 15 ? `+${s}` : null;
}

export function normalizeEmail(raw: string | undefined): string | null {
  const e = raw?.trim().toLowerCase();
  return e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** Locale-tolerant number parser: "1,250,000", "۱۲۵۰۰۰۰", "1.250.000" (grouping), "2.5" (decimal). Unknown ⇒ null, never 0. */
export function parseAmount(raw: string | undefined): number | null {
  if (!raw) return null;
  let s = toAsciiDigits(raw).replace(/[٬،\s]/g, "").replace(/[^\d.,]/g, "");
  if (!s) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export type LeadRowAction = "create" | "update" | "skip" | "error";
export interface LeadPreviewRow {
  rowNumber: number;
  action: LeadRowAction;
  reason?: string;
  duplicateOf?: string;
  lead?: {
    name: string; phone: string | null; phoneOriginal: string | null; email: string | null;
    preferences: { city?: string; propertyType?: string; budgetMin?: number; budgetMax?: number; currency?: string; bedrooms?: number; purpose?: string };
    notes?: string;
  };
}

export interface ExistingIdentity { id: string; phone: string | null; email: string | null }

export function identityKeys(phone: string | null, email: string | null): string[] {
  return [phone && `p:${phone}`, email && `e:${email}`].filter(Boolean) as string[];
}

/** Builds the reviewable preview. Nothing is written; consent is never inferred. */
export function buildLeadPreview(
  rows: Record<string, string>[],
  mapping: Record<string, LeadField>,
  opts: { country: string; onDuplicate: "skip" | "update"; existing: ExistingIdentity[] },
): { rows: LeadPreviewRow[]; counts: Record<LeadRowAction, number> } {
  const known = new Map<string, string>();
  for (const c of opts.existing) for (const k of identityKeys(normalizePhone(c.phone ?? undefined, opts.country), normalizeEmail(c.email ?? undefined))) known.set(k, c.id);
  const seenInFile = new Map<string, number>();
  const out: LeadPreviewRow[] = [];

  rows.forEach((r, i) => {
    const rowNumber = i + 2;
    const v: Partial<Record<LeadField, string>> = {};
    for (const [h, f] of Object.entries(mapping)) if (r[h]?.trim()) v[f] = r[h].trim();
    const name = v.name?.slice(0, 200);
    const phone = normalizePhone(v.phone, opts.country);
    const email = normalizeEmail(v.email);
    if (!name) return out.push({ rowNumber, action: "error", reason: "missing_name" });
    if (!phone && !email) return out.push({ rowNumber, action: "error", reason: v.phone || v.email ? "invalid_contact" : "missing_contact" });
    const currency = v.currency?.toUpperCase();
    if (currency && !CURRENCIES.has(currency)) return out.push({ rowNumber, action: "error", reason: "unknown_currency" });
    const budgetMin = parseAmount(v.budgetMin) ?? undefined;
    const budgetMax = parseAmount(v.budgetMax) ?? undefined;
    if ((budgetMin !== undefined || budgetMax !== undefined) && !currency) return out.push({ rowNumber, action: "error", reason: "budget_without_currency" });
    const bedrooms = parseAmount(v.bedrooms);
    const lead: LeadPreviewRow["lead"] = {
      name, phone, phoneOriginal: v.phone ?? null, email,
      preferences: { city: v.city, propertyType: v.propertyType, budgetMin, budgetMax, currency, bedrooms: bedrooms !== null && Number.isInteger(bedrooms) ? bedrooms : undefined, purpose: v.purpose },
      notes: v.notes?.slice(0, 2000),
    };
    const keys = identityKeys(phone, email);
    const dupRow = keys.map((k) => seenInFile.get(k)).find((n) => n !== undefined);
    if (dupRow !== undefined) return out.push({ rowNumber, action: "skip", reason: `duplicate_in_file:${dupRow}`, lead });
    keys.forEach((k) => seenInFile.set(k, rowNumber));
    const dupId = keys.map((k) => known.get(k)).find(Boolean);
    if (dupId) return out.push({ rowNumber, action: opts.onDuplicate === "update" ? "update" : "skip", reason: "existing_contact", duplicateOf: dupId, lead });
    out.push({ rowNumber, action: "create", lead });
  });

  const counts = { create: 0, update: 0, skip: 0, error: 0 } as Record<LeadRowAction, number>;
  for (const r of out) counts[r.action]++;
  return { rows: out, counts };
}

/** Neutralizes spreadsheet formula injection when exporting cell values. */
export function safeCsvCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
