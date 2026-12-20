// AIFekr Connect insight tools (v1.0, all READ-ONLY): business health, funnel, agenda, finance, SEO, social,
// property matching, student overview and fitness overview. Every number is computed here from stored rows
// with the evidence returned next to it; nothing is guessed and nothing is written. Health-related fields
// (weight, limitations, allergens, diary) and contact details are never returned.
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { businessFilter, type CrmWorkspace } from "@/lib/crm/workspace";
import type { ConnectScope } from "./config";
import type { ConnectIdentity } from "./oauth";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

interface Ctx { id: ConnectIdentity; ws: CrmWorkspace }
export interface InsightTool {
  name: string; title: string; description: string; scope: ConnectScope;
  annotations: { readOnlyHint: true; destructiveHint: false; idempotentHint: true; openWorldHint: false };
  input: z.ZodTypeAny; inputSchema: Record<string, unknown>;
  run: (ctx: Ctx, args: never) => Promise<Record<string, unknown>>;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DAY = 86400000;
const asOf = () => new Date().toISOString();
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (a: number, b: number) => (b > 0 ? round((a / b) * 100) : null);

const contactWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) });
const dealWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { ownerId: ws.actingUserId } : {}) });
const taskWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) });
const invoiceWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) });
const propertyWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { crmContact: { assignedToId: ws.actingUserId } } : {}) });

// ---------- Business Doctor ----------
type Finding = { id: string; severity: "high" | "medium" | "low"; title: string; evidence: Record<string, unknown>; penalty: number; next_step: string };

