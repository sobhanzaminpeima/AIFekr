export const dynamic = "force-dynamic";

import { isAllowedIcalUrl } from "@/lib/realEstate/strBookings";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";

const LISTING_TYPES = ["buy", "sell", "rent", "short_term_rent"];
const CURRENCIES = ["IRT", "IRR", "USD", "GBP", "EUR", "TRY"];
const MARKET_CATEGORIES = ["off_plan", "new_build", "resale", "rental"];

function serialize(p: { price: bigint; nightlyPrice: bigint | null; [k: string]: unknown }) {
  return { ...p, price: Number(p.price), nightlyPrice: p.nightlyPrice != null ? Number(p.nightlyPrice) : null };
}

// The Properties module is real-estate-pack-gated (not a plain plan gate),
// so it needs the workspace owner's industryPackId (the pack governs the
// whole team, not just the acting user) alongside the acting user's own
// role/id for the admin-bypass and per-user-override checks.
async function checkPropertyModuleAccess(userId: string, role: string, workspaceUserId: string) {
  const owner = await prisma.user.findUnique({ where: { id: workspaceUserId }, select: { industryPackId: true } });
  return isModuleEnabled({ id: userId, role, industryPackId: owner?.industryPackId ?? null }, "crm.property");
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkPropertyModuleAccess(user.id, user.role, ws.workspaceUserId))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const listingType = searchParams.get("listingType");
  const marketCategory = searchParams.get("marketCategory");

  const properties = await prisma.property.findMany({
    where: {
      userId: ws.workspaceUserId,
      ...businessFilter(ws),
      ...(status ? { status } : {}),
      ...(listingType ? { listingType } : {}),
      ...(marketCategory && MARKET_CATEGORIES.includes(marketCategory) ? { marketCategory } : {}),
      ...(ws.isAgentRestricted ? { crmContact: { assignedToId: ws.actingUserId } } : {}),
    },
    include: {
      // email included on crmContact too, so it can stand in for ownerContact
      // on a short-term rental that predates the create/PATCH bridge below.
      crmContact: { select: { id: true, name: true, phone: true, email: true } },
      crmDeal: { select: { id: true, title: true } },
      // The owner-statements page used to show ownerContactId with no way to
      // tell WHO that was — only the CRM.property (sale-side) contact was
      // ever joined in. Now a real relation (see schema.prisma), so this is
      // just another include.
      ownerContact: { select: { id: true, name: true, phone: true, email: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 500,
  });

  return NextResponse.json({
    properties: properties.map((p) => {
      // Short-term rentals created before ownerContactId was bridged to
      // crmContactId (see the POST/PATCH handlers) have an owner linked in CRM
      // but none in Accounting, so owner statements asked for the owner again
      // from scratch (QA 2026-09-15, U02). Presenting the CRM contact as the
      // owner here fixes those existing rows without a data migration; the
      // stored ownerContactId is left untouched and still wins when set.
      const bridged =
        p.listingType === "short_term_rent" && !p.ownerContact && p.crmContact
          ? { ...p, ownerContactId: p.crmContact.id, ownerContact: p.crmContact }
          : p;
      return serialize(bridged);
    }),
  });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (!(await checkPropertyModuleAccess(user.id, user.role, ws.workspaceUserId))) {
    return NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 });
  }

  const body = await req.json();
  const { title, listingType, propertyType, price, nightlyPrice, currency, bookingLink, address, city, bedrooms, bathrooms, areaSqm, description, images, crmContactId, crmDealId, ownerContactId, marketCategory } = body;

  if (!title?.trim()) return NextResponse.json({ error: tri(lang, "عنوان ملک الزامی است", "Property title is required", "Immobilientitel ist erforderlich") }, { status: 400 });
  if (!LISTING_TYPES.includes(listingType)) return NextResponse.json({ error: tri(lang, "نوع معامله نامعتبر است", "Invalid listing type", "Ungültiger Angebotstyp") }, { status: 400 });
  if (!address?.trim()) return NextResponse.json({ error: tri(lang, "آدرس الزامی است", "Address is required", "Adresse ist erforderlich") }, { status: 400 });
  if (currency !== undefined && !CURRENCIES.includes(currency)) return NextResponse.json({ error: tri(lang, "واحد پولی نامعتبر است", "Invalid currency", "Ungültige Währung") }, { status: 400 });

  if (crmContactId) {
    const contact = await prisma.crmContact.findFirst({ where: { id: crmContactId, userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) } });
    if (!contact) return NextResponse.json({ error: tri(lang, "مالک/مخاطب یافت نشد", "Owner/contact not found", "Eigentümer/Kontakt nicht gefunden") }, { status: 404 });
  }
  if (crmDealId) {
    const deal = await prisma.crmDeal.findFirst({ where: { id: crmDealId, userId: ws.workspaceUserId, ...businessFilter(ws) } });
    if (!deal) return NextResponse.json({ error: tri(lang, "معامله یافت نشد", "Deal not found", "Deal nicht gefunden") }, { status: 404 });
  }
  if (ownerContactId) {
    const owner = await prisma.crmContact.findFirst({ where: { id: ownerContactId, userId: ws.workspaceUserId, ...businessFilter(ws) } });
    if (!owner) return NextResponse.json({ error: tri(lang, "مالک/مخاطب یافت نشد", "Owner/contact not found", "Eigentümer/Kontakt nicht gefunden") }, { status: 404 });
  }

  let resolvedBookingLink: string | undefined;
  let bookingLinkWarning: string | null = null;
  if (bookingLink) {
    try {
      resolvedBookingLink = new URL(bookingLink).toString();
    } catch {
      bookingLinkWarning = tri(lang, "لینک پلتفرم رزرو معتبر به‌نظر نمی‌رسد — بعداً می‌توانید اصلاحش کنید", "The booking platform link doesn't look valid — you can fix it later", "Der Buchungsplattform-Link scheint ungültig zu sein — Sie können ihn später korrigieren");
    }
  }

  const property = await prisma.property.create({
    data: {
      userId: ws.workspaceUserId,
      ...businessFilter(ws),
      title: title.trim(),
      listingType,
      marketCategory: MARKET_CATEGORIES.includes(marketCategory) ? marketCategory : null,
      propertyType: propertyType || "apartment",
      price: listingType === "short_term_rent" ? BigInt(0) : BigInt(Math.round(Number(price) || 0)),
      nightlyPrice: listingType === "short_term_rent" && nightlyPrice ? BigInt(Math.round(Number(nightlyPrice))) : undefined,
      currency: currency || "IRT",
      bookingLink: resolvedBookingLink,
      icalUrl: typeof body.icalUrl === "string" ? (body.icalUrl.trim() && isAllowedIcalUrl(body.icalUrl.trim()) ? body.icalUrl.trim() : null) : undefined,
      address: address.trim(),
      city: city || undefined,
      bedrooms: bedrooms != null ? Number(bedrooms) : undefined,
      bathrooms: bathrooms != null ? Number(bathrooms) : undefined,
      areaSqm: areaSqm != null ? Number(areaSqm) : undefined,
      description: description || undefined,
      images: Array.isArray(images) ? JSON.stringify(images) : undefined,
      crmContactId: crmContactId || undefined,
      crmDealId: crmDealId || undefined,
      // For a short-term rental, the contact picked in the form's "مالک/Owner"
      // field IS the person the accounting module settles with -- but that
      // field writes crmContactId, while owner statements read
      // ownerContactId. Two DB fields behind one UI concept meant an agent who
      // had already linked the owner in CRM was asked to find-or-create that
      // same contact (and re-enter their email) again in Accounting, and could
      // silently pick the wrong one (QA 2026-09-15, U02). An explicit
      // ownerContactId still wins; this only fills the gap when none was given.
      ownerContactId: ownerContactId || (listingType === "short_term_rent" ? crmContactId || undefined : undefined),
    },
  });

  return NextResponse.json({ property: serialize(property), bookingLinkWarning });
}
