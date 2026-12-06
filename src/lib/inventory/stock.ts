// Inventory core (finance phase 3). Stock changes only through applyMovement(), which writes the
// append-only StockMovement row and updates CrmProduct.stockQty/costPrice in the same transaction.
// Ledger postings run after commit and are idempotent per movement (sourceRef "stock:<id>").
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { postJournalEntry } from "@/lib/accounting/ledger";
import { ensureDefaultChartOfAccounts } from "@/lib/accounting/chartOfAccounts";
import { cents } from "@/lib/crm/invoiceMoney";

export type Scope = { workspaceUserId: string; businessId?: string | null };
export type MovementType = "opening" | "purchase" | "sale" | "adjust";
type Tx = Prisma.TransactionClient;

const q = (n: number) => Math.round(n * 1000) / 1000;

/** Weighted-average cost after a stock-in. An empty (or negative) stock takes the new cost as is. */
export function averageCost(onHand: number, currentCost: number, inQty: number, inCost: number): number {
  if (inQty <= 0) return currentCost;
  if (onHand <= 0) return cents(inCost);
  return cents((onHand * currentCost + inQty * inCost) / (onHand + inQty));
}

/** How far each tracked product must move so the stock taken by an invoice equals what it now says. */
export function invoiceStockDeltas(
  items: { productId: string | null; quantity: number }[],
  issued: boolean,
  alreadyMoved: Map<string, number>,
): Map<string, number> {
  const want = new Map<string, number>();
  if (issued) for (const it of items) if (it.productId) want.set(it.productId, (want.get(it.productId) || 0) - it.quantity);
  const out = new Map<string, number>();
  for (const id of new Set([...want.keys(), ...alreadyMoved.keys()])) {
    const d = q((want.get(id) || 0) - (alreadyMoved.get(id) || 0));
    if (d !== 0) out.set(id, d);
  }
  return out;
}

export function isLowStock(p: { trackStock: boolean; stockQty: number; reorderLevel: number | null }) {
  return p.trackStock && p.reorderLevel !== null && p.stockQty <= p.reorderLevel;
}

export const PO_TRANSITIONS: Record<string, string[]> = {
  draft: ["ordered", "cancelled"],
  ordered: ["cancelled", "draft"],
  received: [],
  cancelled: [],
};

export type MovementInput = {
  productId: string;
  quantity: number;
  /** Required for stock-in; ignored for stock-out, which always leaves at the current average cost. */
  unitCost?: number;
  type: MovementType;
  refType?: string;
  refId?: string;
  note?: string;
  createdBy: string;
};

export async function applyMovement(tx: Tx, scope: Scope, m: MovementInput) {
  if (!Number.isFinite(m.quantity) || m.quantity === 0) throw new Error("Quantity must be a non-zero number");
  const product = await tx.crmProduct.findFirst({ where: { id: m.productId, userId: scope.workspaceUserId, ...(scope.businessId ? { businessId: scope.businessId } : {}) } });
  if (!product) throw new Error("Product not found");
  if (!product.trackStock) throw new Error("Stock is not tracked for this product");
  const qty = q(m.quantity);
  const unitCost = qty > 0 && m.unitCost !== undefined ? Math.max(0, cents(m.unitCost)) : product.costPrice;
  const costPrice = qty > 0 ? averageCost(product.stockQty, product.costPrice, qty, unitCost) : product.costPrice;
  await tx.crmProduct.update({ where: { id: product.id }, data: { stockQty: q(product.stockQty + qty), costPrice } });
  return tx.stockMovement.create({
    data: {
      userId: scope.workspaceUserId, businessId: product.businessId, productId: product.id, quantity: qty, unitCost,
      type: m.type, refType: m.refType, refId: m.refId, note: m.note?.slice(0, 300), createdBy: m.createdBy,
    },
  });
}

type Moved = { id: string; quantity: number; unitCost: number; type: string; productId: string };

