/**
 * Real Estate OS P3 — Business Doctor daily briefing (spec §12). Rule-based from the caller's own scoped
 * data; no model call, no cost. Every insight carries its count, date range, data source and a link.
 * A metric that cannot be computed is omitted (never invented); an empty business gets setup actions.
 */
import { prisma } from "@/lib/db/prisma";
import type { RealEstateContext } from "./context";
import { contactScope } from "./context";
import { parsePreferences, rankProperties, type MatchableProperty } from "./matching";

export type Priority = "high" | "medium" | "low";
export interface Insight {
  code: string; priority: Priority; count: number;
  range: { from: string | null; to: string }; source: string; href: string; action: string;
}
export interface Briefing { generatedAt: string; timezone: string; insights: Insight[]; setup: string[] }

const DAY = 86_400_000;
const ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

/** Keeps only non-empty insights, highest priority and count first. Pure, for tests. */
export function rankInsights(list: (Insight | null)[]): Insight[] {
  return list.filter((i): i is Insight => !!i && i.count > 0).sort((a, b) => ORDER[a.priority] - ORDER[b.priority] || b.count - a.count);
}

export async function buildBriefing(ctx: RealEstateContext, now = new Date()): Promise<Briefing> {
  const scope = contactScope(ctx);
  const agent = ctx.crm.isAgentRestricted ? { assignedToId: ctx.crm.actingUserId } : {};
  const iso = (d: Date) => d.toISOString();
  const week = new Date(now.getTime() - 7 * DAY), month = new Date(now.getTime() - 30 * DAY), in48 = new Date(now.getTime() + 2 * DAY);
  const biz = await prisma.businessWorkspace.findUnique({ where: { id: ctx.org.businessId }, select: { timezone: true } });

  const [overdue, unassigned, unanswered, stale, visits, newPublic, recentLeads, sellable, totalLeads, totalProps] = await Promise.all([
    // Tasks have no per-agent assignee: hidden from restricted agents rather than showing the team's count.
    ctx.crm.isAgentRestricted ? null : prisma.crmTask.count({ where: { userId: scope.userId, status: { not: "done" }, dueDate: { lt: now } } }),
    ctx.crm.isAgentRestricted ? null : prisma.crmContact.count({ where: { ...scope, assignedToId: null, status: "lead" } }),
    prisma.inboxConversation.count({ where: { businessId: scope.businessId, ownerUserId: scope.userId, status: "open", unread: { gt: 0 } } }),
    prisma.property.count({ where: { ...scope, lifecycle: "published", status: "available", updatedAt: { lt: month } } }),
    prisma.propertyViewing.count({ where: { property: scope, status: "scheduled", scheduledAt: { gte: now, lte: in48 } } }).catch(() => null),
    prisma.crmContact.count({ where: { ...scope, ...agent, source: "public_form", createdAt: { gte: week } } }),
    prisma.crmContact.findMany({ where: { ...scope, ...agent, createdAt: { gte: week } }, select: { customFields: true }, take: 50, orderBy: { createdAt: "desc" } }),
    prisma.property.findMany({ where: { ...scope, lifecycle: "published", status: "available" }, take: 300,
      select: { id: true, title: true, city: true, propertyType: true, listingType: true, price: true, currency: true, bedrooms: true, status: true, lifecycle: true, updatedAt: true } }),
    prisma.crmContact.count({ where: { ...scope, ...agent } }),
    prisma.property.count({ where: scope }),
  ]);
  // Leads from the last 7 days with at least one strong (≥80%) property match.
  const strong = recentLeads.filter((l) => rankProperties(parsePreferences(l.customFields), sellable as MatchableProperty[], 1).some((m) => m.score >= 80)).length;

  const ins = (code: string, priority: Priority, count: number | null, from: Date | null, source: string, href: string, action: string): Insight | null =>
    count === null ? null : { code, priority, count, range: { from: from ? iso(from) : null, to: iso(now) }, source, href, action };

  const insights = rankInsights([
    ins("unanswered_messages", "high", unanswered, null, "InboxConversation(open, unread>0)", "/crm?tab=inbox", "reply"),
    ins("overdue_followups", "high", overdue, null, "CrmTask(not done, due < now)", "/crm?tab=tasks", "review_tasks"),
    ins("new_public_leads", "medium", newPublic, week, "CrmContact(source=public_form)", "/crm?tab=contacts", "open_leads"),
    ins("unassigned_leads", "medium", unassigned, null, "CrmContact(status=lead, no assignee)", "/crm?tab=contacts", "assign"),
    ins("strong_matches", "medium", strong, week, "CrmContact(last 7d) × Property(published, available), score ≥ 80", "/crm?tab=estate", "match"),
    ins("upcoming_visits", "medium", visits, null, "PropertyViewing(scheduled, next 48h)", "/crm?tab=viewings", "prepare_visit"),
    ins("stale_inventory", "low", stale, null, "Property(published, available, not updated in 30d)", "/crm?tab=properties", "refresh_listing"),
  ]);
  const setup: string[] = [];
  if (totalProps === 0) setup.push("add_property");
  if (totalLeads === 0) setup.push("import_leads");
  if (!(await prisma.agentSite.findUnique({ where: { businessId: scope.businessId }, select: { published: true } }))?.published) setup.push("publish_site");
  return { generatedAt: iso(now), timezone: biz?.timezone ?? "UTC", insights, setup };
}

