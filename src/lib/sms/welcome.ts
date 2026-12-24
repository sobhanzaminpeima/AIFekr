import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { normalizeMobile } from "./audience";
import { sendSingleSms } from "./send";
import { trialSmsReplacesWelcome } from "./trialSetting";

/**
 * Welcome SMS for people who sign up themselves with an Iranian mobile (+98 / 09…).
 * Off until an admin turns it on in /admin/sms. Never contains a password: passwords are
 * stored only as hashes. Best effort: it never throws, so sign-up is never blocked, and
 * each account gets it at most once (AuditLog `sms.welcome`).
 */
export const WELCOME_SETTING = "smsWelcome";
export const DEFAULT_WELCOME_TEXT = "{name} عزیز، به آی‌فکر خوش آمدید! حساب شما ساخته شد و اعتبار هدیه‌تان فعال است.\nورود: aifekr.com/login\nلغو۱۱";

const schema = z.object({ enabled: z.boolean().default(false), text: z.string().trim().min(10).max(300).default(DEFAULT_WELCOME_TEXT) }).strict();
export type WelcomeSettings = z.infer<typeof schema>;

export async function getWelcomeSettings(): Promise<WelcomeSettings> {
  const row = await prisma.siteSetting.findUnique({ where: { key: WELCOME_SETTING } }).catch(() => null);
  try { return schema.parse(row ? JSON.parse(row.value) : {}); } catch { return schema.parse({}); }
}

export async function saveWelcomeSettings(input: unknown): Promise<WelcomeSettings> {
  const next = schema.parse(input);
  await prisma.siteSetting.upsert({ where: { key: WELCOME_SETTING }, create: { key: WELCOME_SETTING, value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  return next;
}

/** Fills {name}; an account without a name reads "کاربر". */
export function welcomeText(template: string, name: string | null | undefined): string {
  return template.replace(/\{name\}/g, (name ?? "").trim().slice(0, 30) || "کاربر");
}

export async function sendWelcomeSms(user: { id: string; name?: string | null; phone?: string | null }): Promise<boolean> {
  try {
    const mobile = user.phone ? normalizeMobile(user.phone) : null;
    if (!mobile) return false;
    const s = await getWelcomeSettings();
    if (!s.enabled || await trialSmsReplacesWelcome(user.id)) return false;
    if (await prisma.auditLog.findFirst({ where: { action: "sms.welcome", targetId: user.id }, select: { id: true } })) return false;
    // Recorded before sending, so a retry or a second sign-up path can never send twice.
    await prisma.auditLog.create({ data: { actorId: "SYSTEM", action: "sms.welcome", targetId: user.id } });
    return await sendSingleSms(mobile, welcomeText(s.text, user.name));
  } catch (e) {
    console.error("[sms] welcome failed:", e instanceof Error ? e.message : "unknown");
    return false;
  }
}
