export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, canReadCrm } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { contactBalance, liveStatus } from "@/lib/crm/invoiceMoney";

/** A customer's money at a glance on their CRM page: what was billed, paid and is still owed, per currency. */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!canReadCrm(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  const contact = await prisma.crmContact.findFirst({ where: { id, userId: ws.workspaceUserId, businessId: ws.businessId, ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) }, select: { id: true } });
  if (!contact) return NextResponse.json({ error: tri(lang, "مخاطب پیدا نشد", "Contact not found", "Kontakt nicht gefunden") }, { status: 404 });

  const invoices = await prisma.crmInvoice.findMany({
    where: { contactId: id, userId: ws.workspaceUserId, businessId: ws.businessId },
    select: {
      convertedFromId: true, items: { select: { id: true, description: true, quantity: true } },
      payments: { select: { id: true, paidAt: true, amount: true }, orderBy: { paidAt: "asc" } },
      id: true, invoiceNumber: true, kind: true, status: true, issueDate: true, dueDate: true, total: true, amountPaid: true, currency: true },
    orderBy: { issueDate: "desc" },

  });
  const currencies = [...new Set(invoices.map((i) => i.currency))];
  const balances = currencies.map((c) => ({ currency: c, ...contactBalance(invoices.filter((i) => i.currency === c)) }));
  const lastPayment = await prisma.crmInvoicePayment.findFirst({ where: { invoice: { contactId: id, userId: ws.workspaceUserId, businessId: ws.businessId } }, orderBy: { paidAt: "desc" }, select: { amount: true, paidAt: true, invoice: { select: { currency: true } } } });
  return NextResponse.json({
    balances,
    lastPayment: lastPayment ? { amount: lastPayment.amount, paidAt: lastPayment.paidAt, currency: lastPayment.invoice.currency } : null,
    invoices: invoices.slice(0, 200).map((i) => ({ ...i, status: liveStatus(i) })),
  });
}
