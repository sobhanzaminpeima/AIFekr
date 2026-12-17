import { describe, expect, it } from "vitest";
import { availabilityFromStatus, diffPriceState, recordPriceChange } from "./priceHistory";

// Synthetic values only.
const base = { price: BigInt(145000), currency: "EUR", status: "available" };

function fakeTx(existingCount: number) {
  const created: Array<Record<string, unknown>> = [];
  return {
    created,
    tx: { propertyPriceRevision: { count: async () => existingCount, create: async ({ data }: { data: Record<string, unknown> }) => { created.push(data); return data; } } } as never,
  };
}

describe("price history", () => {
  it("maps listing status to availability without guessing", () => {
    expect(availabilityFromStatus("available")).toBe("available");
    expect(availabilityFromStatus("pending")).toBe("reserved");
    expect(availabilityFromStatus("sold")).toBe("sold");
    expect(availabilityFromStatus("rented")).toBe("unavailable");
    expect(availabilityFromStatus("weird")).toBe("unknown");
    expect(availabilityFromStatus(null)).toBe("unknown");
  });

  it("ignores edits that don't touch price, currency or availability", () => {
    expect(diffPriceState(base, { ...base })).toBeNull();
    expect(diffPriceState(base, { ...base, price: BigInt(139000) })).toEqual({ priceChanged: true, currencyChanged: false, availabilityChanged: false });
    expect(diffPriceState(base, { ...base, currency: "GBP" })?.currencyChanged).toBe(true);
    expect(diffPriceState(base, { ...base, status: "pending" })?.availabilityChanged).toBe(true);
  });

  it("first change on a legacy listing also stores the previous state as baseline", async () => {
    const now = new Date("2026-12-03T10:00:00Z"), before = { ...base, updatedAt: new Date("2026-11-01T00:00:00Z") };
    const { tx, created } = fakeTx(0);
    const n = await recordPriceChange(tx, { propertyId: "p1", businessId: "b1", actorId: "u1", source: "manual", before, after: { ...base, price: BigInt(139000) }, now });
    expect(n).toBe(2);
    expect(created[0]).toMatchObject({ price: BigInt(145000), sourceRef: "baseline", actorId: null, observedAt: before.updatedAt, availability: "available" });
    expect(created[1]).toMatchObject({ price: BigInt(139000), source: "manual", actorId: "u1", observedAt: now, businessId: "b1" });
  });

  it("writes one revision when history exists, none when nothing changed", async () => {
    const before = { ...base, updatedAt: new Date("2026-11-01T00:00:00Z") };
    const a = fakeTx(3);
    expect(await recordPriceChange(a.tx, { propertyId: "p1", businessId: null, actorId: "u1", source: "manual", before, after: { ...base, status: "sold" } })).toBe(1);
    expect(a.created[0]).toMatchObject({ availability: "sold", price: BigInt(145000) });
    const b = fakeTx(0);
    expect(await recordPriceChange(b.tx, { propertyId: "p1", businessId: null, actorId: "u1", source: "manual", before, after: { ...base } })).toBe(0);
    expect(b.created).toEqual([]);
  });

  it("baseline is never dated at or after the change", async () => {
    const now = new Date("2026-12-03T10:00:00Z");
    const { tx, created } = fakeTx(0);
    await recordPriceChange(tx, { propertyId: "p1", businessId: null, actorId: "u1", source: "manual", before: { ...base, updatedAt: new Date(now.getTime() + 5000) }, after: { ...base, price: BigInt(1) }, now });
    expect((created[0].observedAt as Date).getTime()).toBeLessThan(now.getTime());
  });
});
