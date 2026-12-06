export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { inventoryAccess } from "@/lib/inventory/access";
import { isLowStock } from "@/lib/inventory/stock";
import { cents } from "@/lib/crm/invoiceMoney";
import { ledgerCurrency } from "@/lib/accounting/ledgerCurrency";

/** Stock overview: tracked products with on-hand value, low-stock list and the latest movements. */
export async function GET(req: NextRequest) {
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const where = { userId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) };
  const products = await prisma.crmProduct.findMany({ where: { ...where, isActive: true }, orderBy: { name: "asc" } });
  const tracked = products.filter((p) => p.trackStock);
  const items = tracked.map((p) => ({
    id: p.id, name: p.name, sku: p.sku, unit: p.unit, price: p.price, stockQty: p.stockQty, costPrice: p.costPrice,
    reorderLevel: p.reorderLevel, value: cents(Math.max(0, p.stockQty) * p.costPrice), low: isLowStock(p), negative: p.stockQty < 0,
  }));
  const movements = await prisma.stockMovement.findMany({ where, orderBy: { createdAt: "desc" }, take: 50, include: { product: { select: { name: true, unit: true } } } });
  const openOrders = await prisma.purchaseOrder.count({ where: { ...where, status: { in: ["draft", "ordered"] } } });
  return NextResponse.json({
    currency: await ledgerCurrency(a.scope.workspaceUserId, a.scope.businessId),
    items,
    untracked: products.filter((p) => !p.trackStock).map((p) => ({ id: p.id, name: p.name })),
    totals: { value: cents(items.reduce((s, i) => s + i.value, 0)), low: items.filter((i) => i.low).length, negative: items.filter((i) => i.negative).length, openOrders },
    movements,
  });
}
