import { prisma } from "@/lib/db/prisma";
import { getSmsConfig } from "./config";
import { onesmsPattern } from "./onesmsApi";
import { SmsError } from "./smsirApi";

/**
 * Transactional SMS through approved OneSMS patterns (panel.onesms.ir → الگوها).
 * Pattern ids are not secrets; the values in `{n}` order match each pattern's text.
 * Sending is best effort: it never throws, so a payment or invite flow is never
 * broken by an SMS failure. Each (event, subject) pair is sent at most once,
 * recorded in AuditLog as `sms.<event>`.
 */
export const SMS_EVENTS = {
  /** پرداخت شما به مبلغ {1} تومان موفق بود و {2} فعال شد. کد پیگیری: {3} */
  payment_success: "01M9E7B3VHWVYZ5XQ1Q29PQSRW",
  /** پرداخت شما به مبلغ {1} تومان ناموفق بود. ... */
  payment_failed: "01M9E7BB01E8M1CQZ1RCBT1JSB",
  /** {1} اعتبار به حساب آی‌فکر شما اضافه شد. کد پیگیری: {2} */
  credit_topup: "01M9E7C4FAH87FAK2W59Q9XGDJ",
  /** رسید پرداخت شما به مبلغ {1} تومان دریافت شد ... */
  receipt_received: "01M9E7CBGWB487FJNG507ZBNG1",
  /** رسید پرداخت شما به مبلغ {1} تومان تأیید نشد. علت: {2} ... */
  receipt_rejected: "01M9E7CJN6VERTVF2RP7KGQBTC",
  /** اشتراک {1} شما در آی‌فکر {2} روز دیگر به پایان می‌رسد. */
  plan_expiring: "01M9E7DB7S25V9M5YRYYB17GT4",
  /** اشتراک {1} شما در آی‌فکر به پایان رسید. */
  plan_expired: "01M9E7DJDEYBKG64FK87AA4MAW",
  /** {1} شما را به تیم {2} در آی‌فکر دعوت کرده است. */
  team_invite: "01M9E7DSH8PCGZETHWWCBEK1ZY",
} as const;

export type SmsEvent = keyof typeof SMS_EVENTS;

const IR_MOBILE = /^09\d{9}$/;
/** Pattern values are short; keep each one inside a single SMS part. */
const clip = (v: string, max = 40) => (v.length > max ? v.slice(0, max - 1) + "…" : v);
export const formatToman = (n: number) => Math.round(n).toLocaleString("fa-IR");

/**
 * Sends one event SMS. `dedupeKey` (e.g. a payment id) makes repeated calls for
 * the same event a no-op. Returns true only when OneSMS accepted the message.
 */
export async function sendEventSms(event: SmsEvent, phone: string | null | undefined, values: (string | number)[], dedupeKey: string): Promise<boolean> {
  try {
    if (!phone || !IR_MOBILE.test(phone)) return false;
    const c = await getSmsConfig();
    if (c.provider !== "onesms" || !c.apiKey || !c.lineNumber) return false;
    const action = `sms.${event}`;
    if (await prisma.auditLog.findFirst({ where: { action, targetId: dedupeKey }, select: { id: true } })) return false;
    const data = Object.fromEntries(values.map((v, i) => [String(i + 1), clip(String(v))]));
    await onesmsPattern(c.apiKey, c.lineNumber, phone, SMS_EVENTS[event], data);
    await prisma.auditLog.create({ data: { actorId: "SYSTEM", action, targetId: dedupeKey } });
    return true;
  } catch (e) {
    console.error(`[sms] ${event} failed:`, e instanceof SmsError ? `${e.code} ${e.message}` : e instanceof Error ? e.message : "unknown");
    return false;
  }
}

/** Human label for what a payment bought, for the SMS text. */
async function purchaseLabel(plan: string): Promise<string> {
  if (plan.startsWith("CREDITS_")) return "اعتبار";
  const pkg = await prisma.package.findUnique({ where: { planCode: plan }, select: { name: true } }).catch(() => null);
  return pkg?.name || "اشتراک";
}

/** Gateways whose `amount` is in Toman; others (crypto/USD) get no SMS. */
const TOMAN_GATEWAYS = ["zarinpal", "bank_transfer"];

/**
 * Reads the payment's current state and sends the SMS that matches it:
 * SUCCESS → payment_success (or credit_topup), FAILED → payment_failed,
 * REJECTED → receipt_rejected, PENDING with a receipt → receipt_received.
 * Safe to call from any settle path, any number of times.
 */
export async function notifyPaymentSms(paymentId: string): Promise<void> {
  try {
    const p = await prisma.payment.findUnique({
      where: { id: paymentId },
      select: { id: true, plan: true, status: true, gateway: true, amount: true, refId: true, receiptAt: true, reviewNote: true, entitlementSnapshot: true, user: { select: { phone: true } } },
    });
    if (!p || !TOMAN_GATEWAYS.includes(p.gateway) || !p.amount) return;
    const phone = p.user.phone;
    const amount = formatToman(p.amount);
    const ref = p.refId || p.id.slice(-8);
    if (p.status === "SUCCESS") {
      if (p.plan.startsWith("CREDITS_")) {
        let credits = 0;
        try { credits = Number(JSON.parse(p.entitlementSnapshot || "{}").credits) || 0; } catch {}
        if (!credits) {
          const tier = await prisma.creditPricingTier.findUnique({ where: { id: p.plan.slice("CREDITS_".length) }, select: { creditsAmount: true } }).catch(() => null);
          credits = tier?.creditsAmount || 0;
        }
        if (credits) { await sendEventSms("credit_topup", phone, [credits.toLocaleString("fa-IR"), ref], p.id); return; }
      }
      await sendEventSms("payment_success", phone, [amount, await purchaseLabel(p.plan), ref], p.id);
    } else if (p.status === "FAILED" && p.gateway === "zarinpal") {
      await sendEventSms("payment_failed", phone, [amount], p.id);
    } else if (p.status === "REJECTED" && p.gateway === "bank_transfer" && p.receiptAt) {
      await sendEventSms("receipt_rejected", phone, [amount, p.reviewNote?.trim() || "نامشخص"], p.id);
    } else if (p.status === "PENDING" && p.gateway === "bank_transfer" && p.receiptAt) {
      await sendEventSms("receipt_received", phone, [amount], p.id);
    }
  } catch (e) {
    console.error("[sms] payment notify failed:", e instanceof Error ? e.message : "unknown");
  }
}
