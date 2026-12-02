/**
 * Real Estate OS — DB outbox worker (ADR-001: no queue service). Claims due events atomically,
 * dispatches by topic, retries with backoff and parks poison events as `dead`.
 * Handlers must be idempotent: an event can be re-run after a crash between handle and mark-done.
 */
import { prisma } from "@/lib/db/prisma";
import { notify } from "@/lib/notifications/create";

export const MAX_ATTEMPTS = 5;
/** 1m, 5m, 25m, 2h05m … */
export const backoffMs = (attempt: number) => 60_000 * 5 ** Math.max(0, attempt - 1);

type Handler = (payload: Record<string, unknown>, ev: { id: string; businessId: string | null }) => Promise<void>;

const HANDLERS: Record<string, Handler> = {
  "realestate.lead.public": async (p, ev) => {
    const ownerUserId = String(p.ownerUserId ?? "");
    const contact = p.contactId ? await prisma.crmContact.findFirst({ where: { id: String(p.contactId), businessId: ev.businessId ?? undefined }, select: { name: true } }) : null;
    if (!ownerUserId || !contact) throw new Error("lead_not_found");
    // Idempotent: one notification per event (link carries the event id).
    const link = `/crm?tab=inbox&c=${encodeURIComponent(String(p.conversationId ?? ""))}&e=${ev.id}`;
    if (await prisma.notification.findFirst({ where: { userId: ownerUserId, link }, select: { id: true } })) return;
    await notify(ownerUserId, {
      type: "realestate_lead",
      title: p.existing ? `پیام تازه از ${contact.name}` : `مشتری جدید از صفحهٔ عمومی: ${contact.name}`,
      body: p.propertyId ? "دربارهٔ یکی از ملک‌های شما درخواست داده است." : "از صفحهٔ مشاور شما درخواست داده است.",
      link,
    });
  },
};

export async function processOutbox(limit = 50, now = new Date()) {
  const due = await prisma.outboxEvent.findMany({ where: { status: "pending", nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: "asc" }, take: limit, select: { id: true } });
  const result = { claimed: 0, done: 0, retried: 0, dead: 0, skipped: 0 };
  for (const { id } of due) {
    // Atomic claim so two workers never run the same event.
    const claim = await prisma.outboxEvent.updateMany({ where: { id, status: "pending" }, data: { status: "processing", attempts: { increment: 1 }, nextAttemptAt: now } });
    if (claim.count !== 1) { result.skipped++; continue; }
    result.claimed++;
    const ev = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    const handler = HANDLERS[ev.topic];
    try {
      if (!handler) throw new Error(`no_handler:${ev.topic}`);
      await handler(JSON.parse(ev.payload), ev);
      await prisma.outboxEvent.update({ where: { id }, data: { status: "done", processedAt: new Date(), lastError: null } });
      result.done++;
    } catch (e) {
      const dead = ev.attempts >= MAX_ATTEMPTS;
      await prisma.outboxEvent.update({
        where: { id },
        data: { status: dead ? "dead" : "pending", lastError: String((e as Error).message).slice(0, 500), nextAttemptAt: new Date(now.getTime() + backoffMs(ev.attempts)) },
      });
      if (dead) result.dead++; else result.retried++;
    }
  }
  // Recover events stuck in `processing` (worker crashed) after 15 minutes.
  await prisma.outboxEvent.updateMany({ where: { status: "processing", nextAttemptAt: { lte: new Date(now.getTime() - 15 * 60_000) } }, data: { status: "pending" } });
  return result;
}
