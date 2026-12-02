export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { parsePreferences, rankProperties, scoreMatch, type MatchableProperty } from "@/lib/realEstate/matching";

const PROPERTY_SELECT = { id: true, title: true, city: true, propertyType: true, listingType: true, price: true, currency: true, bedrooms: true, status: true, lifecycle: true, updatedAt: true } as const;

/** GET ?contactId=… → matching properties; GET ?propertyId=… → matching leads. Both scoped to the caller's business. */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  const scope = contactScope(ctx);
  const agent = ctx.crm.isAgentRestricted ? { assignedToId: ctx.crm.actingUserId } : {};
  const contactId = req.nextUrl.searchParams.get("contactId");
  const propertyId = req.nextUrl.searchParams.get("propertyId");

  if (contactId) {
    const contact = await prisma.crmContact.findFirst({ where: { id: contactId, ...scope, ...agent }, select: { id: true, customFields: true } });
    if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const props = await prisma.property.findMany({ where: { ...scope, status: "available", lifecycle: "published" }, select: PROPERTY_SELECT, take: 2000 });
    const titles = new Map(props.map((p) => [p.id, p.title]));
    const matches = rankProperties(parsePreferences(contact.customFields), props as MatchableProperty[]);
    return NextResponse.json({ matches: matches.map((m) => ({ ...m, title: titles.get(m.propertyId) })) });
  }

  if (propertyId) {
    const prop = await prisma.property.findFirst({ where: { id: propertyId, ...scope }, select: PROPERTY_SELECT });
    if (!prop) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const contacts = await prisma.crmContact.findMany({ where: { ...scope, ...agent, customFields: { contains: "realEstate" } }, select: { id: true, name: true, customFields: true }, take: 5000 });
    const matches = contacts
      .map((c) => { const m = scoreMatch(parsePreferences(c.customFields), prop as MatchableProperty); return m && m.score > 0 ? { contactId: c.id, name: c.name, score: m.score, reasons: m.reasons, mismatches: m.mismatches, uncertain: m.uncertain } : null; })
      .filter(Boolean)
      .sort((a, b) => b!.score - a!.score)
      .slice(0, 20);
    return NextResponse.json({ matches });
  }
  return NextResponse.json({ error: "contactId or propertyId required" }, { status: 400 });
}
