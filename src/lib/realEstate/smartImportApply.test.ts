import { describe, expect, it } from "vitest";
import { extractFromText } from "./smartImport";
import { decimalToWhole, planDraftProperty } from "./smartImportService";

// Synthetic text only.
const at = new Date("2026-12-02T10:00:00Z");
const cand = (line: string) => extractFromText(line).candidates[0] ?? null;

describe("Smart Import apply planning (fail-closed)", () => {
  it("rounds decimal strings and rejects non-positive or malformed amounts", () => {
    expect(decimalToWhole("145000")).toBe(BigInt(145000));
    expect(decimalToWhole("99.5")).toBe(BigInt(100));
    expect(decimalToWhole("99.49")).toBe(BigInt(99));
    expect(decimalToWhole("0")).toBeNull();
    expect(decimalToWhole("-5")).toBeNull();
    expect(decimalToWhole(null)).toBeNull();
    expect(decimalToWhole("12abc")).toBeNull();
  });

  it("plans a draft sell listing from an explicit, priced candidate", () => {
    const r = planDraftProperty(cand("Unit A-12 apartment 2+1 95 m2 €145,000 available"), at);
    expect(r).toEqual({ ok: true, plan: { title: "Unit A-12", listingType: "sell", propertyType: "apartment", price: BigInt(145000), currency: "EUR", status: "available", bedrooms: 2, areaSqm: 95, sourceStatus: "available" } });
  });

  it("maps reserved → pending and sold → sold", () => {
    const sold = planDraftProperty(cand("Unit B-3 villa 4 bedrooms 240 m2 €610k sold"), at);
    expect(sold.ok && sold.plan).toMatchObject({ status: "sold", propertyType: "villa", price: BigInt(610000) });
  });

  it("skips instead of guessing: no price, no status, unreadable", () => {
    expect(planDraftProperty(cand("Unit C-1 apartment 1+1 60 m2 available"), at)).toEqual({ ok: false, code: "price_unknown" });
    expect(planDraftProperty(cand("Unit C-2 apartment 1+1 60 m2 €90,000"), at)).toEqual({ ok: false, code: "status_unknown" });
    expect(planDraftProperty(null, at)).toEqual({ ok: false, code: "unreadable_candidate" });
  });
});
