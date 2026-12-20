import { INTERVALS, type Interval } from "@/lib/trade/data/twelveData";

/** Minutes allowed past one bar before stored data counts as old. */
export const SAFE_MARGIN_MIN = 15;

const MINUTES: Record<string, number> = { "1min": 1, "5min": 5, "15min": 15, "30min": 30, "1h": 60, "4h": 240, "1day": 1440 };

/**
 * ageMin is measured from the newest bar's open time (dataAgeMinutes). That bar
 * is current until it closes, so data is old once the age passes two bar
 * lengths plus the margin. Signals built on old data are never published.
 */
export function isStale(ageMin: number | null, interval: Interval | string): boolean {
  if (ageMin == null || !Number.isFinite(ageMin)) return true;
  const bar = MINUTES[interval] ?? (interval in INTERVALS ? 60 : 60);
  return ageMin > bar * 2 + SAFE_MARGIN_MIN;
}
