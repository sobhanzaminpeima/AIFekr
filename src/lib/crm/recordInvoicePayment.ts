import { prisma } from "@/lib/db/prisma";
import { checkPayment, cents } from "@/lib/crm/invoiceMoney";
import { postIssued, postPayment } from "@/lib/crm/invoiceLedger";

export type PaymentRefusal = "quote" | "cancelled" | "amount" | "too_much" | "settled";

/**
 * Records one customer payment on an invoice and posts it to the books. The single write path
 * for invoice payments (the payments route and voice accounting both use it): the balance is
 * re-read inside the transaction and guarded, so two payments at once can never overpay.
 */
export async function recordInvoicePayment(
  ws: { workspaceUserId: string; businessId?: string | null },
  createdBy: string,
  invoiceId: string,
  input: { amount: number; method: string; paidAt: Date; reference?: string | null; note?: string | null },
): Promise<{ refused: PaymentRefusal } | { payment: { id: string; amount: number }; amountPaid: number; status: string; ledgerOk: boolean }> {
  const result = await prisma.$transaction(async (tx) => {
    const inv = await tx.crmInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const check = checkPayment(inv, input.amount);
    if (!check.ok) return { refused: check.reason as PaymentRefusal } as const;
    const payment = await tx.crmInvoicePayment.create({
      data: { invoiceId, userId: ws.workspaceUserId, businessId: inv.businessId, amount: cents(input.amount), paidAt: input.paidAt, method: input.method, reference: input.reference ?? null, note: input.note ?? null, createdBy },
    });
    const guard = await tx.crmInvoice.updateMany({ where: { id: invoiceId, amountPaid: inv.amountPaid }, data: { amountPaid: check.newPaid, status: check.status, paidAt: check.status === "paid" ? input.paidAt : null } });
    if (!guard.count) throw new Error("concurrent");
    await tx.crmContact.update({ where: { id: inv.contactId }, data: { totalSpent: { increment: Math.round(input.amount) } } });
    return { payment, wasDraft: inv.status === "draft", inv: { ...inv, amountPaid: check.newPaid, status: check.status } } as const;
  });
  if ("refused" in result) return { refused: result.refused! };
  const scope = { workspaceUserId: ws.workspaceUserId, businessId: ws.businessId ?? null };
  let ok = true;
  if (result.wasDraft) ok = (await postIssued(scope, result.inv)) && ok;
  ok = (await postPayment(scope, result.inv, result.payment.id, result.payment.amount, input.paidAt)) && ok;
  return { payment: result.payment, amountPaid: result.inv.amountPaid, status: result.inv.status, ledgerOk: ok };
}
