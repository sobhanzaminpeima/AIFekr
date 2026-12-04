export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { parsePayoutCsv } from "@/lib/realEstate/bookingMoney";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;

/**
 * Imports an Airbnb / Booking.com payout or reservation export (CSV text) into one property's
 * bookings. `dryRun: true` only reports what would happen. A row whose confirmation code is
 * already on this property updates that booking; a new row that overlaps a confirmed booking
 * is skipped, never double-booked. No external URL is fetched.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (ws.isAgentRestricted) return NextResponse.json({ error: tri(lang, "دسترسی ندارید", "Not authorized", "Nicht autorisiert") }, { status: 403 });
  const owner = await prisma.user.findUnique({ where: { id: ws.workspaceUserId }, select: { industryPackId: true } });
  if (!isModuleEnabled({ id: user.id, role: user.role, industryPackId: owner?.industryPackId ?? null }, "crm.shortTermCalendar")) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }
  const property = await prisma.property.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!property) return NextResponse.json({ error: tri(lang, "ملک یافت نشد", "Property not found", "Immobilie nicht gefunden") }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { csv?: unknown; dryRun?: unknown; listing?: unknown };
  const csv = typeof body.csv === "string" ? body.csv : "";
  if (!csv.trim()) return NextResponse.json({ error: tri(lang, "فایل خالی است", "The file is empty", "Die Datei ist leer") }, { status: 400 });
  if (Buffer.byteLength(csv, "utf8") > MAX_BYTES) return NextResponse.json({ error: tri(lang, "حجم فایل بیش از ۲ مگابایت است", "The file is larger than 2 MB", "Die Datei ist größer als 2 MB") }, { status: 413 });
  const dryRun = body.dryRun !== false;
  const listing = typeof body.listing === "string" ? body.listing.trim().toLowerCase() : "";

  const parsed = parsePayoutCsv(csv);
  if (parsed.stays.length > MAX_ROWS) return NextResponse.json({ error: tri(lang, "حداکثر ۲۰۰۰ ردیف در هر بار", "At most 2000 rows per file", "Höchstens 2000 Zeilen pro Datei") }, { status: 413 });
  const source = parsed.platform === "airbnb" ? "airbnb_csv" : parsed.platform === "booking" ? "booking_csv" : "csv_import";

  const result = { platform: parsed.platform, created: 0, updated: 0, cancelled: 0, skipped: [...parsed.skipped] as { row: number; reason: string }[], preview: [] as unknown[] };
  for (const [i, st] of parsed.stays.entries()) {
    const row = i + 2;
    if (listing && st.listing && !st.listing.toLowerCase().includes(listing)) { result.skipped.push({ row, reason: "other_listing" }); continue; }
    const money = { grossAmount: st.grossAmount, platformFee: st.platformFee, cleaningFee: st.cleaningFee, taxAmount: st.taxAmount, payoutAmount: st.payoutAmount, currency: st.currency || property.currency || null };
    const existing = st.externalRef ? await prisma.propertyBooking.findFirst({ where: { propertyId: property.id, externalRef: st.externalRef } }) : null;
    if (existing) {
      if (st.cancelled) { result.cancelled++; if (!dryRun) await prisma.propertyBooking.update({ where: { id: existing.id }, data: { status: "cancelled" } }); continue; }
      result.updated++;
      if (!dryRun) await prisma.propertyBooking.update({ where: { id: existing.id }, data: { ...money, checkIn: st.checkIn, checkOut: st.checkOut, guestName: st.guestName ?? existing.guestName } });
      continue;
    }
    if (st.cancelled) { result.skipped.push({ row, reason: "cancelled" }); continue; }
    const conflict = await prisma.propertyBooking.findFirst({ where: { propertyId: property.id, status: "confirmed", checkIn: { lt: st.checkOut }, checkOut: { gt: st.checkIn } } });
    if (conflict) { result.skipped.push({ row, reason: "overlap" }); continue; }
    result.created++;
    if (result.preview.length < 20) result.preview.push({ row, checkIn: st.checkIn, checkOut: st.checkOut, guestName: st.guestName, ...money, externalRef: st.externalRef });
    if (!dryRun) {
      await prisma.propertyBooking.create({
        data: { userId: ws.workspaceUserId, ...businessFilter(ws), propertyId: property.id, checkIn: st.checkIn, checkOut: st.checkOut, guestName: st.guestName ?? undefined, source, status: "confirmed", externalRef: st.externalRef, ...money },
      });
    }
  }
  return NextResponse.json({ ...result, dryRun });
}
