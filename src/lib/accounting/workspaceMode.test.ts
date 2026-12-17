import { describe, it, expect } from "vitest";
import { isAccountingMode, scopeKeyOf, suggestMode, suggestCurrency } from "./workspaceMode";

describe("workspaceMode", () => {
  it("validates modes", () => {
    expect(isAccountingMode("str_host")).toBe(true);
    expect(isAccountingMode("hacker")).toBe(false);
    expect(isAccountingMode(undefined)).toBe(false);
  });
  it("builds scope keys", () => {
    expect(scopeKeyOf("u1", null)).toBe("u1:");
    expect(scopeKeyOf("u1", "b1")).toBe("u1:b1");
  });
  it("suggests a mode from data", () => {
    expect(suggestMode({ shortTermUnits: 20, otherProperties: 1, invoices: 0 })).toBe("str_host");
    expect(suggestMode({ shortTermUnits: 1, otherProperties: 5, invoices: 0 })).toBe("real_estate");
    expect(suggestMode({ shortTermUnits: 0, otherProperties: 0, invoices: 3 })).toBe("service");
    expect(suggestMode({ shortTermUnits: 0, otherProperties: 0, invoices: 0 })).toBe("freelancer");
  });
  it("suggests currency", () => {
    expect(suggestCurrency(["GBP", "GBP", "EUR", null], "fa")).toBe("GBP");
    expect(suggestCurrency([], "fa")).toBe("IRT");
    expect(suggestCurrency(["XXX"], "en")).toBe("USD");
  });
});
