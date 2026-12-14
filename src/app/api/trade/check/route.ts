import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkOrder } from "@/lib/trade/riskCheck";
import { positionSize } from "@/lib/trade/sizing";
import { tradeUser } from "@/lib/trade/http/guard";
import { UNIVERSE } from "@/lib/trade/data/twelveData";
import { minutesToHighImpact, weekEvents } from "@/lib/trade/news/calendar";

export const dynamic = "force-dynamic";

const pos = z.number().positive().finite();
const Body = z.object({
  symbol: z.string().max(12).optional(),
  side: z.enum(["buy", "sell"]),
  entry: pos,
  stop: pos,
  target: pos.optional(),
  equity: pos,
  riskPct: z.number().positive().max(10),
  valuePerPoint: pos.default(1),
  qtyStep: pos.default(1),
  rules: z.object({ maxRiskPct: z.number().positive().max(10), dailyLossLimitPct: z.number().positive().max(50), maxTradesPerDay: z.number().int().min(1).max(100), minRewardRisk: z.number().min(0).max(20) }),
  state: z.object({ realizedTodayPct: z.number().finite(), tradesToday: z.number().int().min(0), minutesSinceLastLoss: z.number().min(0).optional(), minutesToHighImpactEvent: z.number().optional() }),
}).strict();

/** Position size plus PASS/BLOCK against the trader's own limits. Pure arithmetic: nothing is stored or sent anywhere. */
export async function POST(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid order" }, { status: 400 });
  const b = parsed.data;
  if (b.entry === b.stop) return NextResponse.json({ error: "stop must differ from entry" }, { status: 400 });
  // The news window comes from the server's calendar, not from the client.
  if (b.symbol && UNIVERSE.some((u) => u.symbol === b.symbol)) {
    const next = minutesToHighImpact((await weekEvents()).events, b.symbol);
    if (next) b.state.minutesToHighImpactEvent = next.minutes;
  }
  const size = positionSize({ equity: b.equity, riskPct: b.riskPct, entry: b.entry, stop: b.stop, valuePerPoint: b.valuePerPoint, qtyStep: b.qtyStep });
  const verdict = checkOrder({ side: b.side, entry: b.entry, stop: b.stop, target: b.target, riskAmount: size.riskAtStop }, { equity: b.equity, ...b.state }, b.rules);
  if (size.qty === 0) {
    verdict.verdict = "BLOCK";
    verdict.reasons.push("با این حد ضرر حتی کوچک‌ترین حجم هم از بودجهٔ ریسک بیشتر است");
  }
  return NextResponse.json({ size, ...verdict });
}
