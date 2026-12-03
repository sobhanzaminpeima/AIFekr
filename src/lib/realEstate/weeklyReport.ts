/**
 * Real Estate OS P3 — Business Doctor weekly report (spec §12: "weekly reports, trend comparisons with clear
 * denominators, source attribution, data freshness and distinction between recorded outcomes and estimates").
 * Rule-based from the caller's own scoped data: no model call, no cost, nothing sent. A metric that cannot be
 * computed for this caller is omitted, never invented. Money is never summed across currencies.
 */
import { prisma } from "@/lib/db/prisma";
import type { RealEstateContext } from "./context";
import { contactScope } from "./context";

const DAY = 86_400_000;

export type MetricKind = "recorded" | "estimate";
export interface Window { from: string; to: string }
export interface Trend { current: number; previous: number; delta: number; changePct: number | null; baseline: "ok" | "no_baseline" }
export interface CountMetric { code: string; kind: MetricKind; unit: "count"; trend: Trend; source: string; href: string }
export interface RateMetric {
  code: string; kind: MetricKind; unit: "percent";
  current: { numerator: number; denominator: number; percent: number | null };
  previous: { numerator: number; denominator: number; percent: number | null };
  deltaPoints: number | null; source: string; href: string;
}
export interface MoneyMetric { code: string; kind: MetricKind; unit: "money"; byCurrency: { currency: string; current: number; previous: number | null }[]; source: string; href: string; window?: Window }
export type Metric = CountMetric | RateMetric | MoneyMetric;
export interface WeeklyReport { generatedAt: string; timezone: string; current: Window; previous: Window; metrics: Metric[]; omitted: string[] }

/**
 * Metrics that reveal team-wide activity or earnings. Restricted agents get them omitted rather than a
 * team total (same rule as the daily briefing), and the response lists them under `omitted`.
 */
export const TEAM_WIDE = ["conversations_started", "first_reply_rate", "commission_received", "commission_expected"] as const;

/** Two back-to-back 7-day windows ending at `now`: current = [now-7d, now), previous = [now-14d, now-7d). Pure. */
export function weekWindows(now: Date): { current: { from: Date; to: Date }; previous: { from: Date; to: Date } } {
  const mid = new Date(now.getTime() - 7 * DAY);
  return { current: { from: mid, to: now }, previous: { from: new Date(now.getTime() - 14 * DAY), to: mid } };
}

/** Week-over-week change. No % when last week was zero (a growth % from nothing would be invented). Pure. */
export function trend(current: number, previous: number): Trend {
  const baseline = previous > 0 ? "ok" : "no_baseline";
  return { current, previous, delta: current - previous, changePct: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null, baseline };
}

/** A rate keeps its numerator and denominator; an empty denominator gives null, not 0%. Pure. */
export function rate(numerator: number, denominator: number) {
  return { numerator, denominator, percent: denominator > 0 ? Math.round((numerator / denominator) * 100) : null };
}

/** Sums amounts per currency (never across currencies); rows without a currency are dropped. Pure. */
export function sumByCurrency(rows: { amount: number; currency: string | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const c = (r.currency ?? "").trim().toUpperCase();
    if (!c || !Number.isFinite(r.amount)) continue;
    out.set(c, Math.round(((out.get(c) ?? 0) + r.amount) * 100) / 100);
  }
  return out;
}

/** Joins current/previous per-currency totals into one sorted list. Pure. */
export function mergeCurrencies(cur: Map<string, number>, prev: Map<string, number> | null) {
  const keys = [...new Set([...cur.keys(), ...(prev ? prev.keys() : [])])].sort();
  return keys.map((currency) => ({ currency, current: cur.get(currency) ?? 0, previous: prev ? prev.get(currency) ?? 0 : null }));
}

