export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess, fail } from "@/lib/inventory/access";
import { normalizePoItems, poTotal, PO_CURRENCIES, toDate } from "@/lib/inventory/purchases";
import { PO_TRANSITIONS } from "@/lib/inventory/stock";

const include = { vendor: { select: { id: true, name: true, phone: true } }, items: true } as const;

async function load(id: string, scope: { workspaceUserId: string; businessId: string | null }) {
  return prisma.purchaseOrder.findFirst({ where: { id, userId: scope.workspaceUserId, ...(scope.businessId ? { businessId: scope.businessId } : {}) }, include });
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const order = await load(id, a.scope);
  if (!order) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  const bills = order.expenseId ? await prisma.accountingExpense.findMany({ where: { id: { in: order.expenseId.split(",") }, workspaceUserId: a.scope.workspaceUserId } }) : [];
  return NextResponse.json({ order, bills });
}

/** Edit lines/notes while not yet received, or move status (draft -> ordered -> cancelled). Receiving has its own endpoint. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const order = await load(id, a.scope);
  if (!order) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  if (order.status === "received" || order.status === "cancelled") return fail(tri(a.lang, "سفارش دریافت‌شده یا لغوشده قابل ویرایش نیست", "A received or cancelled order cannot change", "Erhaltene oder stornierte Bestellung ist gesperrt"), 409);
  const body = await req.json().catch(() => ({}));

  if (body.status !== undefined && body.status !== order.status) {
    if (!(PO_TRANSITIONS[order.status] || []).includes(body.status)) return fail(tri(a.lang, "این تغییر وضعیت مجاز نیست", "This status change is not allowed", "Statuswechsel nicht erlaubt"), 409);
  }
  let lines: ReturnType<typeof normalizePoItems> | null = null;
  if (body.items !== undefined) {
    try { lines = normalizePoItems(body.items); } catch (e) { return fail((e as Error).message); }
    const ids = lines.map((l) => l.productId).filter(Boolean) as string[];
    if (ids.length && (await prisma.crmProduct.count({ where: { id: { in: ids }, userId: a.scope.workspaceUserId } })) !== new Set(ids).size) return fail(tri(a.lang, "کالا پیدا نشد", "Product not found", "Produkt nicht gefunden"), 404);
  }
  let currency: string | undefined;
  if (typeof body.currency === "string") {
    currency = body.currency.toUpperCase();
    if (!(PO_CURRENCIES as readonly string[]).includes(currency!)) return fail(tri(a.lang, "ارز نامعتبر است", "Invalid currency", "Ungültige Währung"));
  }
  let vendorId: string | undefined;
  if (typeof body.vendorId === "string" && body.vendorId !== order.vendorId) {
    const v = await prisma.accountingVendor.findFirst({ where: { id: body.vendorId, workspaceUserId: a.scope.workspaceUserId } });
    if (!v) return fail(tri(a.lang, "تأمین‌کننده پیدا نشد", "Supplier not found", "Lieferant nicht gefunden"), 404);
    vendorId = v.id;
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (lines) {
      await tx.purchaseOrderItem.deleteMany({ where: { orderId: id } });
      await tx.purchaseOrderItem.createMany({ data: lines.map((l) => ({ ...l, orderId: id })) });
    }
    return tx.purchaseOrder.update({
      where: { id },
      data: {
        status: typeof body.status === "string" ? body.status : undefined,
        total: lines ? poTotal(lines) : undefined,
        notes: typeof body.notes === "string" ? body.notes.slice(0, 1000) : undefined,
        expectedAt: body.expectedAt === null ? null : toDate(body.expectedAt),
        currency, vendorId,
      },
      include,
    });
  });
  return NextResponse.json({ order: updated });
}

/** Only a draft is deleted; an order already sent to the supplier is cancelled instead, so the trail stays. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const order = await load(id, a.scope);
  if (!order) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  if (order.status !== "draft") return fail(tri(a.lang, "فقط پیش‌نویس حذف می‌شود؛ بقیه را لغو کنید", "Only drafts can be deleted; cancel the others", "Nur Entwürfe löschbar; andere stornieren"), 409);
  await prisma.purchaseOrder.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
