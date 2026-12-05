export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { syncPropertyIcal } from "@/lib/realEstate/icalSync";

/** Host presses "sync from Airbnb" on one unit. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  const owner = await prisma.user.findUnique({ where: { id: ws.workspaceUserId }, select: { industryPackId: true } });
  if (!(await isModuleEnabled({ id: user.id, role: user.role, industryPackId: owner?.industryPackId ?? null }, "crm.shortTermCalendar"))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }
  const property = await prisma.property.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) }, select: { id: true, icalUrl: true } });
  if (!property) return NextResponse.json({ error: tri(lang, "ملک یافت نشد", "Property not found", "Immobilie nicht gefunden") }, { status: 404 });
  if (!property.icalUrl) {
    return NextResponse.json({ error: tri(lang, "اول لینک تقویم iCal ایربی‌ان‌بی را برای این ملک وارد کنید", "Add this unit's Airbnb iCal link first", "Fügen Sie zuerst den Airbnb-iCal-Link dieser Einheit hinzu") }, { status: 400 });
  }
  try {
    const result = await syncPropertyIcal(property.id);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("[ical-sync]", property.id, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: tri(lang, "دریافت تقویم از ایربی‌ان‌بی ناموفق بود؛ لینک را بررسی کنید", "Couldn't fetch the calendar; check the link", "Kalender konnte nicht geladen werden; Link prüfen") }, { status: 502 });
  }
}
