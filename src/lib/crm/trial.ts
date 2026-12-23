import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BUSY_TX } from "@/lib/db/retry";
import { verifyCrmOffer } from "@/lib/auth/jwt";
import { phoneRequired } from "@/lib/auth/phoneRequirement";
import { notify } from "@/lib/notifications/create";
import { sendEmail } from "@/lib/email/resend";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";
import { isBusinessBundle } from "@/lib/plans/business";
import { tri } from "@/lib/i18n/tri";
import type { Lang } from "@/lib/i18n";

/**
 * The free CRM trial of /lp/crm: 72 hours of the solo CRM plan, once per person.
 * It fills the same User.crmPlan / crmPlanExpiry a purchase does, and nothing
 * else: the main plan, account type and credits never change here.
 */
export const CRM_TRIAL_MS = 72 * 60 * 60 * 1000;
const REMIND_BEFORE_MS = 24 * 60 * 60 * 1000;
export const CRM_PLANS_URL = "/plans?category=BUSINESS&plan=CRM_SOLO";

const hash = (kind: string, value: string) => createHash("sha256").update(`crm-trial:${kind}:${value}`).digest("hex");

/** One mailbox, one key: case, "+tag" and (for Gmail) dots do not make a new person. */
export function normalizeEmail(email: string): string {
  const [rawLocal, rawDomain = ""] = email.trim().toLowerCase().split("@");
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;
  const local = rawLocal.split("+")[0];
  return `${domain === "gmail.com" ? local.replace(/\./g, "") : local}@${domain}`;
}
/** 0912…, +98912… and 0098912… are one number. */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "").replace(/^00/, "+");
  return digits.startsWith("+98") ? `0${digits.slice(3).replace(/^0+/, "")}` : digits;
}
const emailKey = (v: string | null | undefined) => (v ? hash("email", normalizeEmail(v)) : null);
const phoneKey = (v: string | null | undefined) => (v ? hash("phone", normalizePhone(v)) : null);

/**
 * A new account that came from /lp/crm gets its place in the trial. It starts at
 * once when the account can enter the CRM; an account that must still add a mobile
 * number starts it on its first visit to /crm. Returns false when there is no offer.
 */
export async function offerCrmTrial(userId: string, offerCookie: string | null | undefined): Promise<boolean> {
  if (!verifyCrmOffer(offerCookie)) return false;
  await prisma.crmTrial.upsert({ where: { userId }, create: { userId }, update: {} });
  await startCrmTrial(userId);
  return true;
}

/** Starts a waiting trial. Safe to repeat: only the first call changes anything. True when it started now. */
export async function startCrmTrial(userId: string, now = new Date()): Promise<boolean> {
  const waiting = await prisma.crmTrial.findUnique({ where: { userId }, select: { startedAt: true, denied: true } });
  if (!waiting || waiting.startedAt || waiting.denied) return false;
  const needsPhone = await phoneRequired();
  const deny = (denied: string) => prisma.crmTrial.updateMany({ where: { userId, startedAt: null }, data: { denied } });
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true, phone: true, crmPlan: true, crmPlanExpiry: true, trialStartsAt: true } });
      if (!user || (needsPhone && !user.phone)) return false;
      if (user.crmPlan !== "NONE" || user.crmPlanExpiry || user.trialStartsAt) {
        await tx.crmTrial.updateMany({ where: { userId, startedAt: null }, data: { denied: "HAD_CRM" } });
        return false;
      }
      const expiresAt = new Date(now.getTime() + CRM_TRIAL_MS);
      const claimed = await tx.crmTrial.updateMany({ where: { userId, startedAt: null, denied: null }, data: { startedAt: now, expiresAt, emailKey: emailKey(user.email), phoneKey: phoneKey(user.phone) } });
      if (!claimed.count) return false;
      await tx.user.update({ where: { id: userId }, data: { crmPlan: "SOLO", crmPlanExpiry: expiresAt } });
      await tx.auditLog.create({ data: { actorId: userId, action: "crm_trial_activated", targetId: userId, metadata: JSON.stringify({ hours: CRM_TRIAL_MS / 3600000, expiresAt }) } });
      return true;
    }, BUSY_TX);
  } catch (e) {
    // The unique email or mobile key belongs to someone who already had the trial.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") { await deny("USED_BEFORE"); return false; }
    throw e;
  }
}

export type CrmTrialState = { state: "active" | "ended" | "denied"; expiresAt: string | null };
type TrialAccount = { id: string; crmPlan: string; crmPlanExpiry: Date | null };

/** What the CRM shows this account about its trial; null when it never had one or has since bought a plan. */
export async function crmTrialState(user: TrialAccount, now = Date.now()): Promise<CrmTrialState | null> {
  const row = await prisma.crmTrial.findUnique({ where: { userId: user.id } });
  if (!row) return null;
  const paid = user.crmPlan !== "NONE" && (!user.crmPlanExpiry || user.crmPlanExpiry.getTime() > now) && user.crmPlanExpiry?.getTime() !== row.expiresAt?.getTime();
  if (paid) return null;
  if (row.denied) return { state: "denied", expiresAt: null };
  if (!row.expiresAt) return null;
  return { state: row.expiresAt.getTime() > now ? "active" : "ended", expiresAt: row.expiresAt.toISOString() };
}

