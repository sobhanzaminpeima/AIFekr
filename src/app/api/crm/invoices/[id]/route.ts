import { snapshot } from "@/lib/crm/documentProfile";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { computeInvoiceTotals, InvoiceItemInput } from "@/lib/repositories/crmInvoiceRepository";
import { resolveCrmWorkspace, hasCrmAccess, canReadCrm } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { INVOICE_CURRENCIES, INVOICE_STATUSES, QUOTE_STATUSES, cents, liveStatus, remaining } from "@/lib/crm/invoiceMoney";
import { syncInvoiceStock } from "@/lib/inventory/stock";
import { postAdjustment, postCancelled, postIssued, postPayment } from "@/lib/crm/invoiceLedger";

const crmGate = (lang: Parameters<typeof tri>[0]) => NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!canReadCrm(ws)) return crmGate(lang);

  const invoice = await prisma.crmInvoice.findFirst({
    where: { id: params.id, userId: ws.workspaceUserId, businessId: ws.businessId, ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) },
    include: { items: true, contact: true, deal: { select: { id: true, title: true } }, payments: { orderBy: { paidAt: "asc" } }, revisions: { select: { id: true, createdAt: true }, orderBy: { createdAt: "desc" } } },
  });
  if (!invoice) return NextResponse.json({ error: tri(lang, "پیدا نشد", "Not found", "Nicht gefunden") }, { status: 404 });
  return NextResponse.json({ invoice: { ...invoice, status: liveStatus(invoice) } });
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return crmGate(lang);

  const existing = await prisma.crmInvoice.findFirst({
    where: { id: params.id, userId: ws.workspaceUserId, businessId: ws.businessId, ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) },
    include: { items: true },
  });
  if (!existing) return NextResponse.json({ error: tri(lang, "پیدا نشد", "Not found", "Nicht gefunden") }, { status: 404 });
  const isQuote = existing.kind === "quote";

  const body = await req.json();
  if (isQuote && existing.status !== "draft" && Object.keys(body).some(key => key !== "status")) {
    return NextResponse.json({ error: "Issued quotes are immutable" }, { status: 409 });
  }
  const { status, notes, dueDate, items, discount } = body as {
    status?: string; notes?: string; dueDate?: string | null; items?: InvoiceItemInput[]; discount?: number;
  };
  const allowed: readonly string[] = isQuote ? QUOTE_STATUSES.filter((s) => s !== "converted") : INVOICE_STATUSES.filter((s) => s !== "partial" && s !== "overdue");
  if (status && !allowed.includes(status)) return NextResponse.json({ error: tri(lang, "وضعیت نامعتبر است", "Invalid status", "Ungültiger Status") }, { status: 400 });
  if (existing.status === "converted" || (existing.status === "cancelled" && status && status !== "cancelled")) {
    return NextResponse.json({ error: tri(lang, "این سند بسته شده و قابل تغییر نیست", "This document is closed and cannot be changed", "Dieses Dokument ist abgeschlossen") }, { status: 409 });
  }
  if (!isQuote && status === "draft" && existing.status !== "draft") {
    return NextResponse.json({ error: tri(lang, "فاکتور صادرشده به پیش‌نویس برنمی‌گردد؛ آن را ویرایش یا لغو کنید", "An issued invoice cannot go back to draft; edit or cancel it", "Eine ausgestellte Rechnung kann nicht zum Entwurf werden") }, { status: 409 });
  }
  if (status === "cancelled" && existing.amountPaid > 0) {
    return NextResponse.json({ error: tri(lang, "فاکتوری که پرداخت دارد لغو نمی‌شود؛ ابتدا با مشتری تسویه کنید", "An invoice with payments cannot be cancelled", "Eine Rechnung mit Zahlungen kann nicht storniert werden") }, { status: 409 });
  }
  let currency: string | undefined;
  if (typeof body.currency === "string" && body.currency) {
    currency = body.currency.toUpperCase();
    if (!(INVOICE_CURRENCIES as readonly string[]).includes(currency!)) return NextResponse.json({ error: tri(lang, "ارز نامعتبر است", "Invalid currency", "Ungültige Währung") }, { status: 400 });
    if (existing.status !== "draft" && currency !== existing.currency) return NextResponse.json({ error: tri(lang, "ارز فقط در پیش‌نویس قابل تغییر است", "Currency can only change on a draft", "Währung nur im Entwurf änderbar") }, { status: 409 });
  }
  const paymentInstructions = typeof body.paymentInstructions === "string" ? body.paymentInstructions.trim().slice(0, 1000) : undefined;

  let itemsUpdate: ReturnType<typeof computeInvoiceTotals> | null = null;
  if (items) {
    if (!Array.isArray(items) || items.length === 0) return NextResponse.json({ error: tri(lang, "حداقل یک آیتم فاکتور الزامی است", "At least one invoice item is required", "Mindestens eine Rechnungsposition ist erforderlich") }, { status: 400 });
    try { itemsUpdate = computeInvoiceTotals(items); } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : tri(lang, "آیتم فاکتور نامعتبر است", "Invalid invoice item", "Ungültige Rechnungsposition") }, { status: 400 });
    }
  }

  try {
    const posts: { issued?: boolean; paid?: { paymentId: string; amount: number }; adjust?: { delta: number; revisionId: string }; cancelled?: boolean } = {};
    const invoice = await prisma.$transaction(async (tx) => {
      const current = await tx.crmInvoice.findUniqueOrThrow({ where: { id: params.id }, include: { items: true } });
      // Was the revenue already in the books? (sent, partially paid, overdue or paid)
      if (current.updatedAt.getTime() !== existing.updatedAt.getTime() || current.status === "converted") {
        throw new Error("Document changed. Reload and retry.");
      }
      if (isQuote && status && status !== current.status) {
        const transitions: Record<string, string[]> = { draft: ["sent"], sent: ["accepted", "declined"] };
        if (!transitions[current.status]?.includes(status)) throw new Error("Invalid quote transition");
        await tx.crmActivity.create({ data: {
          userId: ws.workspaceUserId, businessId: current.businessId, contactId: current.contactId,
          dealId: current.dealId, type: "note",
          content: `${current.invoiceNumber} · ${current.status} → ${status} · staff ${user.id}`,
        } });
      }
      const wasIssued = !isQuote && current.status !== "draft" && current.status !== "cancelled";
      const willBeIssued = !isQuote && (status ? status !== "draft" && status !== "cancelled" : wasIssued);

      const discountAmt = discount !== undefined ? Math.max(0, discount) : current.discount;
      const subtotal = itemsUpdate ? itemsUpdate.subtotal : current.subtotal;
      const taxTotal = itemsUpdate ? itemsUpdate.taxTotal : current.taxTotal;
      const total = itemsUpdate || discount !== undefined ? cents(Math.max(0, subtotal + taxTotal - discountAmt)) : current.total;
      if (total < current.amountPaid) throw new Error(tri(lang, "مبلغ فاکتور نمی‌تواند کمتر از مبلغ پرداخت‌شده باشد", "The total cannot go below what was already paid", "Der Betrag darf nicht unter dem bereits Bezahlten liegen"));

      // A customer may already hold a finalized copy: snapshot it before any amount change.
      let revisionId: string | null = null;
      if (current.status !== "draft" && (itemsUpdate || discount !== undefined)) {
        revisionId = (await tx.crmInvoiceRevision.create({ data: { invoiceId: params.id, snapshotJson: JSON.stringify({ ...current, items: current.items }) } })).id;
      }
      if (itemsUpdate) {
        await tx.crmInvoiceItem.deleteMany({ where: { invoiceId: params.id } });
        await tx.crmInvoiceItem.createMany({ data: itemsUpdate.itemsData.map((it) => ({ ...it, invoiceId: params.id })) });
      }

      // "Mark as paid" on an invoice = one payment for whatever is still owed.
      const becamePaid = !isQuote && status === "paid" && current.status !== "paid";
      const owed = becamePaid ? remaining(total, current.amountPaid) : 0;
      if (owed > 0) {
        const p = await tx.crmInvoicePayment.create({ data: { invoiceId: params.id, userId: ws.workspaceUserId, businessId: current.businessId, amount: owed, method: typeof body.paymentMethod === "string" ? body.paymentMethod.slice(0, 20) : "other", note: "marked paid", createdBy: user.id } });
        posts.paid = { paymentId: p.id, amount: owed };
        await tx.crmContact.update({ where: { id: current.contactId }, data: { totalSpent: { increment: Math.round(owed) } } });
      }

      const updated = await tx.crmInvoice.update({
        where: { id: params.id },
        data: {
          documentSnapshot: !current.documentSnapshot && current.status === "draft" && status && status !== "draft" && status !== "cancelled"
            ? await snapshot(tx, ws.workspaceUserId, current.businessId, current.contactId) : undefined,
          status: status || undefined,
          notes: notes !== undefined ? notes : undefined,
          dueDate: dueDate !== undefined ? (dueDate ? new Date(dueDate) : null) : undefined,
          paidAt: becamePaid ? new Date() : undefined,
          amountPaid: becamePaid ? total : undefined,
          currency,
          paymentInstructions,
          discount: discountAmt, subtotal, taxTotal, total,
        },
        include: { items: true, payments: true },
      });

      if (!wasIssued && willBeIssued) posts.issued = true;                       // draft → sent/paid: revenue enters the books
      if (wasIssued && revisionId && total !== current.total) posts.adjust = { delta: total - current.total, revisionId };
      if (wasIssued && status === "cancelled") posts.cancelled = true;
      return updated;
    });

    // Postings run after commit (postJournalEntry has its own transaction); each is idempotent.
    const scope = { workspaceUserId: ws.workspaceUserId, businessId: ws.businessId };
    let ok = true;
    if (posts.issued) ok = (await postIssued(scope, invoice)) && ok;
    if (posts.adjust) ok = (await postAdjustment(scope, invoice, posts.adjust.delta, posts.adjust.revisionId)) && ok;
    if (posts.paid) ok = (await postPayment(scope, invoice, posts.paid.paymentId, posts.paid.amount, new Date())) && ok;
    if (posts.cancelled) ok = (await postCancelled(scope, { ...invoice, total: invoice.total })) && ok;
    // Tracked products leave stock when the invoice is issued and come back if it is cancelled.
    if (!isQuote) ok = (await syncInvoiceStock(invoice.id, scope, user.id).catch((e) => { console.error("[invoice-stock]", e); return false; })) && ok;
    const ledgerWarning = ok ? null : tri(lang, "فاکتور ذخیره شد ولی ثبت آن در حسابداری با خطا مواجه شد — لطفاً دفترکل را بررسی کنید.", "The invoice was saved, but posting it to Accounting failed — please check the ledger.", "Die Rechnung wurde gespeichert, aber die Buchung in der Buchhaltung ist fehlgeschlagen — bitte prüfen Sie das Hauptbuch.", "Fatura kaydedildi ancak muhasebeye kaydedilirken hata oluştu — lütfen defteri kontrol edin.");

    return NextResponse.json({ invoice: { ...invoice, status: liveStatus(invoice) }, ledgerWarning });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : tri(lang, "خطا در ویرایش فاکتور", "Failed to update invoice", "Fehler beim Aktualisieren der Rechnung") }, { status: 400 });
  }
}

