export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { remindCrmTrials } from "@/lib/crm/trial";
import { sendEventSms } from "@/lib/sms/events";

const DAY = 24 * 3600 * 1000;
/** Warn this many days before the subscription ends. */
const WARN_DAYS = 3;
/** Only recently ended plans: the first run never messages long-expired accounts. */
const EXPIRED_WINDOW = 2 * DAY;

/**
 * Hourly (crontab, shared secret). SMS reminders for the main subscription
 * (User.plan / planExpiry): once WARN_DAYS before it ends and once when it has
 * ended. Each reminder is sent once per expiry date (see sendEventSms dedupe),
 * so a renewal that moves planExpiry gets its own reminders later.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const now = Date.now();
  const users = await prisma.user.findMany({
    where: { isBlocked: false, phone: { not: null }, plan: { not: "FREE" }, planExpiry: { gt: new Date(now - EXPIRED_WINDOW), lt: new Date(now + WARN_DAYS * DAY) } },
    select: { id: true, phone: true, plan: true, planExpiry: true },
    take: 500,
  });
  const names = new Map((await prisma.package.findMany({ where: { planCode: { in: [...new Set(users.map((u) => u.plan))] } }, select: { planCode: true, name: true } })).map((p) => [p.planCode, p.name]));
  const result = { checked: users.length, expiring: 0, expired: 0 };
  for (const u of users) {
    const end = u.planExpiry!.getTime();
    const label = names.get(u.plan) || "آی‌فکر";
    const key = `${u.id}:${u.planExpiry!.toISOString()}`;
    if (end > now) {
      const days = Math.max(1, Math.ceil((end - now) / DAY));
      if (await sendEventSms("plan_expiring", u.phone, [label, days.toLocaleString("fa-IR")], key)) result.expiring++;
    } else if (await sendEventSms("plan_expired", u.phone, [label], key)) result.expired++;
  }
  // Same hourly run: the free CRM trials that end within 24 hours (in-app notice and email, no SMS).
  const crmTrials = await remindCrmTrials().catch((e) => { console.error("[crm-trial] reminders failed:", e); return null; });
  return NextResponse.json({ ...result, crmTrials });
}
