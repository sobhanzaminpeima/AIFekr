import { seededRandom } from "./random";
import type { Candle, Side } from "./types";

export type TimeMachineInput = {
  /** Recent closed bars of the same instrument and timeframe; their moves are resampled. */
  history: readonly Candle[];
  side: Side;
  entry: number;
  stop: number;
  target: number;
  /** How many future bars to simulate. */
  horizonBars: number;
  replays?: number;
  seed?: number;
};

export type TimeMachineResult = {
  replays: number;
  seed: number;
  pTarget: number;
  pStop: number;
  pOpen: number;
  /** Median bars to the first hit among replays that hit something. */
  medianBarsToHit: number | null;
};

/**
 * A reality check, not a prediction: replays the next bars many times, each bar's shape (gap, high,
 * low and close relative to the previous close) drawn from the instrument's own recent bars. When a bar
 * touches both the stop and the target, the stop is counted first.
 */
export function timeMachine(input: TimeMachineInput): TimeMachineResult {
  const { history, side, entry, stop, target, horizonBars, replays = 10_000, seed = 19 } = input;
  if (history.length < 30) throw new Error("need at least 30 bars of history");
  const long = side === "buy";
  if (long ? !(stop < entry && target > entry) : !(stop > entry && target < entry)) throw new Error("stop and target must sit on either side of entry");
  const shapes = history.slice(1).map((b, i) => {
    const prev = history[i].c;
    return { o: b.o / prev, h: b.h / prev, l: b.l / prev, c: b.c / prev };
  });
  const rnd = seededRandom(seed);
  let hitT = 0;
  let hitS = 0;
  const bars: number[] = [];
  for (let r = 0; r < replays; r++) {
    let price = entry;
    for (let k = 1; k <= horizonBars; k++) {
      const s = shapes[Math.floor(rnd() * shapes.length)];
      const hi = price * s.h;
      const lo = price * s.l;
      const stopHit = long ? lo <= stop : hi >= stop;
      const targetHit = long ? hi >= target : lo <= target;
      if (stopHit) {
        hitS++;
        bars.push(k);
        break;
      }
      if (targetHit) {
        hitT++;
        bars.push(k);
        break;
      }
      price *= s.c;
    }
  }
  bars.sort((a, b) => a - b);
  return {
    replays,
    seed,
    pTarget: hitT / replays,
    pStop: hitS / replays,
    pOpen: (replays - hitT - hitS) / replays,
    medianBarsToHit: bars.length ? bars[Math.floor(bars.length / 2)] : null,
  };
}
