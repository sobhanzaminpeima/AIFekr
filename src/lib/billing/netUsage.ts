import { prisma } from "@/lib/db/prisma";

/**
 * What the user's work really cost, read from the credit ledger: the same rows
 * as the ledger table on /credits. A job that reserved, settled and gave the
 * rest back is one line with its net amount. Activity from before the ledger
 * existed still comes from UsageLog.
 */
export type NetUsage = {
  id: string; type: string; feature: string | null; model: string | null;
  /** Positive = spent, negative = returned to the user, 0 = nothing charged in the end. */
  credits: number;
  createdAt: Date;
};
type Entry = { id: string; type: string; delta: number; module: string | null; usageLogId: string | null; createdAt: Date };
type Log = { id: string; type: string; model: string | null; metadata: string | null };

const featureOf = (metadata: string | null | undefined): string | null => {
  try { const f = JSON.parse(metadata || "{}")?.feature; return typeof f === "string" ? f : null; } catch { return null; }
};
/** "voice_studio_refund" and "voice_studio_settlement" are steps of "voice_studio", not products of their own. */
export const usageType = (type: string) => type.replace(/_(refund|settlement|trial)$/, "");

export function netEntries(entries: Entry[], logs: Map<string, Log>): NetUsage[] {
  const jobs = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = e.usageLogId ? `log:${e.usageLogId}` : `row:${e.id}`;
    jobs.set(key, [...(jobs.get(key) ?? []), e]);
  }
  return [...jobs.values()].map((rows) => {
    // The job is dated by its charge, and named by it too.
    const main = rows.find((r) => r.type === "SPEND") ?? rows[0];
    const log = main.usageLogId ? logs.get(main.usageLogId) : undefined;
    return {
      id: main.id, type: usageType(log?.type ?? main.module ?? "tool"), feature: featureOf(log?.metadata), model: log?.model ?? null,
      credits: 0 - rows.reduce((sum, r) => sum + r.delta, 0), createdAt: main.createdAt,
    };
  }).sort((a, b) => +b.createdAt - +a.createdAt);
}

const SELECT = { id: true, type: true, delta: true, module: true, usageLogId: true, createdAt: true } as const;
const LOG_SELECT = { id: true, type: true, model: true, metadata: true } as const;

async function logsFor(entries: Entry[]): Promise<Map<string, Log>> {
  const ids = [...new Set(entries.flatMap((e) => e.usageLogId ?? []))], out = new Map<string, Log>();
  // SQLite limits the number of bound values in one query.
  for (let i = 0; i < ids.length; i += 500)
    for (const l of await prisma.usageLog.findMany({ where: { id: { in: ids.slice(i, i + 500) } }, select: LOG_SELECT })) out.set(l.id, l);
  return out;
}
/** Usage older than the account's first ledger row (whose own log is written a moment before it). */
async function beforeLedger(userId: string, opts: { since?: Date; take?: number }): Promise<NetUsage[]> {
  const first = await prisma.creditLedgerEntry.findFirst({ where: { userId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, usageLogId: true } });
  const createdAt = { ...(opts.since ? { gte: opts.since } : {}), ...(first ? { lt: first.createdAt } : {}) };
  const rows = await prisma.usageLog.findMany({ where: { userId, createdAt, ...(first?.usageLogId ? { id: { not: first.usageLogId } } : {}) }, orderBy: { createdAt: "desc" }, take: opts.take, select: { ...LOG_SELECT, credits: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, type: usageType(r.type), feature: featureOf(r.metadata), model: r.model, credits: r.credits, createdAt: r.createdAt }));
}

const WORK = { in: ["SPEND", "REFUND"] };

export async function recentNetUsage(userId: string, limit: number): Promise<NetUsage[]> {
  // A job has at most a charge and a refund, so twice the limit always covers it.
  const page: Entry[] = await prisma.creditLedgerEntry.findMany({ where: { userId, type: WORK }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit * 2, select: SELECT });
  const charged = new Set(page.filter((e) => e.type === "SPEND").map((e) => e.usageLogId));
  const cut = page.flatMap((e) => (e.type === "REFUND" && e.usageLogId && !charged.has(e.usageLogId) ? e.usageLogId : []));
  const missing: Entry[] = cut.length ? await prisma.creditLedgerEntry.findMany({ where: { userId, type: "SPEND", usageLogId: { in: cut } }, select: SELECT }) : [];
  const all = [...page, ...missing], net = netEntries(all, await logsFor(all)).slice(0, limit);
  return net.length < limit ? [...net, ...(await beforeLedger(userId, { take: limit - net.length }))] : net;
}

/** Net credits per kind of work since a date; `count` is the number of jobs, not of ledger rows. */
export async function netUsageByType(userId: string, since: Date): Promise<{ type: string; count: number; creditsSpent: number }[]> {
  const entries: Entry[] = await prisma.creditLedgerEntry.findMany({ where: { userId, type: WORK, createdAt: { gte: since } }, select: SELECT });
  const totals = new Map<string, { type: string; count: number; creditsSpent: number }>();
  const charges = new Set(entries.filter((e) => e.type === "SPEND").map((e) => e.id));
  for (const u of [...netEntries(entries, await logsFor(entries)), ...(await beforeLedger(userId, { since }))]) {
    const row = totals.get(u.type) ?? { type: u.type, count: 0, creditsSpent: 0 };
    row.creditsSpent += u.credits;
    // A refund that stands alone lowers the total but is not a job.
    if (u.credits > 0 || charges.has(u.id)) row.count += 1;
    totals.set(u.type, row);
  }
  return [...totals.values()].filter((r) => r.creditsSpent !== 0).sort((a, b) => b.creditsSpent - a.creditsSpent);
}
