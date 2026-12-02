/**
 * Real Estate OS — inbox access rules. Business is server-derived; agent-restricted users only see
 * conversations of contacts assigned to them. Outbound text is always a draft first (Draft-and-Approve).
 */
import { prisma } from "@/lib/db/prisma";
import type { RealEstateContext } from "./context";

/** Restricted agents: limit to assigned contacts (resolved here because the conversation has no relation to CrmContact). */
export async function scopedWhere(ctx: RealEstateContext) {
  const base = { businessId: ctx.org.businessId, ownerUserId: ctx.crm.workspaceUserId };
  if (!ctx.crm.isAgentRestricted) return base;
  const mine = await prisma.crmContact.findMany({ where: { businessId: ctx.org.businessId, assignedToId: ctx.crm.actingUserId }, select: { id: true } });
  return { ...base, crmContactId: { in: mine.map((c) => c.id) } };
}

export const MAX_REPLY = 4000;
export function validateReply(body: unknown): { ok: true; text: string } | { ok: false; code: string } {
  const text = typeof body === "string" ? body.trim() : "";
  if (!text) return { ok: false, code: "empty" };
  if (text.length > MAX_REPLY) return { ok: false, code: "too_long" };
  return { ok: true, text };
}
