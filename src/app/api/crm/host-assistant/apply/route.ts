export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { businessFilter } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { createExpense } from "@/lib/accounting/expenses";
import { ensureDefaultChartOfAccounts } from "@/lib/accounting/chartOfAccounts";
import { normalizeProposal } from "@/lib/realEstate/hostAssistant";
import { hostAssistantContext } from "@/lib/realEstate/hostAssistantAccess";

type Result = { kind: "expense" | "booking"; index: number; ok: boolean; id?: string; error?: string };

/** Records the proposal the manager reviewed and edited. Each line succeeds or fails on its own. */
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const lang = await getServerLang();
  const ctx = await hostAssistantContext(user, lang);
  if ("error" in ctx) return ctx.error as Response;
  const { ws, properties, defaultCurrency } = ctx;

  const body = (await req.json().catch(() => ({}))) as { expenses?: unknown; bookings?: unknown; receiptUrl?: unknown };
  const today = new Date().toISOString().slice(0, 10);
  // Re-validate everything the browser sends back: the manager may have edited it.
  const clean = normalizeProposal({ expenses: body.expenses, bookings: body.bookings }, properties, today, defaultCurrency);
  const receiptUrl = typeof body.receiptUrl === "string" && /^https:\/\//.test(body.receiptUrl) ? body.receiptUrl.slice(0, 500) : undefined;
  const results: Result[] = [];

  if (clean.expenses.length) await ensureDefaultChartOfAccounts(ws.workspaceUserId);
  // normalizeProposal drops unusable rows, so line raw rows up by the surviving ones' order.
  for (let i = 0; i < clean.expenses.length; i++) {
    const e = clean.expenses[i];
    const propertyId = e.propertyId;
    try {
      const exp = await createExpense({
        workspaceUserId: ws.workspaceUserId,
        businessId: ws.businessId || undefined,
        propertyId: propertyId || undefined,
        kind: "cash_expense",
        accountCode: e.accountCode,
        amount: e.amount,
        currency: e.currency,
        description: e.description,
        receiptUrl,
        expenseDate: new Date(e.date),
      });
      results.push({ kind: "expense", index: i, ok: true, id: exp.id });
    } catch (err) {
      results.push({ kind: "expense", index: i, ok: false, error: err instanceof Error ? err.message : "error" });
    }
  }

  for (let i = 0; i < clean.bookings.length; i++) {
    const b = clean.bookings[i];
    const propertyId = b.propertyId;
    if (!propertyId) { results.push({ kind: "booking", index: i, ok: false, error: tri(lang, "برای رزرو یک واحد انتخاب کنید", "Choose a unit for the booking", "Wählen Sie eine Einheit") }); continue; }
    const checkIn = new Date(b.checkIn);
    const checkOut = new Date(b.checkOut);
    const conflict = await prisma.propertyBooking.findFirst({
      where: { propertyId, status: { in: ["confirmed", "blocked"] }, checkIn: { lt: checkOut }, checkOut: { gt: checkIn } },
      select: { checkIn: true, checkOut: true },
    });
    if (conflict) {
      const r = `${conflict.checkIn.toISOString().slice(0, 10)} → ${conflict.checkOut.toISOString().slice(0, 10)}`;
      results.push({ kind: "booking", index: i, ok: false, error: tri(lang, `تداخل با رزرو ${r}`, `Overlaps booking ${r}`, `Überschneidung mit ${r}`) });
      continue;
    }
    // A guest with a phone becomes (or reuses) a CRM contact so repeat stays are recognised.
    let contactId: string | undefined;
    if (b.guestName && b.guestPhone) {
      const existing = await prisma.crmContact.findFirst({ where: { userId: ws.workspaceUserId, ...businessFilter(ws), phone: b.guestPhone }, select: { id: true } });
      contactId = existing?.id ?? (await prisma.crmContact.create({
        data: { userId: ws.workspaceUserId, ...businessFilter(ws), name: b.guestName, phone: b.guestPhone, status: "customer", source: "host_assistant", tags: "guest" },
        select: { id: true },
      })).id;
    }
    try {
      const booking = await prisma.propertyBooking.create({
        data: {
          userId: ws.workspaceUserId, ...businessFilter(ws),
          propertyId, checkIn, checkOut,
          guestName: b.guestName || undefined,
          guestPhone: b.guestPhone,
          guestCount: b.guestCount,
          contactId,
          notes: b.notes || undefined,
          grossAmount: b.grossAmount,
          platformFee: b.platformFee,
          cleaningFee: b.cleaningFee,
          currency: b.currency,
        },
        select: { id: true },
      });
      results.push({ kind: "booking", index: i, ok: true, id: booking.id });
    } catch (err) {
      results.push({ kind: "booking", index: i, ok: false, error: err instanceof Error ? err.message : "error" });
    }
  }

  return NextResponse.json({ results, saved: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
}
