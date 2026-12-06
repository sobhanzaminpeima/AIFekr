import { prisma } from "@/lib/db/prisma";
import { scopeKeyOf } from "./workspaceMode";
import { getFxSnapshot, convert, getWorkspaceCurrency } from "./reportingFx";

/**
 * The one currency a workspace's ledger is kept in: the base currency picked in Accounting settings,
 * else the currency of its bank accounts, else IRT (what every older workspace has always used).
 * Every posting converts into it, so a GBP host's books are in GBP and a Tehran agency's stay in Toman.
 */
export async function ledgerCurrency(workspaceUserId: string, businessId?: string | null): Promise<string> {
  const s = await prisma.accountingWorkspaceSetting.findUnique({ where: { scopeKey: scopeKeyOf(workspaceUserId, businessId) } }).catch(() => null);
  return s?.baseCurrency || getWorkspaceCurrency(workspaceUserId);
}

export const FX_UNAVAILABLE = "LEDGER_FX_RATE_UNAVAILABLE";

/** Amount in the ledger currency, with a memo note when it was converted; null when no rate exists (callers refuse to guess). */
export async function toLedger(amount: number, currency: string, target: string): Promise<{ value: number; note: string } | null> {
  const from = (currency || target).toUpperCase();
  if (from === target) return { value: amount, note: "" };
  const snap = await getFxSnapshot();
  const c = snap ? convert(amount, from, target, snap) : null;
  if (!c) return null;
  const decimals = target === "IRT" || target === "IRR" ? 0 : 2;
  const value = Math.round(c.value * 10 ** decimals) / 10 ** decimals;
  return { value, note: ` (${amount.toLocaleString("en-US")} ${from} at ${c.rate.toFixed(4)})` };
}
