export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { createInvoiceWithNumber } from "@/lib/repositories/crmInvoiceRepository";
import { loadInvoiceForUser } from "@/lib/crm/invoiceAccess";

/** Quote → draft invoice with the same lines; the quote is closed as "converted" and points nowhere else. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const lang = await getServerLang();
  const ctx = await loadInvoiceForUser(user.id, id, lang);
  if ("error" in ctx) return ctx.error as Response;
  const { ws, invoice: q } = ctx;
  if (q.kind !== "quote") return NextResponse.json({ error: tri(lang, "فقط پیش‌فاکتور قابل تبدیل است", "Only a quote can be converted", "Nur ein Angebot kann umgewandelt werden") }, { status: 400 });
  if (q.status === "converted" || q.status === "declined") return NextResponse.json({ error: tri(lang, "این پیش‌فاکتور قبلاً بسته شده است", "This quote is already closed", "Dieses Angebot ist bereits abgeschlossen") }, { status: 409 });

  const invoice = await prisma.$transaction(async (tx) => {
    const claimed = await tx.crmInvoice.updateMany({ where: { id, status: { notIn: ["converted", "declined"] } }, data: { status: "converted" } });
    if (!claimed.count) return null;
    return createInvoiceWithNumber(ws.workspaceUserId, {
      businessId: q.businessId,
      contact: { connect: { id: q.contactId } },
      deal: q.dealId ? { connect: { id: q.dealId } } : undefined,
      subtotal: q.subtotal, taxTotal: q.taxTotal, discount: q.discount, total: q.total,
      currency: q.currency, notes: q.notes, paymentInstructions: q.paymentInstructions,
      dueDate: q.dueDate, kind: "invoice", convertedFromId: q.id,
      items: { create: q.items.map(({ description, quantity, unitPrice, taxRate, lineTotal, productId }) => ({ description, quantity, unitPrice, taxRate, lineTotal, productId: productId || undefined })) },
    }, 5, ws.businessId, tx, "INV");
  });
  if (!invoice) return NextResponse.json({ error: tri(lang, "این پیش‌فاکتور قبلاً بسته شده است", "This quote is already closed", "Dieses Angebot ist bereits abgeschlossen") }, { status: 409 });
  return NextResponse.json({ invoice });
}
