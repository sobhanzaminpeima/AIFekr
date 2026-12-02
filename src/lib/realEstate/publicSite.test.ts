import { describe, expect, it } from "vitest";
import { hashToken, isPublicListing, isTokenShape, newShareToken, projectPublicProperty, shareLinkState, validateLeadForm, validateSlug } from "./publicSite";

const prop = { id: "p1", title: "Synthetic flat", listingType: "sell", propertyType: "apartment", price: 150000n, currency: "EUR", city: "Kyrenia", bedrooms: 2, bathrooms: 1, areaSqm: 90, description: "Nice", images: '["https://cdn.test/a.jpg","javascript:alert(1)","http://insecure/x.jpg"]', status: "available", lifecycle: "published", updatedAt: new Date("2026-12-01T00:00:00Z") };

describe("share tokens", () => {
  it("are opaque, url-safe and only the hash is derived", () => {
    const { token, tokenHash } = newShareToken();
    expect(isTokenShape(token)).toBe(true);
    expect(tokenHash).toBe(hashToken(token));
    expect(tokenHash).not.toContain(token);
    expect(newShareToken().token).not.toBe(token);
    expect(isTokenShape("short")).toBe(false);
  });
  it("state honours revoke and expiry", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    expect(shareLinkState({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(shareLinkState({ revokedAt: null, expiresAt: new Date("2026-12-01T00:00:00Z") }, now)).toBe("expired");
    expect(shareLinkState({ revokedAt: now, expiresAt: null }, now)).toBe("revoked");
  });
});

it("validates slugs", () => {
  expect(validateSlug("Sara-Homes")).toEqual({ ok: true, slug: "sara-homes" });
  expect(validateSlug("admin")).toEqual({ ok: false, code: "reserved_slug" });
  for (const bad of ["ab", "-x-y", "a--b", "سارا", "a b c", "x".repeat(41)]) expect(validateSlug(bad).ok).toBe(false);
});

describe("public projection", () => {
  it("is an explicit allowlist with safe images", () => {
    const out = projectPublicProperty({ ...prop, address: "Secret street 5", userId: "u", ownerContactId: "o", crmContactId: "c" } as typeof prop);
    expect(Object.keys(out).sort()).toEqual(["areaSqm", "bathrooms", "bedrooms", "city", "currency", "description", "id", "images", "listingType", "price", "propertyType", "title", "updatedAt"]);
    expect(JSON.stringify(out)).not.toContain("Secret");
    expect(out.images).toEqual(["https://cdn.test/a.jpg"]);
    expect(out.price).toBe("150000");
  });
  it("zero price is on request, not 0", () => expect(projectPublicProperty({ ...prop, price: 0n }).price).toBeNull());
  it("only published + available listings are public", () => {
    expect(isPublicListing(prop)).toBe(true);
    expect(isPublicListing({ ...prop, status: "sold" })).toBe(false);
    expect(isPublicListing({ ...prop, lifecycle: "draft" })).toBe(false);
  });
});

describe("lead form", () => {
  const ok = { name: "Synthetic Buyer", phone: "05330000000", country: "TR", consentInquiry: true, policyVersion: "v1" };
  it("accepts a valid enquiry; marketing consent is off unless explicitly true", () => {
    const r = validateLeadForm(ok, "v1");
    expect(r).toEqual({ ok: true, form: { name: "Synthetic Buyer", phone: "+905330000000", email: null, message: null, consentMarketing: false, policyVersion: "v1" } });
    expect(validateLeadForm({ ...ok, consentMarketing: "true" }, "v1")).toMatchObject({ form: { consentMarketing: false } });
  });
  it("rejects without explicit consent, outdated policy, spam, or no contact", () => {
    expect(validateLeadForm({ ...ok, consentInquiry: "on" }, "v1")).toEqual({ ok: false, code: "consent_required" });
    expect(validateLeadForm({ ...ok, policyVersion: "v0" }, "v1")).toEqual({ ok: false, code: "policy_outdated" });
    expect(validateLeadForm({ ...ok, website: "http://spam" }, "v1")).toEqual({ ok: false, code: "spam" });
    expect(validateLeadForm({ ...ok, phone: "" }, "v1")).toEqual({ ok: false, code: "contact_required" });
    expect(validateLeadForm({ ...ok, phone: "abc" }, "v1")).toEqual({ ok: false, code: "invalid_phone" });
    expect(validateLeadForm({ ...ok, name: "x" }, "v1")).toEqual({ ok: false, code: "name_required" });
  });
});
