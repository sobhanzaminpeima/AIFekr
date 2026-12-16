/**
 * Probable signals. Each setup is a fixed, rule-based strategy; a signal is shown only when the setup
 * fires on the last closed bar AND the same rule, replayed bar by bar on this instrument's own stored
 * history (no lookahead, stop filled first, costs taken), hit its target before its stop often enough to
 * have had a positive average R on a reasonable sample. The probability shown is that historical hit
 * rate: a frequency from the past, not a promise about the next trade.
 *
 * Ideas adapted (rules re-implemented, no code copied) from tradermonty/claude-trading-skills (MIT):
 * the setup → evidence → postmortem loop of edge-signal-aggregator / signal-postmortem.
 */
import { backtest, randomBaseline, stats, type Stats, type Strategy } from "./backtest";
import { atr, ema, rsi } from "./indicators";
import type { Candle, Side } from "./types";
import type { MarketClass } from "./data/twelveData";

export type SetupId = "trend-pullback" | "breakout" | "dip-in-trend";
export const SETUPS: Record<SetupId, { fa: string; en: string; why: string }> = {
  "trend-pullback": { fa: "پولبک در روند", en: "Trend pullback", why: "روند (EMA50 نسبت به EMA200) برقرار است و RSI بعد از اصلاح به سمت روند برگشته است." },
  breakout: { fa: "شکست سقف/کف ۲۰ کندلی", en: "20-bar breakout", why: "قیمت سقف (یا کف) ۲۰ کندل اخیر را در جهت روند شکسته است." },
  "dip-in-trend": { fa: "اشباع در خلاف روند", en: "Oversold in uptrend", why: "RSI در خلاف جهت روند اصلی به ناحیهٔ اشباع رسیده است؛ برگشت به سمت روند محتمل‌تر بوده است." },
};

/** Round-trip cost by market, as a fraction of price (spread + commission + slippage, conservative). */
export const COSTS: Record<MarketClass, number> = { forex: 0.0002, metal: 0.0004, crypto: 0.002, stock: 0.001 };
export const STOP_ATR = 1.5;
export const REWARD_RISK = 1.5;
/** Target multiples of the stop tried for each setup; the best one on history is used. */
export const REWARD_RISKS = [1, 1.5, 2] as const;

type Ind = { e50: (number | null)[]; e200: (number | null)[]; r: (number | null)[]; a: (number | null)[] };
export function indicatorsFor(bars: readonly Candle[]): Ind {
  const c = bars.map((b) => b.c);
  return { e50: ema(c, 50), e200: ema(c, 200), r: rsi(c, 14), a: atr(bars, 14) };
}

/** The rule for a setup and side, reading only bars 0..i. */
export function setupRule(id: SetupId, side: Side, ind: Ind, rewardRisk: number = REWARD_RISK): Strategy {
  const long = side === "buy";
  return (bars, i) => {
    const e50 = ind.e50[i], e200 = ind.e200[i], r = ind.r[i], rPrev = ind.r[i - 1], a = ind.a[i];
    if (i < 21 || e50 == null || e200 == null || r == null || rPrev == null || a == null || !(a > 0)) return null;
    const c = bars[i].c;
    const trendUp = c > e50 && e50 > e200, trendDown = c < e50 && e50 < e200;
    let fire = false;
    if (id === "trend-pullback") fire = long ? trendUp && rPrev < 40 && r >= 40 : trendDown && rPrev > 60 && r <= 60;
    else if (id === "breakout") {
      let hi = -Infinity, lo = Infinity;
      for (let k = i - 20; k < i; k++) { hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); }
      fire = long ? c > hi && c > e50 : c < lo && c < e50;
    } else fire = long ? c > e200 && rPrev >= 30 && r < 30 : c < e200 && rPrev <= 70 && r > 70;
    return fire ? { side, stopDistance: a * STOP_ATR, targetDistance: a * STOP_ATR * rewardRisk } : null;
  };
}

