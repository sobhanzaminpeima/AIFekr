import { prisma } from "@/lib/db/prisma";
import type { Prisma } from "@prisma/client";

/**
 * Who an admin SMS goes to. Picked users, typed numbers, or a segment of
 * customers who have a mobile number. Only Iranian mobile numbers (09xxxxxxxxx)
 * are ever used; any other number is left out and counted. Customers who opted
 * out of marketing (unsubscribed, or suppressed on any follow-up channel),
 * admins and blocked accounts are always left out of user and segment sends,
 * matching the phone export's rule.
 */
export const MAX_RECIPIENTS = 5000;
/** Most recipients one day's admin sends may reach in total (rolling 24 h). */
export const DEFAULT_DAILY_CAP = 5000;
export const dailyCap = () => {
  const n = Number(process.env.ADMIN_SMS_DAILY_CAP);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_DAILY_CAP;
};

export type Audience =
  | { type: "users"; userIds: string[] }
  | { type: "phones"; phones: string[] }
  | { type: "segment"; segment: Segment };

export type Segment = {
  plans?: string[];
  /** "paid": at least one successful payment; "unpaid": none. */
  paid?: "paid" | "unpaid";
  /** Signed up within the last N days. */
  signedUpWithinDays?: number;
  languages?: string[];
  /** Only customers who gave marketing consent. */
  consentedOnly?: boolean;
  /** Only customers whose credit balance has run out (0 or below). */
  zeroCredits?: boolean;
  /** Where they are with the free CRM trial. */
  crm?: "trial" | "ending" | "ended" | "bought";
};

/** Why people were left out of a send, so the admin can see the list is what they expect. */
export type Reasons = {
  /** Not an Iranian mobile number (empty, foreign or malformed). */
  invalid: number;
  /** The same number appeared more than once. */
  duplicate: number;
  /** Unsubscribed from marketing or suppressed on a follow-up channel. */
  optedOut: number;
  /** Picked user is an admin, blocked or no longer exists. */
  excluded: number;
};

/** Iranian mobile in the form the provider takes (09xxxxxxxxx), or null. */
export function normalizeMobile(raw: string): string | null {
  const d = raw.replace(/[\s-]/g, "").replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
  if (/^09\d{9}$/.test(d)) return d;
  if (/^\+989\d{9}$/.test(d)) return "0" + d.slice(3);
  if (/^989\d{9}$/.test(d)) return "0" + d.slice(2);
  if (/^9\d{9}$/.test(d)) return "0" + d;
  return null;
}

export function segmentWhere(s: Segment, now = new Date()): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [
    { role: "USER", isBlocked: false, phone: { not: null } },
    { OR: [{ growthProfile: null }, { growthProfile: { unsubscribedAt: null } }] },
    { followupSuppressions: { none: {} } },
  ];
  if (s.plans?.length) and.push({ plan: { in: s.plans } });
  if (s.paid === "paid") and.push({ payments: { some: { status: "SUCCESS" } } });
  if (s.paid === "unpaid") and.push({ payments: { none: { status: "SUCCESS" } } });
  if (s.signedUpWithinDays && s.signedUpWithinDays > 0) and.push({ createdAt: { gte: new Date(now.getTime() - s.signedUpWithinDays * 864e5) } });
  if (s.languages?.length) and.push({ language: { in: s.languages } });
  if (s.zeroCredits) and.push({ credits: { lte: 0 } });
  if (s.consentedOnly) and.push({ growthProfile: { marketingConsent: true } });
  return { AND: and };
}

const noReasons = (): Reasons => ({ invalid: 0, duplicate: 0, optedOut: 0, excluded: 0 });

