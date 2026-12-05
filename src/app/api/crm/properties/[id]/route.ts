export const dynamic = "force-dynamic";

import { isAllowedIcalUrl } from "@/lib/realEstate/strBookings";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { recordPriceChange } from "@/lib/realEstate/priceHistory";

const MARKET_CATEGORIES = ["off_plan", "new_build", "resale", "rental"];

function serialize(p: { price: bigint; nightlyPrice: bigint | null; [k: string]: unknown }) {
  return { ...p, price: Number(p.price), nightlyPrice: p.nightlyPrice != null ? Number(p.nightlyPrice) : null };
}

async function checkModuleAccess(userId: string, role: string, workspaceUserId: string, moduleKey: string) {
  const owner = await prisma.user.findUnique({ where: { id: workspaceUserId }, select: { industryPackId: true } });
  return isModuleEnabled({ id: userId, role, industryPackId: owner?.industryPackId ?? null }, moduleKey);
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkModuleAccess(user.id, user.role, ws.workspaceUserId, "crm.property"))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const existing = await prisma.property.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!existing) return NextResponse.json({ error: tri(lang, "ملک یافت نشد", "Property not found", "Immobilie nicht gefunden") }, { status: 404 });

  const body = await req.json();
  const { title, propertyType, price, nightlyPrice, currency, bookingLink, address, city, bedrooms, bathrooms, areaSqm, description, images, status, crmContactId, crmDealId, ownerContactId, representationStartDate, representationEndDate, agreedCommissionRate, marketCategory } = body;

  if (ownerContactId) {
    const owner = await prisma.crmContact.findFirst({ where: { id: ownerContactId, userId: ws.workspaceUserId, ...businessFilter(ws) } });
    if (!owner) return NextResponse.json({ error: tri(lang, "مالک/مخاطب یافت نشد", "Owner/contact not found", "Eigentümer/Kontakt nicht gefunden") }, { status: 404 });
  }
  if (currency !== undefined && !["IRT", "IRR", "USD", "GBP", "EUR", "TRY"].includes(currency)) {
    return NextResponse.json({ error: tri(lang, "واحد پولی نامعتبر است", "Invalid currency", "Ungültige Währung") }, { status: 400 });
  }

  const touchesOwnerFields = representationStartDate !== undefined || representationEndDate !== undefined || agreedCommissionRate !== undefined;
  if (touchesOwnerFields && !(await checkModuleAccess(user.id, user.role, ws.workspaceUserId, "crm.owner"))) {
    return NextResponse.json({ error: tri(lang, "ماژول مدیریت مالک برای شما فعال نیست", "The Owner Management module is not enabled for you", "Das Modul Eigentümerverwaltung ist für Sie nicht aktiviert") }, { status: 403 });
  }

  let resolvedBookingLink: string | undefined;
  let bookingLinkWarning: string | null = null;
  if (bookingLink) {
    try {
      resolvedBookingLink = new URL(bookingLink).toString();
    } catch {
      bookingLinkWarning = tri(lang, "لینک پلتفرم رزرو معتبر به‌نظر نمی‌رسد", "The booking platform link doesn't look valid", "Der Buchungsplattform-Link scheint ungültig zu sein");
    }
  }

  // Price/currency/availability edits append a PropertyPriceRevision in the same transaction.
  const property = await prisma.$transaction(async (tx) => {
  const updated = await tx.property.update({
    where: { id: params.id },
    data: {
      title: title !== undefined ? title.trim() : undefined,
      propertyType: propertyType || undefined,
      price: price !== undefined ? BigInt(Math.round(Number(price) || 0)) : undefined,
      nightlyPrice: nightlyPrice !== undefined ? (nightlyPrice != null ? BigInt(Math.round(Number(nightlyPrice))) : null) : undefined,
      currency: currency || undefined,
      bookingLink: bookingLink !== undefined ? resolvedBookingLink : undefined,
      icalUrl: typeof body.icalUrl === "string" ? (body.icalUrl.trim() && isAllowedIcalUrl(body.icalUrl.trim()) ? body.icalUrl.trim() : null) : undefined,
      address: address !== undefined ? address.trim() : undefined,
      city: city !== undefined ? city : undefined,
      bedrooms: bedrooms !== undefined ? Number(bedrooms) : undefined,
      bathrooms: bathrooms !== undefined ? Number(bathrooms) : undefined,
      areaSqm: areaSqm !== undefined ? Number(areaSqm) : undefined,
      description: description !== undefined ? description : undefined,
      marketCategory: marketCategory === undefined ? undefined : MARKET_CATEGORIES.includes(marketCategory) ? marketCategory : null,
      images: images !== undefined ? (Array.isArray(images) ? JSON.stringify(images) : null) : undefined,
      status: status || undefined,
      crmContactId: crmContactId !== undefined ? (crmContactId || null) : undefined,
      crmDealId: crmDealId !== undefined ? (crmDealId || null) : undefined,
      // Mirrors the create route: on a short-term rental, setting the CRM
      // owner link also sets the settlement owner the accounting module reads,
      // unless one was set explicitly. Without this, linking the owner in CRM
      // after the property already existed still left Accounting asking for
      // the owner from scratch (QA 2026-09-15, U02). Only fills an empty
      // ownerContactId -- it never overwrites an owner already chosen there.
      ownerContactId:
        ownerContactId !== undefined
          ? ownerContactId || null
          : crmContactId && existing.listingType === "short_term_rent" && !existing.ownerContactId
            ? crmContactId
            : undefined,
      representationStartDate: representationStartDate !== undefined ? (representationStartDate ? new Date(representationStartDate) : null) : undefined,
      representationEndDate: representationEndDate !== undefined ? (representationEndDate ? new Date(representationEndDate) : null) : undefined,
      agreedCommissionRate: agreedCommissionRate !== undefined ? (agreedCommissionRate != null ? Number(agreedCommissionRate) : null) : undefined,
    },
  });
  await recordPriceChange(tx, {
    propertyId: updated.id, businessId: updated.businessId, actorId: user.id, source: "manual",
    before: { price: existing.price, currency: existing.currency, status: existing.status, updatedAt: existing.updatedAt },
    after: { price: updated.price, currency: updated.currency, status: updated.status },
  });
  return updated;
  });

  return NextResponse.json({ property: serialize(property), bookingLinkWarning });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkModuleAccess(user.id, user.role, ws.workspaceUserId, "crm.property"))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const existing = await prisma.property.findFirst({ where: { id: params.id, userId: ws.workspaceUserId, ...businessFilter(ws) } });
  if (!existing) return NextResponse.json({ error: tri(lang, "ملک یافت نشد", "Property not found", "Immobilie nicht gefunden") }, { status: 404 });

  await prisma.property.delete({ where: { id: params.id } });
  return NextResponse.json({ success: true });
}
