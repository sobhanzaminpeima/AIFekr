import { prisma } from "@/lib/db/prisma";
import { parseIcal, isHostBlock, isAllowedIcalUrl } from "./strBookings";

export interface IcalSyncResult {
  created: number;
  updated: number;
  cancelled: number;
  skippedConflicts: number;
}

/**
 * One-way import of a property's Airbnb/Booking.com calendar export.
 * - New UIDs become bookings (source "airbnb_ical"); host blocks are kept as
 *   status "blocked" so the dates show as unavailable without counting as income.
 * - A previously imported booking whose UID vanished from the feed (guest
 *   cancelled) is marked cancelled — never deleted, so amounts the host typed stay.
 * - Manual bookings are never touched; an imported stay that overlaps one is
 *   skipped and counted, so the host can resolve it by hand.
 */
export async function syncPropertyIcal(propertyId: string): Promise<IcalSyncResult> {
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property?.icalUrl || !isAllowedIcalUrl(property.icalUrl)) throw new Error("ical_url_missing");

  const res = await fetch(property.icalUrl, { redirect: "error", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "AIFekr-Calendar/1.0" } });
  if (!res.ok) throw new Error(`ical_fetch_${res.status}`);
  const text = (await res.text()).slice(0, 2_000_000);
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("ical_invalid");
  const events = parseIcal(text);

  const source = /booking\.com/i.test(property.icalUrl) ? "booking_ical" : "airbnb_ical";
  const result: IcalSyncResult = { created: 0, updated: 0, cancelled: 0, skippedConflicts: 0 };
  const seen = new Set<string>();

  for (const ev of events) {
    seen.add(ev.uid);
    const status = isHostBlock(ev) ? "blocked" : "confirmed";
    const reservationCode = ev.description.match(/details\/([A-Z0-9]+)/)?.[1];
    const notes = reservationCode ? `Airbnb ${reservationCode}` : undefined;
    const existing = await prisma.propertyBooking.findFirst({ where: { propertyId, externalUid: ev.uid } });
    if (existing) {
      if (existing.checkIn.getTime() !== ev.start.getTime() || existing.checkOut.getTime() !== ev.end.getTime() || existing.status !== status) {
        await prisma.propertyBooking.update({ where: { id: existing.id }, data: { checkIn: ev.start, checkOut: ev.end, status } });
        result.updated++;
      }
      continue;
    }
    const conflict = await prisma.propertyBooking.findFirst({
      where: { propertyId, status: "confirmed", externalUid: null, checkIn: { lt: ev.end }, checkOut: { gt: ev.start } },
    });
    if (conflict) { result.skippedConflicts++; continue; }
    await prisma.propertyBooking.create({
      data: {
        userId: property.userId,
        businessId: property.businessId,
        propertyId,
        checkIn: ev.start,
        checkOut: ev.end,
        source,
        status,
        externalUid: ev.uid,
        guestName: status === "blocked" ? "بسته شده توسط میزبان" : undefined,
        notes,
      },
    });
    result.created++;
  }

  // Feeds only list current/future stays; only cancel ones that haven't ended yet.
  const vanished = await prisma.propertyBooking.findMany({
    where: { propertyId, externalUid: { not: null }, status: { in: ["confirmed", "blocked"] }, checkOut: { gt: new Date() } },
    select: { id: true, externalUid: true },
  });
  for (const b of vanished) {
    if (b.externalUid && !seen.has(b.externalUid)) {
      await prisma.propertyBooking.update({ where: { id: b.id }, data: { status: "cancelled" } });
      result.cancelled++;
    }
  }

  await prisma.property.update({ where: { id: propertyId }, data: { icalLastSyncAt: new Date() } });
  return result;
}
