export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess, fail } from "@/lib/inventory/access";
import { applyMovement } from "@/lib/inventory/stock";
import { billGroups, toDate } from "@/lib/inventory/purchases";
import { ledgerCurrency, toLedger } from "@/lib/accounting/ledgerCurrency";
import { HOST_EXPENSE_CODES } from "@/lib/realEstate/hostAssistant";

const OTHER_ACCOUNTS = new Set(["5900", ...Object.keys(HOST_EXPENSE_CODES)]);

/**
 * Goods arrived: tracked lines enter stock at their purchase cost (moving the average cost), and the
 * order becomes supplier bills in Expenses — stocked goods to Inventory 1300, the rest to the chosen
 * expense account. The bills reach the ledger when paid, through the existing expense flow.
 * All in one transaction; a second call finds the order already received and changes nothing.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const body = await req.json().catch(() => ({}));
  const otherAccount = OTHER_ACCOUNTS.has(String(body.expenseAccount)) ? String(body.expenseAccount) : "5900";
  const receivedAt = toDate(body.receivedAt) || new Date();
  const dueDate = toDate(body.dueDate);

  // Stock is valued in the books' currency: a EUR order for a GBP business enters stock at today's rate.
  const books = await ledgerCurrency(a.scope.workspaceUserId, a.scope.businessId);
  const pre = await prisma.purchaseOrder.findFirst({ where: { id, userId: a.scope.workspaceUserId }, select: { currency: true } });
  const rate = pre ? await toLedger(1, pre.currency, books) : { value: 1, note: "" };
  if (!rate) return fail(tri(a.lang, `نرخ تبدیل ${pre?.currency} به ${books} در دسترس نیست؛ کمی بعد دوباره امتحان کنید`, `No ${pre?.currency}→${books} rate is available right now; try again shortly`, `Kein Kurs ${pre?.currency}→${books} verfügbar`), 503);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findFirst({ where: { id, userId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) }, include: { items: { include: { product: { select: { trackStock: true } } } }, vendor: true } });
      if (!order) throw Object.assign(new Error(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden")), { status: 404 });
      if (order.status !== "draft" && order.status !== "ordered") throw Object.assign(new Error(tri(a.lang, "این سفارش قبلاً دریافت یا لغو شده", "This order was already received or cancelled", "Bestellung bereits erhalten oder storniert")), { status: 409 });
      // Claim the order first: a concurrent second request now fails the status check above.
      const claimed = await tx.purchaseOrder.updateMany({ where: { id, status: order.status }, data: { status: "received", receivedAt } });
      if (claimed.count !== 1) throw Object.assign(new Error("Order changed, reload"), { status: 409 });

      for (const it of order.items) {
        if (it.productId && it.product?.trackStock) {
          await applyMovement(tx, a.scope, { productId: it.productId, quantity: it.quantity, unitCost: pre && pre.currency !== books ? it.unitCost * rate.value : it.unitCost, type: "purchase", refType: "purchase", refId: order.id, note: order.number, createdBy: a.user.id });
        }
      }
      const bills: { id: string; accountCode: string; amount: number; currency: string }[] = [];
      for (const g of billGroups(order.items.map((it) => ({ lineTotal: it.lineTotal, tracked: !!(it.productId && it.product?.trackStock) })), otherAccount)) {
        bills.push(await tx.accountingExpense.create({
          data: {
            workspaceUserId: a.scope.workspaceUserId, businessId: order.businessId, vendorId: order.vendorId, kind: "bill", accountCode: g.accountCode,
            amount: g.amount, currency: order.currency, description: `${order.number} — ${order.vendor.name}${g.accountCode === "1300" ? " (stock)" : ""}`,
            expenseDate: receivedAt, dueDate, status: "approved",
          },
        }));
      }
      return tx.purchaseOrder.update({ where: { id }, data: { expenseId: bills.map((b) => b.id).join(",") || null }, include: { vendor: { select: { id: true, name: true, phone: true } }, items: true } }).then((o) => ({ order: o, bills }));
    });
    return NextResponse.json(result);
  } catch (e) {
    const status = (e as { status?: number }).status || 400;
    return fail(e instanceof Error ? e.message : "Failed", status);
  }
}
