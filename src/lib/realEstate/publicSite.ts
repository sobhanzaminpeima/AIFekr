/**
 * Real Estate OS P2 — public agent site, share links and the consent-aware lead form (spec §8).
 * Pure helpers: allowlisted public projection, opaque tokens, slug and form validation.
 */
import { createHash, randomBytes } from "node:crypto";
import { normalizeEmail, normalizePhone } from "./leadImport";

// ── Opaque share tokens ─────────────────────────────────────────────────────
/** 32 random bytes, base64url. Only the SHA-256 is stored; the raw token is shown once. */
export function newShareToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const isTokenShape = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);

export function shareLinkState(l: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()): "active" | "revoked" | "expired" {
  if (l.revokedAt) return "revoked";
  if (l.expiresAt && l.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

// ── Slugs ───────────────────────────────────────────────────────────────────
const RESERVED = new Set(["admin", "api", "login", "register", "new", "settings", "www", "aifekr", "support", "help"]);
/** Lowercase latin slug, 3–40 chars, no leading/trailing dash, not reserved. */
export function validateSlug(raw: unknown): { ok: true; slug: string } | { ok: false; code: string } {
  const slug = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(slug) || slug.includes("--")) return { ok: false, code: "invalid_slug" };
  if (RESERVED.has(slug)) return { ok: false, code: "reserved_slug" };
  return { ok: true, slug };
}

// ── Public projection ───────────────────────────────────────────────────────
export interface PublicPropertySource {
  id: string; title: string; listingType: string; propertyType: string; price: bigint | number; currency: string;
  city: string | null; bedrooms: number | null; bathrooms: number | null; areaSqm: number | null; description: string | null;
  images: string | null; status: string; lifecycle: string; updatedAt: Date;
}
export interface PublicProperty {
  id: string; title: string; listingType: string; propertyType: string; price: string | null; currency: string;
  city: string | null; bedrooms: number | null; bathrooms: number | null; areaSqm: number | null; description: string | null;
  images: string[]; updatedAt: string; marketCategory?: string | null; catalog?: PublicCatalogExtras | null;
}
/** Only published, available listings are public. */
export const isPublicListing = (p: Pick<PublicPropertySource, "status" | "lifecycle">) => p.lifecycle === "published" && p.status === "available";

function safeImages(raw: string | null): string[] {
  try {
    const arr = JSON.parse(raw || "[]");
    return Array.isArray(arr) ? arr.filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u)).slice(0, 20) : [];
  } catch { return []; }
}
/**
 * Explicit allowlist. Street address, owner, commission, CRM links, agent notes and internal ids of other
 * records are never serialized. A zero/negative price is shown as "on request" (null), never as 0.
 */
export function projectPublicProperty(p: PublicPropertySource): PublicProperty {
  const price = Number(p.price);
  return {
    id: p.id, title: p.title, listingType: p.listingType, propertyType: p.propertyType,
    price: price > 0 ? String(p.price) : null, currency: p.currency, city: p.city, bedrooms: p.bedrooms, bathrooms: p.bathrooms,
    areaSqm: p.areaSqm, description: p.description ? p.description.slice(0, 4000) : null, images: safeImages(p.images), updatedAt: p.updatedAt.toISOString(),
  };
}

// ── Catalog extras (price list, files) for listings copied from the developer catalog ──
export interface PublicCatalogUnit { key: string; category: string | null; floor: number | null; bedrooms: number | null; area: number | null; price: string | null; currency: string | null; status: string }
export interface PublicCatalogExtras {
  developer: string; marketCategory: string | null; constructionStatus: string | null; deliveryDate: string | null;
  listedAt: string | null; documents: { name: string; url: string }[]; units: PublicCatalogUnit[];
}
type TenantProject = {
  developer: string; marketCategory: string | null; constructionStatus: string | null; deliveryDate: string | null; documents: { name: string; url: string }[];
  units: { sourceUnitKey: string; category: string | null; floor: number | null; bedrooms: number | null; area: number | null; priceAmount: string | null; currency: string | null; status: string; listedStatus: string; confirmedAt: string | null }[];
};
/**
 * Public view of a catalog project's price list: availability as stated in the developer's list (with its date),
 * prices hidden for sold units. Built from the tenant projection, so internal unit fields never reach it.
 */
export function publicCatalogExtras(p: TenantProject): PublicCatalogExtras {
  const listedAt = p.units.map((u) => u.confirmedAt).filter((d): d is string => !!d).sort().pop() ?? null;
  return {
    developer: p.developer, marketCategory: p.marketCategory, constructionStatus: p.constructionStatus, deliveryDate: p.deliveryDate,
    listedAt, documents: p.documents.slice(0, 20),
    units: p.units.slice(0, 400).map((u) => {
      const status = u.status !== "unknown" ? u.status : u.listedStatus;
      return { key: u.sourceUnitKey, category: u.category, floor: u.floor, bedrooms: u.bedrooms, area: u.area,
        price: status === "sold" ? null : u.priceAmount, currency: u.currency, status };
    }),
  };
}

// ── Lead form ───────────────────────────────────────────────────────────────
export interface LeadFormInput {
  name?: unknown; phone?: unknown; email?: unknown; message?: unknown; country?: unknown;
  consentInquiry?: unknown; consentMarketing?: unknown; policyVersion?: unknown; website?: unknown; // `website` = honeypot
}
export interface LeadForm { name: string; phone: string | null; email: string | null; message: string | null; consentMarketing: boolean; policyVersion: string }

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/**
 * Validates a public enquiry. Contact consent for the enquiry itself must be explicit (true), marketing is a
 * separate unticked-by-default choice, and the policy version shown must match the current one.
 */
export function validateLeadForm(input: LeadFormInput, currentPolicy: string): { ok: true; form: LeadForm } | { ok: false; code: string } {
  if (str(input.website, 200)) return { ok: false, code: "spam" };
  const name = str(input.name, 120);
  if (name.length < 2) return { ok: false, code: "name_required" };
  const country = str(input.country, 2).toUpperCase();
  const phoneRaw = str(input.phone, 40), emailRaw = str(input.email, 200);
  const phone = phoneRaw ? normalizePhone(phoneRaw, country) : null;
  const email = emailRaw ? normalizeEmail(emailRaw) : null;
  if (phoneRaw && !phone) return { ok: false, code: "invalid_phone" };
  if (emailRaw && !email) return { ok: false, code: "invalid_email" };
  if (!phone && !email) return { ok: false, code: "contact_required" };
  if (input.consentInquiry !== true) return { ok: false, code: "consent_required" };
  if (str(input.policyVersion, 20) !== currentPolicy) return { ok: false, code: "policy_outdated" };
  return { ok: true, form: { name, phone, email, message: str(input.message, 2000) || null, consentMarketing: input.consentMarketing === true, policyVersion: currentPolicy } };
}
