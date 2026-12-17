// Pure money rules for CRM invoices and quotes, kept apart from the routes so they can be tested.
// Amounts are rounded to cents at every step: float drift must never leave an invoice
// "0.0000001 unpaid" or let a payment slip past the remaining balance.

export const INVOICE_STATUSES = ["draft", "sent", "partial", "paid", "overdue", "cancelled"] as const;
export const QUOTE_STATUSES = ["draft", "sent", "accepted", "declined", "converted"] as const;
export const PAYMENT_METHODS = ["bank", "cash", "card", "online", "other"] as const;
export const INVOICE_CURRENCIES = ["IRT", "USD", "EUR", "GBP", "TRY", "AED"] as const;

export const cents = (n: number) => Math.round(n * 100) / 100;

export function remaining(total: number, amountPaid: number) {
  return Math.max(0, cents(total - amountPaid));
}

export type PaymentCheck = { ok: true; newPaid: number; status: "partial" | "paid" } | { ok: false; reason: "quote" | "cancelled" | "draft" | "amount" | "too_much" | "settled" };

/** Can this payment be recorded, and what does the invoice become? */
export function checkPayment(inv: { kind: string; status: string; total: number; amountPaid: number }, amount: number): PaymentCheck {
  if (inv.kind === "quote") return { ok: false, reason: "quote" };
  if (inv.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: "amount" };
  const left = remaining(inv.total, inv.amountPaid);
  if (left <= 0) return { ok: false, reason: "settled" };
  const a = cents(amount);
  if (a > left) return { ok: false, reason: "too_much" };
  const newPaid = cents(inv.amountPaid + a);
  return { ok: true, newPaid, status: newPaid >= cents(inv.total) ? "paid" : "partial" };
}

/** Status an unpaid invoice should show today: "overdue" once its due date has passed. */
export function liveStatus(inv: { kind: string; status: string; dueDate: Date | null }, now = new Date()) {
  if (inv.kind !== "quote" && (inv.status === "sent" || inv.status === "partial") && inv.dueDate && inv.dueDate < now) return "overdue";
  return inv.status;
}

/** Customer statement figures from that customer's invoices (quotes excluded). */
export function contactBalance(invoices: { kind: string; status: string; total: number; amountPaid: number; dueDate: Date | null }[], now = new Date()) {
  let invoiced = 0, paid = 0, overdue = 0, overdueCount = 0, open = 0;
  for (const i of invoices) {
    if (i.kind === "quote" || i.status === "draft" || i.status === "cancelled") continue;
    invoiced += i.total; paid += i.amountPaid;
    const left = remaining(i.total, i.amountPaid);
    if (left > 0) {
      open++;
      if (i.dueDate && i.dueDate < now) { overdue += left; overdueCount++; }
    }
  }
  return { invoiced: cents(invoiced), paid: cents(paid), outstanding: cents(invoiced - paid), overdue: cents(overdue), overdueCount, openCount: open };
}
