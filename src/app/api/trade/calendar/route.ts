import { NextRequest, NextResponse } from "next/server";
import { UNIVERSE } from "@/lib/trade/data/twelveData";
import { tradeUser } from "@/lib/trade/http/guard";
import { eventsFor, minutesToHighImpact, weekEvents } from "@/lib/trade/news/calendar";

export const dynamic = "force-dynamic";

/** This week's medium/high-impact events for a symbol's currencies, and the nearest high-impact one. */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const symbol = req.nextUrl.searchParams.get("symbol") || "";
  if (!UNIVERSE.some((u) => u.symbol === symbol)) return NextResponse.json({ error: "unknown symbol" }, { status: 400 });
  const { events, fetchedAt, stale } = await weekEvents();
  const now = Date.now();
  return NextResponse.json({ symbol, events: eventsFor(events, symbol), next: minutesToHighImpact(events, symbol, now), fetchedAt, stale, source: "ForexFactory", now });
}
