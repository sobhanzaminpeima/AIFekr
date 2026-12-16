export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { tradeAccessMode } from "@/lib/trade/http/guard";
import { PLANS_INCLUDING_TRADE_PRO, tradeProViaPlatform } from "@/lib/trade/plan";

/** AIFekr Trade admin: Pro subscribers (or any user by search), counts and Trade Pro sales. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return (await requireAuth(req)) ? forbiddenResponse(req) : unauthorizedResponse(req);
  const q = new URL(req.url).searchParams;
  const page = Math.max(1, Math.floor(Number(q.get("page")) || 1));
  const limit = 20;
  const search = (q.get("search") || "").trim().slice(0, 100);
  const now = new Date();
  // Without a search the list shows Pro accounts (active and lapsed); a search finds any user to grant Pro.
  const where = search
    ? { OR: [{ name: { contains: search } }, { email: { contains: search } }, { phone: { contains: search } }] }
    : { OR: [{ tradePlan: "PRO" }, { plan: { in: [...PLANS_INCLUDING_TRADE_PRO] } }] };
  // Pro through the platform plan counts the same way the platform does (no expiry = active).
  const viaPlatform = { plan: { in: [...PLANS_INCLUDING_TRADE_PRO] }, OR: [{ planExpiry: null }, { planExpiry: { gt: now } }] };
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [users, total, active, expiring, sales] = await Promise.all([
    prisma.user.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: search ? { createdAt: "desc" } : { tradePlanExpiry: "desc" },
      select: { id: true, name: true, email: true, phone: true, role: true, tradePlan: true, tradePlanExpiry: true, plan: true, planExpiry: true, createdAt: true } }),
    prisma.user.count({ where }),
    prisma.user.count({ where: { OR: [{ tradePlan: "PRO", tradePlanExpiry: { gt: now } }, viaPlatform] } }),
    prisma.user.count({ where: { tradePlan: "PRO", tradePlanExpiry: { gt: now, lt: new Date(now.getTime() + 7 * 86_400_000) } } }),
    prisma.payment.findMany({ where: { status: "SUCCESS", plan: { startsWith: "TRADE_" }, createdAt: { gte: since } }, select: { gateway: true } }),
  ]);
  // Sales count per gateway (amount units differ by gateway, so no summed revenue here).
  const byGateway: Record<string, number> = {};
  for (const p of sales) byGateway[p.gateway] = (byGateway[p.gateway] || 0) + 1;
  return NextResponse.json({
    users: users.map((u) => { const platform = tradeProViaPlatform(u, now.getTime()); const own = u.tradePlan === "PRO" && !!u.tradePlanExpiry && u.tradePlanExpiry > now; return { ...u, proActive: platform || own, proVia: platform ? "platform" : own ? "trade" : null }; }),
    total, totalPages: Math.max(1, Math.ceil(total / limit)),
    stats: { activePro: active, expiringIn7Days: expiring, sales30d: sales.length, salesByGateway30d: byGateway, access: tradeAccessMode(), moduleEnabled: process.env.TRADE_MODULE_ENABLED === "1" },
  });
}
