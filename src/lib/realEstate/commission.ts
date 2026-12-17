/**
 * Real Estate OS P3 — commission ledger (spec §14). Milestones per deal (deposit, completion, …) move
 * expected → invoiced → received, or cancelled. The agreed commission comes from the deal itself
 * (fixed amount, else rate × value); agent splits stay in AccountingCommissionSplit. No money moves here:
 * marking a milestone received only records what the business says it got.
 */
export const MILESTONE_STATES = ["expected", "invoiced", "received", "cancelled"] as const;
export type MilestoneState = (typeof MILESTONE_STATES)[number];

const NEXT: Record<MilestoneState, MilestoneState[]> = {
  expected: ["invoiced", "received", "cancelled"],
  invoiced: ["received", "cancelled"],
  received: [],
  cancelled: [],
};

export function canTransition(from: string, to: string): boolean {
  return (MILESTONE_STATES as readonly string[]).includes(from) && (NEXT[from as MilestoneState] as string[]).includes(to);
}

export function agreedCommission(deal: { commissionAmount: number | null; commissionRate: number | null; value: number }): number | null {
  if (deal.commissionAmount != null && deal.commissionAmount >= 0) return deal.commissionAmount;
  if (deal.commissionRate != null && deal.commissionRate >= 0) return Math.round(deal.value * deal.commissionRate) / 100;
  return null;
}

export interface MilestoneLike { amount: number; status: string }

/** Totals for one deal. `paymentStatus` mirrors CrmDeal.commissionPaymentStatus (unpaid | partial | paid). */
export function summarise(agreed: number | null, ms: MilestoneLike[]) {
  const live = ms.filter((m) => m.status !== "cancelled");
  const scheduled = live.reduce((s, m) => s + m.amount, 0);
  const received = live.filter((m) => m.status === "received").reduce((s, m) => s + m.amount, 0);
  const invoiced = live.filter((m) => m.status === "invoiced").reduce((s, m) => s + m.amount, 0);
  const target = agreed ?? scheduled;
  const paymentStatus = received <= 0 ? "unpaid" : received + 0.005 >= target && target > 0 ? "paid" : "partial";
  return {
    agreed, scheduled, invoiced, received,
    outstanding: Math.max(0, target - received),
    unscheduled: agreed == null ? null : Math.max(0, agreed - scheduled),
    overScheduled: agreed != null && scheduled > agreed + 0.005,
    paymentStatus,
  };
}

export function validateMilestone(b: unknown): { label: string; amount: number; currency: string; dueDate: Date | null } | string {
  if (!b || typeof b !== "object") return "invalid_body";
  const o = b as Record<string, unknown>;
  const label = typeof o.label === "string" ? o.label.trim().slice(0, 80) : "";
  if (!label) return "label_required";
  const amount = typeof o.amount === "number" ? o.amount : Number(o.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e10) return "amount_invalid";
  const currency = typeof o.currency === "string" && /^[A-Z]{3}$/.test(o.currency) ? o.currency : "EUR";
  let dueDate: Date | null = null;
  if (o.dueDate != null && o.dueDate !== "") {
    dueDate = new Date(String(o.dueDate));
    if (Number.isNaN(dueDate.getTime())) return "due_date_invalid";
  }
  return { label, amount: Math.round(amount * 100) / 100, currency, dueDate };
}
