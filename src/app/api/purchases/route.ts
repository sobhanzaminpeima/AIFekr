export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess, fail } from "@/lib/inventory/access";
import { normalizePoItems, poTotal, PO_CURRENCIES, toDate } from "@/lib/inventory/purchases";

export async function GET(req: NextRequest) {
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const where = { userId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) };
  const status = req.nextUrl.searchParams.get("status");
  const orders = await prisma.purchaseOrder.findMany({ where: { ...where, ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, take: 200, include: { vendor: { select: { id: true, name: true, phone: true } }, items: true } });
  const vendors = await prisma.accountingVendor.findMany({ where: { workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) }, orderBy: { name: "asc" } });
  // What each supplier is still owed: unpaid bills (approved, not yet paid).
  const owed = await prisma.accountingExpense.groupBy({ by: ["vendorId", "currency"], where: { workspaceUserId: a.scope.workspaceUserId, kind: "bill", status: { in: ["approved", "pending_approval"] }, vendorId: { not: null } }, _sum: { amount: true } });
  return NextResponse.json({ orders, vendors: vendors.map((v) => ({ ...v, owed: owed.filter((o) => o.vendorId === v.id).map((o) => ({ currency: o.currency, amount: o._sum.amount || 0 })) })) });
}

/** New purchase order (draft). A supplier can be picked or created on the fly by name. */
export async function POST(req: NextRequest) {
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const body = await req.json().catch(() => ({}));
  const currency = String(body.currency || "GBP").toUpperCase();
  if (!(PO_CURRENCIES as readonly string[]).includes(currency)) return fail(tri(a.lang, "ارز نامعتبر است", "Invalid currency", "Ungültige Währung"));
  let lines;
  try { lines = normalizePoItems(body.items); } catch (e) { return fail((e as Error).message); }

  const scopeWhere = { workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) };
  let vendorId: string | null = null;
  if (typeof body.vendorId === "string" && body.vendorId) {
    const v = await prisma.accountingVendor.findFirst({ where: { id: body.vendorId, ...scopeWhere } });
    if (!v) return fail(tri(a.lang, "تأمین‌کننده پیدا نشد", "Supplier not found", "Lieferant nicht gefunden"), 404);
    vendorId = v.id;
  } else if (typeof body.vendorName === "string" && body.vendorName.trim()) {
    const v = await prisma.accountingVendor.create({ data: { ...scopeWhere, businessId: a.scope.businessId ?? undefined, name: body.vendorName.trim().slice(0, 120), phone: typeof body.vendorPhone === "string" ? body.vendorPhone.slice(0, 40) : undefined } });
    vendorId = v.id;
  }
  if (!vendorId) return fail(tri(a.lang, "تأمین‌کننده را انتخاب کنید", "Choose a supplier", "Lieferant wählen"));

  const productIds = lines.map((l) => l.productId).filter(Boolean) as string[];
  if (productIds.length) {
    const owned = await prisma.crmProduct.count({ where: { id: { in: productIds }, userId: a.scope.workspaceUserId } });
    if (owned !== new Set(productIds).size) return fail(tri(a.lang, "کالا پیدا نشد", "Product not found", "Produkt nicht gefunden"), 404);
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const n = (await prisma.purchaseOrder.count({ where: { userId: a.scope.workspaceUserId } })) + 1 + attempt;
    try {
      const order = await prisma.purchaseOrder.create({
        data: {
          userId: a.scope.workspaceUserId, businessId: a.scope.businessId, vendorId, number: `PO-${String(n).padStart(4, "0")}`, currency, total: poTotal(lines),
          notes: typeof body.notes === "string" ? body.notes.slice(0, 1000) : undefined, expectedAt: toDate(body.expectedAt),
          createdBy: a.user.id, items: { create: lines },
        },
        include: { vendor: { select: { id: true, name: true, phone: true } }, items: true },
      });
      return NextResponse.json({ order });
    } catch (e) {
      if (!(e instanceof Error && /Unique constraint/i.test(e.message))) return fail(e instanceof Error ? e.message : "Failed");
    }
  }
  return fail("Could not allocate an order number, try again", 409);
}