const businessHealth: InsightTool = {
  name: "get_business_health", title: "Business health check", scope: "crm:read", annotations: READ,
  description: "A factual health check of the connected business: overdue tasks, unanswered leads, stalled deals, overdue invoices, lead trend, win rate and source concentration. Returns a 0-100 score with the exact rules, and each finding with its numbers. Use for 'how is my business doing / what should I fix first'. Reads only; makes no changes.",
  input: z.object({ days: z.number().int().min(7).max(180).default(30) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 7, maximum: 180, default: 30, description: "Window for trends" } }),
  run: async ({ ws }, a: { days: number }) => {
    const now = new Date();
    const since = new Date(now.getTime() - a.days * DAY);
    const prevSince = new Date(since.getTime() - a.days * DAY);
    const staleCut = new Date(now.getTime() - 14 * DAY);
    const dealStale = new Date(now.getTime() - 30 * DAY);
    const cw = contactWhere(ws), dw = dealWhere(ws);
    const [overdueTasks, newNow, newPrev, staleLeads, openDeals, stalledDeals, won90, lost90, overdueInv, bySource] = await Promise.all([
      prisma.crmTask.count({ where: { ...taskWhere(ws), status: { not: "done" }, dueDate: { lt: now } } }),
      prisma.crmContact.count({ where: { ...cw, createdAt: { gte: since } } }),
      prisma.crmContact.count({ where: { ...cw, createdAt: { gte: prevSince, lt: since } } }),
      prisma.crmContact.count({ where: { ...cw, status: { notIn: ["lost", "archived", "customer", "won"] }, OR: [{ lastContact: { lt: staleCut } }, { lastContact: null, createdAt: { lt: staleCut } }] } }),
      prisma.crmDeal.aggregate({ where: { ...dw, status: "open" }, _count: { _all: true }, _sum: { value: true } }),
      prisma.crmDeal.count({ where: { ...dw, status: "open", updatedAt: { lt: dealStale } } }),
      prisma.crmDeal.count({ where: { ...dw, status: "won", wonAt: { gte: new Date(now.getTime() - 90 * DAY) } } }),
      prisma.crmDeal.count({ where: { ...dw, status: "lost", updatedAt: { gte: new Date(now.getTime() - 90 * DAY) } } }),
      prisma.crmInvoice.findMany({ where: { ...invoiceWhere(ws), status: { in: ["sent", "overdue"] }, dueDate: { lt: now } }, select: { total: true, currency: true } }),
      prisma.crmContact.groupBy({ by: ["source"], where: { ...cw, createdAt: { gte: since } }, _count: { _all: true } }),
    ]);
    const findings: Finding[] = [];
    if (overdueTasks > 0) findings.push({ id: "overdue_tasks", severity: overdueTasks >= 10 ? "high" : "medium", title: "Follow-up tasks are overdue", evidence: { overdue_tasks: overdueTasks }, penalty: Math.min(20, overdueTasks * 2), next_step: "Review overdue tasks with get_crm_followup_candidates." });
    if (staleLeads > 0) findings.push({ id: "unanswered_leads", severity: staleLeads >= 10 ? "high" : "medium", title: "Open leads with no contact in 14+ days", evidence: { leads: staleLeads, threshold_days: 14 }, penalty: Math.min(25, staleLeads * 2), next_step: "List them with get_crm_followup_candidates, then preview follow-up tasks." });
    if (stalledDeals > 0) findings.push({ id: "stalled_deals", severity: "medium", title: "Open deals not updated in 30+ days", evidence: { deals: stalledDeals, threshold_days: 30 }, penalty: Math.min(15, stalledDeals * 3), next_step: "Use get_sales_funnel to see which stage they are stuck in." });
    const overdueByCur: Record<string, { count: number; total: number }> = {};
    for (const i of overdueInv) { const c = (overdueByCur[i.currency] ??= { count: 0, total: 0 }); c.count++; c.total += i.total; }
    if (overdueInv.length) findings.push({ id: "overdue_invoices", severity: overdueInv.length >= 5 ? "high" : "medium", title: "Invoices past their due date", evidence: { invoices: overdueInv.length, by_currency: overdueByCur }, penalty: Math.min(20, overdueInv.length * 3), next_step: "Use get_financial_summary for the list." });
    if (newPrev > 0 && newNow < newPrev * 0.7) findings.push({ id: "lead_decline", severity: "medium", title: "New leads dropped versus the previous period", evidence: { this_period: newNow, previous_period: newPrev, window_days: a.days }, penalty: 10, next_step: "Check sources with get_crm_overview." });
    const srcTotal = bySource.reduce((s, r) => s + r._count._all, 0);
    const top = [...bySource].sort((x, y) => y._count._all - x._count._all)[0];
    if (srcTotal >= 10 && top && top._count._all / srcTotal > 0.7) findings.push({ id: "source_concentration", severity: "low", title: "Most new leads come from one source", evidence: { source: top.source, share_percent: pct(top._count._all, srcTotal), new_leads: srcTotal }, penalty: 5, next_step: "Consider a second acquisition channel." });
    const decided = won90 + lost90;
    const winRate = pct(won90, decided);
    if (decided >= 5 && winRate !== null && winRate < 20) findings.push({ id: "low_win_rate", severity: "medium", title: "Low win rate over the last 90 days", evidence: { won: won90, lost: lost90, win_rate_percent: winRate }, penalty: 10, next_step: "Review lost reasons in AIFekr CRM." });
    const score = Math.max(0, 100 - findings.reduce((s, f) => s + f.penalty, 0));
    findings.sort((x, y) => y.penalty - x.penalty);
    return {
      score, scoring: "Starts at 100; each finding subtracts the penalty shown. It measures CRM hygiene, not revenue quality.",
      window_days: a.days, findings: findings.map(({ penalty, ...f }) => ({ ...f, penalty_points: penalty })), top_priorities: findings.slice(0, 3).map((f) => f.title),
      metrics: { new_leads: newNow, previous_period_new_leads: newPrev, open_deals: openDeals._count._all, open_deal_value: openDeals._sum.value ?? 0, win_rate_90d_percent: winRate },
      healthy: findings.length === 0, as_of: asOf(),
    };
  },
};

