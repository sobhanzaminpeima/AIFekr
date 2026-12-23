export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, businessFilter, crmWriteBlock } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);

  const { searchParams } = new URL(req.url);
  const contactId = searchParams.get("contactId");
  const dealId = searchParams.get("dealId");

  // An AGENT can only browse activity attached to a contact/deal assigned to them —
  // no unscoped "all recent activity" feed that would leak other agents' work.
  if (ws.isAgentRestricted) {
    if (contactId) {
      const owned = await prisma.crmContact.findFirst({ where: { id: contactId, userId: ws.workspaceUserId, ...businessFilter(ws), assignedToId: ws.actingUserId } });
      if (!owned) return NextResponse.json({ activities: [] });
    } else if (dealId) {
      const owned = await prisma.crmDeal.findFirst({ where: { id: dealId, userId: ws.workspaceUserId, ...businessFilter(ws), ownerId: ws.actingUserId } });
      if (!owned) return NextResponse.json({ activities: [] });
    } else {
      return NextResponse.json({ activities: [] });
    }
  }

  const activities = await prisma.crmActivity.findMany({
    where: {
      userId: ws.workspaceUserId,
      ...businessFilter(ws),
      ...(contactId ? { contactId } : {}),
      ...(dealId ? { dealId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return NextResponse.json({ activities });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const blocked = await crmWriteBlock(ws);
  if (blocked) return blocked;
  const lang = await getServerLang();

  const { contactId, dealId, type, content } = await req.json();
  if (!type || !content?.trim()) return NextResponse.json({ error: tri(lang, "نوع و متن فعالیت الزامی است", "Activity type and content are required", "Aktivitätstyp und Inhalt sind erforderlich") }, { status: 400 });

  // Only attach to a contact/deal that's actually in this workspace — and, for an
  // AGENT, only one assigned to them.
  if (contactId) {
    const contact = await prisma.crmContact.findFirst({ where: { id: contactId, userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) } });
    if (!contact) return NextResponse.json({ error: tri(lang, "مخاطب یافت نشد", "Contact not found", "Kontakt nicht gefunden") }, { status: 404 });
  }
  if (dealId) {
    const deal = await prisma.crmDeal.findFirst({ where: { id: dealId, userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { ownerId: ws.actingUserId } : {}) } });
    if (!deal) return NextResponse.json({ error: tri(lang, "معامله یافت نشد", "Deal not found", "Deal nicht gefunden") }, { status: 404 });
  }

  const activity = await prisma.crmActivity.create({
    data: { userId: ws.workspaceUserId, ...businessFilter(ws), contactId: contactId || undefined, dealId: dealId || undefined, type, content: content.trim() },
  });

  if (contactId) {
    await prisma.crmContact.updateMany({ where: { id: contactId, userId: ws.workspaceUserId, ...businessFilter(ws) }, data: { lastContact: new Date() } });
  }

  return NextResponse.json({ activity });
}
