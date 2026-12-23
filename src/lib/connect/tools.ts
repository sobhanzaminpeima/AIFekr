// AIFekr Connect tool registry (phase 1: account, CRM, real estate). Each tool declares its scope, annotations,
// schemas and a handler that runs under the caller's CURRENT workspace (re-resolved on every call). Model
// input is validated here; actor, tenant and confirmation are never taken from arguments.
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { businessFilter, resolveCrmWorkspace, type CrmWorkspace } from "@/lib/crm/workspace";
import { PREVIEW_SECONDS, type ConnectScope } from "./config";
import type { ConnectIdentity } from "./oauth";
import { INSIGHT_TOOLS } from "./tools-insights";

export class ToolError extends Error {
  constructor(public code: string, message: string, public retryable = false) { super(message); }
}

interface Ctx { id: ConnectIdentity; ws: CrmWorkspace }
interface ToolDef {
  name: string; title: string; description: string; scope: ConnectScope;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: false };
  input: z.ZodTypeAny; inputSchema: Record<string, unknown>; profile?: boolean;
  run: (ctx: Ctx, args: never) => Promise<Record<string, unknown>>;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DAY = 86400000;
const asOf = () => new Date().toISOString();
const contactWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) });
const propertyWhere = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { crmContact: { assignedToId: ws.actingUserId } } : {}) });
const firstImage = (raw: string | null) => { try { const a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a.find((u) => typeof u === "string" && u.startsWith("https://")) ?? null : null; } catch { return null; } };

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });

const getProfile: ToolDef = {
  name: "get_account_access", title: "Account and enabled modules", scope: "account:read", annotations: READ, profile: true,
  description: "Use first to see which AIFekr account and workspace is connected and which modules this connection may use. Returns no plan or pricing information.",
  input: z.object({}).strict(), inputSchema: obj({}),
  run: async ({ id, ws }) => {
    const u = await prisma.user.findUnique({ where: { id: id.userId }, select: { id: true, name: true } });
    return { id: u?.id, name: u?.name ?? null, workspace: { role: ws.crmRole, agentRestricted: ws.isAgentRestricted }, scopes: id.scopes, as_of: asOf() };
  },
};

const crmOverview: ToolDef = {
  name: "get_crm_overview", title: "CRM overview", scope: "crm:read", annotations: READ,
  description: "Aggregate CRM numbers for the last N days: new leads by status and source, open/won/lost deals with value, and task counts. Use for sales or pipeline questions.",
  input: z.object({ days: z.number().int().min(1).max(365).default(30) }).strict(),
  inputSchema: obj({ days: { type: "integer", minimum: 1, maximum: 365, default: 30, description: "Look-back window in days" } }),
  run: async ({ ws }, a: { days: number }) => {
    const since = new Date(Date.now() - a.days * DAY);
    const cw = contactWhere(ws);
    const dealWhere = { userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { ownerId: ws.actingUserId } : {}) };
    const [byStatus, bySource, deals, overdue, pending] = await Promise.all([
      prisma.crmContact.groupBy({ by: ["status"], where: { ...cw, createdAt: { gte: since } }, _count: { _all: true } }),
      prisma.crmContact.groupBy({ by: ["source"], where: { ...cw, createdAt: { gte: since } }, _count: { _all: true } }),
      prisma.crmDeal.groupBy({ by: ["status"], where: { ...dealWhere, updatedAt: { gte: since } }, _count: { _all: true }, _sum: { value: true } }),
      prisma.crmTask.count({ where: { userId: ws.workspaceUserId, ...businessFilter(ws), status: { not: "done" }, dueDate: { lt: new Date() }, ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) } }),
      prisma.crmTask.count({ where: { userId: ws.workspaceUserId, ...businessFilter(ws), status: { not: "done" }, ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) } }),
    ]);
    return {
      window_days: a.days, since: since.toISOString(),
      new_contacts_by_status: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
      new_contacts_by_source: Object.fromEntries(bySource.map((r) => [r.source, r._count._all])),
      deals_updated_in_window: deals.map((r) => ({ status: r.status, count: r._count._all, total_value: r._sum.value ?? 0 })),
      deal_value_note: "Deal values are stored without currency in AIFekr CRM; treat totals as the workspace's own currency.",
      open_tasks: pending, overdue_tasks: overdue, as_of: asOf(),
    };
  },
};

