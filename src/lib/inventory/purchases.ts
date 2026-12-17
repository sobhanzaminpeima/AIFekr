import { cents } from "@/lib/crm/invoiceMoney";

export const PO_CURRENCIES = ["GBP", "EUR", "USD", "TRY", "IRT"] as const;

export type PoItemInput = { productId?: string | null; description?: string; quantity?: unknown; unitCost?: unknown };

/** Validates order lines; throws a short message on the first bad one. */
export function normalizePoItems(items: unknown): { productId: string | null; description: string; quantity: number; unitCost: number; lineTotal: number }[] {
  if (!Array.isArray(items) || items.length === 0) throw new Error("At least one line is required");
  if (items.length > 200) throw new Error("Too many lines");
  return (items as PoItemInput[]).map((it, i) => {
    const quantity = Number(it?.quantity);
    const unitCost = Number(it?.unitCost);
    const description = String(it?.description || "").trim().slice(0, 300);
    if (!description) throw new Error(`Line ${i + 1}: description is required`);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e7) throw new Error(`Line ${i + 1}: invalid quantity`);
    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 1e10) throw new Error(`Line ${i + 1}: invalid unit cost`);
    return { productId: typeof it.productId === "string" && it.productId ? it.productId : null, description, quantity, unitCost: cents(unitCost), lineTotal: cents(quantity * unitCost) };
  });
}

export const poTotal = (lines: { lineTotal: number }[]) => cents(lines.reduce((s, l) => s + l.lineTotal, 0));

/** Splits a received order into supplier bills: stocked goods book to Inventory (1300), the rest to the chosen expense account. */
export function billGroups(lines: { lineTotal: number; tracked: boolean }[], otherAccount: string) {
  const groups = new Map<string, number>();
  for (const l of lines) {
    const code = l.tracked ? "1300" : otherAccount;
    groups.set(code, cents((groups.get(code) || 0) + l.lineTotal));
  }
  return [...groups].filter(([, amt]) => amt > 0).map(([accountCode, amount]) => ({ accountCode, amount }));
}

export function toDate(v: unknown): Date | undefined {
  if (typeof v !== "string" || !v) return undefined;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
}
