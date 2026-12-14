import { describe, expect, it } from "vitest";
import {
  append, atr, backtest, checkOrder, containsBannedClaim, detectMistakes, disciplineScore, disciplineStreak,
  ema, evaluateChallenge, positionSize, publishGate, randomBaseline, rsi, sma, stats, timeMachine, validateCandles,
  verifyChain, walkForward, type Candle, type Strategy,
} from "./index";
import { seededRandom } from "./random";

function randomWalk(n: number, seed = 1, drift = 0): Candle[] {
  const rnd = seededRandom(seed);
  const out: Candle[] = [];
  let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = o * (1 + drift + (rnd() - 0.5) * 0.02);
    const h = Math.max(o, c) * (1 + rnd() * 0.005);
    const l = Math.min(o, c) * (1 - rnd() * 0.005);
    out.push({ t: 1_700_000_000_000 + i * 3_600_000, o, h, l, c });
    p = c;
  }
  return out;
}

describe("candles", () => {
  it("flags bad bars", () => {
    const bars: Candle[] = [{ t: 2, o: 1, h: 2, l: 0.5, c: 1.5 }, { t: 1, o: 1, h: 0.9, l: 0.5, c: 1 }];
    const kinds = validateCandles(bars, 10).map((x) => x.problem);
    expect(kinds).toContain("not strictly ascending time");
    expect(kinds).toContain("high/low do not contain open/close");
    expect(validateCandles(randomWalk(50), Date.now())).toEqual([]);
  });
});

describe("indicators", () => {
  it("sma/ema/rsi/atr basics", () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(ema([1, 2, 3], 3)).toEqual([null, null, 2]);
    const up = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(rsi(up, 14)[19]).toBe(100);
    const a = atr(randomWalk(30), 14);
    expect(a[12]).toBeNull();
    expect(a[13]).toBeGreaterThan(0);
  });
});

describe("sizing", () => {
  it("rounds down and never risks more than the budget", () => {
    // $2,000, 1% = $20; EURUSD stop 25 pips = 0.0025 * 100,000 = $250 per lot -> 0.08 lots ($20).
    const r = positionSize({ equity: 2000, riskPct: 1, entry: 1.0845, stop: 1.087, valuePerPoint: 100_000, qtyStep: 0.01 });
    expect(r.qty).toBe(0.08);
    expect(r.riskAtStop).toBeLessThanOrEqual(r.riskAmount + 1e-9);
    // TSLA $5,000 / $50 max loss / 5.86 per share -> 8 shares.
    expect(positionSize({ equity: 5000, riskPct: 1, entry: 364.18, stop: 358.32 }).qty).toBe(8);
  });
});

describe("risk check", () => {
  const rules = { maxRiskPct: 1, dailyLossLimitPct: 3, maxTradesPerDay: 3, minRewardRisk: 1.5 };
  const state = { equity: 2000, realizedTodayPct: 0, tradesToday: 0 };
  it("passes a planned trade", () => {
    const v = checkOrder({ side: "sell", entry: 1.0845, stop: 1.087, target: 1.0795, riskAmount: 20 }, state, rules);
    expect(v.verdict).toBe("PASS");
    expect(v.rewardRisk).toBeCloseTo(2);
  });
  it("blocks wrong stop, over-risk, daily limit and news", () => {
    expect(checkOrder({ side: "buy", entry: 10, stop: 11, target: 12, riskAmount: 20 }, state, rules).verdict).toBe("BLOCK");
    expect(checkOrder({ side: "buy", entry: 10, stop: 9, target: 12, riskAmount: 40 }, state, rules).reasons.length).toBe(1);
    expect(checkOrder({ side: "buy", entry: 10, stop: 9, target: 12, riskAmount: 20 }, { ...state, realizedTodayPct: -3 }, rules).verdict).toBe("BLOCK");
    expect(checkOrder({ side: "buy", entry: 10, stop: 9, target: 12, riskAmount: 20 }, { ...state, minutesToHighImpactEvent: 10 }, rules).verdict).toBe("BLOCK");
    expect(checkOrder({ side: "buy", entry: 10, stop: 9, target: 12, riskAmount: 20 }, { ...state, minutesSinceLastLoss: 4 }, rules).warnings.length).toBe(1);
  });
});

describe("time machine", () => {
  it("is repeatable and sums to one", () => {
    const h = randomWalk(200, 3);
    const input = { history: h, side: "buy" as const, entry: 100, stop: 98, target: 104, horizonBars: 20, replays: 2000 };
    const a = timeMachine(input);
    expect(timeMachine(input)).toEqual(a);
    expect(a.pTarget + a.pStop + a.pOpen).toBeCloseTo(1);
    // Symmetric random walk: a 2R target is hit less often than a 1R stop.
    expect(a.pStop).toBeGreaterThan(a.pTarget);
  });
});

