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

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkModuleAccess(user.id, user.role, ws.workspaceUserId))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const property = await prisma.property.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!property) return NextResponse.json({ error: tri(lang, "ملک یافت نشد", "Property not found", "Immobilie nicht gefunden") }, { status: 404 });

  const bookings = await prisma.propertyBooking.findMany({
    where: { propertyId: params.id },
    include: { contact: { select: { id: true, name: true, phone: true } } },
    orderBy: { checkIn: "asc" },
  });

  return NextResponse.json({ bookings, bookingLink: property.bookingLink, icalUrl: property.icalUrl, icalLastSyncAt: property.icalLastSyncAt });
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkModuleAccess(user.id, user.role, ws.workspaceUserId))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const property = await prisma.property.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!property) return NextResponse.json({ error: tri(lang, "ملک یافت نشد", "Property not found", "Immobilie nicht gefunden") }, { status: 404 });

  const body = await req.json();
  const { checkIn, checkOut, guestName, contactId, notes } = body;
  const money = readBookingMoney(body);
  const guest = readGuestFields(body);
  if (!guest.ok) return NextResponse.json({ error: tri(lang, "تعداد مهمان نامعتبر است", "Invalid guest count", "Ungültige Gästeanzahl") }, { status: 400 });
  if (!money.ok) return NextResponse.json({ error: tri(lang, "مبلغ رزرو نامعتبر است", "Invalid booking amount", "Ungültiger Buchungsbetrag"), field: money.field }, { status: 400 });

  const checkInDate = new Date(checkIn);
  const checkOutDate = new Date(checkOut);
  if (!checkIn || !checkOut || isNaN(checkInDate.getTime()) || isNaN(checkOutDate.getTime())) {
    return NextResponse.json({ error: tri(lang, "تاریخ ورود و خروج نامعتبر است", "Invalid check-in/check-out date", "Ungültiges Check-in-/Check-out-Datum") }, { status: 400 });
  }
  if (checkOutDate <= checkInDate) {
    return NextResponse.json({ error: tri(lang, "تاریخ خروج باید بعد از تاریخ ورود باشد", "Check-out date must be after check-in date", "Das Check-out-Datum muss nach dem Check-in-Datum liegen") }, { status: 400 });
  }

  if (contactId) {
    const contact = await prisma.crmContact.findFirst({ where: { id: contactId, userId: ws.workspaceUserId, ...businessFilter(ws) } });
    if (!contact) return NextResponse.json({ error: tri(lang, "مخاطب یافت نشد", "Contact not found", "Kontakt nicht gefunden") }, { status: 404 });
  }

  // Double-booking guard: any confirmed booking on this property whose
  // [checkIn, checkOut) range overlaps the requested one.
  const conflict = await prisma.propertyBooking.findFirst({
    where: {
      propertyId: params.id,
      status: { in: ["confirmed", "blocked"] },
      checkIn: { lt: checkOutDate },
      checkOut: { gt: checkInDate },
    },
  });
  if (conflict) {
    return NextResponse.json({
      error: tri(
        lang,
        `این بازه با یک رزرو دیگر تداخل دارد (${conflict.checkIn.toISOString().slice(0, 10)} تا ${conflict.checkOut.toISOString().slice(0, 10)})`,
        `This range overlaps another booking (${conflict.checkIn.toISOString().slice(0, 10)} to ${conflict.checkOut.toISOString().slice(0, 10)})`,
        `Dieser Zeitraum überschneidet sich mit einer anderen Buchung (${conflict.checkIn.toISOString().slice(0, 10)} bis ${conflict.checkOut.toISOString().slice(0, 10)})`
      ),
      conflict: { id: conflict.id, checkIn: conflict.checkIn, checkOut: conflict.checkOut },
    }, { status: 409 });
  }

  const booking = await prisma.propertyBooking.create({
    data: {
      userId: ws.workspaceUserId, ...businessFilter(ws),
      propertyId: params.id,
      checkIn: checkInDate,
      checkOut: checkOutDate,
      guestName: guestName || undefined,
      contactId: contactId || undefined,
      notes: notes || undefined,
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
