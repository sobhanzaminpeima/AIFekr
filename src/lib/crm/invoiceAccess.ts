import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess } from "@/lib/crm/workspace";
import { tri } from "@/lib/i18n/tri";
import type { Lang } from "@/lib/i18n/server";

/** The caller's workspace and one of its invoices (agents only see their own contacts'), or an error response. */
export async function loadInvoiceForUser(userId: string, invoiceId: string, lang: Lang) {
  const ws = await resolveCrmWorkspace(userId);
  if (!hasCrmAccess(ws)) return { error: NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 }) } as const;
  const invoice = await prisma.crmInvoice.findFirst({
    where: { id: invoiceId, userId: ws.workspaceUserId, businessId: ws.businessId, ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) },
    include: { items: true },
  });
  if (!invoice) return { error: NextResponse.json({ error: tri(lang, "پیدا نشد", "Not found", "Nicht gefunden") }, { status: 404 }) } as const;
  return { ws, invoice } as const;
}
