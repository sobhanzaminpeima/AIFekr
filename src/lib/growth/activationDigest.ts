import { prisma } from "@/lib/db/prisma";
import { Resend } from "resend";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";
import { loadFacts } from "./facts";
import { firstValueAt, daysSince, onboardingFinished, isPaidActive } from "./lifecycle";
import { parseGoals, OBJECTIVES } from "./modules";

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export type DigestRow = { id: string; name: string; email: string; phone: string; days: number; goals: string; status: "no_action" | "onboarded_only" | "first_value" | "paid"; lastActiveDays: number | null };

/**
 * Accounts that signed up in the last `days` days, with how far each got: nothing yet, onboarding
 * only, a first real result, or paid. The owner contacts the stuck ones personally.
 */
export async function activationRows(days = 3, now = new Date()): Promise<DigestRow[]> {
  const users = await prisma.user.findMany({ where: { createdAt: { gte: new Date(now.getTime() - days * 86_400_000) }, role: "USER" }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, name: true, email: true, phone: true, createdAt: true } });
  if (!users.length) return [];
  const facts = await loadFacts(users.map((u) => u.id), 30, now);
  const profiles = new Map((await prisma.growthProfile.findMany({ where: { userId: { in: users.map((u) => u.id) } }, select: { userId: true, goals: true, objective: true } })).map((p) => [p.userId, p]));
  return users.map((u) => {
    const f = facts.get(u.id);
    const p = profiles.get(u.id);
    const goals = parseGoals(p?.goals || p?.objective).map((g) => OBJECTIVES.find((o) => o.id === g)?.label[0] ?? g).join("، ");
    const status: DigestRow["status"] = !f ? "no_action" : isPaidActive(f, now) || f.payments.success > 0 ? "paid" : firstValueAt(f) ? "first_value" : onboardingFinished(f) ? "onboarded_only" : "no_action";
    const last = f?.lastActiveAt ? daysSince(f.lastActiveAt, now) : null;
    return { id: u.id, name: u.name || "—", email: u.email || "—", phone: u.phone || "—", days: daysSince(u.createdAt, now), goals: goals || "—", status, lastActiveDays: last };
  });
}

const STATUS_FA: Record<DigestRow["status"], string> = { no_action: "هیچ کاری نکرده", onboarded_only: "فقط ثبت‌نام و معرفی", first_value: "اولین نتیجه را گرفته", paid: "پرداخت کرده" };

/** Daily email to the owner: who signed up lately and who is stuck. Sends nothing when nobody is new. */
export async function sendActivationDigest(now = new Date()) {
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM) return { sent: false, reason: "email_not_configured" };
  const rows = await activationRows(3, now);
  if (!rows.length) return { sent: false, reason: "no_new_users" };
  const stuck = rows.filter((r) => r.status === "no_action" || r.status === "onboarded_only");
  const admin = new URL("/admin/growth", publicAppUrl()).toString();
  const tr = rows.map((r) => `<tr><td>${esc(r.name)}</td><td dir="ltr">${esc(r.email)}</td><td dir="ltr">${esc(r.phone)}</td><td>${r.days}</td><td>${esc(r.goals)}</td><td><b>${STATUS_FA[r.status]}</b></td></tr>`).join("");
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif"><h2>ثبت‌نام‌های ۳ روز اخیر: ${rows.length} نفر — ${stuck.length} نفر گیر کرده‌اند</h2><p>به کسانی که «هیچ کاری نکرده» یا «فقط ثبت‌نام» هستند همین امروز پیام شخصی بدهید و بپرسید برای چه کاری آمده‌اند.</p><table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>نام</th><th>ایمیل</th><th>تلفن</th><th>روز از ثبت‌نام</th><th>هدف</th><th>وضعیت</th></tr>${tr}</table><p><a href="${admin}">مرکز رشد در پنل ادمین</a></p></div>`;
  const result = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: process.env.RESEND_FROM, to: process.env.SIGNUP_NOTIFICATION_TO || "support@aifekr.com", subject: `AIFekr: ${stuck.length} new users need a personal message`, html });
  if (result.error || !result.data?.id) throw new Error("Email rejected");
  return { sent: true, users: rows.length, stuck: stuck.length };
}
