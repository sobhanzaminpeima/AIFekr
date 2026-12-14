/** A closed OHLCV bar. `t` is the bar's open time in epoch milliseconds (UTC). */
export type Candle = { t: number; o: number; h: number; l: number; c: number; v?: number };

export type Side = "buy" | "sell";

export type CandleIssue = { index: number; problem: string };

/**
 * Rejects data a signal must never be built on: unsorted or duplicate times, bars from the future,
 * non-positive prices and bars whose high/low do not contain their open/close.
 */
export function validateCandles(candles: readonly Candle[], nowMs: number = Date.now()): CandleIssue[] {
  const issues: CandleIssue[] = [];
  candles.forEach((b, i) => {
    if (![b.o, b.h, b.l, b.c].every((x) => Number.isFinite(x) && x > 0)) issues.push({ index: i, problem: "non-positive or non-finite price" });
    if (b.h < Math.max(b.o, b.c) || b.l > Math.min(b.o, b.c)) issues.push({ index: i, problem: "high/low do not contain open/close" });
    if (b.t > nowMs) issues.push({ index: i, problem: "bar from the future" });
    if (i > 0 && b.t <= candles[i - 1].t) issues.push({ index: i, problem: "not strictly ascending time" });
  });
  return issues;
}
