export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { syncPropertyIcal } from "@/lib/realEstate/icalSync";

// Hit by crontab (shared-secret pattern). Pulls every unit's Airbnb/Booking.com
// iCal export so manually-typed and platform bookings live on one calendar.
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const properties = await prisma.property.findMany({ where: { icalUrl: { not: null }, listingType: "short_term_rent" }, select: { id: true }, take: 500 });
  let ok = 0, failed = 0;
  for (const p of properties) {
    try { await syncPropertyIcal(p.id); ok++; } catch (e) { failed++; console.error("[cron str-ical-sync]", p.id, e instanceof Error ? e.message : e); }
  }
  return NextResponse.json({ ok, failed });
}