/** Distinct valid numbers for the audience, capped at MAX_RECIPIENTS + 1 so callers can refuse oversized sends. */
export async function resolveAudience(a: Audience): Promise<{ mobiles: string[]; skipped: number; reasons: Reasons }> {
  const reasons = noReasons();
  let raw: (string | null)[] = [];
  if (a.type === "phones") raw = a.phones;
  else if (a.type === "users") {
    const ids = [...new Set(a.userIds)].slice(0, MAX_RECIPIENTS + 1);
    const rows = await prisma.user.findMany({
      where: { id: { in: ids }, role: "USER", isBlocked: false },
      select: { phone: true, growthProfile: { select: { unsubscribedAt: true } }, _count: { select: { followupSuppressions: true } } },
      take: MAX_RECIPIENTS + 1,
    });
    reasons.excluded = Math.max(0, ids.length - rows.length);
    for (const u of rows) {
      if (u.growthProfile?.unsubscribedAt || u._count.followupSuppressions > 0) reasons.optedOut++;
      else raw.push(u.phone);
    }
  } else {
    const inCrm = a.segment.crm ? [{ id: { in: await (await import("@/lib/crm/trialSms")).crmSegmentUserIds(a.segment.crm) } }] : [];
    const users = await prisma.user.findMany({ where: { AND: [segmentWhere(a.segment), ...inCrm] }, select: { phone: true }, take: MAX_RECIPIENTS + 1 });
    raw = users.map((u) => u.phone);
  }
  const seen = new Set<string>();
  for (const r of raw) {
    const m = r ? normalizeMobile(r) : null;
    if (!m) reasons.invalid++;
    else if (seen.has(m)) reasons.duplicate++;
    else seen.add(m);
  }
  const mobiles = [...seen];
  return { mobiles, skipped: reasons.invalid + reasons.duplicate + reasons.optedOut + reasons.excluded, reasons };
}

/** 0912***4567: enough for an admin to check the list without exposing it. */
export const maskMobile = (m: string) => m.slice(0, 4) + "***" + m.slice(-4);

export type AudienceStats = {
  /** Active customers (not admins, not blocked). */
  customers: number;
  /** Customers who have any number saved. */
  withNumber: number;
  /** Distinct Iranian mobile numbers among them. */
  iranian: number;
  /** A number is saved but it is not an Iranian mobile. */
  notIranian: number;
  /** Iranian numbers that opted out of marketing or are suppressed. */
  optedOut: number;
  /** Iranian numbers an admin SMS can reach today. */
  reachable: number;
  /** Of those, how many gave marketing consent. */
  consented: number;
  /** Reachable customers whose credit balance is 0 or below. */
  zeroCredit: number;
};

/** The size of each audience, from real rows only. */
export async function audienceStats(): Promise<AudienceStats> {
  const users = await prisma.user.findMany({
    where: { role: "USER", isBlocked: false },
    select: { phone: true, credits: true, growthProfile: { select: { marketingConsent: true, unsubscribedAt: true } }, _count: { select: { followupSuppressions: true } } },
    take: 100000,
  });
  const iranian = new Set<string>(), reachable = new Set<string>(), consented = new Set<string>(), zeroCredit = new Set<string>(), optedOut = new Set<string>();
  let withNumber = 0, notIranian = 0;
  for (const u of users) {
    if (!u.phone) continue;
    withNumber++;
    const m = normalizeMobile(u.phone);
    if (!m) { notIranian++; continue; }
    iranian.add(m);
    if (u.growthProfile?.unsubscribedAt || u._count.followupSuppressions > 0) { optedOut.add(m); continue; }
    reachable.add(m);
    if (u.credits <= 0) zeroCredit.add(m);
    if (u.growthProfile?.marketingConsent) consented.add(m);
  }
  return { customers: users.length, withNumber, iranian: iranian.size, notIranian, optedOut: optedOut.size, reachable: reachable.size, consented: consented.size, zeroCredit: zeroCredit.size };
}

/** Recipients already reached by admin and CRM trial sends in the last 24 hours, against the daily cap. */
export async function smsQuota(now = new Date()) {
  const since = new Date(now.getTime() - 864e5);
  const [r, automatic] = await Promise.all([
    prisma.smsBroadcast.aggregate({ where: { createdAt: { gte: since }, status: { not: "failed" } }, _sum: { recipients: true } }),
    prisma.crmTrialSms.count({ where: { sentAt: { gte: since } } }),
  ]);
  const used = (r._sum.recipients ?? 0) + automatic;
  const cap = dailyCap();
  return { used, cap, remaining: Math.max(0, cap - used) };
}
