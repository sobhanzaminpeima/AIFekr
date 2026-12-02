export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate } from "@/lib/realEstate/context";
import { scopedWhere, validateReply } from "@/lib/realEstate/inbox";

async function load(req: NextRequest, id: string, perm: "crm.view" | "crm.edit") {
  const ctx = await requireRealEstate(req, "realestate.inbox", perm);
  if (ctx instanceof NextResponse) return { res: ctx };
  const conv = await prisma.inboxConversation.findFirst({ where: { id, ...(await scopedWhere(ctx)) } });
  if (!conv) return { res: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  return { ctx, conv };
}

/** Messages of one conversation; opening it marks it read. */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const r = await load(req, (await props.params).id, "crm.view");
  if (r.res) return r.res;
  const [messages, contact] = await Promise.all([
    prisma.inboxMessage.findMany({ where: { conversationId: r.conv.id }, orderBy: { createdAt: "asc" }, take: 500 }),
    prisma.crmContact.findFirst({ where: { id: r.conv.crmContactId, businessId: r.conv.businessId }, select: { id: true, name: true, phone: true, email: true } }),
    r.conv.unread ? prisma.inboxConversation.update({ where: { id: r.conv.id }, data: { unread: 0 } }) : null,
  ]);
  return NextResponse.json({ conversation: { id: r.conv.id, channel: r.conv.channel, status: r.conv.status }, contact, messages, sendable: false });
}

/**
 * body: { action: "draft", body } | { action: "approve", messageId } | { action: "discard", messageId } | { action: "close" | "reopen" }.
 * Approval records who approved; no channel adapter is live, so nothing leaves the platform (status stays "approved").
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const r = await load(req, (await props.params).id, "crm.edit");
  if (r.res) return r.res;
  const { ctx, conv } = r;
  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (action === "draft") {
    const v = validateReply(body.body);
    if (!v.ok) return NextResponse.json({ error: v.code, code: v.code }, { status: 400 });
    const msg = await prisma.inboxMessage.create({ data: { conversationId: conv.id, direction: "out", status: "draft", body: v.text, createdBy: ctx.userId } });
    return NextResponse.json({ message: msg }, { status: 201 });
  }
  if (action === "approve" || action === "discard") {
    const where = { id: String(body.messageId ?? ""), conversationId: conv.id, direction: "out", status: "draft" };
    if (action === "discard") {
      const d = await prisma.inboxMessage.deleteMany({ where });
      return d.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const u = await prisma.inboxMessage.updateMany({ where, data: { status: "approved", approvedBy: ctx.userId, approvedAt: new Date() } });
    if (!u.count) return NextResponse.json({ error: "Not found" }, { status: 404 });
    await prisma.inboxConversation.update({ where: { id: conv.id }, data: { lastMessageAt: new Date() } });
    return NextResponse.json({ ok: true, sent: false, reason: "channel_unavailable" });
  }
  if (action === "close" || action === "reopen") {
    await prisma.inboxConversation.update({ where: { id: conv.id }, data: { status: action === "close" ? "closed" : "open" } });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
