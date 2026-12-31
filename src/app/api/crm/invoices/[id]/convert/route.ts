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
  const conflict = () => NextResponse.json({ error: tri(lang, "پیش‌فاکتور باید پذیرفته شده و معتبر باشد", "An accepted, unexpired quote is required", "Ein angenommenes, gültiges Angebot ist erforderlich") }, { status: 409 });
  if (q.status !== "accepted") return conflict();

  // Source ID is the idempotency key. Claim before writing any child records.
  const invoice = await prisma.$transaction(async (tx) => {
    const scope = { userId: ws.workspaceUserId, businessId: ws.businessId };
    const claimed = await tx.crmInvoice.updateMany({
      where: {
        ...scope, id, kind: "quote", status: "accepted", updatedAt: q.updatedAt,
        contact: { ...scope, ...(ws.isAgentRestricted ? { assignedToId: user.id } : {}) },
        OR: [{ dueDate: null }, { dueDate: { gte: new Date(new Date().toISOString().slice(0, 10)) } }],
      },
      data: { status: "converted" },
    });
    if (!claimed.count) return null;
    const days = q.documentSnapshot ? JSON.parse(q.documentSnapshot).company?.days : null;
    const dueDate = days ? new Date(Date.now() + Number(days) * 86400000) : null;
    const draft = await createInvoiceWithNumber(ws.workspaceUserId, {
      businessId: q.businessId,
      contact: { connect: { id: q.contactId } },
      deal: q.dealId ? { connect: { id: q.dealId } } : undefined,
      subtotal: q.subtotal, taxTotal: q.taxTotal, discount: q.discount, total: q.total,
      currency: q.currency, notes: q.notes, paymentInstructions: q.paymentInstructions,
      documentSnapshot: q.documentSnapshot, dueDate, kind: "invoice", convertedFromId: q.id,
      items: { create: q.items.map(({ description, quantity, unitPrice, taxRate, lineTotal, productId }) => ({ description, quantity, unitPrice, taxRate, lineTotal, productId: productId || undefined })) },
    }, 5, ws.businessId, tx, "INV");
    await tx.crmActivity.create({
      data: {
        ...scope, contactId: q.contactId, dealId: q.dealId, type: "note",
        content: `Quote ${q.invoiceNumber} → draft ${draft.invoiceNumber} · ${user.id}`,
      },
    });
    return draft;
  });
  if (!invoice) return conflict();
  return NextResponse.json({ invoice });
}
