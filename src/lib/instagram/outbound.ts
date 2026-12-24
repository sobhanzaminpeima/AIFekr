import { prisma } from "@/lib/db/prisma";

/**
 * Messages the connected account sent, for the inbox. Every one reaches us
 * twice, in either order: as the send response and as Meta's echo webhook.
 * Both carry the same message id, which is unique here.
 */
const isDuplicate = (e: unknown) => typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "P2002";

export interface OutboundMessage {
  userId: string;
  businessId: string | null;
  contactId: string;
  username?: string | null;
  text: string;
  messageId: string | null;
  /** Used only when Meta returned no message id. */
  eventId?: string;
  origin: "campaign" | "rule";
  campaignId?: string;
  ruleId?: string;
}

/** A message we sent. If its echo came first, that row gets the right label instead of a second row. */
export async function recordOutbound(m: OutboundMessage): Promise<void> {
  const label = { origin: m.origin, campaignId: m.campaignId ?? null, ruleId: m.ruleId ?? null, text: m.text.slice(0, 2000), status: "sent", ...(m.username ? { contactUsername: m.username } : {}) };
  const eventId = m.messageId ? `mid:${m.messageId}` : m.eventId;
  if (!eventId) return;
  try {
    await prisma.instagramDirectMessageLog.create({ data: { userId: m.userId, businessId: m.businessId, eventId, messageId: m.messageId, senderId: m.contactId, direction: "outbound", ...label } });
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    if (m.messageId) await prisma.instagramDirectMessageLog.updateMany({ where: { messageId: m.messageId, userId: m.userId, businessId: m.businessId }, data: label });
  }
}

/** An echo we have no record of was typed by the owner in Instagram. Returns false when the message is already stored. */
export async function recordEcho(m: { userId: string; businessId: string | null; contactId: string; text: string | null; messageId: string; at: Date }): Promise<boolean> {
  try {
    await prisma.instagramDirectMessageLog.create({
      data: { userId: m.userId, businessId: m.businessId, eventId: `mid:${m.messageId}`, messageId: m.messageId, senderId: m.contactId, direction: "outbound", text: m.text?.slice(0, 2000) ?? null, status: "sent", origin: "manual", createdAt: m.at },
    });
    return true;
  } catch (e) {
    if (isDuplicate(e)) return false;
    throw e;
  }
}

/** Gives a reply typed in our inbox its Meta id, replacing the echo row if that arrived first. */
export async function attachMessageId(rowId: string, messageId: string): Promise<void> {
  await prisma.$transaction([
    prisma.instagramDirectMessageLog.deleteMany({ where: { messageId, id: { not: rowId } } }),
    prisma.instagramDirectMessageLog.update({ where: { id: rowId }, data: { messageId } }),
  ]);
}
