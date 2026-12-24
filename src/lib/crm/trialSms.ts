import { randomBytes } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { isBusinessBundle } from "@/lib/plans/business";
import { dailyCap, maskMobile, normalizeMobile, smsQuota } from "@/lib/sms/audience";
import { sendSingleSms } from "@/lib/sms/send";
import { getWelcomeSettings, welcomeText } from "@/lib/sms/welcome";
import { TRIAL_SMS_SETTING } from "@/lib/sms/trialSetting";

/**
 * Four automatic SMS around the free CRM trial, every one off until an admin
 * turns it on. Each account gets each step at most once (the CrmTrialSms row is
 * created before sending), only between 9:00 and 21:00 in Tehran, and nothing
 * more once it has bought. Steps 2 to 4 need the separate SMS consent.
 */
const MIN = 60_000, HOUR = 60 * MIN;
const STOP = "لغو۱۱";
export const TRIAL_SMS = {
  "1": { step: 1, text: `{name} عزیز، CRM شما ۳ روز رایگان باز شد. اولین مشتری‌ات را اضافه کن تا بگوید امروز اول سراغ کی بروی: aifekr.com/crm ${STOP}` },
  "2a": { step: 2, text: `{name} عزیز، فقط یک اسم و شماره وارد کن؛ CRM پیگیری‌اش را یادت می‌اندازد. کمتر از یک دقیقه: aifekr.com/crm ${STOP}` },
  "2b": { step: 2, text: `{name} عزیز، {n} مشتری در CRM داری. ببین امروز اول به کدامشان زنگ بزنی: aifekr.com/crm ${STOP}` },
  "3": { step: 3, text: `{name} عزیز، فردا ۳ روز رایگانت تمام می‌شود. برای اینکه ثبت مشتری و پیگیری‌هایت متوقف نشود، پلنت را انتخاب کن: aifekr.com/crm ${STOP}` },
  "4": { step: 4, text: `{name} عزیز، اطلاعات CRM تو سر جایش است و پاک نشده. اگر فقط یک مشتری را از دست ندهی، ارزشش را دارد. ادامه بده: aifekr.com/crm ${STOP}` },
} as const;
export type TrialSmsId = keyof typeof TRIAL_SMS;
export const TRIAL_SMS_IDS = Object.keys(TRIAL_SMS) as TrialSmsId[];

const item = (id: TrialSmsId) => z.object({ enabled: z.boolean().default(false), text: z.string().trim().min(10).max(400).default(TRIAL_SMS[id].text) }).strict().default({ enabled: false, text: TRIAL_SMS[id].text });
const schema = z.object({ "1": item("1"), "2a": item("2a"), "2b": item("2b"), "3": item("3"), "4": item("4") }).strict();
export type TrialSmsSettings = z.infer<typeof schema>;

