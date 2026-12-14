import { NextRequest, NextResponse } from "next/server";
import { TRADE_DISCLAIMER_FA, PAPER_LABEL_FA } from "@/lib/trade/disclaimer";
import { dataAgeMinutes, loadCandles } from "@/lib/trade/data/store";
import { INTERVALS, UNIVERSE, type Interval } from "@/lib/trade/data/twelveData";
import { tradeUser } from "@/lib/trade/http/guard";

export const dynamic = "force-dynamic";

/** Watchlist (no symbol) or one symbol's stored bars and how old they are. */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const symbol = req.nextUrl.searchParams.get("symbol");
  const interval = (req.nextUrl.searchParams.get("interval") || "1h") as Interval;
  if (!(interval in INTERVALS)) return NextResponse.json({ error: "bad interval" }, { status: 400 });
  if (!symbol) {
    const rows = await Promise.all(
      UNIVERSE.map(async (u) => {
        const bars = await loadCandles(u.symbol, interval, 21);
        const last = bars.at(-1);
        const prev = bars.at(-2);
        return { ...u, last: last?.c ?? null, changePct: last && prev ? (last.c / prev.c - 1) * 100 : null, spark: bars.map((b) => b.c), asOf: last ? new Date(last.t).toISOString() : null };
      }),
    );
    return NextResponse.json({ universe: rows, intervals: Object.keys(INTERVALS), disclaimer: TRADE_DISCLAIMER_FA, paperLabel: PAPER_LABEL_FA });
  }
  if (!UNIVERSE.some((u) => u.symbol === symbol)) return NextResponse.json({ error: "unknown symbol" }, { status: 400 });
  const [candles, ageMin] = await Promise.all([loadCandles(symbol, interval, 300), dataAgeMinutes(symbol, interval)]);
  return NextResponse.json({ symbol, interval, candles, ageMin, source: "Twelve Data" });
}
