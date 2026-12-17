import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { loadCandles, trailingContiguous } from "@/lib/trade/data/store";
import { INTERVALS, UNIVERSE, type Interval } from "@/lib/trade/data/twelveData";
import { tradeUser } from "@/lib/trade/http/guard";
import { timeMachine } from "@/lib/trade/simulator";
import { rateLimit } from "@/lib/utils/rateLimit";
import { TRADE_LIMITS, tradeTier } from "@/lib/trade/plan";

export const dynamic = "force-dynamic";

const pos = z.number().positive().finite();
const Body = z.object({ symbol: z.string(), interval: z.string(), side: z.enum(["buy", "sell"]), entry: pos, stop: pos, target: pos, horizonBars: z.number().int().min(1).max(200).default(24) }).strict();

/** The Time Machine: 10,000 replays from the instrument's own recent bars. A reality check, not a prediction. */
export async function POST(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  if (!rateLimit(`trade-sim:${g.user.id}`, 30, 60_000).allowed) return NextResponse.json({ error: "Rate limit" }, { status: 429 });
  const tier = tradeTier(g.user);
  if (!rateLimit(`trade-sim-day:${tier}:${g.user.id}`, TRADE_LIMITS[tier].simulatePerDay, 24 * 3_600_000).allowed) return NextResponse.json({ error: tier === "FREE" ? "۵ بار ماشین زمان رایگان امروز تمام شد؛ با Trade Pro محدودیت عملی ندارد." : "سقف امروز پر شده است", code: tier === "FREE" ? "TRADE_UPGRADE" : "LIMIT" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !(parsed.data.interval in INTERVALS) || !UNIVERSE.some((u) => u.symbol === parsed.data.symbol)) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  const b = parsed.data;
  const history = trailingContiguous(await loadCandles(b.symbol, b.interval as Interval, 300), b.interval as Interval);
  try {
    return NextResponse.json(timeMachine({ history, side: b.side, entry: b.entry, stop: b.stop, target: b.target, horizonBars: b.horizonBars }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "simulation failed" }, { status: 409 });
  }
}
