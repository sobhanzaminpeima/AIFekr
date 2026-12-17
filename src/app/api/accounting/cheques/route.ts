export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess as financeAccess, fail, num } from "@/lib/inventory/access";
import { CHEQUE_CURRENCIES, chequeSummary, daysUntil, postChequeEvent } from "@/lib/accounting/cheques";
import { toDate } from "@/lib/inventory/purchases";

export async function GET(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const where = { workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) };
  const cheques = await prisma.accountingCheque.findMany({ where, orderBy: [{ status: "asc" }, { dueDate: "asc" }], take: 500 });
  return NextResponse.json({ cheques: cheques.map((c) => ({ ...c, daysLeft: daysUntil(c.dueDate) })), summary: await chequeSummary(a.scope.workspaceUserId, a.scope.businessId) });
}

/** Register a cheque received from a customer or issued to a supplier; it is booked at once (1150 or 2050). */
export async function POST(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  const direction = b.direction === "issued" ? "issued" : b.direction === "received" ? "received" : null;
  const amount = num(b.amount);
  const currency = String(b.currency || "").toUpperCase();
  const dueDate = toDate(b.dueDate);
  const number = String(b.number || "").trim().slice(0, 40);
  const partyName = String(b.partyName || "").trim().slice(0, 120);
  if (!direction) return fail("direction must be received or issued");
  if (!number || !partyName) return fail(tri(a.lang, "شمارهٔ چک و نام طرف حساب الزامی است", "Cheque number and party name are required", "Schecknummer und Name sind erforderlich"));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) return fail(tri(a.lang, "مبلغ نامعتبر است", "Invalid amount", "Ungültiger Betrag"));
  if (!(CHEQUE_CURRENCIES as readonly string[]).includes(currency)) return fail(tri(a.lang, "ارز نامعتبر است", "Invalid currency", "Ungültige Währung"));
  if (!dueDate) return fail(tri(a.lang, "تاریخ سررسید الزامی است", "Due date is required", "Fälligkeitsdatum erforderlich"));
  const scope = { workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) };
  if (b.contactId && !(await prisma.crmContact.findFirst({ where: { id: String(b.contactId), userId: a.scope.workspaceUserId } }))) return fail("Contact not found", 404);
  if (b.vendorId && !(await prisma.accountingVendor.findFirst({ where: { id: String(b.vendorId), ...scope } }))) return fail("Supplier not found", 404);
  const dup = await prisma.accountingCheque.findFirst({ where: { ...scope, direction, number, bankName: b.bankName || null, status: { not: "cancelled" } } });
  if (dup) return fail(tri(a.lang, "این چک قبلاً ثبت شده است", "This cheque is already recorded", "Dieser Scheck ist bereits erfasst"), 409);

  const cheque = await prisma.accountingCheque.create({
    data: {
      ...scope, businessId: a.scope.businessId, direction, number, bankName: b.bankName ? String(b.bankName).slice(0, 80) : null, amount: Math.round(amount * 100) / 100, currency,
      issueDate: toDate(b.issueDate) || new Date(), dueDate, partyName, contactId: b.contactId || null, vendorId: b.vendorId || null,
      note: b.note ? String(b.note).slice(0, 300) : null, createdBy: a.user.id,
    },
  });
  const ok = await postChequeEvent(cheque, "registered", "none", a.user.id, cheque.issueDate);
  return NextResponse.json({ cheque, ledgerWarning: ok ? null : tri(a.lang, "چک ثبت شد ولی سند حسابداری آن ثبت نشد — دفترکل را بررسی کنید.", "The cheque was saved, but its ledger entry failed — check the ledger.", "Scheck gespeichert, Buchung fehlgeschlagen.") });
}
