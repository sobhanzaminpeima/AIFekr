export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess as financeAccess, fail, num } from "@/lib/inventory/access";
import { ASSET_CATEGORIES, assetPosition, postAcquisition, postDueDepreciation } from "@/lib/accounting/fixedAssets";
import { ledgerCurrency } from "@/lib/accounting/ledgerCurrency";
import { toDate } from "@/lib/inventory/purchases";

export async function GET(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const assets = await prisma.accountingFixedAsset.findMany({ where: { workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) }, orderBy: [{ status: "asc" }, { purchaseDate: "desc" }] });
  const rows = await Promise.all(assets.map(async (x) => ({ ...x, ...(await assetPosition(x)) })));
  const active = rows.filter((r) => r.status === "active");
  const sum = (f: (r: (typeof rows)[number]) => number) => Math.round(active.reduce((s, r) => s + f(r), 0) * 100) / 100;
  return NextResponse.json({ currency: await ledgerCurrency(a.scope.workspaceUserId, a.scope.businessId), assets: rows, totals: { cost: sum((r) => r.cost), bookValue: sum((r) => r.bookValue), monthly: sum((r) => (r.fullyDepreciated ? 0 : r.monthly)), pendingMonths: active.reduce((s, r) => s + r.pendingMonths, 0) } });
}

/** Register an asset (booked at once) and catch its depreciation up to last month. */
export async function POST(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  const cost = num(b.cost), salvage = b.salvageValue === undefined || b.salvageValue === "" ? 0 : num(b.salvageValue), life = Math.floor(num(b.usefulLifeMonths));
  const name = String(b.name || "").trim().slice(0, 120);
  const purchaseDate = toDate(b.purchaseDate);
  if (!name) return fail(tri(a.lang, "نام دارایی الزامی است", "Asset name is required", "Name erforderlich"));
  if (!Number.isFinite(cost) || cost <= 0 || cost > 1e13) return fail(tri(a.lang, "بهای خرید نامعتبر است", "Invalid cost", "Ungültige Kosten"));
  if (!Number.isFinite(salvage) || salvage < 0 || salvage >= cost) return fail(tri(a.lang, "ارزش اسقاط باید کمتر از بهای خرید باشد", "Salvage value must be below cost", "Restwert muss unter den Kosten liegen"));
  if (!Number.isFinite(life) || life < 1 || life > 600) return fail(tri(a.lang, "عمر مفید باید بین ۱ تا ۶۰۰ ماه باشد", "Useful life must be 1–600 months", "Nutzungsdauer 1–600 Monate"));
  if (!purchaseDate || purchaseDate > new Date()) return fail(tri(a.lang, "تاریخ خرید نامعتبر است", "Invalid purchase date", "Ungültiges Kaufdatum"));
  if (b.propertyId && !(await prisma.property.findFirst({ where: { id: String(b.propertyId), userId: a.scope.workspaceUserId } }))) return fail("Property not found", 404);
  const asset = await prisma.accountingFixedAsset.create({
    data: {
      workspaceUserId: a.scope.workspaceUserId, businessId: a.scope.businessId, name, category: (ASSET_CATEGORIES as readonly string[]).includes(b.category) ? b.category : "other",
      propertyId: b.propertyId || null, cost: Math.round(cost * 100) / 100, salvageValue: Math.round(salvage * 100) / 100, purchaseDate, usefulLifeMonths: life,
      paidWith: ["cash", "credit", "opening"].includes(b.paidWith) ? b.paidWith : "cash", note: b.note ? String(b.note).slice(0, 300) : null, createdBy: a.user.id,
    },
  });
  let warning: string | null = null;
  try { await postAcquisition(asset, a.user.id); } catch (e) { warning = e instanceof Error ? e.message : "ledger"; }
  const dep = await postDueDepreciation(asset, a.user.id);
  if (dep.error) warning = dep.error;
  return NextResponse.json({ asset: { ...asset, ...(await assetPosition(asset)) }, depreciationPosted: dep.posted, ledgerWarning: warning && tri(a.lang, `دارایی ثبت شد ولی بخشی از اسناد حسابداری ثبت نشد: ${warning}`, `Asset saved, but some ledger entries failed: ${warning}`, `Gespeichert, Buchung teilweise fehlgeschlagen: ${warning}`) });
}
