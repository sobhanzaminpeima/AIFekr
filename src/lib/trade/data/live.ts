import type { Candle } from "../types";
import { latestStored, saveCandles } from "./store";
import { fetchCandles, INTERVALS, isClosed, type Interval } from "./twelveData";

export type LiveSnapshot = { symbol: string; interval: Interval; bars: Candle[]; forming: Candle | null; price: number | null; at: number; source: string };

/**
 * One vendor call per symbol+interval every TTL, shared by every viewer, so watching users never
 * multiplies API usage. Newly closed bars are stored on the way (the store only ever gets closed bars).
 */
const TTL_MS = Number(process.env.TRADE_LIVE_TTL_MS || 15_000);
/** Bars asked for when nothing is stored yet; the chart shows 300. */
const FIRST_FILL = 400;
const FAIL_BACKOFF_MS = 45_000;
const cache = new Map<string, { snap: LiveSnapshot; pending?: Promise<LiveSnapshot>; failedUntil?: number; error?: unknown }>();

export async function liveSnapshot(symbol: string, interval: Interval, deps: { fetch?: typeof fetch; now?: () => number; save?: typeof saveCandles; latest?: typeof latestStored } = {}): Promise<LiveSnapshot> {
  const now = deps.now ?? Date.now;
  const key = `${symbol}:${interval}`;
  const hit = cache.get(key);
  if (hit && now() - hit.snap.at < TTL_MS) return hit.snap;
  if (hit?.pending) return hit.pending;
  // During an outage every viewer would otherwise call the vendor: back off and serve what we have.
  if (hit?.failedUntil && now() < hit.failedUntil) {
    if (hit.snap.at > 0) return hit.snap;
    throw hit.error;
  }
  const pending = (async () => {
    const t = now();
    // Ask for every bar since the newest stored one, so opening a chart nobody refreshed (M15) fills the hole.
    // One call costs the same however many bars it returns.
    const newest = await (deps.latest ?? latestStored)(symbol, interval).catch(() => t);
    const missing = newest === null ? FIRST_FILL : Math.ceil((t - newest) / (INTERVALS[interval] * 60_000)) + 2;
    const recent = await fetchCandles(symbol, interval, { outputsize: Math.min(5000, Math.max(3, missing)), includeForming: true, fetch: deps.fetch, now: t });
    const done = recent.filter((c) => isClosed(c, interval, t));
    // While a market is closed the answer reaches back past what is stored; keep only what is new, and the last two for display.
    const closed = done.filter((c, i) => newest === null || c.t >= newest || i >= done.length - 2);
    const forming = recent.find((c) => !isClosed(c, interval, t)) ?? null;
    if (closed.length) await (deps.save ?? saveCandles)(symbol, interval, closed).catch(() => 0);
    const snap: LiveSnapshot = { symbol, interval, bars: closed.slice(-300), forming, price: (forming ?? closed.at(-1))?.c ?? null, at: t, source: "Twelve Data" };
    cache.set(key, { snap });
    return snap;
  })();
  cache.set(key, { snap: hit?.snap ?? { symbol, interval, bars: [], forming: null, price: null, at: 0, source: "Twelve Data" }, pending });
  try {
    return await pending;
  } catch (e) {
    const snap = hit?.snap ?? { symbol, interval, bars: [], forming: null, price: null, at: 0, source: "Twelve Data" };
    cache.set(key, { snap, failedUntil: now() + FAIL_BACKOFF_MS, error: e });
    throw e;
  }
}

export function clearLiveCache() {
  cache.clear();
}