export async function getTrialSmsSettings(): Promise<TrialSmsSettings> {
  const row = await prisma.siteSetting.findUnique({ where: { key: TRIAL_SMS_SETTING } }).catch(() => null);
  try { return schema.parse(row ? JSON.parse(row.value) : {}); } catch { return schema.parse({}); }
}
export async function saveTrialSmsSettings(input: unknown): Promise<TrialSmsSettings> {
  const next = schema.parse(input);
  await prisma.siteSetting.upsert({ where: { key: TRIAL_SMS_SETTING }, create: { key: TRIAL_SMS_SETTING, value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  return next;
}

/** Tehran is UTC+3:30 all year. */
const tehran = (d: Date) => new Date(d.getTime() + 3.5 * HOUR);
export function isSendingHour(now: Date): boolean {
  const h = tehran(now).getUTCHours();
  return h >= 9 && h < 21;
}

/**
 * The step whose time it is. Every step also has an end, so a night, an outage
 * or a switch turned on late never sends something that is no longer true:
 * step 3 stops when the trial does, step 4 two days after its time.
 */
export function dueStep(trial: { startedAt: Date; expiresAt: Date }, now: Date): 1 | 2 | 3 | 4 | null {
  const t = now.getTime(), start = trial.startedAt.getTime(), end = trial.expiresAt.getTime();
  if (t >= end + 24 * HOUR) return t < end + 72 * HOUR ? 4 : null;
  if (t >= end) return null;
  if (t >= end - 24 * HOUR) return 3;
  if (t >= start + 24 * HOUR) return 2;
  return t >= start + 10 * MIN ? 1 : null;
}

/** Our own check accounts: shown to the admin, never counted. */
export function isTestAccount(u: { name?: string | null; email?: string | null }): boolean {
  return /@(example\.(com|org|net)|[^@]*\.(test|invalid|example))$/i.test(u.email ?? "") || /^\s*(تست|test|qa)(?![\p{L}\p{N}])/iu.test(u.name ?? "");
}

type Payment = { userId: string; plan: string; createdAt: Date };
type Account = { id: string; crmPlan: string; crmPlanExpiry: Date | null };
const isCrmPayment = (p: Payment) => p.plan.startsWith("CRM_") || isBusinessBundle(p.plan);
/** Paid for the CRM since the trial began, or was given a CRM plan that is not the trial's own. */
function hasBought(trial: { startedAt: Date | null; expiresAt: Date | null }, user: Account, payments: Payment[]): boolean {
  if (payments.some((p) => p.userId === user.id && isCrmPayment(p) && (!trial.startedAt || p.createdAt >= trial.startedAt))) return true;
  return user.crmPlan !== "NONE" && user.crmPlanExpiry?.getTime() !== trial.expiresAt?.getTime();
}
const successPayments = (userIds: string[]) => prisma.payment.findMany({ where: { userId: { in: userIds }, status: "SUCCESS" }, select: { userId: true, plan: true, createdAt: true } });
/** Real customers only: sample and test records do not count. */
async function contactCounts(userIds: string[]): Promise<Map<string, number>> {
  const rows = await prisma.crmContact.groupBy({ by: ["userId"], where: { userId: { in: userIds }, isTest: false }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.userId ?? "", r._count._all]));
}

async function stopCode(userId: string): Promise<string> {
  const row = await prisma.crmTrial.findUniqueOrThrow({ where: { userId }, select: { smsCode: true } });
  if (row.smsCode) return row.smsCode;
  await prisma.crmTrial.updateMany({ where: { userId, smsCode: null }, data: { smsCode: randomBytes(6).toString("base64url") } });
  return (await prisma.crmTrial.findUniqueOrThrow({ where: { userId }, select: { smsCode: true } })).smsCode!;
}

/** The stop link is added here, so an edited text can never lose it. */
export function trialSmsText(template: string, v: { name: string | null; contacts: number; code: string }): string {
  return `${welcomeText(template, v.name).replace(/\{n\}/g, v.contacts.toLocaleString("fa-IR"))}\nلغو پیامک: aifekr.com/api/x/${v.code}`;
}

export type TrialSmsRun = { skipped?: "off" | "night" | "daily_cap"; checked: number; sent: number; failed: number };

/** Every few minutes. `send` is replaced in tests. */
export async function runTrialSms({ now = new Date(), send = sendSingleSms, userIds }: { now?: Date; send?: (mobile: string, text: string) => Promise<boolean>; userIds?: string[] } = {}): Promise<TrialSmsRun> {
  const result: TrialSmsRun = { checked: 0, sent: 0, failed: 0 };
  const settings = await getTrialSmsSettings();
  if (!TRIAL_SMS_IDS.some((id) => settings[id].enabled)) return { ...result, skipped: "off" };
  if (!isSendingHour(now)) return { ...result, skipped: "night" };

  const trials = await prisma.crmTrial.findMany({
    where: { ...(userIds ? { userId: { in: userIds } } : {}), denied: null, smsStoppedAt: null, startedAt: { lte: now }, expiresAt: { gt: new Date(now.getTime() - 72 * HOUR) } },
    orderBy: { startedAt: "asc" }, take: 2000,
  });
  const ids = trials.map((t) => t.userId);
  const [users, payments, contacts, done, welcomed] = await Promise.all([
    // The same people an admin SMS may reach: no admins, blocked accounts or anyone who opted out.
    prisma.user.findMany({
      where: { id: { in: ids }, role: "USER", isBlocked: false, phone: { not: null }, OR: [{ growthProfile: null }, { growthProfile: { unsubscribedAt: null } }], followupSuppressions: { none: {} } },
      select: { id: true, name: true, firstName: true, phone: true, crmPlan: true, crmPlanExpiry: true },
    }),
    successPayments(ids), contactCounts(ids),
    prisma.crmTrialSms.findMany({ where: { userId: { in: ids } }, select: { userId: true, step: true } }),
    prisma.auditLog.findMany({ where: { action: "sms.welcome", targetId: { in: ids } }, select: { targetId: true } }),
  ]);
  const byId = new Map(users.map((u) => [u.id, u])), sentBefore = new Set(done.map((d) => `${d.userId}:${d.step}`)), gotWelcome = new Set(welcomed.map((w) => w.targetId));
  let left = (await smsQuota(now)).remaining;

  for (const trial of trials) {
    const user = byId.get(trial.userId), step = dueStep({ startedAt: trial.startedAt!, expiresAt: trial.expiresAt! }, now);
    if (!user || !step || sentBefore.has(`${user.id}:${step}`)) continue;
    if (step > 1 && !trial.smsConsentAt) continue;
    if (step === 1 && gotWelcome.has(user.id)) continue;
    const count = contacts.get(user.id) ?? 0;
    const id: TrialSmsId = step === 2 ? (count ? "2b" : "2a") : (String(step) as "1" | "3" | "4");
    const mobile = normalizeMobile(user.phone!);
    if (!settings[id].enabled || !mobile) continue;
    result.checked++;
    if (hasBought(trial, user, payments)) continue;
    if (left <= 0) { result.skipped = "daily_cap"; break; }
    const code = await stopCode(user.id);
    // Asked again right before sending: a purchase or a stop may have come in during this run.
    const [fresh, paid, stopped] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: { id: true, crmPlan: true, crmPlanExpiry: true } }), successPayments([user.id]),
      prisma.crmTrial.findUnique({ where: { userId: user.id }, select: { smsStoppedAt: true } }),
    ]);
    if (!fresh || hasBought(trial, fresh, paid) || stopped?.smsStoppedAt) continue;
    // Recorded first, unique per account and step: a retry or an overlapping run can never send twice.
    const row = await prisma.$transaction([
      prisma.crmTrialSms.create({ data: { userId: user.id, step, variant: id, sentAt: now } }),
      prisma.auditLog.create({ data: { actorId: "SYSTEM", action: `sms.crm_trial_${step}`, targetId: user.id, metadata: JSON.stringify({ variant: id }) } }),
    ]).then((r) => r[0], (e) => { if ((e as { code?: string }).code === "P2002") return null; throw e; });
    if (!row) continue;
    left--;
    // Held back overnight, the third one can go out on the last day itself: then "tomorrow" would be wrong.
    const endsToday = step === 3 && tehran(now).toISOString().slice(0, 10) === tehran(trial.expiresAt!).toISOString().slice(0, 10);
    const accepted = await send(mobile, trialSmsText(endsToday ? settings[id].text.replace("فردا", "امروز") : settings[id].text, { name: user.firstName || user.name, contacts: count, code })).catch(() => false);
    await prisma.crmTrialSms.update({ where: { id: row.id }, data: { accepted } });
    if (accepted) result.sent++; else result.failed++;
  }
  return result;
}

