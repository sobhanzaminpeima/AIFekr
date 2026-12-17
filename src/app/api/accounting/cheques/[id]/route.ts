export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { CHEQUE_TRANSITIONS, postChequeEvent, type ChequeEvent } from "@/lib/accounting/cheques";
import { toDate } from "@/lib/inventory/purchases";

/** Status change: cleared (money arrived / left the bank), bounced, or cancelled. Claimed atomically so a double click posts once. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  const cheque = await prisma.accountingCheque.findFirst({ where: { id, workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) } });
  if (!cheque) return fail(tri(a.lang, "پیدا نشد", "Not found", "Nicht gefunden"), 404);
  const next = String(b.status || "");
  if (!(CHEQUE_TRANSITIONS[cheque.status] || []).includes(next)) return fail(tri(a.lang, "این تغییر وضعیت مجاز نیست", "This status change is not allowed", "Statuswechsel nicht erlaubt"), 409);
  if (next === "cancelled" && cheque.direction === "received" && !String(b.note || "").trim()) return fail(tri(a.lang, "دلیل برگرداندن چک را بنویسید", "Write why the cheque is returned", "Grund angeben"));
  const when = toDate(b.date) || new Date();
  const claimed = await prisma.accountingCheque.updateMany({ where: { id, status: cheque.status }, data: { status: next, statusAt: when, note: b.note ? `${cheque.note ? cheque.note + " · " : ""}${String(b.note).slice(0, 200)}` : undefined } });
  if (!claimed.count) return fail("Cheque changed, reload", 409);
  const ok = await postChequeEvent(cheque, next as ChequeEvent, cheque.status, a.user.id, when);
  const updated = await prisma.accountingCheque.findUnique({ where: { id } });
  return NextResponse.json({ cheque: updated, ledgerWarning: ok ? null : tri(a.lang, "وضعیت ذخیره شد ولی سند حسابداری ثبت نشد — دفترکل را بررسی کنید.", "Saved, but the ledger entry failed — check the ledger.", "Gespeichert, Buchung fehlgeschlagen.") });
}
