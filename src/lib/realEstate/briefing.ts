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
