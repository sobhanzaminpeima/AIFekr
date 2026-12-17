import { describe, expect, it } from "vitest";
import { parsePreferences, rankProperties, scoreMatch, type MatchableProperty } from "./matching";

const base: MatchableProperty = { id: "p1", title: "Synthetic flat", city: "Kyrenia", propertyType: "apartment", listingType: "sell", price: 150000, currency: "EUR", bedrooms: 2, status: "available", lifecycle: "published", updatedAt: new Date("2026-12-01T00:00:00Z") };
const lead = { city: "kyrenia", propertyType: "apartment", budgetMax: 160000, currency: "EUR", bedrooms: 2 };

describe("scoreMatch", () => {
  it("perfect fit scores 100 with reasons", () => {
    const m = scoreMatch(lead, base)!;
    expect(m.score).toBe(100);
    expect(m.reasons.map((r) => r.code)).toEqual(["price_within_budget", "city_match", "type_match", "bedrooms_match"]);
    expect(m.reasons[0].values).toEqual({ price: 150000, currency: "EUR" });
  });
  it("explanations are structured codes with values, never prose", () => {
    const m = scoreMatch(lead, { ...base, city: "Nicosia", propertyType: "villa", bedrooms: 4 })!;
    expect(m.mismatches).toEqual([
      { code: "city_mismatch", values: { city: "Nicosia", wanted: "kyrenia" } },
      { code: "type_mismatch", values: { type: "villa", wanted: "apartment" } },
      { code: "bedrooms_mismatch", values: { bedrooms: 4, wanted: 2 } },
    ]);
    const below = scoreMatch({ budgetMin: 300000, currency: "EUR" }, base)!;
    expect(below.mismatches).toEqual([{ code: "price_below_range", values: { price: 150000, currency: "EUR", budgetMin: 300000 } }]);
    expect(scoreMatch({ city: "Kyrenia" }, { ...base, city: null })!.uncertain).toEqual([{ code: "city_unknown" }]);
    expect(scoreMatch({ budgetMax: 1, currency: "EUR" }, { ...base, price: 0 })!.uncertain).toEqual([{ code: "price_unknown" }]);
    const all = [...m.reasons, ...m.mismatches, ...m.uncertain];
    for (const r of all) expect(r.code).toMatch(/^[a-z_]+$/);
  });
  it("never recommends sold, reserved or draft listings", () => {
    expect(scoreMatch(lead, { ...base, status: "sold" })).toBeNull();
    expect(scoreMatch(lead, { ...base, status: "pending" })).toBeNull();
    expect(scoreMatch(lead, { ...base, lifecycle: "draft" })).toBeNull();
  });
  it("excludes far over budget, flags slightly over", () => {
    expect(scoreMatch(lead, { ...base, price: 200000 })).toBeNull();
    expect(scoreMatch(lead, { ...base, price: 170000 })!.mismatches[0]).toEqual({ code: "price_above_budget", values: { price: 170000, currency: "EUR", budgetMax: 160000 } });
  });
  it("currency mismatch is uncertain, not converted", () => {
    const m = scoreMatch(lead, { ...base, currency: "TRY", price: 5000000 })!;
    expect(m.uncertain[0]).toEqual({ code: "currency_mismatch", values: { wanted: "EUR", currency: "TRY" } });
  });
  it("no preferences means no claimed match", () => expect(scoreMatch({}, base)).toBeNull());
  it("unknown bedrooms is uncertain, not zero", () => expect(scoreMatch(lead, { ...base, bedrooms: null })!.uncertain).toContainEqual({ code: "bedrooms_unknown" }));
});

it("ranks by score", () => {
  const r = rankProperties(lead, [{ ...base, id: "a", city: "Nicosia" }, { ...base, id: "b" }]);
  expect(r.map((x) => x.propertyId)).toEqual(["b", "a"]);
});

it("parses preferences safely", () => {
  expect(parsePreferences('{"realEstate":{"city":"X"}}')).toEqual({ city: "X" });
  expect(parsePreferences("not json")).toEqual({});
});
