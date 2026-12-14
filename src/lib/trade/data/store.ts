import { prisma } from "@/lib/db/prisma";
import type { Candle } from "../types";
import { fetchCandles, type Interval } from "./twelveData";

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

export async function loadCandles(symbol: string, interval: Interval, limit = 500): Promise<Candle[]> {
  const rows = await prisma.tradeCandle.findMany({ where: { symbol, interval }, orderBy: { t: "desc" }, take: limit });
  return rows.reverse().map((r) => ({ t: r.t.getTime(), o: r.o, h: r.h, l: r.l, c: r.c, ...(r.v !== null ? { v: r.v } : {}) }));
}

/** Fetches what is newer than the latest stored bar and stores it. Returns bars added or refreshed. */
export async function refreshCandles(symbol: string, interval: Interval, fetchImpl?: typeof fetch): Promise<number> {
  const latest = await prisma.tradeCandle.findFirst({ where: { symbol, interval }, orderBy: { t: "desc" } });
  const candles = await fetchCandles(symbol, interval, { outputsize: latest ? 100 : 5000, fetch: fetchImpl });
  const fresh = latest ? candles.filter((c) => c.t >= latest.t.getTime()) : candles;
  return saveCandles(symbol, interval, fresh);
}

/** How stale the stored series is, for the "data delay" badge; signals must not be issued on stale data. */
export async function dataAgeMinutes(symbol: string, interval: Interval, now = Date.now()): Promise<number | null> {
  const latest = await prisma.tradeCandle.findFirst({ where: { symbol, interval }, orderBy: { t: "desc" }, select: { t: true } });
  return latest ? (now - latest.t.getTime()) / 60_000 : null;
}
