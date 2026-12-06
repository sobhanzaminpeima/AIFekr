export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess, fail, num } from "@/lib/inventory/access";
import { applyMovement, postMovements } from "@/lib/inventory/stock";

/** Stock card of one product: every movement, oldest first, with the running balance. */
export async function GET(req: NextRequest) {
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const productId = req.nextUrl.searchParams.get("productId");
  if (!productId) return fail("productId is required");
  const product = await prisma.crmProduct.findFirst({ where: { id: productId, userId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) } });
  if (!product) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  const rows = await prisma.stockMovement.findMany({ where: { productId, userId: a.scope.workspaceUserId }, orderBy: { createdAt: "asc" } });
  let balance = 0;
  const card = rows.map((m) => ({ ...m, balance: (balance = Math.round((balance + m.quantity) * 1000) / 1000) }));
  return NextResponse.json({ product, movements: card.reverse() });
}

/** Manual stock entries: an opening balance (counted stock at a known cost) or an adjustment (count difference, damage, loss). */
export async function POST(req: NextRequest) {
  const a = await inventoryAccess(req);
  if ("error" in a) return a.error;
  const body = await req.json().catch(() => ({}));
  const type = body.type === "opening" ? "opening" : body.type === "adjust" ? "adjust" : null;
  if (!type) return fail("type must be opening or adjust");
  const quantity = num(body.quantity);
  const unitCost = body.unitCost === undefined || body.unitCost === "" ? undefined : num(body.unitCost);
  if (!Number.isFinite(quantity) || quantity === 0 || Math.abs(quantity) > 1e7) return fail(tri(a.lang, "تعداد معتبر وارد کنید", "Enter a valid quantity", "Gültige Menge eingeben"));
  if (type === "opening" && quantity < 0) return fail(tri(a.lang, "موجودی اول دوره نمی‌تواند منفی باشد", "Opening stock cannot be negative", "Anfangsbestand darf nicht negativ sein"));
  if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) return fail(tri(a.lang, "بهای واحد نامعتبر است", "Invalid unit cost", "Ungültige Stückkosten"));
  if (type === "adjust" && !String(body.note || "").trim()) return fail(tri(a.lang, "دلیل اصلاح موجودی را بنویسید", "Write the reason for the adjustment", "Grund der Korrektur angeben"));
  try {
    const m = await prisma.$transaction((tx) => applyMovement(tx, a.scope, { productId: String(body.productId || ""), quantity, unitCost, type, note: String(body.note || "").trim() || undefined, createdBy: a.user.id }));
    const ok = await postMovements(a.scope, [m], type === "opening" ? "Opening stock" : `Stock adjustment: ${m.note || ""}`);
    const product = await prisma.crmProduct.findUnique({ where: { id: m.productId } });
    return NextResponse.json({ movement: m, product, ledgerWarning: ok ? null : tri(a.lang, "موجودی ثبت شد ولی سند حسابداری آن ثبت نشد — دفترکل را بررسی کنید.", "Stock saved, but its ledger entry failed — check the ledger.", "Bestand gespeichert, Buchung fehlgeschlagen — Hauptbuch prüfen.") });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Failed");
  }
}