/** Only drafts (and unconverted quotes) are deleted; an issued invoice is cancelled instead, so the books keep its trail. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return crmGate(lang);

  const existing = await prisma.crmInvoice.findFirst({
    where: { id: params.id, userId: ws.workspaceUserId, businessId: ws.businessId, ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) },
    include: { _count: { select: { payments: true } } },
  });
  if (!existing) return NextResponse.json({ error: tri(lang, "پیدا نشد", "Not found", "Nicht gefunden") }, { status: 404 });
  const deletable = !existing.convertedFromId && existing._count.payments === 0 && (existing.kind === "quote" ? existing.status !== "converted" : existing.status === "draft");
  if (!deletable) {
    return NextResponse.json({ error: tri(lang, "فاکتور صادرشده حذف نمی‌شود؛ آن را «لغو» کنید تا سابقه‌اش در حسابداری بماند.", "An issued invoice cannot be deleted; cancel it so its trail stays in the books.", "Eine ausgestellte Rechnung kann nicht gelöscht werden; bitte stornieren.") }, { status: 409 });
  }

  await prisma.$transaction([
    prisma.crmInvoiceRevision.deleteMany({ where: { invoiceId: params.id } }),
    prisma.crmInvoiceItem.deleteMany({ where: { invoiceId: params.id } }),
    prisma.crmInvoice.delete({ where: { id: params.id, updatedAt: existing.updatedAt, status: existing.status, AND: { convertedFromId: null } } }),
  ]);
  return NextResponse.json({ success: true });
}
