import { expect, it } from "vitest";
import { mergeCurrencies, rate, sumByCurrency, trend, weekWindows } from "./weeklyReport";

it("splits the last 14 days into two back-to-back 7-day windows", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const w = weekWindows(now);
  expect(w.current.to).toEqual(now);
  expect(w.current.from.toISOString()).toBe("2026-11-26T10:00:00.000Z");
  expect(w.previous.to).toEqual(w.current.from);
  expect(w.previous.from.toISOString()).toBe("2026-11-19T10:00:00.000Z");
});

it("trend: no percentage from a zero baseline; otherwise rounded change", () => {
  expect(trend(5, 0)).toEqual({ current: 5, previous: 0, delta: 5, changePct: null, baseline: "no_baseline" });
  expect(trend(0, 0)).toMatchObject({ delta: 0, changePct: null, baseline: "no_baseline" });
  expect(trend(3, 4)).toEqual({ current: 3, previous: 4, delta: -1, changePct: -25, baseline: "ok" });
  expect(trend(2, 3).changePct).toBe(-33);
});

it("rate keeps numerator and denominator; empty denominator is null, not 0%", () => {
  expect(rate(0, 0)).toEqual({ numerator: 0, denominator: 0, percent: null });
  expect(rate(2, 3)).toEqual({ numerator: 2, denominator: 3, percent: 67 });
  expect(rate(0, 4).percent).toBe(0);
});

it("money is summed per currency, never across; missing currency dropped", () => {
  const cur = sumByCurrency([{ amount: 1000, currency: "EUR" }, { amount: 250.5, currency: "eur" }, { amount: 900, currency: "GBP" }, { amount: 77, currency: null }, { amount: 5, currency: " " }]);
  expect([...cur]).toEqual([["EUR", 1250.5], ["GBP", 900]]);
  const prev = sumByCurrency([{ amount: 400, currency: "USD" }]);
  expect(mergeCurrencies(cur, prev)).toEqual([
    { currency: "EUR", current: 1250.5, previous: 0 }, { currency: "GBP", current: 900, previous: 0 }, { currency: "USD", current: 0, previous: 400 },
  ]);
  expect(mergeCurrencies(cur, null)[0]).toEqual({ currency: "EUR", current: 1250.5, previous: null });
});
