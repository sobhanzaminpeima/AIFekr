import { documentProfile } from "@/lib/crm/documentProfile";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { createInvoiceWithNumber, computeInvoiceTotals, InvoiceItemInput } from "@/lib/repositories/crmInvoiceRepository";
import { resolveCrmWorkspace, hasCrmAccess, canReadCrm } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { INVOICE_CURRENCIES, cents, liveStatus } from "@/lib/crm/invoiceMoney";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!canReadCrm(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });

  const { searchParams } = new URL(req.url);
  const contactId = searchParams.get("contactId");
  const status = searchParams.get("status");
  const kind = searchParams.get("kind");

  const invoices = await prisma.crmInvoice.findMany({
    where: {
      userId: ws.workspaceUserId,
      businessId: ws.businessId,
      ...(contactId ? { contactId } : {}),
      ...(status ? { status } : {}),
      ...(kind === "quote" || kind === "invoice" ? { kind } : {}),
      ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}),
    },
    include: { contact: { select: { id: true, name: true, phone: true, whatsapp: true } }, items: true, payments: { orderBy: { paidAt: "asc" } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  // "overdue" is shown from the due date even before the nightly job stores it.
  return NextResponse.json({ invoices: invoices.map((i) => ({ ...i, status: liveStatus(i) })) });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });

  const body = await req.json();
  const { contactId, dealId, items, discount, dueDate, notes } = body as {
    contactId: string; dealId?: string; items: InvoiceItemInput[]; discount?: number; dueDate?: string; notes?: string;
  };
  const kind = body.kind === "quote" ? "quote" : "invoice";
  let currency = typeof body.currency === "string" && body.currency ? String(body.currency).toUpperCase() : "IRT";
  if (!(INVOICE_CURRENCIES as readonly string[]).includes(currency)) return NextResponse.json({ error: tri(lang, "ارز نامعتبر است", "Invalid currency", "Ungültige Währung") }, { status: 400 });
  const profile = await documentProfile(prisma, ws.workspaceUserId, ws.businessId) as Record<string, string>;
  const paymentInstructions = (typeof body.paymentInstructions === "string" ? body.paymentInstructions.trim().slice(0, 1000) : "") || profile.instructions;
  const defaultDue = kind === "invoice" && profile.days ? new Date(Date.now() + Number(profile.days) * 86400000) : undefined;

  if (!contactId) return NextResponse.json({ error: tri(lang, "contactId الزامی است", "contactId is required", "contactId ist erforderlich") }, { status: 400 });
  if (!Array.isArray(items) || items.length === 0) return NextResponse.json({ error: tri(lang, "حداقل یک آیتم فاکتور الزامی است", "At least one invoice item is required", "Mindestens eine Rechnungsposition ist erforderlich") }, { status: 400 });

  const contact = await prisma.crmContact.findFirst({ where: { id: contactId, userId: ws.workspaceUserId, businessId: ws.businessId, ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) } });
  if (!contact) return NextResponse.json({ error: tri(lang, "مخاطب پیدا نشد", "Contact not found", "Kontakt nicht gefunden") }, { status: 404 });

  if (dealId) {
    const deal = await prisma.crmDeal.findFirst({ where: { id: dealId, userId: ws.workspaceUserId, businessId: ws.businessId, contactId } });
    if (!deal) return NextResponse.json({ error: tri(lang, "معامله پیدا نشد یا متعلق به این مخاطب نیست", "Deal not found or doesn't belong to this contact", "Deal nicht gefunden oder gehört nicht zu diesem Kontakt") }, { status: 404 });
    // An invoice for a deal is in the deal's currency. The form used to send
    // its default (IRT), so a £12,960 deal became a "۱۲٬۹۶۰ تومان" invoice.
    const dealCurrency = (deal.currency || "IRT").toUpperCase();
    if ((INVOICE_CURRENCIES as readonly string[]).includes(dealCurrency)) currency = dealCurrency;
  }

  const discountAmt = typeof discount === "number" && discount >= 0 ? discount : 0;

  try {
    const { itemsData, subtotal, taxTotal } = computeInvoiceTotals(items);
    const total = cents(Math.max(0, subtotal + taxTotal - discountAmt));

    const invoice = await createInvoiceWithNumber(ws.workspaceUserId, {
      businessId: ws.businessId,
      contact: { connect: { id: contactId } },
      deal: dealId ? { connect: { id: dealId } } : undefined,
      subtotal,
      taxTotal,
      discount: discountAmt,
      total,
      dueDate: dueDate ? new Date(dueDate) : defaultDue,
      notes: notes || undefined,
      kind,
      currency,
      paymentInstructions: paymentInstructions || undefined,
      items: { create: itemsData },
    }, 5, ws.businessId, undefined, kind === "quote" ? "QUO" : "INV");
    return NextResponse.json({ invoice });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : tri(lang, "خطا در ساخت فاکتور", "Failed to create invoice", "Fehler beim Erstellen der Rechnung") }, { status: 400 });
  }
}