const listLeads: ToolDef = {
  name: "list_crm_leads", title: "List CRM leads", scope: "crm:read", annotations: READ,
  description: "List contacts/leads with optional status filter or name search. Returns minimal fields (no phone or email). Paginate with next_cursor.",
  input: z.object({ status: z.string().max(40).optional(), query: z.string().max(80).optional(), limit: z.number().int().min(1).max(50).default(20), cursor: z.string().max(40).optional() }).strict(),
  inputSchema: obj({ status: { type: "string", maxLength: 40 }, query: { type: "string", maxLength: 80 }, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 }, cursor: { type: "string", maxLength: 40 } }),
  run: async ({ ws }, a: { status?: string; query?: string; limit: number; cursor?: string }) => {
    const rows = await prisma.crmContact.findMany({
      where: { ...contactWhere(ws), ...(a.status ? { status: a.status } : {}), ...(a.query ? { name: { contains: a.query } } : {}) },
      select: { id: true, name: true, status: true, source: true, createdAt: true, lastContact: true },
      orderBy: { id: "desc" }, take: a.limit + 1, ...(a.cursor ? { cursor: { id: a.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, a.limit);
    return { leads: page, next_cursor: rows.length > a.limit ? page[page.length - 1].id : null, as_of: asOf() };
  },
};

const followups: ToolDef = {
  name: "get_crm_followup_candidates", title: "Follow-up candidates", scope: "crm:read", annotations: READ,
  description: "Leads that need a follow-up, with the factual reason: an overdue open task, or no recorded contact for N days. No scoring or guesses.",
  input: z.object({ inactive_days: z.number().int().min(1).max(180).default(14), max: z.number().int().min(1).max(50).default(20) }).strict(),
  inputSchema: obj({ inactive_days: { type: "integer", minimum: 1, maximum: 180, default: 14 }, max: { type: "integer", minimum: 1, maximum: 50, default: 20 } }),
  run: async ({ ws }, a: { inactive_days: number; max: number }) => {
    const cutoff = new Date(Date.now() - a.inactive_days * DAY);
    const cw = contactWhere(ws);
    const overdue = await prisma.crmTask.findMany({
      where: { userId: ws.workspaceUserId, ...businessFilter(ws), status: { not: "done" }, dueDate: { lt: new Date() }, contact: cw },
      select: { id: true, title: true, dueDate: true, contact: { select: { id: true, name: true, status: true } } }, orderBy: { dueDate: "asc" }, take: a.max,
    });
    const seen = new Set(overdue.map((t) => t.contact?.id));
    const stale = await prisma.crmContact.findMany({
      where: { ...cw, status: { notIn: ["lost", "archived"] }, OR: [{ lastContact: { lt: cutoff } }, { lastContact: null, createdAt: { lt: cutoff } }] },
      select: { id: true, name: true, status: true, lastContact: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: a.max,
    });
    const candidates = [
      ...overdue.filter((t) => t.contact).map((t) => ({ contact_id: t.contact!.id, name: t.contact!.name, status: t.contact!.status, reason: "overdue_task", evidence: { task_id: t.id, task_title: t.title, due: t.dueDate } })),
      ...stale.filter((c) => !seen.has(c.id)).map((c) => ({ contact_id: c.id, name: c.name, status: c.status, reason: "no_recent_contact", evidence: { last_contact: c.lastContact, created: c.createdAt, threshold_days: a.inactive_days } })),
    ].slice(0, a.max);
    return { candidates, as_of: asOf() };
  },
};

const taskItem = z.object({ contact_id: z.string().min(1).max(40), title: z.string().trim().min(1).max(200), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict();
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

const previewTasks: ToolDef = {
  name: "preview_crm_followup_tasks", title: "Preview follow-up tasks", scope: "crm:tasks:write", annotations: READ,
  description: "Prepare (but do not save) follow-up tasks for chosen leads. Returns the exact tasks, skipped duplicates and a preview_id valid 15 minutes. Show it to the user and only call create_crm_followup_tasks after they explicitly agree. Never sends messages.",
  input: z.object({ tasks: z.array(taskItem).min(1).max(20) }).strict(),
  inputSchema: obj({ tasks: { type: "array", minItems: 1, maxItems: 20, items: obj({ contact_id: { type: "string" }, title: { type: "string", maxLength: 200 }, due_date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "YYYY-MM-DD" } }, ["contact_id", "title"]) } }, ["tasks"]),
  run: async ({ id, ws }, a: { tasks: z.infer<typeof taskItem>[] }) => {
    const ids = [...new Set(a.tasks.map((t) => t.contact_id))];
    const contacts = await prisma.crmContact.findMany({ where: { id: { in: ids }, ...contactWhere(ws) }, select: { id: true, name: true } });
    const allowed = new Map(contacts.map((c) => [c.id, c.name]));
    const existing = await prisma.crmTask.findMany({ where: { userId: ws.workspaceUserId, ...businessFilter(ws), contactId: { in: [...allowed.keys()] }, status: { not: "done" } }, select: { contactId: true, title: true } });
    const dup = new Set(existing.map((t) => `${t.contactId}|${t.title.trim().toLowerCase()}`));
    const will: { contact_id: string; contact_name: string; title: string; due_date: string | null }[] = [];
    const skipped: { contact_id: string; reason: string }[] = [];
    for (const t of a.tasks) {
      if (!allowed.has(t.contact_id)) { skipped.push({ contact_id: t.contact_id, reason: "not_found" }); continue; }
      const key = `${t.contact_id}|${t.title.trim().toLowerCase()}`;
      if (dup.has(key)) { skipped.push({ contact_id: t.contact_id, reason: "duplicate_open_task" }); continue; }
      dup.add(key);
      will.push({ contact_id: t.contact_id, contact_name: allowed.get(t.contact_id)!, title: t.title.trim(), due_date: t.due_date ?? null });
    }
    if (!will.length) return { preview_id: null, will_create: [], skipped, message: "Nothing to create.", as_of: asOf() };
    const p = await prisma.connectPreview.create({ data: { grantId: id.grantId, userId: id.userId, operation: "crm.followup_tasks", payload: JSON.stringify(will), payloadHash: hash(will), expiresAt: new Date(Date.now() + PREVIEW_SECONDS * 1000) } });
    return { preview_id: p.id, expires_at: p.expiresAt.toISOString(), will_create: will, skipped, effects: `Creates ${will.length} internal CRM task(s). No message is sent to anyone.`, as_of: asOf() };
  },
};

const createTasks: ToolDef = {
  name: "create_crm_followup_tasks", title: "Save previewed follow-up tasks", scope: "crm:tasks:write",
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  description: "Save the tasks from a preview_id the user has explicitly approved. Saves exactly once; repeating the call returns the same result. Internal tasks only, nothing is sent.",
  input: z.object({ preview_id: z.string().min(1).max(40) }).strict(),
  inputSchema: obj({ preview_id: { type: "string" } }, ["preview_id"]),
  run: async ({ id, ws }, a: { preview_id: string }) => {
    const p = await prisma.connectPreview.findFirst({ where: { id: a.preview_id, grantId: id.grantId, userId: id.userId, operation: "crm.followup_tasks" } });
    if (!p) throw new ToolError("not_found", "Preview not found");
    if (p.consumedAt) return JSON.parse(p.resultJson || "{}");
    if (p.expiresAt <= new Date()) throw new ToolError("quote_expired", "Preview expired; create a new preview");
    if (ws.readOnly) throw new ToolError("disabled", "The free CRM trial is over; a CRM plan is needed to add tasks");
    const items: { contact_id: string; title: string; due_date: string | null }[] = JSON.parse(p.payload);
    if (hash(items) !== p.payloadHash) throw new ToolError("conflict", "Preview payload mismatch");
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.connectPreview.updateMany({ where: { id: p.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (claimed.count !== 1) return null;
      // Re-check ownership under current role at execution time.
      const ok = new Set((await tx.crmContact.findMany({ where: { id: { in: items.map((i) => i.contact_id) }, ...contactWhere(ws) }, select: { id: true } })).map((c) => c.id));
      const created: { task_id: string; contact_id: string; title: string }[] = [];
      for (const it of items) {
        if (!ok.has(it.contact_id)) continue;
        const t = await tx.crmTask.create({ data: { userId: ws.workspaceUserId, ...businessFilter(ws), contactId: it.contact_id, title: it.title, dueDate: it.due_date ? new Date(`${it.due_date}T09:00:00Z`) : undefined } });
        created.push({ task_id: t.id, contact_id: it.contact_id, title: t.title });
      }
      const out = { created, count: created.length, as_of: asOf() };
      await tx.connectPreview.update({ where: { id: p.id }, data: { resultJson: JSON.stringify(out) } });
      return out;
    });
    if (!result) {
      const again = await prisma.connectPreview.findUnique({ where: { id: p.id } });
      return JSON.parse(again?.resultJson || '{"created":[],"count":0}');
    }
    return result;
  },
};

const propSelect = { id: true, title: true, listingType: true, propertyType: true, marketCategory: true, price: true, nightlyPrice: true, currency: true, city: true, bedrooms: true, bathrooms: true, areaSqm: true, status: true, images: true } as const;
type PropRow = { id: string; title: string; listingType: string; propertyType: string; marketCategory: string | null; price: bigint; nightlyPrice: bigint | null; currency: string; city: string | null; bedrooms: number | null; bathrooms: number | null; areaSqm: number | null; status: string; images: string | null };
const card = (p: PropRow) => ({ id: p.id, title: p.title, listing_type: p.listingType, property_type: p.propertyType, category: p.marketCategory, price: p.price ? p.price.toString() : null, nightly_price: p.nightlyPrice ? p.nightlyPrice.toString() : null, currency: p.currency, city: p.city, bedrooms: p.bedrooms, bathrooms: p.bathrooms, area_sqm: p.areaSqm, status: p.status, photo: firstImage(p.images) });

const searchProps: ToolDef = {
  name: "search_properties", title: "Search my properties", scope: "realestate:read", annotations: READ,
  description: "Search the properties in the connected AIFekr portfolio by text, status, listing type or bedrooms. Prices and availability are as stored; the exact street address is not returned.",
  input: z.object({ query: z.string().max(80).optional(), status: z.enum(["available", "pending", "sold", "rented"]).optional(), listing_type: z.enum(["buy", "sell", "rent", "short_term_rent"]).optional(), min_bedrooms: z.number().int().min(0).max(20).optional(), limit: z.number().int().min(1).max(30).default(12), cursor: z.string().max(40).optional() }).strict(),
  inputSchema: obj({ query: { type: "string", maxLength: 80 }, status: { type: "string", enum: ["available", "pending", "sold", "rented"] }, listing_type: { type: "string", enum: ["buy", "sell", "rent", "short_term_rent"] }, min_bedrooms: { type: "integer", minimum: 0, maximum: 20 }, limit: { type: "integer", minimum: 1, maximum: 30, default: 12 }, cursor: { type: "string" } }),
  run: async ({ ws }, a: { query?: string; status?: string; listing_type?: string; min_bedrooms?: number; limit: number; cursor?: string }) => {
    const rows = await prisma.property.findMany({
      where: { ...propertyWhere(ws), ...(a.status ? { status: a.status } : {}), ...(a.listing_type ? { listingType: a.listing_type } : {}), ...(a.min_bedrooms !== undefined ? { bedrooms: { gte: a.min_bedrooms } } : {}), ...(a.query ? { OR: [{ title: { contains: a.query } }, { city: { contains: a.query } }] } : {}) },
      select: propSelect, orderBy: { id: "desc" }, take: a.limit + 1, ...(a.cursor ? { cursor: { id: a.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, a.limit);
    return { properties: page.map(card), next_cursor: rows.length > a.limit ? page[page.length - 1].id : null, as_of: asOf() };
  },
};

const propertySummary: ToolDef = {
  name: "get_property_summary", title: "Property details", scope: "realestate:read", annotations: READ,
  description: "Full stored details of one property in the portfolio (description, facts, photos). The exact street address is not returned.",
  input: z.object({ property_id: z.string().min(1).max(40) }).strict(), inputSchema: obj({ property_id: { type: "string" } }, ["property_id"]),
  run: async ({ ws }, a: { property_id: string }) => {
    const p = await prisma.property.findFirst({ where: { id: a.property_id, ...propertyWhere(ws) }, select: { ...propSelect, description: true } });
    if (!p) throw new ToolError("not_found", "Property not found");
    let photos: string[] = [];
    try { const arr = JSON.parse(p.images || "[]"); photos = Array.isArray(arr) ? arr.filter((u: unknown): u is string => typeof u === "string" && u.startsWith("https://")).slice(0, 8) : []; } catch { /* none */ }
    return { property: { ...card(p), description: p.description, photos }, as_of: asOf() };
  },
};

const compare: ToolDef = {
  name: "compare_properties", title: "Compare properties", scope: "realestate:read", annotations: READ,
  description: "Side-by-side facts for 2–4 properties from the portfolio. Fields AIFekr does not have are returned as null, never guessed.",
  input: z.object({ property_ids: z.array(z.string().min(1).max(40)).min(2).max(4) }).strict(),
  inputSchema: obj({ property_ids: { type: "array", minItems: 2, maxItems: 4, items: { type: "string" } } }, ["property_ids"]),
  run: async ({ ws }, a: { property_ids: string[] }) => {
    const rows = await prisma.property.findMany({ where: { id: { in: a.property_ids }, ...propertyWhere(ws) }, select: propSelect });
    const found = new Set(rows.map((r) => r.id));
    return { properties: rows.map(card), not_found: a.property_ids.filter((x) => !found.has(x)), as_of: asOf() };
  },
};

export const TOOLS: ToolDef[] = [getProfile, crmOverview, listLeads, followups, previewTasks, createTasks, searchProps, propertySummary, compare, ...(INSIGHT_TOOLS as ToolDef[])];

function disabledTools(): Set<string> {
  return new Set((process.env.CONNECT_DISABLED_TOOLS || "").split(",").map((s) => s.trim()).filter(Boolean));
}

export function listTools() {
  const off = disabledTools();
  return TOOLS.filter((t) => !off.has(t.name)).map((t) => ({
    name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations,
    securitySchemes: [{ type: "oauth2", scopes: [t.scope] }],
    _meta: { securitySchemes: [{ type: "oauth2", scopes: [t.scope] }], ...(t.profile ? { "openai/profile": true } : {}) },
  }));
}

/** Runs a tool with server-side authorization. Throws ToolError with a safe code on any denial. */
export async function callTool(identity: ConnectIdentity, name: string, rawArgs: unknown): Promise<Record<string, unknown>> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool || disabledTools().has(name)) throw new ToolError("disabled", "Tool is not available");
  if (!identity.scopes.includes(tool.scope)) throw new ToolError("scope_denied", `This connection was not granted ${tool.scope}. Reconnect AIFekr to allow it.`);
  const parsed = tool.input.safeParse(rawArgs ?? {});
  if (!parsed.success) throw new ToolError("invalid", parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ").slice(0, 400));
  const ws = await resolveCrmWorkspace(identity.userId);
  // Never switch workspaces silently: the grant is bound to the workspace chosen at consent time.
  if ((ws.businessId ?? null) !== (identity.businessId ?? null)) throw new ToolError("tenant_forbidden", "Your active AIFekr workspace changed since you connected. Reconnect to choose it again.");
  return tool.run({ id: identity, ws }, parsed.data as never);
}
