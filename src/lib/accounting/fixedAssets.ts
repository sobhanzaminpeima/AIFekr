// Fixed assets (finance phase 4): straight-line monthly depreciation, catch-up posting and disposal.
// Amounts are in the books' currency. Every posting is idempotent through its sourceRef.
import { prisma } from "@/lib/db/prisma";
import { postJournalEntry } from "./ledger";
import { ensureDefaultChartOfAccounts } from "./chartOfAccounts";
import { cents } from "@/lib/crm/invoiceMoney";

export const ASSET_CATEGORIES = ["furniture", "appliance", "vehicle", "equipment", "computer", "building", "other"] as const;
/** Typical useful lives (months) offered as defaults in the form. */
export const DEFAULT_LIFE: Record<string, number> = { furniture: 84, appliance: 60, vehicle: 60, equipment: 60, computer: 36, building: 300, other: 60 };

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const addMonths = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));

/**
 * The full monthly schedule: depreciation starts the month after purchase (the first full month of
 * use) and runs for usefulLifeMonths; the last month takes the rounding remainder, so the total is
 * exactly cost - salvage.
 */
export function depreciationSchedule(a: { cost: number; salvageValue: number; usefulLifeMonths: number; purchaseDate: Date }) {
  const base = cents(Math.max(0, a.cost - a.salvageValue));
  const n = Math.max(1, Math.floor(a.usefulLifeMonths));
  const each = cents(base / n);
  const start = addMonths(a.purchaseDate, 1);
  const out: { month: string; amount: number }[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const amount = i === n - 1 ? cents(base - sum) : each;
    sum = cents(sum + amount);
    if (amount > 0) out.push({ month: monthKey(addMonths(start, i)), amount });
  }
  return out;
}

/** Months of the schedule that are due (fully elapsed before `now`) and not yet posted. */
export function dueMonths(schedule: { month: string; amount: number }[], posted: Set<string>, now = new Date(), until?: Date) {
  const last = monthKey(addMonths(now, -1));
  const stop = until ? monthKey(until) : null;
  return schedule.filter((s) => s.month <= last && (!stop || s.month <= stop) && !posted.has(s.month));
}

type Asset = { id: string; workspaceUserId: string; businessId: string | null; name: string; cost: number; salvageValue: number; usefulLifeMonths: number; purchaseDate: Date; paidWith: string; status: string; disposedAt: Date | null };

async function postedMonths(a: Asset): Promise<Set<string>> {
  const rows = await prisma.accountingJournalEntry.findMany({ where: { workspaceUserId: a.workspaceUserId, sourceRef: { startsWith: `asset:dep:${a.id}:` } }, select: { sourceRef: true } });
  return new Set(rows.map((r) => (r.sourceRef || "").split(":").pop()!));
}

/** Book value today, from what has actually been posted. */
export async function assetPosition(a: Asset) {
  const schedule = depreciationSchedule(a);
  const posted = await postedMonths(a);
  const accumulated = cents(schedule.filter((s) => posted.has(s.month)).reduce((s, x) => s + x.amount, 0));
  const pending = a.status === "active" ? dueMonths(schedule, posted) : [];
  return { accumulated, bookValue: cents(a.cost - accumulated), monthly: schedule[0]?.amount ?? 0, pendingMonths: pending.length, pendingAmount: cents(pending.reduce((s, x) => s + x.amount, 0)), fullyDepreciated: accumulated >= cents(a.cost - a.salvageValue) };
}

/** Purchase: Dr 1500 / Cr cash 1000, payables 2000 or equity 3000 (owned before the books started). */
export async function postAcquisition(a: Asset, postedBy: string) {
  await ensureDefaultChartOfAccounts(a.workspaceUserId, a.businessId);
  const credit = a.paidWith === "credit" ? "2000" : a.paidWith === "opening" ? "3000" : "1000";
  return postJournalEntry({
    workspaceUserId: a.workspaceUserId, businessId: a.businessId ?? undefined, postedBy, entryDate: a.purchaseDate,
    memo: `Fixed asset acquired: ${a.name}`, sourceRef: `asset:buy:${a.id}`,
    lines: [{ accountCode: "1500", debit: cents(a.cost) }, { accountCode: credit, credit: cents(a.cost) }],
  });
}

/** Posts every due, unposted month (catch-up). Returns how many months were posted; stops at the first refusal (e.g. a locked period). */
export async function postDueDepreciation(a: Asset, postedBy: string, until?: Date): Promise<{ posted: number; error?: string }> {
  await ensureDefaultChartOfAccounts(a.workspaceUserId, a.businessId);
  const due = dueMonths(depreciationSchedule(a), await postedMonths(a), new Date(), until ?? a.disposedAt ?? undefined);
  let posted = 0;
  for (const m of due) {
    try {
      const [y, mo] = m.month.split("-").map(Number);
      await postJournalEntry({
        workspaceUserId: a.workspaceUserId, businessId: a.businessId ?? undefined, postedBy, entryDate: new Date(Date.UTC(y, mo, 0, 12)),
        memo: `Depreciation ${m.month}: ${a.name}`, sourceRef: `asset:dep:${a.id}:${m.month}`,
        lines: [{ accountCode: "5600", debit: m.amount }, { accountCode: "1590", credit: m.amount }],
      });
      posted++;
    } catch (e) {
      return { posted, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { posted };
}

/**
 * Sold or scrapped: remove cost and accumulated depreciation, book the proceeds, and the difference
 * as a gain (4900) or loss (5900). Depreciation is caught up to the month before disposal first.
 */
export async function postDisposal(a: Asset, proceeds: number, when: Date, postedBy: string) {
  await postDueDepreciation(a, postedBy, addMonths(when, -1));
  const { accumulated } = await assetPosition({ ...a, status: "disposed" });
  const book = cents(a.cost - accumulated);
  const p = cents(Math.max(0, proceeds));
  const lines: { accountCode: string; debit?: number; credit?: number }[] = [{ accountCode: "1500", credit: cents(a.cost) }];
  if (accumulated > 0) lines.push({ accountCode: "1590", debit: accumulated });
  if (p > 0) lines.push({ accountCode: "1000", debit: p });
  const diff = cents(p - book);
  if (diff > 0) lines.push({ accountCode: "4900", credit: diff });
  if (diff < 0) lines.push({ accountCode: "5900", debit: -diff });
  await postJournalEntry({ workspaceUserId: a.workspaceUserId, businessId: a.businessId ?? undefined, postedBy, entryDate: when, memo: `Fixed asset disposed: ${a.name}`, sourceRef: `asset:dispose:${a.id}`, lines });
  return { accumulated, bookValue: book, gain: diff };
}
