import { describe, expect, it } from "vitest";
import { fetchCandles, MarketDataError, parseTimeSeries, twelveDataBaseUrl } from "./twelveData";

const NOW = Date.parse("2026-12-15T10:30:00Z");
const body = {
  status: "ok",
  values: [
    // Still forming at NOW: must be dropped.
    { datetime: "2026-12-15 10:00:00", open: "1.0850", high: "1.0855", low: "1.0846", close: "1.0851" },
    { datetime: "2026-12-15 09:00:00", open: "1.0845", high: "1.0852", low: "1.0840", close: "1.0850" },
    { datetime: "2026-12-15 08:00:00", open: "1.0840", high: "1.0848", low: "1.0838", close: "1.0845" },
  ],
};

describe("twelve data", () => {
  it("routes through the relay when set", () => {
    expect(twelveDataBaseUrl({ AI_RELAY_BASE_URL: "https://relay.example/" } as never)).toBe("https://relay.example/twelvedata");
    expect(twelveDataBaseUrl({} as never)).toBe("https://api.twelvedata.com");
  });

  it("keeps closed bars only, oldest first", () => {
    const c = parseTimeSeries(body, "1h", NOW);
    expect(c.map((x) => new Date(x.t).toISOString())).toEqual(["2026-12-15T08:00:00.000Z", "2026-12-15T09:00:00.000Z"]);
    expect(c[1].c).toBe(1.085);
  });

  it("rejects vendor errors and broken bars", () => {
    expect(() => parseTimeSeries({ status: "error", code: 429 }, "1h", NOW)).toThrow(MarketDataError);
    const bad = { status: "ok", values: [{ datetime: "2026-12-15 08:00:00", open: "1.09", high: "1.08", low: "1.07", close: "1.08" }] };
    expect(() => parseTimeSeries(bad, "1h", NOW)).toThrow(/invalid candles/);
  });

  it("leaves out a stray impossible bar in a long history, but not when many are bad", () => {
    const at = (i: number) => new Date(Date.parse("2026-12-01T00:00:00Z") + i * 3_600_000).toISOString().slice(0, 19).replace("T", " ");
    const series = (bad: number[]) => ({ status: "ok", values: Array.from({ length: 200 }, (_, i) => ({ datetime: at(i), open: "1.08", high: bad.includes(i) ? "1.07" : "1.09", low: "1.06", close: "1.08" })) });
    const c = parseTimeSeries(series([50]), "1h", NOW);
    expect(c).toHaveLength(199);
    expect(c.some((x) => x.t === Date.parse("2026-12-03T02:00:00Z"))).toBe(false);
    expect(() => parseTimeSeries(series([1, 2, 3]), "1h", NOW)).toThrow(/invalid candles/);
    const twice = series([]);
    twice.values[10] = twice.values[11];
    expect(() => parseTimeSeries(twice, "1h", NOW)).toThrow(/ascending/);
  });

  it("never leaks the key and needs one", async () => {
    await expect(fetchCandles("EURUSD", "1h", { env: {} as never })).rejects.toMatchObject({ kind: "not_configured" });
    let url = "";
    const fake = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ status: "error", code: 401, message: "bad key SECRET123" }), { status: 200 });
    }) as unknown as typeof fetch;
    const err = await fetchCandles("EURUSD", "1h", { env: { TWELVE_DATA_API_KEY: "SECRET123", AI_RELAY_BASE_URL: "https://relay.example" } as never, fetch: fake, now: NOW }).catch((e) => e);
    expect(url.startsWith("https://relay.example/twelvedata/time_series?symbol=EUR%2FUSD")).toBe(true);
    expect(String(err.message)).not.toContain("SECRET123");
    await expect(fetchCandles("DOGE", "1h", { env: { TWELVE_DATA_API_KEY: "k" } as never })).rejects.toThrow(/not in the trade universe/);
  });
});

import { twelveDataBaseUrl as base } from "./twelveData";
import { ffBaseUrl } from "../news/calendar";
describe("vendor base URLs", () => {
  const e = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
  it("own setting wins over the relay; 'direct' means the vendor host", () => {
    expect(base(e({ AI_RELAY_BASE_URL: "http://r:1", TWELVE_DATA_BASE_URL: "direct" }))).toBe("https://api.twelvedata.com");
    expect(base(e({ AI_RELAY_BASE_URL: "http://r:1/" }))).toBe("http://r:1/twelvedata");
    expect(ffBaseUrl(e({ AI_RELAY_BASE_URL: "http://r:1", TRADE_CALENDAR_BASE_URL: "direct" }))).toBe("https://nfs.faireconomy.media");
    expect(ffBaseUrl(e({ TRADE_CALENDAR_BASE_URL: "http://x/" }))).toBe("http://x");
  });
});
