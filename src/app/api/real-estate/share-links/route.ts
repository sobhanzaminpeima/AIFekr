export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { isPublicListing, newShareToken, shareLinkState } from "@/lib/realEstate/publicSite";

/** Share links for one of the caller's properties (tokens are never returned again after creation). */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.site");
  if (ctx instanceof NextResponse) return ctx;
  const propertyId = req.nextUrl.searchParams.get("propertyId") ?? "";
  const links = await prisma.propertyShareLink.findMany({ where: { businessId: ctx.org.businessId, propertyId }, orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json({
    links: links.map((l) => ({ id: l.id, state: shareLinkState(l), viewCount: l.viewCount, lastViewedAt: l.lastViewedAt, expiresAt: l.expiresAt, createdAt: l.createdAt })),
  });
}

/** body: { propertyId, expiresInDays? (1–365) }. Only published, available listings can be shared; requires a site. */
export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.site", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  const body = await req.json().catch(() => null);
  const propertyId = typeof body?.propertyId === "string" ? body.propertyId : "";
  const property = propertyId ? await prisma.property.findFirst({ where: { id: propertyId, ...contactScope(ctx) }, select: { id: true, status: true, lifecycle: true } }) : null;
  if (!property) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!isPublicListing(property)) return NextResponse.json({ error: "not_public", code: "not_public" }, { status: 409 });
  if (!(await prisma.agentSite.findUnique({ where: { businessId: ctx.org.businessId }, select: { id: true } }))) {
    return NextResponse.json({ error: "site_required", code: "site_required" }, { status: 409 });
  }
  const days = Number(body?.expiresInDays);
  const expiresAt = Number.isInteger(days) && days >= 1 && days <= 365 ? new Date(Date.now() + days * 86_400_000) : null;
  const { token, tokenHash } = newShareToken();
  const link = await prisma.propertyShareLink.create({ data: { businessId: ctx.org.businessId, propertyId, tokenHash, createdBy: ctx.userId, expiresAt } });
  return NextResponse.json({ id: link.id, token, path: `/s/${token}`, expiresAt }, { status: 201 });
}
