import { describe, expect, it } from "vitest";
import { latestPriceChanges, type RevisionRow } from "./priceHistory";
import { RE_TEMPLATES, isReTemplate, normaliseDelay } from "./automation";

const H = 3_600_000;
const T0 = new Date("2026-11-20T10:00:00Z").getTime();
let n = 0;
const rev = (propertyId: string, hoursFromT0: number, price: bigint | null, currency: string | null = "EUR", sourceRef: string | null = null): RevisionRow =>
  ({ id: `r${++n}`, propertyId, price, currency, sourceRef, observedAt: new Date(T0 + hoursFromT0 * H), createdAt: new Date(T0 + hoursFromT0 * H) });
const from = new Date(T0), to = new Date(T0 + 48 * H);

describe("price-change alert detection (synthetic revisions)", () => {
  it("reports the latest price change in the window against the revision before it", () => {
    const rows = [rev("p1", -100, 100000n, "EUR", "baseline"), rev("p1", 5, 95000n), rev("p1", 20, 90000n)];
    const ev = latestPriceChanges(rows.reverse(), from, to);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ propertyId: "p1", revisionId: rows[0].id, from: { price: 95000n, currency: "EUR" }, to: { price: 90000n, currency: "EUR" } });
  });
  it("ignores availability-only edits, baselines, first revisions and unknown prices", () => {
    const rows = [
      rev("a", -10, 1000n), rev("a", 3, 1000n), // same price → availability-only edit
      rev("b", 3, 5000n, "USD", null), // first revision (e.g. import) has nothing to compare against
      rev("c", -10, null), rev("c", 3, 7000n), // unknown → known is not a "change"
      rev("d", 3, 2000n, "GBP", "baseline"),
    ];
    expect(latestPriceChanges(rows, from, to)).toEqual([]);
  });
  it("a currency change counts; changes outside the window do not", () => {
    const rows = [rev("e", -10, 1000n, "EUR"), rev("e", 2, 1000n, "GBP"), rev("f", -20, 1000n), rev("f", -10, 900n)];
    const ev = latestPriceChanges(rows, from, to);
    expect(ev.map((e) => e.propertyId)).toEqual(["e"]);
    expect(ev[0].to.currency).toBe("GBP");
  });
  it("waits while a newer price change is still inside the settle delay", () => {
    const rows = [rev("g", -10, 1000n), rev("g", 5, 900n), rev("g", 49, 850n)];
    expect(latestPriceChanges(rows, from, to)).toEqual([]);
    // A later availability-only edit does not hold the alert back.
    const rows2 = [rev("h", -10, 1000n), rev("h", 5, 900n), rev("h", 49, 900n)];
    expect(latestPriceChanges(rows2, from, to).map((e) => e.propertyId)).toEqual(["h"]);
  });
  it("is a registered template with an hours delay clamped to 1..72", () => {
    expect(isReTemplate("re.price_changed")).toBe(true);
    expect(RE_TEMPLATES["re.price_changed"].unit).toBe("hours");
    expect(normaliseDelay("re.price_changed", 0)).toBe(1);
    expect(normaliseDelay("re.price_changed", 500)).toBe(72);
  });
});
