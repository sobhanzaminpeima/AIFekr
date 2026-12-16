import { describe, expect, it } from "vitest";
import { indicatorsFor, resolve, scan, setupRule, wilsonLow, MIN_SAMPLE } from "./signals";
import { seededRandom } from "./random";
import type { Candle } from "./types";

const H = 3_600_000;
function walk(n: number, drift: number, seed = 3): Candle[] {
  const rnd = seededRandom(seed);
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = p; const c = o * (1 + drift + (rnd() - 0.5) * 0.02); p = c;
    return { t: i * H, o, h: Math.max(o, c) * (1 + rnd() * 0.004), l: Math.min(o, c) * (1 - rnd() * 0.004), c };
  });
}

describe("probable signals", () => {
  it("wilsonLow is below the raw rate and shrinks small samples more", () => {
    expect(wilsonLow(6, 10)).toBeLessThan(0.6);
    expect(wilsonLow(60, 100)).toBeGreaterThan(wilsonLow(6, 10));
    expect(wilsonLow(0, 0)).toBe(0);
  });
  it("rules read only past bars (no lookahead)", () => {
    const bars = walk(800, 0.0005);
    const full = indicatorsFor(bars);
    const cut = bars.slice(0, 500);
    const part = indicatorsFor(cut);
    for (const id of ["trend-pullback", "breakout", "dip-in-trend"] as const) for (const side of ["buy", "sell"] as const) {
      for (let i = 300; i < 500; i++) expect(JSON.stringify(setupRule(id, side, part)(cut, i))).toBe(JSON.stringify(setupRule(id, side, full)(bars, i)));
    }
  });
  it("only publishes setups that fire now with a positive history and enough trades", () => {
    for (let seed = 1; seed < 15; seed++) {
      for (const c of scan(walk(3000, 0.0004, seed), "forex", 24, seed)) {
        expect(c.history.n).toBeGreaterThanOrEqual(MIN_SAMPLE);
        expect(c.history.avgR).toBeGreaterThan(0);
        expect(c.barTime).toBe(2999 * H);
        expect(c.side === "buy" ? c.stop < c.entry && c.target > c.entry : c.stop > c.entry && c.target < c.entry).toBe(true);
        if (c.grade === "strong") expect(c.history.n).toBeGreaterThanOrEqual(100);
      }
    }
    expect(scan(walk(200, 0), "forex", 24)).toEqual([]);
  });
  it("resolves outcomes from later bars, stop first on a two-sided bar", () => {
    const sig = { side: "buy" as const, entry: 100, stop: 98, target: 103, barTime: 0, maxBars: 3 };
    const bar = (t: number, h: number, l: number, c = 100): Candle => ({ t, o: 100, h, l, c });
    expect(resolve(sig, [bar(H, 101, 99)]).outcome).toBe("open");
    expect(resolve(sig, [bar(H, 103.5, 99)])).toMatchObject({ outcome: "target", r: 1.5 });
    expect(resolve(sig, [bar(H, 104, 97)])).toMatchObject({ outcome: "stop", r: -1 });
    expect(resolve(sig, [bar(H, 101, 99), bar(2 * H, 101, 99), bar(3 * H, 101, 99, 101)])).toMatchObject({ outcome: "timeout", r: 0.5 });
    expect(resolve(sig, [bar(0, 200, 1)]).outcome).toBe("open");
  });
});

describe("signal odds", () => {
  it("target, stop and timeout shares add up to one", () => {
    for (let seed = 1; seed < 10; seed++) for (const c of scan(walk(3000, 0.0004, seed), "forex", 24, seed, 6)) {
      expect(c.history.hitRate + c.history.stopRate + c.history.timeoutRate).toBeCloseTo(1, 9);
      expect(c.barsAgo).toBeLessThan(6);
    }
  });
});
