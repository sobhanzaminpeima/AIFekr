import { seededRandom } from "./random";
import type { Candle, Side } from "./types";

/** A strategy sees only bars 0..i (all closed) and may ask to enter at the next bar's open. */
export type Strategy = (bars: readonly Candle[], i: number) => { side: Side; stopDistance: number; targetDistance: number } | null;

export type Costs = {
  /** Round-trip cost as a fraction of price: spread + commission + slippage, e.g. 0.0004. */
  roundTripPct: number;
};

export type Trade = { entryIndex: number; exitIndex: number; side: Side; entry: number; exit: number; r: number; outcome: "target" | "stop" | "timeout" };

export type Stats = { n: number; winRate: number; avgR: number; totalR: number; maxDrawdownR: number; ciLowR: number; ciHighR: number };

/**
 * Bar-by-bar, no lookahead: the signal is read at the close of bar i, the entry fills at the open of
 * bar i+1, the stop is assumed to fill first when a bar touches both levels, and costs come off every
 * trade. One position at a time.
 */
export function backtest(bars: readonly Candle[], strategy: Strategy, costs: Costs, opts: { from?: number; to?: number; maxBars?: number; exitLimit?: number } = {}): Trade[] {
  const from = opts.from ?? 0;
  // `to` limits where trades may start; a trade already open may run on to `exitLimit` (default: the data's end).
  const entryTo = opts.to ?? bars.length;
  const to = opts.exitLimit ?? bars.length;
  const maxBars = opts.maxBars ?? 50;
  const trades: Trade[] = [];
  let i = from;
  while (i < Math.min(entryTo, to) - 1) {
    const sig = strategy(bars, i);
    if (!sig || !(sig.stopDistance > 0) || !(sig.targetDistance > 0)) {
      i++;
      continue;
    }
    const long = sig.side === "buy";
    const entry = bars[i + 1].o;
    const stop = long ? entry - sig.stopDistance : entry + sig.stopDistance;
    const target = long ? entry + sig.targetDistance : entry - sig.targetDistance;
    let exit = bars[Math.min(i + maxBars, to - 1)].c;
    let exitIndex = Math.min(i + maxBars, to - 1);
    let outcome: Trade["outcome"] = "timeout";
    for (let j = i + 1; j < Math.min(i + 1 + maxBars, to); j++) {
      const b = bars[j];
      if (long ? b.l <= stop : b.h >= stop) {
        // A gap through the stop fills at the open, not at the stop.
        exit = long ? Math.min(stop, b.o) : Math.max(stop, b.o);
        exitIndex = j;
        outcome = "stop";
        break;
      }
      if (long ? b.h >= target : b.l <= target) {
        exit = target;
        exitIndex = j;
        outcome = "target";
        break;
      }
    }
    const gross = long ? exit - entry : entry - exit;
    const r = (gross - entry * costs.roundTripPct) / sig.stopDistance;
    trades.push({ entryIndex: i + 1, exitIndex, side: sig.side, entry, exit, r, outcome });
    i = exitIndex + 1;
  }
  return trades;
}

export function stats(trades: readonly Trade[]): Stats {
  const n = trades.length;
  if (n === 0) return { n: 0, winRate: 0, avgR: 0, totalR: 0, maxDrawdownR: 0, ciLowR: 0, ciHighR: 0 };
  const rs = trades.map((t) => t.r);
  const totalR = rs.reduce((a, b) => a + b, 0);
  const avgR = totalR / n;
  const sd = n > 1 ? Math.sqrt(rs.reduce((a, r) => a + (r - avgR) ** 2, 0) / (n - 1)) : 0;
  const half = n > 1 ? (1.96 * sd) / Math.sqrt(n) : 0;
  let peak = 0;
  let eq = 0;
  let dd = 0;
  for (const r of rs) {
    eq += r;
    peak = Math.max(peak, eq);
    dd = Math.min(dd, eq - peak);
  }
  return { n, winRate: rs.filter((r) => r > 0).length / n, avgR, totalR, maxDrawdownR: dd, ciLowR: avgR - half, ciHighR: avgR + half };
}

export type WalkForwardResult<P> = { windows: { trainFrom: number; testFrom: number; testTo: number; params: P; test: Stats }[]; outOfSample: Trade[]; stats: Stats };

/**
 * Picks the parameters that did best on each training window, then reports only how they did on the
 * following, unseen test window. Only these out-of-sample trades count toward a published record.
 */
export function walkForward<P>(bars: readonly Candle[], make: (p: P) => Strategy, grid: readonly P[], costs: Costs, trainBars: number, testBars: number, maxBars = 50): WalkForwardResult<P> {
  if (!grid.length) throw new Error("empty parameter grid");
  const windows: WalkForwardResult<P>["windows"] = [];
  const outOfSample: Trade[] = [];
  for (let start = 0; start + trainBars + testBars <= bars.length; start += testBars) {
    const trainTo = start + trainBars;
    let best = grid[0];
    let bestScore = -Infinity;
    for (const p of grid) {
      // Training trades may not run into the test window.
      const s = stats(backtest(bars, make(p), costs, { from: start, to: trainTo, exitLimit: trainTo, maxBars }));
      const score = s.n >= 5 ? s.avgR : -Infinity;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    const test = backtest(bars, make(best), costs, { from: trainTo, to: trainTo + testBars, maxBars });
    outOfSample.push(...test);
    windows.push({ trainFrom: start, testFrom: trainTo, testTo: trainTo + testBars, params: best, test: stats(test) });
  }
  return { windows, outOfSample, stats: stats(outOfSample) };
}

/** Same stop/target and entry frequency as the strategy, with a coin-flip direction and random timing: what "no skill" looks like after costs. */
export function randomBaseline(bars: readonly Candle[], entryProbability: number, stopDistance: (i: number) => number, rewardRisk: number, costs: Costs, runs = 50, seed = 7, maxBars = 50): Stats {
  const all: Trade[] = [];
  for (let k = 0; k < runs; k++) {
    const rnd = seededRandom(seed + k);
    all.push(
      ...backtest(bars, (_b, i) => {
        if (rnd() >= entryProbability) return null;
        const d = stopDistance(i);
        return d > 0 ? { side: rnd() < 0.5 ? "buy" : "sell", stopDistance: d, targetDistance: d * rewardRisk } : null;
      }, costs, { maxBars }),
    );
  }
  return stats(all);
}

export type GateResult = { publishable: boolean; reasons: string[] };

/** The rule a strategy must pass before any of its signals is shown as a signal. */
export function publishGate(oos: Stats, baseline: Stats, minTrades = 100): GateResult {
  const reasons: string[] = [];
  if (oos.n < minTrades) reasons.push(`فقط ${oos.n} معاملهٔ خارج از نمونه؛ حداقل ${minTrades} لازم است`);
  if (!(oos.avgR > 0)) reasons.push("میانگین R بعد از هزینه مثبت نیست");
  if (!(oos.ciLowR > baseline.avgR)) reasons.push("از مبنای تصادفی با اطمینان کافی بهتر نیست");
  return { publishable: reasons.length === 0, reasons };
}
