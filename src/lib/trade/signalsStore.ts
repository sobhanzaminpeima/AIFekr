/**
 * Daily probable-signals board. Built once per UTC day from stored candles only (no vendor calls),
 * kept in SiteSetting with a rolling history so every published signal is later scored against what
 * the market actually did (the public track record, wins and losses alike).
 */
import { prisma } from "@/lib/db/prisma";
import { loadCandles, trailingContiguous } from "./data/store";
import { UNIVERSE, type Interval } from "./data/twelveData";
import { resolve, scan, SETUPS, type Candidate, type Outcome, type SetupId } from "./signals";
import { validateCandles } from "./types";

const KEY = "trade.signals.v1";
const HISTORY_DAYS = 120;
/** Timeframes scanned and how long each signal may run before it counts as timed out. */
export const SIGNAL_FRAMES: { interval: Interval; maxBars: number; recentBars: number; fa: string }[] = [
  { interval: "1h", maxBars: 24, recentBars: 6, fa: "یک‌ساعته — افق حدود ۱ روز" },
  { interval: "4h", maxBars: 18, recentBars: 3, fa: "چهارساعته — افق حدود ۳ روز" },
  { interval: "1day", maxBars: 10, recentBars: 3, fa: "روزانه — افق حدود ۲ هفته" },
];

export type BoardSignal = Candidate & { id: string; symbol: string; label: string; interval: Interval; createdAt: number };
export type TrackedSignal = { id: string; symbol: string; interval: Interval; setup: SetupId; side: "buy" | "sell"; entry: number; stop: number; target: number; barTime: number; maxBars: number; rewardRisk: number; grade: string; hitRate: number; createdAt: number; outcome: Outcome; r: number | null; resolvedAt: number | null };
export type Board = { day: string; generatedAt: number; signals: BoardSignal[]; history: TrackedSignal[] };

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function read(): Promise<Board | null> {
  const row = await prisma.siteSetting.findUnique({ where: { key: KEY } });
  if (!row) return null;
  try { return JSON.parse(row.value) as Board; } catch { return null; }
}

/** Scores open history signals against bars that closed since. */
async function settle(history: TrackedSignal[], now: number): Promise<TrackedSignal[]> {
  const cache = new Map<string, Awaited<ReturnType<typeof loadCandles>>>();
  const out: TrackedSignal[] = [];
  for (const h of history) {
    if (now - h.createdAt > HISTORY_DAYS * 86_400_000) continue;
    if (h.outcome !== "open") { out.push(h); continue; }
    const k = h.symbol + h.interval;
    if (!cache.has(k)) cache.set(k, await loadCandles(h.symbol, h.interval, 400));
    const r = resolve(h, cache.get(k)!);
    out.push({ ...h, outcome: r.outcome, r: r.r, resolvedAt: r.at });
  }
  return out;
}

export async function buildBoard(now = Date.now(), prev: Board | null = null): Promise<Board> {
  const signals: BoardSignal[] = [];
  for (const u of UNIVERSE) {
    for (const f of SIGNAL_FRAMES) {
      const bars = trailingContiguous(await loadCandles(u.symbol, f.interval, 5000), f.interval);
      if (validateCandles(bars, now).length) continue;
      for (const c of scan(bars, u.class, f.maxBars, 11, f.recentBars)) {
        signals.push({ ...c, id: `${utcDay(now)}:${u.symbol}:${f.interval}:${c.setup}:${c.side}`, symbol: u.symbol, label: u.label, interval: f.interval, createdAt: now });
      }
      // Keep the server responsive while the scan runs.
      await new Promise((r) => setImmediate(r));
    }
  }
  signals.sort((a, b) => b.score - a.score);
  const top = signals.slice(0, 12);
  const old = await settle(prev?.history ?? [], now);
  const known = new Set(old.map((h) => h.id));
  const fresh: TrackedSignal[] = top.filter((s) => !known.has(s.id)).map((s) => ({ id: s.id, symbol: s.symbol, interval: s.interval, setup: s.setup, side: s.side, entry: s.entry, stop: s.stop, target: s.target, barTime: s.barTime, maxBars: s.maxBars, rewardRisk: s.rewardRisk, grade: s.grade, hitRate: s.history.hitRate, createdAt: now, outcome: "open", r: null, resolvedAt: null }));
  return { day: utcDay(now), generatedAt: now, signals: top, history: [...fresh, ...old] };
}

let building: Promise<Board> | null = null;
/** Today's board; the first request of a UTC day (after 00:30, when daily candles are in) builds it. */
export async function getBoard(now = Date.now()): Promise<Board> {
  const cur = await read();
  const due = !cur || (cur.day !== utcDay(now) && new Date(now).getUTCHours() * 60 + new Date(now).getUTCMinutes() >= 30);
  if (!due) return cur!;
  building ??= (async () => {
    try {
      const b = await buildBoard(now, cur);
      await prisma.siteSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: JSON.stringify(b) }, update: { value: JSON.stringify(b) } });
      return b;
    } finally { building = null; }
  })();
  return building;
}

export function trackRecord(history: readonly TrackedSignal[]) {
  const done = history.filter((h) => h.outcome !== "open");
  const wins = done.filter((h) => h.outcome === "target").length;
  const totalR = done.reduce((a, h) => a + (h.r ?? 0), 0);
  return { resolved: done.length, open: history.length - done.length, wins, hitRate: done.length ? wins / done.length : null, avgR: done.length ? totalR / done.length : null };
}

export const setupLabel = (id: SetupId) => SETUPS[id];