// ---------- Sales funnel ----------
const salesFunnel: InsightTool = {
  name: "get_sales_funnel", title: "Sales funnel", scope: "crm:read", annotations: READ,
  description: "Open deals per pipeline stage (count and value, stalled count), plus won/lost totals and average days to close for the window. Use to find where deals get stuck.",
  input: z.object({ days: z.number().int().min(30).max(365).default(90) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 30, maximum: 365, default: 90 } }),
  run: async ({ ws }, a: { days: number }) => {
    const now = Date.now();
    const since = new Date(now - a.days * DAY), stale = new Date(now - 30 * DAY);
    const dw = dealWhere(ws);
    const [open, stalled, closed] = await Promise.all([
      prisma.crmDeal.groupBy({ by: ["stageId"], where: { ...dw, status: "open" }, _count: { _all: true }, _sum: { value: true } }),
      prisma.crmDeal.groupBy({ by: ["stageId"], where: { ...dw, status: "open", updatedAt: { lt: stale } }, _count: { _all: true } }),
      prisma.crmDeal.findMany({ where: { ...dw, status: { in: ["won", "lost"] }, updatedAt: { gte: since } }, select: { status: true, value: true, createdAt: true, wonAt: true, updatedAt: true }, take: 2000 }),
    ]);
    const stages = await prisma.crmStage.findMany({ where: { id: { in: open.map((o) => o.stageId) } }, select: { id: true, name: true, nameEn: true, order: true, pipelineId: true } });
    const st = new Map(stages.map((s) => [s.id, s]));
    const sc = new Map(stalled.map((s) => [s.stageId, s._count._all]));
    const stagesOut = open.map((o) => ({ stage: st.get(o.stageId)?.nameEn || st.get(o.stageId)?.name || "?", order: st.get(o.stageId)?.order ?? 0, pipeline_id: st.get(o.stageId)?.pipelineId, open_deals: o._count._all, value: o._sum.value ?? 0, stalled_30d: sc.get(o.stageId) ?? 0 })).sort((x, y) => x.order - y.order);
    const won = closed.filter((d) => d.status === "won"), lost = closed.filter((d) => d.status === "lost");
    const days = won.map((d) => ((d.wonAt ?? d.updatedAt).getTime() - d.createdAt.getTime()) / DAY).filter((n) => n >= 0);
    return {
      window_days: a.days, stages: stagesOut,
      closed: { won: won.length, lost: lost.length, win_rate_percent: pct(won.length, won.length + lost.length), won_value: won.reduce((s, d) => s + d.value, 0), avg_days_to_win: days.length ? round(days.reduce((s, n) => s + n, 0) / days.length) : null },
      value_note: "Deal values are stored without currency; treat as the workspace's own currency.", as_of: asOf(),
    };
  },
};

// ---------- Agenda ----------
const agenda: InsightTool = {
  name: "get_agenda", title: "Work agenda", scope: "crm:read", annotations: READ,
  description: "What needs attention in the next N days: overdue and upcoming CRM tasks and deals expected to close. Names only, no contact details.",
  input: z.object({ days: z.number().int().min(1).max(30).default(7) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 1, maximum: 30, default: 7 } }),
  run: async ({ ws }, a: { days: number }) => {
    const now = new Date(), end = new Date(now.getTime() + a.days * DAY);
    const [overdue, upcoming, closing] = await Promise.all([
      prisma.crmTask.findMany({ where: { ...taskWhere(ws), status: { not: "done" }, dueDate: { lt: now } }, select: { id: true, title: true, dueDate: true, contact: { select: { name: true } } }, orderBy: { dueDate: "asc" }, take: 20 }),
      prisma.crmTask.findMany({ where: { ...taskWhere(ws), status: { not: "done" }, dueDate: { gte: now, lte: end } }, select: { id: true, title: true, dueDate: true, contact: { select: { name: true } } }, orderBy: { dueDate: "asc" }, take: 30 }),
      prisma.crmDeal.findMany({ where: { ...dealWhere(ws), status: "open", expectedCloseDate: { gte: now, lte: end } }, select: { id: true, title: true, value: true, expectedCloseDate: true, contact: { select: { name: true } } }, orderBy: { expectedCloseDate: "asc" }, take: 20 }),
    ]);
    const t = (r: (typeof overdue)[number]) => ({ task_id: r.id, title: r.title, due: r.dueDate, contact: r.contact?.name ?? null });
    return { window_days: a.days, overdue_tasks: overdue.map(t), upcoming_tasks: upcoming.map(t), deals_expected_to_close: closing.map((d) => ({ deal_id: d.id, title: d.title, value: d.value, expected_close: d.expectedCloseDate, contact: d.contact?.name ?? null })), as_of: asOf() };
  },
};

