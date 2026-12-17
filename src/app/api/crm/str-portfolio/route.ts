export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { nightsBetween, overlapNights } from "@/lib/realEstate/strBookings";
import { stayLines } from "@/lib/realEstate/bookingMoney";

/**
 * GET /api/crm/str-portfolio?month=2026-12
 * One screen for a host running many short-term-rental units: every unit's
 * bookings for the month (multi-unit calendar) and its P&L — real booking
 * income net of platform fees, tracked expenses by account, management fee
 * (same rule as owner statements: % of net profit) and the owner's share.
 */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  const owner = await prisma.user.findUnique({ where: { id: ws.workspaceUserId }, select: { industryPackId: true } });
  if (!(await isModuleEnabled({ id: user.id, role: user.role, industryPackId: owner?.industryPackId ?? null }, "crm.shortTermCalendar"))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const m = (req.nextUrl.searchParams.get("month") || "").match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const year = m ? +m[1] : now.getUTCFullYear();
  const mon = m ? +m[2] - 1 : now.getUTCMonth();
  const start = new Date(Date.UTC(year, mon, 1));
  const end = new Date(Date.UTC(year, mon + 1, 1));
  const daysInMonth = nightsBetween(start, end);

  const scope = { userId: ws.workspaceUserId, ...businessFilter(ws) };
  const properties = await prisma.property.findMany({
    where: { ...scope, listingType: "short_term_rent" },
    select: { id: true, title: true, nightlyPrice: true, currency: true, icalUrl: true, icalLastSyncAt: true, bookingLink: true, ownerContact: { select: { id: true, name: true, phone: true } } },
    orderBy: { title: "asc" },
  });
  const ids = properties.map((p) => p.id);

  const [bookings, expenses, rules] = await Promise.all([
    prisma.propertyBooking.findMany({
      where: { propertyId: { in: ids }, status: { in: ["confirmed", "blocked"] }, checkIn: { lt: end }, checkOut: { gt: start } },
      orderBy: { checkIn: "asc" },
    }),
    prisma.accountingExpense.findMany({
      where: { workspaceUserId: ws.workspaceUserId, propertyId: { in: ids }, status: { not: "rejected" }, expenseDate: { gte: start, lt: end } },
      select: { propertyId: true, accountCode: true, amount: true },
    }),
    prisma.accountingManagementFeeRule.findMany({ where: { workspaceUserId: ws.workspaceUserId } }),
  ]);
  const defaultFee = rules.find((r) => r.propertyId === null)?.feePercent ?? 20;

  const units = properties.map((p) => {
    const nightly = p.nightlyPrice != null ? Number(p.nightlyPrice) : 0;
    const own = bookings.filter((b) => b.propertyId === p.id);
    let bookedNights = 0, gross = 0, platformFees = 0, estimated = 0;
    for (const b of own) {
      if (b.status !== "confirmed") continue;
      // Same rules as owner statements (lib/realEstate/bookingMoney): taxes and deposits are never income.
      const nights = overlapNights(b.checkIn, b.checkOut, start, end);
      const lines = stayLines(b, nights, Math.max(1, nightsBetween(b.checkIn, b.checkOut)), nightly);
      bookedNights += nights;
      for (const l of lines) {
        if (l.kind === "income") gross += l.amount; else platformFees += l.amount;
        if (l.what === "estimate") estimated++;
      }
    }
    const net = gross - platformFees;
    const exp = expenses.filter((e) => e.propertyId === p.id);
    const expenseByAccount: Record<string, number> = {};
    for (const e of exp) expenseByAccount[e.accountCode] = (expenseByAccount[e.accountCode] || 0) + e.amount;
    const expenseTotal = exp.reduce((s, e) => s + e.amount, 0);
    const netProfit = net - expenseTotal;
    const feePercent = rules.find((r) => r.propertyId === p.id)?.feePercent ?? defaultFee;
    const managementFee = Math.max(0, Math.round((netProfit * feePercent) / 100));
    return {
      id: p.id,
      title: p.title,
      currency: p.currency,
      owner: p.ownerContact,
      bookingLink: p.bookingLink,
      icalConnected: !!p.icalUrl,
      icalLastSyncAt: p.icalLastSyncAt,
      bookedNights,
      occupancyPercent: daysInMonth ? Math.round((bookedNights / daysInMonth) * 100) : 0,
      gross, platformFees, income: net, expenseTotal, expenseByAccount, netProfit,
      feePercent, managementFee, ownerShare: netProfit - managementFee,
      bookingsWithoutAmount: estimated,
      bookings: own.map((b) => ({ id: b.id, checkIn: b.checkIn, checkOut: b.checkOut, guestName: b.guestName, guestPhone: b.guestPhone, status: b.status, source: b.source, grossAmount: b.grossAmount, platformFee: b.platformFee })),
    };
  });

  const sum = (k: "gross" | "platformFees" | "income" | "expenseTotal" | "netProfit" | "managementFee" | "ownerShare" | "bookedNights") => units.reduce((s, u) => s + u[k], 0);
  return NextResponse.json({
    month: `${year}-${String(mon + 1).padStart(2, "0")}`,
    daysInMonth,
    units,
    totals: {
      units: units.length,
      bookedNights: sum("bookedNights"),
      occupancyPercent: units.length && daysInMonth ? Math.round((sum("bookedNights") / (units.length * daysInMonth)) * 100) : 0,
      gross: sum("gross"), platformFees: sum("platformFees"), income: sum("income"), expenses: sum("expenseTotal"),
      netProfit: sum("netProfit"), managementFee: sum("managementFee"), ownerShare: sum("ownerShare"),
    },
  });
}
