import { prisma } from "@/lib/db/prisma";
import type { Candle } from "../types";
import { fetchCandles, INTERVALS, type Interval } from "./twelveData";

export async function saveCandles(symbol: string, interval: Interval, candles: readonly Candle[], source = "twelvedata"): Promise<number> {
  let n = 0;
  for (const c of candles) {
    await prisma.tradeCandle.upsert({
      where: { symbol_interval_t: { symbol, interval, t: new Date(c.t) } },
      create: { symbol, interval, t: new Date(c.t), o: c.o, h: c.h, l: c.l, c: c.c, v: c.v ?? null, source },
      update: { o: c.o, h: c.h, l: c.l, c: c.c, v: c.v ?? null, source, fetchedAt: new Date() },
    });
    n++;
  }
  return n;
}

/** Longest run of recent bars with no gap wider than `maxGapBars` intervals (weekends/market closes allowed for). */
export function trailingContiguous(candles: readonly Candle[], interval: Interval, maxGapBars = 80): Candle[] {
  const ms = INTERVALS[interval] * 60_000;
  let start = 0;
  for (let i = 1; i < candles.length; i++) if (candles[i].t - candles[i - 1].t > ms * maxGapBars) start = i;
  return candles.slice(start);
}

export async function loadCandles(symbol: string, interval: Interval, limit = 500): Promise<Candle[]> {
  const rows = await prisma.tradeCandle.findMany({ where: { symbol, interval }, orderBy: { t: "desc" }, take: limit });
  return rows.reverse().map((r) => ({ t: r.t.getTime(), o: r.o, h: r.h, l: r.l, c: r.c, ...(r.v !== null ? { v: r.v } : {}) }));
}

/**
 * Fetches what is newer than the latest stored bar and stores it. Returns bars added or refreshed.
 * Asks for enough bars to cover the whole time since the last stored one (up to the vendor's 5000),
 * so a paused job does not leave a hole.
 */
export const HISTORY_MIN = 500;

export async function refreshCandles(symbol: string, interval: Interval, fetchImpl?: typeof fetch, now = Date.now()): Promise<number> {
  const latest = await prisma.tradeCandle.findFirst({ where: { symbol, interval }, orderBy: { t: "desc" } });
  // A few bars saved by the live view must not stop the first backfill: below HISTORY_MIN stored bars, fetch the full history.
  const stored = latest ? await prisma.tradeCandle.count({ where: { symbol, interval } }) : 0;
  const backfill = stored < HISTORY_MIN;
  const missing = !backfill && latest ? Math.ceil((now - latest.t.getTime()) / (INTERVALS[interval] * 60_000)) + 5 : 5000;
  const candles = await fetchCandles(symbol, interval, { outputsize: Math.min(5000, Math.max(10, missing)), fetch: fetchImpl, now });
  const fresh = !backfill && latest ? candles.filter((c) => c.t >= latest.t.getTime()) : candles;
  return saveCandles(symbol, interval, fresh);
}

/** How stale the stored series is, for the "data delay" badge; signals must not be issued on stale data. */
export async function dataAgeMinutes(symbol: string, interval: Interval, now = Date.now()): Promise<number | null> {
  const latest = await prisma.tradeCandle.findFirst({ where: { symbol, interval }, orderBy: { t: "desc" }, select: { t: true } });
  return latest ? (now - latest.t.getTime()) / 60_000 : null;
}