// ── Dismiss / snooze (personal, per business) ────────────────────────────────────────────────────────────────
export const BRIEFING_CODES = ["unanswered_messages", "overdue_followups", "new_public_leads", "unassigned_leads", "strong_matches", "upcoming_visits", "stale_inventory"] as const;
export const SNOOZE_DAYS = [1, 3, 7] as const;
/** A dismissed insight comes back after this long even if its count never rises. */
export const DISMISS_DAYS = 14;

export type DismissAction = { code: string; action: "dismiss" } | { code: string; action: "snooze"; days: number } | { code: string; action: "restore" };
export interface DismissalRow { code: string; mode: string; countAtAction: number; until: Date }
export interface HiddenInsight { code: string; mode: "dismiss" | "snooze"; until: string }

/** Validates a client request; the count stored with it is always server-derived. Pure, for tests. */
export function parseDismissInput(body: unknown): { ok: true; value: DismissAction } | { ok: false; code: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const code = typeof b.code === "string" ? b.code : "";
  if (!(BRIEFING_CODES as readonly string[]).includes(code)) return { ok: false, code: "unknown_insight" };
  if (b.action === "dismiss" || b.action === "restore") return { ok: true, value: { code, action: b.action } };
  if (b.action === "snooze") {
    const days = Number(b.days);
    if (!(SNOOZE_DAYS as readonly number[]).includes(days)) return { ok: false, code: "invalid_snooze_days" };
    return { ok: true, value: { code, action: "snooze", days } };
  }
  return { ok: false, code: "invalid_action" };
}

/**
 * Splits insights into visible and hidden for this user. Snooze hides until `until`; dismiss hides until `until`
 * or until the count rises above what the user saw when dismissing (new work resurfaces). Expired rows are ignored.
 */
export function applyDismissals(insights: Insight[], rows: DismissalRow[], now: Date): { visible: Insight[]; hidden: HiddenInsight[] } {
  const byCode = new Map(rows.map((r) => [r.code, r]));
  const visible: Insight[] = [], hidden: HiddenInsight[] = [];
  for (const i of insights) {
    const r = byCode.get(i.code);
    const active = r && r.until.getTime() > now.getTime() && (r.mode === "snooze" || (r.mode === "dismiss" && i.count <= r.countAtAction));
    if (active) hidden.push({ code: i.code, mode: r.mode as HiddenInsight["mode"], until: r.until.toISOString() });
    else visible.push(i);
  }
  return { visible, hidden };
}

/** The caller's briefing with their own dismissals applied; `hidden` lets the UI offer "show again". */
export async function buildPersonalBriefing(ctx: RealEstateContext, now = new Date()): Promise<Briefing & { hidden: HiddenInsight[] }> {
  const b = await buildBriefing(ctx, now);
  const rows = await prisma.realEstateBriefingDismissal.findMany({
    where: { businessId: ctx.org.businessId, userId: ctx.userId, until: { gt: now } },
    select: { code: true, mode: true, countAtAction: true, until: true },
  });
  const { visible, hidden } = applyDismissals(b.insights, rows, now);
  return { ...b, insights: visible, hidden };
}

/**
 * Records or clears the caller's own dismiss/snooze. The insight must be in the caller's current briefing
 * (so a restricted agent cannot act on team-wide insights they never see); its count is read server-side.
 */
export async function setBriefingDismissal(ctx: RealEstateContext, input: DismissAction, now = new Date()):
  Promise<{ ok: true } | { ok: false; status: number; code: string }> {
  const key = { businessId: ctx.org.businessId, userId: ctx.userId, code: input.code };
  if (input.action === "restore") {
    await prisma.realEstateBriefingDismissal.deleteMany({ where: key });
    return { ok: true };
  }
  const current = (await buildBriefing(ctx, now)).insights.find((i) => i.code === input.code);
  if (!current) return { ok: false, status: 409, code: "insight_not_present" };
  const days = input.action === "snooze" ? input.days : DISMISS_DAYS;
  const data = { mode: input.action, countAtAction: current.count, until: new Date(now.getTime() + days * DAY) };
  await prisma.realEstateBriefingDismissal.upsert({ where: { businessId_userId_code: key }, create: { ...key, ...data }, update: data });
  return { ok: true };
}
