export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { notify } from "@/lib/notifications/create";

// Daily (crontab, shared secret). Stores "overdue" on unpaid invoices past their due date and
// tells each business owner once per day which customers to follow up. It never messages the
// customers themselves: the owner sends the reminder from the invoice (WhatsApp/link) by choice.
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const now = new Date();
  const marked = await prisma.crmInvoice.updateMany({
    where: { kind: "invoice", status: { in: ["sent", "partial"] }, dueDate: { lt: now } },
    data: { status: "overdue" },
  });
  const dayAgo = new Date(now.getTime() - 20 * 3600 * 1000);
  const due = await prisma.crmInvoice.findMany({
    where: { kind: "invoice", status: "overdue", OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: dayAgo } }] },
    select: { id: true, userId: true, total: true, amountPaid: true, currency: true, contact: { select: { name: true } } },
    take: 2000,
  });
  const byOwner = new Map<string, typeof due>();
  for (const i of due) byOwner.set(i.userId, [...(byOwner.get(i.userId) || []), i]);
  for (const [userId, list] of byOwner) {
    const names = [...new Set(list.map((i) => i.contact.name))].slice(0, 4).join("، ");
    await notify(userId, {
      type: "invoice_overdue",
      title: `${list.length} فاکتور سررسیدگذشته`,
      body: `${names}${list.length > 4 ? " و …" : ""} — از صفحهٔ فاکتورها یادآوری بفرستید.`,
      link: "/crm?tab=invoices",
    });
  }
  if (due.length) await prisma.crmInvoice.updateMany({ where: { id: { in: due.map((i) => i.id) } }, data: { lastReminderAt: now } });
  return NextResponse.json({ marked: marked.count, notifiedOwners: byOwner.size });
}