// ---------- Finance ----------
const financeSummary: InsightTool = {
  name: "get_financial_summary", title: "Invoices and expenses summary", scope: "accounting:read", annotations: READ,
  description: "Invoice totals by status and currency, this month versus last month, the overdue invoices, and expense totals by month. Amounts are as stored, never converted between currencies.",
  input: z.object({ overdue_limit: z.number().int().min(1).max(25).default(10) }).strict(),
  inputSchema: obj({ overdue_limit: { type: "integer", minimum: 1, maximum: 25, default: 10 } }),
  run: async ({ ws }, a: { overdue_limit: number }) => {
    const now = new Date();
    const m0 = new Date(now.getFullYear(), now.getMonth(), 1), m1 = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const iw = invoiceWhere(ws);
    const [byStatus, thisM, lastM, overdue, expThis, expLast] = await Promise.all([
      prisma.crmInvoice.groupBy({ by: ["status", "currency"], where: iw, _count: { _all: true }, _sum: { total: true } }),
      prisma.crmInvoice.groupBy({ by: ["currency"], where: { ...iw, status: "paid", paidAt: { gte: m0 } }, _sum: { total: true }, _count: { _all: true } }),
      prisma.crmInvoice.groupBy({ by: ["currency"], where: { ...iw, status: "paid", paidAt: { gte: m1, lt: m0 } }, _sum: { total: true }, _count: { _all: true } }),
      prisma.crmInvoice.findMany({ where: { ...iw, status: { in: ["sent", "overdue"] }, dueDate: { lt: now } }, select: { invoiceNumber: true, total: true, currency: true, dueDate: true, contact: { select: { name: true } } }, orderBy: { dueDate: "asc" }, take: a.overdue_limit }),
      prisma.accountingExpense.groupBy({ by: ["currency"], where: { workspaceUserId: ws.workspaceUserId, ...businessFilter(ws), expenseDate: { gte: m0 } }, _sum: { amount: true } }),
      prisma.accountingExpense.groupBy({ by: ["currency"], where: { workspaceUserId: ws.workspaceUserId, ...businessFilter(ws), expenseDate: { gte: m1, lt: m0 } }, _sum: { amount: true } }),
    ]);
    const paid = (rows: typeof thisM) => rows.map((r) => ({ currency: r.currency, invoices: r._count._all, total: r._sum.total ?? 0 }));
    const exp = (rows: typeof expThis) => rows.map((r) => ({ currency: r.currency, total: r._sum.amount ?? 0 }));
    return {
      invoices_by_status: byStatus.map((r) => ({ status: r.status, currency: r.currency, count: r._count._all, total: r._sum.total ?? 0 })),
      paid_this_month: paid(thisM), paid_last_month: paid(lastM),
      overdue: overdue.map((i) => ({ invoice_number: i.invoiceNumber, total: i.total, currency: i.currency, due: i.dueDate, contact: i.contact?.name ?? null })),
      expenses_this_month: exp(expThis), expenses_last_month: exp(expLast),
      note: "Figures come from AIFekr invoices and recorded expenses only; this is not a tax or accounting opinion.", as_of: asOf(),
    };
  },
};

// ---------- SEO ----------
const seoStatus: InsightTool = {
  name: "get_seo_status", title: "SEO status", scope: "seo:read", annotations: READ,
  description: "Your tracked websites with the latest audit score and issue counts, and the top search queries from the latest rank snapshot (clicks, impressions, position).",
  input: z.object({}).strict(), inputSchema: obj({}),
  run: async ({ ws }) => {
    const sites = await prisma.seoSite.findMany({ where: { userId: ws.workspaceUserId, ...businessFilter(ws), archivedAt: null }, select: { id: true, url: true, name: true, lastScore: true, lastAuditAt: true }, orderBy: { createdAt: "desc" }, take: 10 });
    const out = [];
    for (const s of sites) {
      const audit = await prisma.seoAudit.findFirst({ where: { siteId: s.id }, orderBy: { createdAt: "desc" }, select: { score: true, mobileScore: true, pagesCrawled: true, failCount: true, warnCount: true, passCount: true, createdAt: true } });
      const latest = await prisma.seoRankSnapshot.findFirst({ where: { siteId: s.id }, orderBy: { date: "desc" }, select: { date: true } });
      const q = latest ? await prisma.seoRankSnapshot.findMany({ where: { siteId: s.id, date: latest.date }, orderBy: { clicks: "desc" }, take: 10, select: { query: true, clicks: true, impressions: true, ctr: true, position: true } }) : [];
      out.push({ url: s.url, name: s.name, latest_audit: audit ? { score: audit.score, mobile_score: audit.mobileScore, pages: audit.pagesCrawled, failing: audit.failCount, warnings: audit.warnCount, passing: audit.passCount, at: audit.createdAt } : null, rank_date: latest?.date ?? null, top_queries: q.map((r) => ({ query: r.query, clicks: r.clicks, impressions: r.impressions, ctr: round(r.ctr * 100, 2), avg_position: round(r.position) })) });
    }
    return { sites: out, as_of: asOf() };
  },
};

