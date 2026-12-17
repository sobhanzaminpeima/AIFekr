// Ledger postings for CRM invoices. Every posting carries a sourceRef, so a retried request or
// a double click can never post twice (postJournalEntry returns the earlier entry). Quotes never
// reach here. Postings are best effort: the invoice stays the customer-facing truth, and a failed
// posting (e.g. a locked period) is reported back so the user knows the books need a look.
import { postJournalEntry } from "@/lib/accounting/ledger";
import { ensureDefaultChartOfAccounts } from "@/lib/accounting/chartOfAccounts";
import { cents } from "@/lib/crm/invoiceMoney";
import { ledgerCurrency, toLedger } from "@/lib/accounting/ledgerCurrency";

type Scope = { workspaceUserId: string; businessId?: string | null };
type Inv = { id: string; invoiceNumber: string; currency?: string | null };

async function post(scope: Scope, sourceRef: string, memo: string, lines: { accountCode: string; debit?: number; credit?: number }[], entryDate?: Date, currency?: string | null) {
  try {
    await ensureDefaultChartOfAccounts(scope.workspaceUserId);
    // Every line of one entry carries the same amount, so one conversion keeps it balanced.
    const target = await ledgerCurrency(scope.workspaceUserId, scope.businessId);
    const amount = lines[0].debit ?? lines[0].credit ?? 0;
    const conv = await toLedger(amount, currency || target, target);
    if (!conv) throw new Error(`No ${currency}->${target} rate`);
    if (conv.value === 0) return true; // rounds to nothing in the books' currency
    if (conv.note) {
      lines = lines.map((l) => ({ accountCode: l.accountCode, ...(l.debit !== undefined ? { debit: conv.value } : { credit: conv.value }) }));
      memo += conv.note;
    }
    await postJournalEntry({ workspaceUserId: scope.workspaceUserId, businessId: scope.businessId ?? undefined, postedBy: "system", memo, sourceRef, lines, entryDate });
    return true;
  } catch (e) {
    console.error(`[invoice-ledger] ${sourceRef} failed:`, e instanceof Error ? e.message : e);
    return false;
  }
}

/** Issued: Dr Receivables 1200 / Cr Revenue 4000. */
export function postIssued(scope: Scope, inv: Inv & { total: number }) {
  if (cents(inv.total) <= 0) return Promise.resolve(true);
  return post(scope, `invoice:sent:${inv.id}`, `Invoice ${inv.invoiceNumber} issued`, [{ accountCode: "1200", debit: cents(inv.total) }, { accountCode: "4000", credit: cents(inv.total) }], undefined, inv.currency);
}

/** Money received: Dr Cash 1000 / Cr Receivables 1200, once per payment row. */
export function postPayment(scope: Scope, inv: Inv, paymentId: string, amount: number, paidAt: Date) {
  return post(scope, `invoice:payment:${paymentId}`, `Invoice ${inv.invoiceNumber} payment`, [{ accountCode: "1000", debit: cents(amount) }, { accountCode: "1200", credit: cents(amount) }], paidAt, inv.currency);
}

/** A sent invoice's total changed: post only the difference, keyed by the revision it created. */
export function postAdjustment(scope: Scope, inv: Inv, delta: number, revisionId: string) {
  const d = cents(delta);
  if (d === 0) return Promise.resolve(true);
  const lines = d > 0
    ? [{ accountCode: "1200", debit: d }, { accountCode: "4000", credit: d }]
    : [{ accountCode: "4000", debit: -d }, { accountCode: "1200", credit: -d }];
  return post(scope, `invoice:adjust:${revisionId}`, `Invoice ${inv.invoiceNumber} amended`, lines, undefined, inv.currency);
}

/** Cancelled after issue (nothing paid): reverse the revenue. */
export function postCancelled(scope: Scope, inv: Inv & { total: number }) {
  if (cents(inv.total) <= 0) return Promise.resolve(true);
  return post(scope, `invoice:cancel:${inv.id}`, `Invoice ${inv.invoiceNumber} cancelled`, [{ accountCode: "4000", debit: cents(inv.total) }, { accountCode: "1200", credit: cents(inv.total) }], undefined, inv.currency);
}
