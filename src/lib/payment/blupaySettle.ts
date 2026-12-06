import { prisma } from "@/lib/db/prisma";
import { releaseFailedPromotion } from "@/lib/billing/releasePromotion";
import { sendPaymentConfirmEmail } from "@/lib/email/resend";
import { logError } from "@/lib/logging/errorLog";
import { settleVerifiedPayment } from "./reviewBankPayment";
import { BLUPAY_GATEWAY, getInvoice, invoiceMatches } from "./blupay";

export type BlupayOutcome = "paid" | "failed" | "pending" | "ignored";

/**
 * Settles a BluPay order from BluPay's own record of the invoice (never from the webhook body or
 * the browser). Paid and matching: the order activates once (the PENDING claim is atomic).
 * Expired or cancelled: the order fails. Anything else (created, pending, partial) waits.
 */
export async function settleBlupayPayment(paymentId: string): Promise<BlupayOutcome> {
  const p = await prisma.payment.findUnique({ where: { id: paymentId }, include: { user: true } });
  if (!p || p.gateway !== BLUPAY_GATEWAY || !p.authority) return "ignored";
  if (p.status === "SUCCESS") return "paid";
  if (p.status !== "PENDING") return "failed";
  const inv = await getInvoice(p.authority);
  if (!invoiceMatches(p, inv)) {
    logError({ source: "blupay-settle", error: new Error(`Invoice ${inv.link} does not match order ${p.id}`), userId: p.userId });
    return "ignored";
  }
  if (inv.status === "Paid") {
    const applied = await settleVerifiedPayment(p.id, p.authority, `BLUPAY-${inv.link}`);
    if (applied && p.user.email) sendPaymentConfirmEmail(p.user.email, p.user.name || "کاربر", p.plan, p.amount, `BLUPAY-${inv.link}`).catch((err) => logError({ source: "blupay-settle (email)", error: err, level: "warn", userId: p.userId }));
    return "paid";
  }
  if (["Expired", "Canceled", "PartiallyExpired"].includes(inv.status)) {
    const failed = await prisma.payment.updateMany({ where: { id: p.id, status: "PENDING", authority: p.authority }, data: { status: "FAILED", reviewNote: inv.status === "PartiallyExpired" ? "BluPay: partial payment, invoice expired. Contact support for a refund." : null } });
    if (failed.count && JSON.parse(p.entitlementSnapshot || "{}").quote?.bonus) await releaseFailedPromotion(p.id);
    return "failed";
  }
  return "pending";
}
