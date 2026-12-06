export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess as financeAccess, fail, num } from "@/lib/inventory/access";
import { assetPosition, depreciationSchedule, postDisposal, postDueDepreciation } from "@/lib/accounting/fixedAssets";
import { toDate } from "@/lib/inventory/purchases";

async function load(id: string, scope: { workspaceUserId: string; businessId: string | null }) {
  return prisma.accountingFixedAsset.findFirst({ where: { id, workspaceUserId: scope.workspaceUserId, ...(scope.businessId ? { businessId: scope.businessId } : {}) } });
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const asset = await load(id, a.scope);
  if (!asset) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  return NextResponse.json({ asset: { ...asset, ...(await assetPosition(asset)) }, schedule: depreciationSchedule(asset) });
}

/** action "depreciate": post every due month · action "dispose": sold or scrapped, with proceeds (0 = scrapped). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  const asset = await load(id, a.scope);
  if (!asset) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  if (asset.status !== "active") return fail(tri(a.lang, "این دارایی قبلاً واگذار شده است", "This asset was already disposed of", "Bereits abgegangen"), 409);
  if (b.action === "depreciate") {
    const r = await postDueDepreciation(asset, a.user.id);
    return NextResponse.json({ posted: r.posted, asset: { ...asset, ...(await assetPosition(asset)) }, ledgerWarning: r.error || null });
  }
  if (b.action === "dispose") {
    const proceeds = b.proceeds === undefined || b.proceeds === "" ? 0 : num(b.proceeds);
    const when = toDate(b.date) || new Date();
    if (!Number.isFinite(proceeds) || proceeds < 0) return fail(tri(a.lang, "مبلغ فروش نامعتبر است", "Invalid sale amount", "Ungültiger Verkaufsbetrag"));
    if (when < asset.purchaseDate || when > new Date()) return fail(tri(a.lang, "تاریخ واگذاری نامعتبر است", "Invalid disposal date", "Ungültiges Datum"));
    const claimed = await prisma.accountingFixedAsset.updateMany({ where: { id, status: "active" }, data: { status: "disposed", disposedAt: when, disposalAmount: proceeds } });
    if (!claimed.count) return fail("Asset changed, reload", 409);
    try {
      const r = await postDisposal(asset, proceeds, when, a.user.id);
      return NextResponse.json({ result: r, asset: await load(id, a.scope) });
    } catch (e) {
      // Nothing was booked for the disposal itself: put the asset back so the user can retry.
      await prisma.accountingFixedAsset.update({ where: { id }, data: { status: "active", disposedAt: null, disposalAmount: null } });
      return fail(e instanceof Error ? e.message : "Failed");
    }
  }
  return fail("Unknown action");
}