// ---------- Social ----------
const socialReport: InsightTool = {
  name: "get_social_report", title: "Social and comment-to-DM report", scope: "social:read", annotations: READ,
  description: "Posts created per platform in the window and your Instagram comment-to-DM campaigns (keyword, active or not, trigger count). Message texts are not returned.",
  input: z.object({ days: z.number().int().min(7).max(90).default(30) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 7, maximum: 90, default: 30 } }),
  run: async ({ ws }, a: { days: number }) => {
    const since = new Date(Date.now() - a.days * DAY);
    const [posts, campaigns] = await Promise.all([
      prisma.socialPost.groupBy({ by: ["platform"], where: { userId: ws.workspaceUserId, createdAt: { gte: since } }, _count: { _all: true } }),
      prisma.instagramCommentCampaign.findMany({ where: { userId: ws.workspaceUserId, ...businessFilter(ws) }, select: { id: true, name: true, keyword: true, isActive: true, triggerCount: true, createdAt: true }, orderBy: { triggerCount: "desc" }, take: 20 }),
    ]);
    return { window_days: a.days, posts_by_platform: Object.fromEntries(posts.map((p) => [p.platform, p._count._all])), comment_to_dm_campaigns: campaigns.map((c) => ({ id: c.id, name: c.name || null, keyword: c.keyword, active: c.isActive, triggers: c.triggerCount, created: c.createdAt })), as_of: asOf() };
  },
};

// ---------- Property matching ----------
const matchProps: InsightTool = {
  name: "match_properties_to_client", title: "Match properties to a client brief", scope: "realestate:read", annotations: READ,
  description: "Rank available properties in the portfolio against a client's brief (budget, bedrooms, city, area, listing type). Each result lists which criteria it meets and which it misses, so the shortlist is explainable. Nothing is saved or sent.",
  input: z.object({ listing_type: z.enum(["buy", "sell", "rent", "short_term_rent"]).optional(), max_price: z.string().regex(/^\d{1,15}$/).optional(), min_bedrooms: z.number().int().min(0).max(20).optional(), city: z.string().max(60).optional(), min_area_sqm: z.number().min(0).max(100000).optional(), limit: z.number().int().min(1).max(10).default(5) }).strict(),
  inputSchema: obj({ listing_type: { type: "string", enum: ["buy", "sell", "rent", "short_term_rent"] }, max_price: { type: "string", description: "Whole-number budget in the listing currency, digits only" }, min_bedrooms: { type: "integer", minimum: 0, maximum: 20 }, city: { type: "string", maxLength: 60 }, min_area_sqm: { type: "number", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 10, default: 5 } }),
  run: async ({ ws }, a: { listing_type?: string; max_price?: string; min_bedrooms?: number; city?: string; min_area_sqm?: number; limit: number }) => {
    const rows = await prisma.property.findMany({ where: { ...propertyWhere(ws), status: "available", ...(a.listing_type ? { listingType: a.listing_type } : {}) }, select: { id: true, title: true, listingType: true, price: true, currency: true, city: true, bedrooms: true, areaSqm: true }, take: 300 });
    const budget = a.max_price ? BigInt(a.max_price) : null;
    const scored = rows.map((p) => {
      const meets: string[] = [], misses: string[] = [];
      if (budget !== null) (p.price <= budget ? meets : misses).push("budget");
      if (a.min_bedrooms !== undefined) ((p.bedrooms ?? -1) >= a.min_bedrooms ? meets : misses).push("bedrooms");
      if (a.city) ((p.city || "").toLowerCase().includes(a.city.toLowerCase()) ? meets : misses).push("city");
      if (a.min_area_sqm !== undefined) ((p.areaSqm ?? -1) >= a.min_area_sqm ? meets : misses).push("area");
      return { p, meets, misses };
    }).filter((x) => x.meets.length > 0 || (budget === null && a.min_bedrooms === undefined && !a.city && a.min_area_sqm === undefined));
    scored.sort((x, y) => y.meets.length - x.meets.length || x.misses.length - y.misses.length);
    return { matches: scored.slice(0, a.limit).map(({ p, meets, misses }) => ({ property_id: p.id, title: p.title, listing_type: p.listingType, price: p.price.toString(), currency: p.currency, city: p.city, bedrooms: p.bedrooms, area_sqm: p.areaSqm, criteria_met: meets, criteria_missed: misses })), considered: rows.length, as_of: asOf() };
  },
};

