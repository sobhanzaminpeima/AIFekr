export const dynamic = "force-dynamic";

import { readGuestFields } from "@/lib/realEstate/bookingInput";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { readBookingMoney } from "@/lib/realEstate/bookingMoney";

async function checkModuleAccess(userId: string, role: string, workspaceUserId: string) {
  const owner = await prisma.user.findUnique({ where: { id: workspaceUserId }, select: { industryPackId: true } });
  return isModuleEnabled({ id: userId, role, industryPackId: owner?.industryPackId ?? null }, "crm.shortTermCalendar");
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkModuleAccess(user.id, user.role, ws.workspaceUserId))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const existing = await prisma.propertyBooking.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!existing) return NextResponse.json({ error: tri(lang, "رزرو یافت نشد", "Booking not found", "Buchung nicht gefunden") }, { status: 404 });

  const body = await req.json();
  const { checkIn, checkOut, status, guestName, notes } = body;
  const money = readBookingMoney(body);
  const guest = readGuestFields(body);
  if (!guest.ok) return NextResponse.json({ error: tri(lang, "تعداد مهمان نامعتبر است", "Invalid guest count", "Ungültige Gästeanzahl") }, { status: 400 });
  if (!money.ok) return NextResponse.json({ error: tri(lang, "مبلغ رزرو نامعتبر است", "Invalid booking amount", "Ungültiger Buchungsbetrag"), field: money.field }, { status: 400 });

  let checkInDate: Date | undefined;
  let checkOutDate: Date | undefined;
  if (checkIn !== undefined) checkInDate = new Date(checkIn);
  if (checkOut !== undefined) checkOutDate = new Date(checkOut);

  const nextCheckIn = checkInDate ?? existing.checkIn;
  const nextCheckOut = checkOutDate ?? existing.checkOut;
  const nextStatus = status !== undefined ? status : existing.status;

  if ((checkInDate || checkOutDate) && nextStatus === "confirmed") {
    if (nextCheckOut <= nextCheckIn) {
      return NextResponse.json({ error: tri(lang, "تاریخ خروج باید بعد از تاریخ ورود باشد", "Check-out date must be after check-in date", "Das Check-out-Datum muss nach dem Check-in-Datum liegen") }, { status: 400 });
    }
    const conflict = await prisma.propertyBooking.findFirst({
      where: {
        propertyId: existing.propertyId,
        status: { in: ["confirmed", "blocked"] },
        id: { not: params.id },
        checkIn: { lt: nextCheckOut },
        checkOut: { gt: nextCheckIn },
      },
    });
    if (conflict) {
      const from = conflict.checkIn.toISOString().slice(0, 10);
      const to = conflict.checkOut.toISOString().slice(0, 10);
      return NextResponse.json({
        error: tri(lang, `این بازه با یک رزرو دیگر تداخل دارد (${from} تا ${to})`, `This range conflicts with another booking (${from} to ${to})`, `Dieser Zeitraum überschneidet sich mit einer anderen Buchung (${from} bis ${to})`),
      }, { status: 409 });
    }
  }

  const booking = await prisma.propertyBooking.update({
    where: { id: params.id },
    data: {
      checkIn: checkInDate,
      checkOut: checkOutDate,
      status: status || undefined,
      guestName: guestName !== undefined ? guestName : undefined,
      notes: notes !== undefined ? notes : undefined,
      ...money.data,
      ...guest.data,
    },
  }).catch((e: unknown) => e as Error & { code?: string });
  // The same platform confirmation code twice on one property.
  if (booking instanceof Error) {
    if (booking.code !== "P2002") throw booking;
    return NextResponse.json({ error: tri(lang, "این کد رزرو پلتفرم قبلاً برای این ملک ثبت شده است", "This platform booking code is already recorded for this property", "Dieser Buchungscode ist für diese Immobilie bereits erfasst") }, { status: 409 });
  }

  return NextResponse.json({ booking });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkModuleAccess(user.id, user.role, ws.workspaceUserId))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const existing = await prisma.propertyBooking.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!existing) return NextResponse.json({ error: tri(lang, "رزرو یافت نشد", "Booking not found", "Buchung nicht gefunden") }, { status: 404 });

  await prisma.propertyBooking.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}