/**
 * Books a movement's value. Purchases are NOT posted here: they reach the ledger when the
 * supplier bill is paid (Dr 1300 / Cr Cash via payExpense), so posting them twice is impossible.
 *   sale out      Dr 5050 COGS        / Cr 1300 Inventory   (reversal swaps)
 *   opening in    Dr 1300 Inventory   / Cr 3000 Equity
 *   adjust in/out Dr 1300 / Cr 4900   or Dr 5900 / Cr 1300
 */
export function ledgerLinesFor(m: Moved): { accountCode: string; debit?: number; credit?: number }[] | null {
  const value = cents(Math.abs(m.quantity) * m.unitCost);
  if (value <= 0) return null;
  const inbound = m.quantity > 0;
  const pair = (dr: string, cr: string) => [{ accountCode: dr, debit: value }, { accountCode: cr, credit: value }];
  if (m.type === "sale") return inbound ? pair("1300", "5050") : pair("5050", "1300");
  if (m.type === "opening") return inbound ? pair("1300", "3000") : pair("3000", "1300");
  if (m.type === "adjust") return inbound ? pair("1300", "4900") : pair("5900", "1300");
  return null;
}

/** Posts every movement's ledger entry; returns false if any failed (the stock change itself stands). */
export async function postMovements(scope: Scope, moved: Moved[], memo: string) {
  let ok = true;
  if (!moved.length) return ok;
  try { await ensureDefaultChartOfAccounts(scope.workspaceUserId, scope.businessId); } catch { /* posting below reports it */ }
  for (const m of moved) {
    const lines = ledgerLinesFor(m);
    if (!lines) continue;
    try {
      await postJournalEntry({ workspaceUserId: scope.workspaceUserId, businessId: scope.businessId ?? undefined, postedBy: "system", memo, sourceRef: `stock:${m.id}`, lines });
    } catch (e) {
      ok = false;
      console.error(`[stock-ledger] ${m.id} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return ok;
}

/**
 * Brings the stock taken by one invoice in line with its current items and status: issuing takes
 * stock out, editing moves only the difference, cancelling puts it back. Safe to call after every
 * change. Returns whether the ledger postings all succeeded.
 */
export async function syncInvoiceStock(invoiceId: string, scope: Scope, userId: string): Promise<boolean> {
  const moved = await prisma.$transaction(async (tx) => {
    const inv = await tx.crmInvoice.findFirst({ where: { id: invoiceId, userId: scope.workspaceUserId }, include: { items: { include: { product: { select: { trackStock: true } } } } } });
    if (!inv) return [];
    const issued = inv.kind !== "quote" && inv.status !== "draft" && inv.status !== "cancelled";
    const tracked = inv.items.filter((it) => it.productId && it.product?.trackStock);
    const prior = await tx.stockMovement.findMany({ where: { refType: "invoice", refId: invoiceId, userId: scope.workspaceUserId } });
    const already = new Map<string, number>();
    const priorCost = new Map<string, { qty: number; value: number }>();
    for (const m of prior) {
      already.set(m.productId, (already.get(m.productId) || 0) + m.quantity);
      const c = priorCost.get(m.productId) || { qty: 0, value: 0 };
      if (m.quantity < 0) priorCost.set(m.productId, { qty: c.qty - m.quantity, value: c.value - m.quantity * m.unitCost });
    }
    const out: Moved[] = [];
    for (const [productId, delta] of invoiceStockDeltas(tracked.map((t) => ({ productId: t.productId, quantity: t.quantity })), issued, already)) {
      // Stock coming back returns at the cost it left at, so COGS reverses exactly.
      const c = priorCost.get(productId);
      const back = delta > 0 && c && c.qty > 0 ? c.value / c.qty : undefined;
      const m = await applyMovement(tx, scope, { productId, quantity: delta, unitCost: back, type: "sale", refType: "invoice", refId: invoiceId, note: inv.invoiceNumber, createdBy: userId })
        .catch((e) => { if (e instanceof Error && /not tracked/.test(e.message)) return null; throw e; });
      if (m) out.push(m);
    }
    return out;
  });
  return postMovements(scope, moved, `Stock for invoice ${invoiceId}`);
}