export async function buildWeeklyReport(ctx: RealEstateContext, now = new Date()): Promise<WeeklyReport> {
  const scope = contactScope(ctx);
  const restricted = ctx.crm.isAgentRestricted;
  const me = ctx.crm.actingUserId;
  const w = weekWindows(now);
  const iso = (d: Date) => d.toISOString();
  const inW = (k: "current" | "previous") => ({ gte: w[k].from, lt: w[k].to });
  const biz = await prisma.businessWorkspace.findUnique({ where: { id: scope.businessId }, select: { timezone: true } });

  const leads = (k: "current" | "previous", extra: object = {}) =>
    prisma.crmContact.count({ where: { ...scope, ...(restricted ? { assignedToId: me } : {}), ...extra, createdAt: inW(k) } });
  const viewings = (k: "current" | "previous") =>
    prisma.propertyViewing.count({ where: { property: scope, ...(restricted ? { assignedToId: me } : {}), status: "completed", scheduledAt: inW(k) } });
  const won = (k: "current" | "previous") =>
    prisma.crmDeal.count({ where: { ...scope, ...(restricted ? { ownerId: me } : {}), status: "won", wonAt: inW(k) } });

  const [l0, l1, p0, p1, v0, v1, d0, d1] = await Promise.all([
    leads("current"), leads("previous"),
    leads("current", { source: "public_form" }), leads("previous", { source: "public_form" }),
    viewings("current"), viewings("previous"), won("current"), won("previous"),
  ]);
  const metrics: Metric[] = [
    { code: "new_leads", kind: "recorded", unit: "count", trend: trend(l0, l1), source: "CrmContact.createdAt", href: "/crm?tab=contacts" },
    { code: "new_public_leads", kind: "recorded", unit: "count", trend: trend(p0, p1), source: "CrmContact(source=public_form).createdAt", href: "/crm?tab=contacts" },
    { code: "viewings_completed", kind: "recorded", unit: "count", trend: trend(v0, v1), source: "PropertyViewing(status=completed).scheduledAt", href: "/crm?tab=viewings" },
    { code: "deals_won", kind: "recorded", unit: "count", trend: trend(d0, d1), source: "CrmDeal(status=won).wonAt", href: "/crm?tab=deals" },
  ];

  if (!restricted) {
    const convs = (k: "current" | "previous") => prisma.inboxConversation.findMany({
      where: { businessId: scope.businessId, ownerUserId: scope.userId, createdAt: inW(k) },
      select: { _count: { select: { messages: { where: { direction: "out", status: { in: ["approved", "sent"] } } } } } },
    });
    const received = (k: "current" | "previous") => prisma.dealCommissionMilestone.findMany({
      where: { businessId: scope.businessId, workspaceUserId: scope.userId, status: "received", receivedAt: inW(k) }, select: { amount: true, currency: true },
    });
    const in30 = new Date(now.getTime() + 30 * DAY);
    const [c0, c1, r0, r1, expected] = await Promise.all([
      convs("current"), convs("previous"), received("current"), received("previous"),
      prisma.dealCommissionMilestone.findMany({
        where: { businessId: scope.businessId, workspaceUserId: scope.userId, status: { in: ["expected", "invoiced"] }, dueDate: { gte: now, lt: in30 } },
        select: { amount: true, currency: true },
      }),
    ]);
    const replied = (rows: typeof c0) => rows.filter((r) => r._count.messages > 0).length;
    const cur = rate(replied(c0), c0.length), prev = rate(replied(c1), c1.length);
    metrics.push(
      { code: "conversations_started", kind: "recorded", unit: "count", trend: trend(c0.length, c1.length), source: "InboxConversation.createdAt", href: "/crm?tab=inbox" },
      { code: "first_reply_rate", kind: "recorded", unit: "percent", current: cur, previous: prev,
        deltaPoints: cur.percent !== null && prev.percent !== null ? cur.percent - prev.percent : null,
        source: "InboxConversation(created in window) with ≥1 outbound message approved or sent / conversations created", href: "/crm?tab=inbox" },
      { code: "commission_received", kind: "recorded", unit: "money", byCurrency: mergeCurrencies(sumByCurrency(r0), sumByCurrency(r1)),
        source: "DealCommissionMilestone(status=received).receivedAt", href: "/crm?tab=commission" },
      { code: "commission_expected", kind: "estimate", unit: "money", byCurrency: mergeCurrencies(sumByCurrency(expected), null),
        source: "DealCommissionMilestone(status=expected|invoiced, due in next 30d) — not yet received", href: "/crm?tab=commission",
        window: { from: iso(now), to: iso(in30) } },
    );
  }
  return {
    generatedAt: iso(now), timezone: biz?.timezone ?? "UTC",
    current: { from: iso(w.current.from), to: iso(w.current.to) }, previous: { from: iso(w.previous.from), to: iso(w.previous.to) },
    metrics, omitted: restricted ? [...TEAM_WIDE] : [],
  };
}