/** The CRM was opened: credited to every SMS of the last 24 hours that has no visit yet. */
export async function markCrmVisit(userId: string, now = new Date()): Promise<void> {
  const where = { userId, visitedAt: null, sentAt: { lte: now, gte: new Date(now.getTime() - 24 * HOUR) } };
  // Runs on every CRM page: read first, so it almost never writes.
  if (await prisma.crmTrialSms.findFirst({ where, select: { id: true } })) await prisma.crmTrialSms.updateMany({ where, data: { visitedAt: now } });
}

/** The link at the end of each SMS. Stops these and every admin SMS for the account. */
export async function stopTrialSms(code: string): Promise<boolean> {
  if (!/^[\w-]{8}$/.test(code)) return false;
  const row = await prisma.crmTrial.findUnique({ where: { smsCode: code }, select: { userId: true } });
  if (!row) return false;
  await prisma.$transaction([
    prisma.crmTrial.update({ where: { userId: row.userId }, data: { smsStoppedAt: new Date() } }),
    prisma.followupSuppression.upsert({ where: { userId_channel: { userId: row.userId, channel: "sms" } }, create: { userId: row.userId, channel: "sms", reason: "sms_stop_link", source: "user" }, update: {} }),
  ]);
  return true;
}

export type CrmSegment = "trial" | "ending" | "ended" | "bought";
function stateOf(trial: { startedAt: Date | null; expiresAt: Date | null }, user: Account, payments: Payment[], now: Date): CrmSegment {
  if (hasBought(trial, user, payments)) return "bought";
  const left = trial.expiresAt!.getTime() - now.getTime();
  return left <= 0 ? "ended" : left < 24 * HOUR ? "ending" : "trial";
}
/** Accounts in one CRM group. "trial" is everyone still in their three days, the last one included. */
export async function crmSegmentUserIds(segment: CrmSegment, now = new Date()): Promise<string[]> {
  const trials = await prisma.crmTrial.findMany({ where: { startedAt: { not: null } }, take: 10_000 });
  const ids = trials.map((t) => t.userId);
  const [users, payments] = await Promise.all([prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, crmPlan: true, crmPlanExpiry: true } }), successPayments(ids)]);
  const byId = new Map(users.map((u) => [u.id, u]));
  return trials.flatMap((t) => {
    const u = byId.get(t.userId), s = u && stateOf(t, u, payments, now);
    return s === segment || (segment === "trial" && s === "ending") ? [t.userId] : [];
  });
}

