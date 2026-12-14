import { NextRequest, NextResponse } from "next/server";
import { tradeUser } from "@/lib/trade/http/guard";
import { TRADE_FEATURES, TRADE_LIMITS, tradeTier } from "@/lib/trade/plan";

export const dynamic = "force-dynamic";

/** The signed-in user's trade plan, limits and what Pro adds (for the badge and the upgrade card). */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const tier = tradeTier(g.user);
  return NextResponse.json({ tier, expiresAt: tier === "PRO" ? g.user.tradePlanExpiry ?? null : null, limits: TRADE_LIMITS[tier], proLimits: TRADE_LIMITS.PRO, features: TRADE_FEATURES, upgradeUrl: "/plans?category=TRADE" });
}
