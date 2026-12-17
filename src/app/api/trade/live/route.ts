import { NextRequest, NextResponse } from "next/server";
import { liveSnapshot } from "@/lib/trade/data/live";
import { INTERVALS, MarketDataError, UNIVERSE, type Interval } from "@/lib/trade/data/twelveData";
import { tradeUser } from "@/lib/trade/http/guard";
import { rateLimit } from "@/lib/utils/rateLimit";

export const dynamic = "force-dynamic";

/** The forming bar and the latest closed ones, for the live chart. Polled by the page; cached server-side. */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  if (!rateLimit(`trade-live:${g.user.id}`, 20, 60_000).allowed) return NextResponse.json({ error: "Rate limit" }, { status: 429 });
  const symbol = req.nextUrl.searchParams.get("symbol") || "";
  const interval = (req.nextUrl.searchParams.get("interval") || "1h") as Interval;
  if (!UNIVERSE.some((u) => u.symbol === symbol) || !(interval in INTERVALS)) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  try {
    return NextResponse.json(await liveSnapshot(symbol, interval));
  } catch (e) {
    const kind = e instanceof MarketDataError ? e.kind : "network";
    return NextResponse.json({ error: "داده زنده در دسترس نیست", kind }, { status: kind === "rate_limited" ? 429 : 503 });
  }
}
