export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate } from "@/lib/realEstate/context";
import { scopedWhere } from "@/lib/realEstate/inbox";

/** Conversations of the caller's business (open first by recency). `?status=closed` for closed ones. */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.inbox");
  if (ctx instanceof NextResponse) return ctx;
  const status = req.nextUrl.searchParams.get("status") === "closed" ? "closed" : "open";
  const convs = await prisma.inboxConversation.findMany({
    where: { ...(await scopedWhere(ctx)), status }, orderBy: { lastMessageAt: "desc" }, take: 100,
    include: { messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, direction: true, status: true, createdAt: true } } },
  });
  const contacts = await prisma.crmContact.findMany({ where: { id: { in: convs.map((c) => c.crmContactId) }, businessId: ctx.org.businessId }, select: { id: true, name: true, phone: true, email: true } });
  const byId = new Map(contacts.map((c) => [c.id, c]));
  return NextResponse.json({
    conversations: convs.map((c) => ({ id: c.id, channel: c.channel, status: c.status, unread: c.unread, lastMessageAt: c.lastMessageAt, contact: byId.get(c.crmContactId) ?? null, last: c.messages[0] ?? null })),
  });
}