describe("backtest", () => {
  const momentum = (look: number): Strategy => (b, i) => {
    if (i < look) return null;
    const up = b[i].c > b[i - look].c;
    const d = b[i].c * 0.01;
    return { side: up ? "buy" : "sell", stopDistance: d, targetDistance: d * 2 };
  };
  it("never enters on the signal bar and charges costs", () => {
    const bars = randomWalk(500, 5);
    const t = backtest(bars, momentum(10), { roundTripPct: 0.0004 });
    expect(t.length).toBeGreaterThan(10);
    for (const x of t) {
      expect(x.entry).toBe(bars[x.entryIndex].o);
      if (x.outcome === "stop") expect(x.r).toBeLessThanOrEqual(-1 + 1e-9);
    }
  });
  it("rejects a no-edge strategy on a random walk", () => {
    const bars = randomWalk(4000, 11);
    const wf = walkForward(bars, momentum, [5, 10, 20], { roundTripPct: 0.0004 }, 600, 200);
    expect(wf.windows.length).toBeGreaterThan(5);
    const base = randomBaseline(bars, 0.1, (i) => bars[i].c * 0.01, 2, { roundTripPct: 0.0004 }, 10);
    expect(publishGate(wf.stats, base).publishable).toBe(false);
  });
  it("stats draw-down", () => {
    const s = stats([1, -1, -1, 2].map((r) => ({ r }) as never));
    expect(s.maxDrawdownR).toBe(-2);
    expect(s.winRate).toBe(0.5);
  });
});

describe("ledger", () => {
  it("detects tampering", () => {
    let chain = [append([], "signal", { id: "s1", entry: 1.0845 })];
    chain = [...chain, append(chain, "outcome", { id: "s1", r: -1 })];
    expect(verifyChain(chain)).toEqual({ ok: true });
    const forged = [chain[0], { ...chain[1], payload: { id: "s1", r: 2 } }];
    expect(verifyChain(forged)).toEqual({ ok: false, brokenAt: 1 });
    expect(verifyChain([chain[1]])).toEqual({ ok: false, brokenAt: 0 });
  });
});

describe("behavior", () => {
  it("finds revenge trades and missing stops", () => {
    const t0 = Date.UTC(2026, 11, 15, 13);
    const m = detectMistakes(
      [
        { openedAt: t0, closedAt: t0 + 3_600_000, riskPct: 1, hadStop: true, r: -1, plannedSetup: true },
        { openedAt: t0 + 3_600_000 + 4 * 60_000, riskPct: 2, hadStop: false, plannedSetup: false },
      ],
      { maxRiskPct: 1, maxTradesPerDay: 3 },
    ).map((x) => x.kind);
    expect(m).toEqual(expect.arrayContaining(["revenge", "no_stop", "over_risk", "off_plan"]));
  });
  it("rewards discipline, not trading", () => {
    expect(disciplineScore({ trades: 0, mistakes: 0, briefingRead: true, reviewDone: true, pausedAfterWarning: 0 })).toBe(90);
    expect(disciplineScore({ trades: 5, mistakes: 3, briefingRead: true, reviewDone: true, pausedAfterWarning: 0 })).toBe(40);
    expect(disciplineStreak([50, 80, 90, 75])).toBe(3);
  });
});

describe("prop challenge", () => {
  const rules = { startBalance: 100_000, profitTargetPct: 8, maxDailyLossPct: 5, maxTotalLossPct: 10 };
  it("fails on daily loss and passes on target", () => {
    expect(evaluateChallenge(rules, [{ date: "d1", lowEquity: 94_000, closeEquity: 96_000, traded: true }]).state).toBe("failed");
    expect(evaluateChallenge(rules, [{ date: "d1", lowEquity: 99_000, closeEquity: 104_000, traded: true }, { date: "d2", lowEquity: 103_000, closeEquity: 108_500, traded: true }]).state).toBe("passed");
  });
});

describe("disclaimer", () => {
  it("catches profit promises", () => {
    expect(containsBannedClaim("سیگنال با سود تضمینی")).toBe("سود تضمینی");
    expect(containsBannedClaim("تحلیل امروز طلا")).toBeNull();
  });
});

describe("walk-forward windows", () => {
  it("lets a test-window trade run past the window instead of cutting it", () => {
    const bars = randomWalk(300, 21);
    const once: Strategy = (_b, i) => (i === 95 ? { side: "buy", stopDistance: 1000, targetDistance: 1000 } : null);
    const t = backtest(bars, once, { roundTripPct: 0 }, { from: 90, to: 100, maxBars: 40 });
    expect(t).toHaveLength(1);
    expect(t[0].exitIndex).toBe(95 + 40);
  });
});
