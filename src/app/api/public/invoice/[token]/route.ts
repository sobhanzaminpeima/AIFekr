export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/db/prisma";
import { liveStatus, remaining } from "@/lib/crm/invoiceMoney";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

/**
 * Public, unauthenticated — powers /i/<token>, the page a customer opens from the link the
 * business sent. Only that one document: its lines, totals, what is still owed, how to pay,
 * and the seller's public name. Never the customer's own contact details, other invoices,
 * internal notes or anything else from the workspace. Drafts and revoked links answer 404.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inv = await prisma.crmInvoice.findFirst({
    where: { shareToken: token, status: { not: "draft" } },
    select: {
      invoiceNumber: true, kind: true, status: true, issueDate: true, dueDate: true, currency: true,
      subtotal: true, taxTotal: true, discount: true, total: true, amountPaid: true, paymentInstructions: true, businessId: true, userId: true,
      contact: { select: { name: true, company: true } },
      items: { select: { description: true, quantity: true, unitPrice: true, taxRate: true, lineTotal: true } },
    },
  });
  if (!inv) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const biz = inv.businessId ? await prisma.businessWorkspace.findUnique({ where: { id: inv.businessId }, select: { name: true, logoUrl: true, email: true, phone: true } }) : null;
  const owner = biz ? null : await prisma.user.findUnique({ where: { id: inv.userId }, select: { name: true } });
  const origin = publicAppUrl();
  const qr = await QRCode.toDataURL(`${origin}/i/${token}`, { margin: 1, width: 220, color: { dark: "#0B0B0C", light: "#FFFFFF" } });

  const { businessId: _b, userId: _u, ...pub } = inv;
  void _b; void _u;
  return NextResponse.json({
    invoice: { ...pub, status: liveStatus(inv), balance: remaining(inv.total, inv.amountPaid) },
    seller: biz ? { name: biz.name, logoUrl: biz.logoUrl, email: biz.email, phone: biz.phone } : { name: owner?.name || "", logoUrl: null, email: null, phone: null },
    qr,
  }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
