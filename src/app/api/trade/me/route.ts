import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getServerLang } from "@/lib/i18n/server";
import { resolveOffer } from "@/lib/marketing/entryPlans";
import { tradeUser } from "@/lib/trade/http/guard";
import { TRADE_FEATURES, TRADE_LIMITS, tradeProViaPlatform, tradeTier } from "@/lib/trade/plan";

export const dynamic = "force-dynamic";
const PRO_PLAN = "TRADE_PRO";

/** The signed-in user's trade plan, limits, what Pro adds and its price in the visitor's currency, so the
 *  in-module paywall can start the checkout itself (no trip through the plans page). */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const tier = tradeTier(g.user);
  let offer: { planCode: string; period: string; minor: number; currency: string; days: number } | null = null;
  if (tier === "FREE") {
    try {
      const p = await prisma.package.findFirst({ where: { planCode: PRO_PLAN, isActive: true } });
      const o = p ? await resolveOffer(p, "monthly", await getServerLang()) : null;
      if (o && o.minor > 0) offer = { planCode: PRO_PLAN, period: o.period, minor: o.minor, currency: o.currency, days: o.days };
    } catch { offer = null; }
  }
  return NextResponse.json({ tier, expiresAt: tier === "PRO" ? (tradeProViaPlatform(g.user) ? g.user.planExpiry ?? null : g.user.tradePlanExpiry ?? null) : null, via: tier !== "PRO" ? null : /ADMIN/i.test(g.user.role ?? "") ? "admin" : tradeProViaPlatform(g.user) ? "platform" : "trade", limits: TRADE_LIMITS[tier], proLimits: TRADE_LIMITS.PRO, features: TRADE_FEATURES, offer, upgradeUrl: "/plans?category=TRADE" });
}
