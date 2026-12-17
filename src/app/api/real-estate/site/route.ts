export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { validateSlug } from "@/lib/realEstate/publicSite";
import { normalizeEmail } from "@/lib/realEstate/leadImport";

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The caller's business agent site settings (null if not set up yet). */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.site");
  if (ctx instanceof NextResponse) return ctx;
  const [site, listings] = await Promise.all([
    prisma.agentSite.findUnique({ where: { businessId: ctx.org.businessId } }),
    // Listings that may be shared publicly (published + available), for the share-link picker.
    prisma.property.findMany({
      where: { ...contactScope(ctx), lifecycle: "published", status: "available" },
      select: { id: true, title: true, city: true }, orderBy: { updatedAt: "desc" }, take: 200,
    }),
  ]);
  return NextResponse.json({ site, listings });
}

/** Create/update the site. Owner of incoming leads is the server-derived CRM workspace; publishing is explicit. */
export async function PUT(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.site", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Forbidden", code: "RE_FORBIDDEN" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const slug = validateSlug(body.slug);
  if (!slug.ok) return NextResponse.json({ error: slug.code, code: slug.code }, { status: 400 });
  const displayName = str(body.displayName, 120);
  if (!displayName) return NextResponse.json({ error: "displayName_required", code: "displayName_required" }, { status: 400 });
  const emailRaw = str(body.publicEmail, 200);
  const publicEmail = emailRaw ? normalizeEmail(emailRaw) : null;
  if (emailRaw && !publicEmail) return NextResponse.json({ error: "invalid_email", code: "invalid_email" }, { status: 400 });
  const taken = await prisma.agentSite.findUnique({ where: { slug: slug.slug }, select: { businessId: true } });
  if (taken && taken.businessId !== ctx.org.businessId) return NextResponse.json({ error: "slug_taken", code: "slug_taken" }, { status: 409 });
  const data = { slug: slug.slug, displayName, bio: str(body.bio, 1000), publicPhone: str(body.publicPhone, 40), publicEmail, published: body.published === true };
  const site = await prisma.agentSite.upsert({
    where: { businessId: ctx.org.businessId },
    create: { ...data, businessId: ctx.org.businessId, ownerUserId: ctx.crm.workspaceUserId },
    update: data,
  });
  return NextResponse.json({ site });
}