/** The admin table and the result of each SMS. */
export async function trialSmsReport(now = new Date()) {
  const trials = await prisma.crmTrial.findMany({ where: { startedAt: { not: null } }, orderBy: { startedAt: "desc" }, take: 500 });
  const ids = trials.map((t) => t.userId);
  const [users, payments, contacts, sms, settings] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, phone: true, lastLoginAt: true, crmPlan: true, crmPlanExpiry: true } }),
    successPayments(ids), contactCounts(ids), prisma.crmTrialSms.findMany({ where: { userId: { in: ids } }, orderBy: { step: "asc" } }), getTrialSmsSettings(),
  ]);
  const byId = new Map(users.map((u) => [u.id, u]));
  const rows = trials.flatMap((t) => {
    const u = byId.get(t.userId);
    if (!u) return [];
    const mobile = u.phone ? normalizeMobile(u.phone) : null;
    return [{
      id: u.id, name: u.name, mobile: mobile ? maskMobile(mobile) : null, startedAt: t.startedAt!, expiresAt: t.expiresAt!, state: stateOf(t, u, payments, now),
      contacts: contacts.get(u.id) ?? 0, lastLoginAt: u.lastLoginAt, smsConsent: !!t.smsConsentAt, smsStopped: !!t.smsStoppedAt, test: isTestAccount(u),
      sms: sms.filter((s) => s.userId === u.id).map((s) => ({ step: s.variant, at: s.sentAt, accepted: s.accepted })),
    }];
  });
  const counted = new Set(rows.filter((r) => !r.test).map((r) => r.id));
  const stats = TRIAL_SMS_IDS.map((id) => {
    const sent = sms.filter((s) => s.variant === id && s.accepted && counted.has(s.userId));
    return { id, sent: sent.length, visited: sent.filter((s) => s.visitedAt).length, bought: sent.filter((s) => payments.some((p) => p.userId === s.userId && isCrmPayment(p) && p.createdAt >= s.sentAt)).length };
  });
  return { rows, stats, settings, defaults: Object.fromEntries(TRIAL_SMS_IDS.map((id) => [id, TRIAL_SMS[id].text])), welcomeOn: (await getWelcomeSettings()).enabled, dailyCap: dailyCap() };
}
