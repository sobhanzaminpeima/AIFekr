export const dynamic = "force-dynamic";
export const maxDuration = 300;

import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { INTERVALS, UNIVERSE, type Interval } from "@/lib/trade/data/twelveData";
import { refreshCandles } from "@/lib/trade/data/store";

let running = false;

/**
 * Keeps stored candles current so pages and backtests read the DB, not the vendor.
 * Crontab: every 15 minutes, `?interval=1h`; once a day, `?interval=1day`.
 * Calls are spaced (TRADE_CRON_SPACING_MS, default 8 s) to stay under the Twelve Data per-minute limit.
 * Does nothing while the module is off or no key is set; reports counts and safe error text only.
 */
export async function POST(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ code: "UNAUTHORIZED" }, { status: 401 });
  if (process.env.TRADE_MODULE_ENABLED !== "1") return NextResponse.json({ skipped: "module off" });
  if (!process.env.TWELVE_DATA_API_KEY) return NextResponse.json({ skipped: "no data key" });
  const interval = (req.nextUrl.searchParams.get("interval") || "1h") as Interval;
  if (!(interval in INTERVALS)) return NextResponse.json({ error: "bad interval" }, { status: 400 });
  if (running) return NextResponse.json({ skipped: "already running" });
  running = true;
  const spacing = Math.max(0, Number(process.env.TRADE_CRON_SPACING_MS ?? 8000) || 0);
  const report: Record<string, number | string> = {};
  try {
    for (const [i, u] of UNIVERSE.entries()) {
      if (i > 0 && spacing) await new Promise((r) => setTimeout(r, spacing));
      try {
        report[u.symbol] = await refreshCandles(u.symbol, interval);
      } catch (e) {
        report[u.symbol] = `error: ${(e instanceof Error ? e.message : "failed").replace(/apikey=[^&\s]+/gi, "apikey=***").slice(0, 120)}`;
      }
    }
  } finally {
    running = false;
  }
  return NextResponse.json({ interval, report });
}
