import { describe, expect, it } from "vitest";
import { parsePreferences, rankProperties, scoreMatch, type MatchableProperty } from "./matching";

const base: MatchableProperty = { id: "p1", title: "Synthetic flat", city: "Kyrenia", propertyType: "apartment", listingType: "sell", price: 150000, currency: "EUR", bedrooms: 2, status: "available", lifecycle: "published", updatedAt: new Date("2026-12-01T00:00:00Z") };
const lead = { city: "kyrenia", propertyType: "apartment", budgetMax: 160000, currency: "EUR", bedrooms: 2 };

describe("scoreMatch", () => {
  it("perfect fit scores 100 with reasons", () => {
    const m = scoreMatch(lead, base)!;
    expect(m.score).toBe(100);
    expect(m.reasons.length).toBe(4);
  });
  it("never recommends sold, reserved or draft listings", () => {
    expect(scoreMatch(lead, { ...base, status: "sold" })).toBeNull();
    expect(scoreMatch(lead, { ...base, status: "pending" })).toBeNull();
    expect(scoreMatch(lead, { ...base, lifecycle: "draft" })).toBeNull();
  });
  it("excludes far over budget, flags slightly over", () => {
    expect(scoreMatch(lead, { ...base, price: 200000 })).toBeNull();
    expect(scoreMatch(lead, { ...base, price: 170000 })!.mismatches[0]).toMatch(/above budget/);
  });
  it("currency mismatch is uncertain, not converted", () => {
    const m = scoreMatch(lead, { ...base, currency: "TRY", price: 5000000 })!;
    expect(m.uncertain[0]).toMatch(/currency/);
  });
  it("no preferences means no claimed match", () => expect(scoreMatch({}, base)).toBeNull());
  it("unknown bedrooms is uncertain, not zero", () => expect(scoreMatch(lead, { ...base, bedrooms: null })!.uncertain).toContain("bedrooms_unknown"));
});

it("ranks by score", () => {
  const r = rankProperties(lead, [{ ...base, id: "a", city: "Nicosia" }, { ...base, id: "b" }]);
  expect(r.map((x) => x.propertyId)).toEqual(["b", "a"]);
});

it("parses preferences safely", () => {
  expect(parsePreferences('{"realEstate":{"city":"X"}}')).toEqual({ city: "X" });
  expect(parsePreferences("not json")).toEqual({});
});
