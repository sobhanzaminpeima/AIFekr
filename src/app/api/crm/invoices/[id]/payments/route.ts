export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { PAYMENT_METHODS, checkPayment, cents } from "@/lib/crm/invoiceMoney";
import { postIssued, postPayment } from "@/lib/crm/invoiceLedger";
import { loadInvoiceForUser } from "@/lib/crm/invoiceAccess";

/** Records money received against an invoice — part or all of what is owed. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const lang = await getServerLang();
  const ctx = await loadInvoiceForUser(user.id, id, lang);
  if ("error" in ctx) return ctx.error as Response;
  const { ws } = ctx;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const amount = Number(String(body.amount ?? "").replace(/[,\s]/g, ""));
  const method = typeof body.method === "string" && (PAYMENT_METHODS as readonly string[]).includes(body.method) ? body.method : "bank";
  const paidAt = typeof body.paidAt === "string" && !isNaN(new Date(body.paidAt).getTime()) ? new Date(body.paidAt) : new Date();
  if (paidAt.getTime() > Date.now() + 86400000) return NextResponse.json({ error: tri(lang, "تاریخ پرداخت نمی‌تواند در آینده باشد", "Payment date cannot be in the future", "Zahlungsdatum darf nicht in der Zukunft liegen") }, { status: 400 });

  const REASONS: Record<string, [string, string, string]> = {
    quote: ["برای پیش‌فاکتور پرداخت ثبت نمی‌شود؛ اول آن را به فاکتور تبدیل کنید", "A quote cannot take payments; convert it to an invoice first", "Ein Angebot kann keine Zahlungen erhalten"],
    cancelled: ["فاکتور لغو شده است", "The invoice is cancelled", "Die Rechnung ist storniert"],
    amount: ["مبلغ نامعتبر است", "Invalid amount", "Ungültiger Betrag"],
    too_much: ["مبلغ بیشتر از ماندهٔ فاکتور است", "The amount is more than what is owed", "Der Betrag übersteigt den offenen Betrag"],
    settled: ["این فاکتور کامل پرداخت شده است", "This invoice is already fully paid", "Diese Rechnung ist bereits bezahlt"],
  };

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Re-read inside the transaction: two payments at once must not both fit the same balance.
      const inv = await tx.crmInvoice.findUniqueOrThrow({ where: { id } });
      const check = checkPayment(inv, amount);
      if (!check.ok) return { refused: check.reason } as const;
      const payment = await tx.crmInvoicePayment.create({
        data: {
          invoiceId: id, userId: ws.workspaceUserId, businessId: inv.businessId, amount: cents(amount), paidAt, method,
          reference: typeof body.reference === "string" ? body.reference.trim().slice(0, 120) || null : null,
          note: typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null,
          createdBy: user.id,
        },
      });
      const guard = await tx.crmInvoice.updateMany({
        where: { id, amountPaid: inv.amountPaid },
        data: { amountPaid: check.newPaid, status: check.status, paidAt: check.status === "paid" ? paidAt : null },
      });
      if (!guard.count) throw new Error("concurrent");
      await tx.crmContact.update({ where: { id: inv.contactId }, data: { totalSpent: { increment: Math.round(amount) } } });
      return { payment, wasDraft: inv.status === "draft", inv: { ...inv, amountPaid: check.newPaid, status: check.status } } as const;
    });
    if ("refused" in result) {
      const r = REASONS[result.refused!];
      return NextResponse.json({ error: tri(lang, r[0], r[1], r[2]) }, { status: result.refused === "amount" ? 400 : 409 });
    }
    const scope = { workspaceUserId: ws.workspaceUserId, businessId: ws.businessId };
    let ok = true;
    if (result.wasDraft) ok = (await postIssued(scope, result.inv)) && ok; // paid before being "sent": revenue first
    ok = (await postPayment(scope, result.inv, result.payment.id, result.payment.amount, paidAt)) && ok;
    return NextResponse.json({
      payment: result.payment, amountPaid: result.inv.amountPaid, status: result.inv.status,
      ledgerWarning: ok ? null : tri(lang, "پرداخت ثبت شد ولی ثبت آن در حسابداری با خطا مواجه شد — دفترکل را بررسی کنید.", "Payment saved, but posting it to Accounting failed — please check the ledger.", "Zahlung gespeichert, Buchung fehlgeschlagen — bitte Hauptbuch prüfen."),
    });
  } catch (e) {
    if (e instanceof Error && e.message === "concurrent") return NextResponse.json({ error: tri(lang, "هم‌زمان پرداخت دیگری ثبت شد؛ دوباره تلاش کنید", "Another payment was recorded at the same time; please retry", "Gleichzeitige Zahlung; bitte erneut versuchen") }, { status: 409 });
    throw e;
  }
}
