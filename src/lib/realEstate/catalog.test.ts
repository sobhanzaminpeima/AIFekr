import { describe, expect, it } from "vitest";
import {
  diffUnit, findDuplicateKeys, freshnessOf, missingUnitKeys, normalizeUnit, parseCurrency, parseDecimal,
  projectUnitForTenant, reviewTransition, type CatalogUnit,
} from "./catalog";

const T0 = new Date("2026-12-01T10:00:00Z");

describe("normalizeUnit (synthetic source rows)", () => {
  it("normalizes Persian digits, aliases and decimal price", () => {
    const { unit, issues } = normalizeUnit(
      { unitKey: "SYN-A-۱۲", type: "آپارتمان", floor: "۳", bedrooms: "۲", bathrooms: "1", area: "۸۵", areaUnit: "m²", price: "۱۲۵,۰۰۰", currency: "€", status: "موجود", confirmedAt: "2026-11-30T09:00:00Z" },
      T0,
    );
    expect(issues).toEqual([]);
    expect(unit).toEqual({
      sourceUnitKey: "SYN-A-12", category: "apartment", floor: 3, bedrooms: 2, bathrooms: 1, area: 85, areaUnit: "sqm",
      priceAmount: "125000", currency: "EUR", status: "available", observedAt: T0.toISOString(), confirmedAt: "2026-11-30T09:00:00.000Z",
    });
  });
  it("unknown is null, never 0; unrecognized status is unknown, never available", () => {
    const { unit, issues } = normalizeUnit({ unitKey: "SYN-B-1", status: "maybe", price: "" }, T0);
    expect(unit!.priceAmount).toBeNull();
    expect(unit!.currency).toBeNull();
    expect(unit!.bedrooms).toBeNull();
    expect(unit!.area).toBeNull();
    expect(unit!.status).toBe("unknown");
    expect(issues).toContainEqual({ field: "status", code: "unrecognized" });
  });
  it("never fabricates a unit key", () => {
    const r = normalizeUnit({ price: "100000", currency: "EUR" }, T0);
    expect(r.unit).toBeNull();
    expect(r.issues).toContainEqual({ field: "unitKey", code: "missing" });
  });
  it("flags price without currency and does not invent one", () => {
    const { unit, issues } = normalizeUnit({ unitKey: "SYN-C-1", price: "90000" }, T0);
    expect(unit!.priceAmount).toBe("90000");
    expect(unit!.currency).toBeNull();
    expect(issues).toContainEqual({ field: "currency", code: "missing_for_price" });
  });
  it("Turkish sold status and lira alias", () => {
    const { unit } = normalizeUnit({ unitKey: "SYN-D-1", status: "Satıldı", price: "3.500.000", currency: "TL" }, T0);
    expect(unit!.status).toBe("sold");
    expect(unit!.priceAmount).toBe("3500000");
    expect(unit!.currency).toBe("TRY");
  });
  it("helpers reject zero/negative prices and bad currencies", () => {
    expect(parseDecimal("0")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
    expect(parseCurrency("euro")).toBe("EUR");
    expect(parseCurrency("dollars!")).toBeNull();
  });
});

const pub: CatalogUnit = {
  sourceUnitKey: "SYN-A-12", category: "apartment", floor: 3, bedrooms: 2, bathrooms: 1, area: 85, areaUnit: "sqm",
  priceAmount: "125000", currency: "EUR", status: "available", observedAt: T0.toISOString(), confirmedAt: T0.toISOString(),
};

describe("diffs for admin review", () => {
  it("reports only changed fields", () => {
    expect(diffUnit(pub, { ...pub, priceAmount: "130000", status: "reserved", observedAt: "2026-12-02T00:00:00Z" })).toEqual([
      { field: "priceAmount", from: "125000", to: "130000" },
      { field: "status", from: "available", to: "reserved" },
    ]);
    expect(diffUnit(pub, { ...pub })).toEqual([]);
  });
  it("a missing row is reported as missing, not sold", () => {
    expect(missingUnitKeys([pub, { ...pub, sourceUnitKey: "SYN-A-13" }], [pub])).toEqual(["SYN-A-13"]);
  });
  it("detects duplicate unit keys in a batch", () => {
    expect(findDuplicateKeys([pub, { ...pub }, { ...pub, sourceUnitKey: "X" }])).toEqual(["SYN-A-12"]);
  });
});

describe("review state machine", () => {
  it("allows the normal path and blocks skipping review", () => {
    expect(reviewTransition("draft", "pending_review", { actorId: "u1" })).toEqual({ ok: true });
    expect(reviewTransition("draft", "approved", { actorId: "u1" })).toEqual({ ok: false, code: "invalid_transition" });
    expect(reviewTransition("archived", "draft", { actorId: "u1" })).toEqual({ ok: false, code: "invalid_transition" });
  });
  it("requires a rejection reason and forbids self-approval", () => {
    expect(reviewTransition("pending_review", "rejected", { actorId: "admin", reason: " " })).toEqual({ ok: false, code: "reason_required" });
    expect(reviewTransition("pending_review", "approved", { actorId: "dev1", submittedBy: "dev1" })).toEqual({ ok: false, code: "self_approval" });
    expect(reviewTransition("pending_review", "approved", { actorId: "admin", submittedBy: "dev1" })).toEqual({ ok: true });
  });
});

describe("tenant projection", () => {
  const now = new Date("2026-12-02T10:00:00Z");
  it("serializes only allowlisted fields", () => {
    const stored = { ...pub, commissionPct: 3, confidentialDiscount: "10%", developerPhone: "+900000000000", sourcePath: "/drive/x" };
    const view = projectUnitForTenant(stored, now);
    const json = JSON.stringify(view);
    for (const leak of ["commission", "confidential", "developerPhone", "sourcePath", "+900000000000"]) expect(json).not.toContain(leak);
    expect(view.freshness).toBe("fresh");
    expect(view.status).toBe("available");
  });
  it("stale or unconfirmed availability is shown as unknown, sold stays sold", () => {
    const old = { ...pub, confirmedAt: "2026-11-20T00:00:00Z" };
    expect(freshnessOf(old, now)).toBe("stale");
    expect(projectUnitForTenant(old, now).status).toBe("unknown");
    expect(projectUnitForTenant({ ...pub, confirmedAt: null }, now)).toMatchObject({ status: "unknown", freshness: "unconfirmed" });
    expect(projectUnitForTenant({ ...old, status: "sold" }, now).status).toBe("sold");
  });
});