/** The CRM is open only because of a running trial: enough for the CRM, not for things a purchase unlocks elsewhere (industry packs). */
export async function onCrmTrial(userId: string, now = new Date()): Promise<boolean> {
  const row = await prisma.crmTrial.findUnique({ where: { userId }, select: { expiresAt: true } });
  if (!row?.expiresAt || row.expiresAt <= now) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { crmPlanExpiry: true } });
  return user?.crmPlanExpiry?.getTime() === row.expiresAt.getTime();
}

export const crmTrialEndedText = (lang: Lang) => tri(lang,
  "۳ روز رایگانت تموم شد. همهٔ اطلاعاتت سر جاشه؛ برای ادامه یه پلن انتخاب کن.",
  "Your 3 free days are over. All your data is still here; pick a plan to continue.",
  "Deine 3 Gratistage sind vorbei. Alle Daten sind noch da; wähle einen Tarif, um weiterzumachen.",
  "3 ücretsiz günün bitti. Tüm verilerin yerinde; devam etmek için bir plan seç.");

/** Hourly: one notice (and email) in the last 24 hours, only while the account is still on the trial. */
export async function remindCrmTrials(now = new Date()): Promise<{ due: number; sent: number }> {
  const due = await prisma.crmTrial.findMany({ where: { remindedAt: null, expiresAt: { gt: now, lte: new Date(now.getTime() + REMIND_BEFORE_MS) } }, take: 500 });
  let sent = 0;
  for (const row of due) {
    // Claimed first, so two overlapping runs never write twice.
    if (!(await prisma.crmTrial.updateMany({ where: { id: row.id, remindedAt: null }, data: { remindedAt: now } })).count) continue;
    const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { id: true, email: true, language: true, isBlocked: true, crmPlanExpiry: true } });
    if (!user || user.isBlocked || user.crmPlanExpiry?.getTime() !== row.expiresAt!.getTime()) continue;
    const lang = (["fa", "en", "de", "tr"].includes(user.language ?? "") ? user.language : "fa") as Lang;
    const title = tri(lang, "کمتر از ۲۴ ساعت از CRM رایگانت مونده", "Less than 24 hours of your free CRM left", "Weniger als 24 Stunden deines Gratis-CRM übrig", "Ücretsiz CRM'inin bitmesine 24 saatten az kaldı");
    const body = tri(lang,
      "اطلاعاتت بعد از پایان هم سر جاش می‌مونه. برای ثبت و ویرایش، یه پلن انتخاب کن. هیچ پولی خودکار کم نمی‌شه.",
      "Your data stays after the trial. Pick a plan to keep adding and editing. Nothing is charged automatically.",
      "Deine Daten bleiben erhalten. Wähle einen Tarif, um weiter zu bearbeiten. Es wird nichts automatisch abgebucht.",
      "Verilerin kalır. Eklemeye ve düzenlemeye devam etmek için bir plan seç. Otomatik ücret alınmaz.");
    await notify(user.id, { type: "crm_trial_ending", title, body, link: CRM_PLANS_URL });
    if (user.email) await sendEmail(user.email, title, `<div dir="${lang === "fa" ? "rtl" : "ltr"}" style="font-family:Tahoma,Arial;padding:24px"><h2>${title}</h2><p>${body}</p><a href="${publicAppUrl()}${CRM_PLANS_URL}">${tri(lang, "دیدن پلن‌ها", "See plans", "Tarife ansehen", "Planları gör")}</a></div>`).catch(() => false);
    sent++;
  }
  return { due: due.length, sent };
}

/** Admin: who is on the trial, when it ends and who bought a CRM plan afterwards. */
export async function crmTrialReport(now = new Date()) {
  const rows = await prisma.crmTrial.findMany({ where: { startedAt: { not: null } }, orderBy: { startedAt: "desc" }, take: 500 });
  const ids = rows.map((r) => r.userId);
  const [users, payments] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, phone: true } }),
    prisma.payment.findMany({ where: { userId: { in: ids }, status: "SUCCESS" }, select: { userId: true, plan: true, createdAt: true } }),
  ]);
  const byId = new Map(users.map((u) => [u.id, u]));
  const trials = rows.map((r) => ({
    user: byId.get(r.userId) ?? null, startedAt: r.startedAt!, expiresAt: r.expiresAt!, active: r.expiresAt! > now,
    bought: payments.find((p) => p.userId === r.userId && p.createdAt >= r.startedAt! && (p.plan.startsWith("CRM_") || isBusinessBundle(p.plan)))?.plan ?? null,
  }));
  return { active: trials.filter((t) => t.active && !t.bought).length, total: trials.length, bought: trials.filter((t) => t.bought).length, trials };
}
