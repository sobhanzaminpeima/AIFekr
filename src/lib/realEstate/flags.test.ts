import { describe, expect, it } from "vitest";
import { isRealEstateType, resolveRealEstateFlag } from "./flags";

const m = (o: Record<string, boolean>) => new Map(Object.entries(o));

describe("resolveRealEstateFlag", () => {
  it("defaults off when no row exists", () => {
    expect(resolveRealEstateFlag("realestate.portal", m({}), false)).toBe(false);
  });
  it("enables the portal when its row is on", () => {
    expect(resolveRealEstateFlag("realestate.portal", m({ "realestate.portal": true }), false)).toBe(true);
  });
  it("dependent flags need the portal", () => {
    expect(resolveRealEstateFlag("realestate.catalog", m({ "realestate.catalog": true }), false)).toBe(false);
    expect(resolveRealEstateFlag("realestate.catalog", m({ "realestate.catalog": true, "realestate.portal": true }), false)).toBe(true);
  });
  it("rejects unknown keys", () => {
    expect(resolveRealEstateFlag("realestate.everything", m({ "realestate.everything": true, "realestate.portal": true }), false)).toBe(false);
  });
  it("global kill switch overrides everything", () => {
    expect(resolveRealEstateFlag("realestate.portal", m({ "realestate.portal": true }), true)).toBe(false);
  });
});

describe("isRealEstateType", () => {
  it("accepts only known workspace types", () => {
    expect(isRealEstateType("AGENCY")).toBe(true);
    expect(isRealEstateType("agency")).toBe(false);
    expect(isRealEstateType(undefined)).toBe(false);
  });
});
