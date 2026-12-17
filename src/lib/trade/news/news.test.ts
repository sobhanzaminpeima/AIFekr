import { beforeEach, describe, expect, it } from "vitest";
import { currenciesFor, eventsFor, minutesToHighImpact, parseForexFactory, resetCalendarCache, weekEvents, type CalendarProvider } from "./calendar";

const rows = [
  { title: "CPI m/m", country: "USD", date: "2026-12-15T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.2%" },
  { title: "German ZEW", country: "EUR", date: "2026-12-15T05:00:00-05:00", impact: "Medium", forecast: "", previous: "7.4" },
  { title: "Bank Holiday", country: "JPY", date: "2026-12-15T00:00:00-05:00", impact: "Holiday" },
  { title: "broken", country: "USD", date: "not a date", impact: "High" },
];
const NOW = Date.parse("2026-12-15T13:10:00Z"); // 20 minutes before CPI

describe("calendar", () => {
  beforeEach(() => resetCalendarCache());
  it("parses, sorts and drops broken rows", () => {
    const ev = parseForexFactory(rows);
    expect(ev.map((e) => e.title)).toEqual(["Bank Holiday", "German ZEW", "CPI m/m"]);
    expect(ev[2].at).toBe(Date.parse("2026-12-15T13:30:00Z"));
    expect(ev[1].forecast).toBeNull();
  });
  it("maps instruments to the currencies whose news moves them", () => {
    expect(currenciesFor("EURUSD")).toEqual(["EUR", "USD"]);
    expect(currenciesFor("XAUUSD")).toEqual(["USD"]);
    expect(currenciesFor("NVDA")).toEqual(["USD"]);
    expect(eventsFor(parseForexFactory(rows), "USDJPY", "low").map((e) => e.title)).toEqual(["CPI m/m"]);
  });
  it("finds the nearest high-impact event, signed", () => {
    const ev = parseForexFactory(rows);
    expect(minutesToHighImpact(ev, "XAUUSD", NOW)?.minutes).toBeCloseTo(20);
    expect(minutesToHighImpact(ev, "XAUUSD", NOW + 50 * 60_000)?.minutes).toBeCloseTo(-30);
    expect(minutesToHighImpact(ev, "XAUUSD", NOW + 3 * 864e5)).toBeNull();
  });
  it("caches and keeps the last copy when the feed fails", async () => {
    let calls = 0;
    let fail = false;
    const p: CalendarProvider = { name: "t", week: async () => { calls++; if (fail) throw new Error("down"); return parseForexFactory(rows); } };
    await weekEvents(p, NOW);
    await weekEvents(p, NOW + 60_000);
    expect(calls).toBe(1);
    fail = true;
    const r = await weekEvents(p, NOW + 31 * 60_000);
    expect(r.stale).toBe(true);
    expect(r.events).toHaveLength(3);
    await weekEvents(p, NOW + 32 * 60_000);
    expect(calls).toBe(2);
  });
});
