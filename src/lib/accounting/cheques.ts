// Cheques (finance phase 4). A cheque is money promised on a date: received ones are an asset
// (1150) until they clear into the bank, issued ones a liability (2050) until the bank pays them.
// Every event posts once (sourceRef "cheque:<id>:<event>"), converted to the books' currency.
import { prisma } from "@/lib/db/prisma";
import { postJournalEntry } from "./ledger";
import { ensureDefaultChartOfAccounts } from "./chartOfAccounts";
import { ledgerCurrency, toLedger } from "./ledgerCurrency";

export type ChequeDirection = "received" | "issued";
export type ChequeEvent = "registered" | "cleared" | "bounced" | "cancelled";
export const CHEQUE_CURRENCIES = ["IRT", "GBP", "EUR", "USD", "TRY"] as const;

/** Which status changes are allowed: a pending cheque clears, bounces or (if issued) is cancelled; a bounced one can still clear later. */
export const CHEQUE_TRANSITIONS: Record<string, string[]> = {
  pending: ["cleared", "bounced", "cancelled"],
  bounced: ["cleared"],
  cleared: [],
  cancelled: [],
};

export function chequeLines(direction: ChequeDirection, event: ChequeEvent, from: string): [string, string] | null {
  // [debit, credit]
  if (direction === "received") {
    if (event === "registered") return ["1150", "1200"];
    if (event === "cleared") return from === "bounced" ? ["1000", "1200"] : ["1000", "1150"];
    if (event === "bounced") return ["1200", "1150"];
    if (event === "cancelled") return ["1200", "1150"];
  } else {
    if (event === "registered") return ["2000", "2050"];
    if (event === "cleared") return from === "bounced" ? ["2000", "1000"] : ["2050", "1000"];
    if (event === "bounced" || event === "cancelled") return ["2050", "2000"];
  }
  return null;
}

/** Days until due (negative = overdue), counted in whole calendar days. */
export function daysUntil(due: Date, now = new Date()): number {
  const a = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  const b = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((a - b) / 86_400_000);
}

type Cheque = { id: string; workspaceUserId: string; businessId: string | null; direction: string; number: string; amount: number; currency: string; partyName: string };

/** Posts one cheque event; returns false (and logs) when the ledger refuses, e.g. a locked period or no FX rate. */
export async function postChequeEvent(c: Cheque, event: ChequeEvent, from: string, postedBy: string, when = new Date()): Promise<boolean> {
  const pair = chequeLines(c.direction as ChequeDirection, event, from);
  if (!pair) return true;
  try {
    await ensureDefaultChartOfAccounts(c.workspaceUserId, c.businessId);
    const target = await ledgerCurrency(c.workspaceUserId, c.businessId);
    const conv = await toLedger(c.amount, c.currency, target);
    if (!conv) throw new Error(`No ${c.currency}->${target} rate`);
    if (conv.value <= 0) return true;
    await postJournalEntry({
      workspaceUserId: c.workspaceUserId, businessId: c.businessId ?? undefined, postedBy, entryDate: when,
      memo: `Cheque ${c.number} (${c.partyName}) ${event}${conv.note}`,
      sourceRef: `cheque:${c.id}:${event}${event === "cleared" && from === "bounced" ? "-after-bounce" : ""}`,
      lines: [{ accountCode: pair[0], debit: conv.value }, { accountCode: pair[1], credit: conv.value }],
    });
    return true;
  } catch (e) {
    console.error(`[cheque-ledger] ${c.id} ${event}:`, e instanceof Error ? e.message : e);
    return false;
  }
}

/** Open cheques grouped for the overview: due this week, overdue, and totals per currency and direction. */
export async function chequeSummary(workspaceUserId: string, businessId: string | null) {
  const open = await prisma.accountingCheque.findMany({ where: { workspaceUserId, ...(businessId ? { businessId } : {}), status: { in: ["pending", "bounced"] } } });
  const totals: Record<string, { received: number; issued: number }> = {};
  let dueSoon = 0, overdue = 0;
  for (const c of open) {
    const t = (totals[c.currency] ||= { received: 0, issued: 0 });
    t[c.direction as ChequeDirection] = Math.round((t[c.direction as ChequeDirection] + c.amount) * 100) / 100;
    const d = daysUntil(c.dueDate);
    if (c.status === "pending" && d < 0) overdue++;
    else if (c.status === "pending" && d <= 7) dueSoon++;
  }
  return { totals, dueSoon, overdue, bounced: open.filter((c) => c.status === "bounced").length };
}