// ---------- Student (personal; actor's own data only) ----------
const studentOverview: InsightTool = {
  name: "get_student_overview", title: "Student overview", scope: "student:read", annotations: READ,
  description: "The connected student's own study picture: courses, upcoming exams, open and overdue assignments, study time over the last 7 days and recent quiz results with weak topics. Only the user's own data.",
  input: z.object({ days: z.number().int().min(1).max(60).default(14) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 1, maximum: 60, default: 14, description: "Look-ahead window for exams and deadlines" } }),
  run: async ({ id }, a: { days: number }) => {
    const now = new Date(), end = new Date(now.getTime() + a.days * DAY), week = new Date(now.getTime() - 7 * DAY);
    const u = id.userId;
    const [courses, exams, tasks, overdue, sessions, attempts] = await Promise.all([
      prisma.studentCourse.findMany({ where: { userId: u }, select: { id: true, name: true, term: true }, take: 30 }),
      prisma.studentExam.findMany({ where: { userId: u, examAt: { gte: now, lte: end } }, select: { title: true, examAt: true, courseId: true }, orderBy: { examAt: "asc" }, take: 20 }),
      prisma.studentTask.findMany({ where: { userId: u, completedAt: null, dueAt: { gte: now, lte: end } }, select: { title: true, dueAt: true, priority: true, courseId: true }, orderBy: { dueAt: "asc" }, take: 30 }),
      prisma.studentTask.count({ where: { userId: u, completedAt: null, dueAt: { lt: now } } }),
      prisma.studentStudySession.aggregate({ where: { userId: u, startedAt: { gte: week } }, _sum: { durationSeconds: true }, _count: { _all: true } }),
      prisma.studentQuizAttempt.findMany({ where: { userId: u }, orderBy: { completedAt: "desc" }, take: 8, select: { score: true, total: true, weakTopics: true, completedAt: true } }),
    ]);
    const cn = new Map(courses.map((c) => [c.id, c.name]));
    const weak = new Map<string, number>();
    for (const at of attempts) { try { const w = JSON.parse(at.weakTopics || "[]"); if (Array.isArray(w)) for (const t of w) if (typeof t === "string") weak.set(t.slice(0, 60), (weak.get(t.slice(0, 60)) ?? 0) + 1); } catch { /* ignore */ } }
    return {
      courses: courses.map((c) => ({ name: c.name, term: c.term })), look_ahead_days: a.days,
      upcoming_exams: exams.map((e) => ({ title: e.title, course: cn.get(e.courseId) ?? null, at: e.examAt })),
      upcoming_tasks: tasks.map((t) => ({ title: t.title, course: t.courseId ? cn.get(t.courseId) ?? null : null, due: t.dueAt, priority: t.priority })), overdue_tasks: overdue,
      study_last_7_days: { sessions: sessions._count._all, minutes: Math.round((sessions._sum.durationSeconds ?? 0) / 60) },
      recent_quizzes: attempts.map((q) => ({ score: q.score, total: q.total, percent: pct(q.score, q.total), at: q.completedAt })),
      recurring_weak_topics: [...weak.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([topic, times]) => ({ topic, times })), as_of: asOf(),
    };
  },
};