/** Lower bound of the 95% Wilson interval: a hit rate that does not flatter small samples. */
export function wilsonLow(hits: number, n: number): number {
  if (n === 0) return 0;
  const z = 1.96, p = hits / n, d = 1 + (z * z) / n;
  return Math.max(0, (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d);
}

export type Grade = "strong" | "moderate";
export type Candidate = {
  setup: SetupId; side: Side; barTime: number; entry: number; stop: number; target: number; atr: number;
  history: Stats & { hits: number; hitRate: number; hitRateLow: number; stopRate: number; timeoutRate: number; baselineAvgR: number };
  grade: Grade; score: number; maxBars: number; rewardRisk: number; barsAgo: number;
};

export const MIN_SAMPLE = 30;

/**
 * Setups that fired within the last `recentBars` closed bars and are still valid now: neither stop nor
 * target touched since, and price still within half an ATR of the signal's entry. History is measured
 * only with bars up to the firing bar. `strong`: at least 100 past trades and the 95% lower bound of
 * average R above a random-entry baseline; `moderate`: at least MIN_SAMPLE trades and a positive
 * average R after costs. Everything else is never shown.
 */
export function scan(bars: readonly Candle[], cls: MarketClass, maxBars: number, seed = 11, recentBars = 1): Candidate[] {
  if (bars.length < 300) return [];
  const ind = indicatorsFor(bars);
  const last = bars.length - 1;
  const costs = { roundTripPct: COSTS[cls] };
  const out: Candidate[] = [];
  for (const setup of Object.keys(SETUPS) as SetupId[]) {
    for (const side of ["buy", "sell"] as Side[]) {
      let best: Candidate | null = null;
      for (const rr of REWARD_RISKS) {
        const rule = setupRule(setup, side, ind, rr);
        let f = -1, sig: ReturnType<Strategy> = null;
        for (let i = last; i > last - recentBars && i > 0; i--) if ((sig = rule(bars, i))) { f = i; break; }
        if (!sig || f < 0) continue;
        const entry = bars[f].c;
        const stop = side === "buy" ? entry - sig.stopDistance : entry + sig.stopDistance;
        const target = side === "buy" ? entry + sig.targetDistance : entry - sig.targetDistance;
        // Still valid: untouched since it fired and price not run away from the entry.
        const since = bars.slice(f + 1);
        if (since.some((b) => (side === "buy" ? b.l <= stop || b.h >= target : b.h >= stop || b.l <= target))) continue;
        if (Math.abs(bars[last].c - entry) > 0.5 * (ind.a[f] as number)) continue;
        const trades = backtest(bars, rule, costs, { to: f, exitLimit: f + 1, maxBars });
        const s = stats(trades);
        if (s.n < MIN_SAMPLE || !(s.avgR > 0)) continue;
        const hits = trades.filter((t) => t.outcome === "target").length;
        const stops = trades.filter((t) => t.outcome === "stop").length;
        const fires = trades.length / Math.max(1, f);
        const base = randomBaseline(bars.slice(0, f + 1), Math.min(0.2, Math.max(0.005, fires)), (i) => (ind.a[i] ?? 0) * STOP_ATR, rr, costs, 20, seed, maxBars);
        const strong = s.n >= 100 && s.ciLowR > base.avgR;
        const hitRateLow = wilsonLow(hits, s.n);
        const c: Candidate = {
          setup, side, barTime: bars[f].t, entry, stop, target, atr: ind.a[f] as number, maxBars, rewardRisk: rr, barsAgo: last - f,
          history: { ...s, hits, hitRate: hits / s.n, hitRateLow, stopRate: stops / s.n, timeoutRate: (s.n - hits - stops) / s.n, baselineAvgR: base.avgR },
          grade: strong ? "strong" : "moderate",
          // Ranking: expected R, shrunk by how sure the hit rate is, with a bonus for passing the strong gate.
          score: s.avgR * hitRateLow * (strong ? 1.5 : 1),
        };
        if (!best || c.score > best.score) best = c;
      }
      if (best) out.push(best);
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export type Outcome = "open" | "target" | "stop" | "timeout";
/** What happened after a published signal, read from bars that closed after it (stop first on a two-sided bar). */
export function resolve(sig: { side: Side; entry: number; stop: number; target: number; barTime: number; maxBars: number }, later: readonly Candle[]): { outcome: Outcome; r: number | null; at: number | null } {
  const after = later.filter((b) => b.t > sig.barTime).slice(0, sig.maxBars);
  const long = sig.side === "buy";
  const risk = Math.abs(sig.entry - sig.stop);
  for (const b of after) {
    if (long ? b.l <= sig.stop : b.h >= sig.stop) return { outcome: "stop", r: -1, at: b.t };
    if (long ? b.h >= sig.target : b.l <= sig.target) return { outcome: "target", r: Math.abs(sig.target - sig.entry) / risk, at: b.t };
  }
  if (after.length >= sig.maxBars) {
    const c = after[after.length - 1].c;
    return { outcome: "timeout", r: ((long ? c - sig.entry : sig.entry - c) / risk), at: after[after.length - 1].t };
  }
  return { outcome: "open", r: null, at: null };
}