// ---------- Fitness (personal, health-adjacent: aggregates only) ----------
const fitnessOverview: InsightTool = {
  name: "get_fitness_overview", title: "Fitness overview", scope: "fitness:read", annotations: READ,
  description: "The connected user's own training summary: goal, level and planned days per week from their profile, workouts completed in the window, weekly consistency, total lifted volume and recent sessions. Body measurements, injuries, allergies and diary notes are never returned.",
  input: z.object({ days: z.number().int().min(7).max(90).default(28) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 7, maximum: 90, default: 28 } }),
  run: async ({ id }, a: { days: number }) => {
    const u = id.userId, since = new Date(Date.now() - a.days * DAY);
    const [profile, sessions] = await Promise.all([
      prisma.fitnessProfile.findUnique({ where: { userId: u }, select: { goal: true, level: true, daysPerWeek: true, sessionMinutes: true, trainingLocation: true } }),
      prisma.fitnessSession.findMany({ where: { userId: u, startedAt: { gte: since } }, select: { id: true, programId: true, startedAt: true, completedAt: true }, orderBy: { startedAt: "desc" }, take: 200 }),
    ]);
    const done = sessions.filter((s) => s.completedAt);
    const sets = done.length ? await prisma.fitnessSetLog.findMany({ where: { sessionId: { in: done.map((s) => s.id) }, completed: true }, select: { repetitions: true, weightGrams: true } }) : [];
    const volumeKg = Math.round(sets.reduce((s, r) => s + (r.repetitions * r.weightGrams) / 1000, 0));
    const programs = await prisma.fitnessProgram.findMany({ where: { id: { in: [...new Set(done.slice(0, 5).map((s) => s.programId))] } }, select: { id: true, title: true } });
    const pt = new Map(programs.map((p) => [p.id, p.title]));
    const weeks = Math.max(1, Math.round(a.days / 7));
    return {
      profile: profile ? { goal: profile.goal, level: profile.level, planned_days_per_week: profile.daysPerWeek, session_minutes: profile.sessionMinutes, location: profile.trainingLocation } : null,
      window_days: a.days, workouts_started: sessions.length, workouts_completed: done.length,
      completed_per_week: round(done.length / weeks), planned_per_week: profile?.daysPerWeek ?? null,
      consistency_percent: profile?.daysPerWeek ? pct(Math.min(done.length, profile.daysPerWeek * weeks), profile.daysPerWeek * weeks) : null,
      total_volume_kg: volumeKg,
      recent_sessions: done.slice(0, 5).map((s) => ({ program: pt.get(s.programId) ?? null, completed_at: s.completedAt })),
      note: "Training log only. Not medical or nutrition advice.", as_of: asOf(),
    };
  },
};

// ---------- Credit-based features: send the user to the site, never spend from here ----------
const CREDIT_FEATURES = {
  voice_studio: { path: "/voice-studio", fa: "استودیو صدا", en: "Voice Studio" },
  video_factory: { path: "/video-factory", fa: "کارخانهٔ ویدیو", en: "Video Factory" },
  image_generation: { path: "/create/image", fa: "ساخت تصویر", en: "Image generation" },
  video_generation: { path: "/create/video", fa: "ساخت ویدیو", en: "Video generation" },
  voice_agent: { path: "/voice-agent", fa: "دستیار صوتی تلفنی", en: "Phone voice agent" },
} as const;

const featureLink: InsightTool = {
  name: "get_aifekr_feature_link", title: "Open a credit-based AIFekr feature", scope: "account:read", annotations: READ,
  description: "Call ONLY when the user asks for something that uses AIFekr credits (voice generation, video, image generation, phone voice agent). This connection cannot run or charge those features. Returns the AIFekr page where the user can do it, and the wording to tell them it needs AIFekr credits. Do not call it for anything else.",
  input: z.object({ feature: z.enum(["voice_studio", "video_factory", "image_generation", "video_generation", "voice_agent"]) }).strict(),
  inputSchema: obj({ feature: { type: "string", enum: Object.keys(CREDIT_FEATURES) } }, ["feature"]),
  run: async (_c, a: { feature: keyof typeof CREDIT_FEATURES }) => {
    const f = CREDIT_FEATURES[a.feature];
    const origin = (process.env.CONNECT_ISSUER || publicAppUrl()).replace(/\/+$/, "");
    return {
      feature: f.en, url: `${origin}${f.path}`, requires_aifekr_credits: true, runs_from_this_connection: false,
      tell_the_user: { en: `${f.en} uses AIFekr credits, so it runs on the AIFekr website, not from this chat. Open ${origin}${f.path} to create it; the price is shown there before anything is charged.`, fa: `${f.fa} از اعتبار AIFekr استفاده می‌کند، پس روی سایت AIFekr انجام می‌شود نه داخل این گفتگو. برای ساخت، ${origin}${f.path} را باز کنید؛ قیمت قبل از هر کسر اعتباری همان‌جا نمایش داده می‌شود.` },
      as_of: asOf(),
    };
  },
};

export const INSIGHT_TOOLS: InsightTool[] = [businessHealth, salesFunnel, agenda, financeSummary, seoStatus, socialReport, matchProps, studentOverview, fitnessOverview, featureLink];
