import { promises as fs } from "fs";
import { prisma } from "@/lib/db/prisma";
import { AI_REFERRERS, AI_REFERRERS_VERSION, aiSourceForHost, parseLogLine, summarizeHits, type BotSummary, type LogHit } from "./aiBots";
import { PUBLIC_PATHS } from "./site";
import { ROBOTS_PRIVATE_DISALLOW, ROBOTS_SEARCH_AGENTS, ROBOTS_TRAINING_AGENTS } from "./robotsPolicy";
import { INDEXNOW_KEY } from "./indexNow";

/** Reads at most this many bytes from the end of each log file, so a large log never blocks the request. */
const LOG_TAIL_BYTES = 8 * 1024 * 1024;

async function tail(path: string): Promise<string | null> {
  try {
    const fh = await fs.open(path, "r");
    try {
      const { size } = await fh.stat();
      const start = Math.max(0, size - LOG_TAIL_BYTES);
      const buf = Buffer.alloc(size - start);
      await fh.read(buf, 0, buf.length, start);
      const text = buf.toString("utf8");
      return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
    } finally { await fh.close(); }
  } catch { return null; }
}

/** Crawler counts from the web server's access log. No IP or query string leaves this function. */
export async function crawlerSummary(): Promise<{ available: boolean; files: number; bots: BotSummary[]; days: string[] }> {
  const base = process.env.CRAWLER_LOG_PATH || "/var/log/nginx/access.log";
  const publicPaths = PUBLIC_PATHS.map(p => p.path);
  const hits: LogHit[] = [];
  let files = 0;
  for (const path of [base + ".1", base]) {
    const text = await tail(path);
    if (text == null) continue;
    files++;
    for (const line of text.split("\n")) { const h = parseLogLine(line, publicPaths); if (h) hits.push(h); }
  }
  const days = [...new Set(hits.map(h => h.day))].sort();
  return { available: files > 0, files, bots: summarizeHits(hits), days };
}

type SourceRow = { source: string; visits: number; signups: number; activated: number; paidUsers: number; paidOrders: number; gross: Record<string, number> };

/**
 * AI-assistant referrals from the existing first-party attribution (GrowthTouch keeps only the
 * referrer host). Visits = landing touches; signups/activation/payments use the FIRST touch of
 * each user (first-touch model). A missing referrer is direct/unknown, never counted as AI.
 */
export async function aiReferralReport(days: number) {
  const since = new Date(Date.now() - days * 86400000);
  const hosts = AI_REFERRERS.map(r => r.host);
  const touches = await prisma.growthTouch.findMany({
    where: { createdAt: { gte: since }, OR: hosts.flatMap(h => [{ referrerHost: h }, { referrerHost: { endsWith: "." + h } }]) },
    select: { id: true, referrerHost: true, landingPath: true },
  });
  const rows = new Map<string, SourceRow>();
  const row = (s: string) => rows.get(s) ?? (rows.set(s, { source: s, visits: 0, signups: 0, activated: 0, paidUsers: 0, paidOrders: 0, gross: {} }), rows.get(s)!);
  const landing = new Map<string, number>();
  const sourceOfTouch = new Map<string, string>();
  for (const t of touches) {
    const s = aiSourceForHost(t.referrerHost);
    if (!s) continue;
    sourceOfTouch.set(t.id, s);
    row(s).visits++;
    landing.set(t.landingPath, (landing.get(t.landingPath) ?? 0) + 1);
  }
  const profiles = sourceOfTouch.size ? await prisma.growthProfile.findMany({ where: { firstTouchId: { in: [...sourceOfTouch.keys()] } }, select: { userId: true, firstTouchId: true } }) : [];
  const userSource = new Map(profiles.map(p => [p.userId, sourceOfTouch.get(p.firstTouchId!)!]));
  const userIds = [...userSource.keys()];
  if (userIds.length) {
    for (const s of userSource.values()) row(s).signups++;
    const active = await prisma.growthEvent.findMany({ where: { userId: { in: userIds }, name: { in: ["first_value_achieved", "first_success_achieved"] } }, select: { userId: true }, distinct: ["userId"] });
    for (const a of active) row(userSource.get(a.userId!)!).activated++;
    const pays = await prisma.payment.findMany({ where: { userId: { in: userIds }, status: "SUCCESS" }, select: { userId: true, amount: true, gateway: true } });
    const paidUsers = new Set<string>();
    for (const p of pays) {
      const r = row(userSource.get(p.userId)!);
      r.paidOrders++;
      r.gross[p.gateway] = (r.gross[p.gateway] ?? 0) + p.amount;
      if (!paidUsers.has(p.userId)) { paidUsers.add(p.userId); r.paidUsers++; }
    }
  }
  return {
    days, since: since.toISOString(), listVersion: AI_REFERRERS_VERSION, hosts,
    sources: [...rows.values()].sort((a, b) => b.visits - a.visits),
    topLanding: [...landing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([path, visits]) => ({ path, visits })),
  };
}

export async function indexNowHistory() {
  const logs = await prisma.auditLog.findMany({ where: { action: "indexnow_submit" }, orderBy: { createdAt: "desc" }, take: 10, select: { createdAt: true, metadata: true } });
  return logs.map(l => { let m: Record<string, unknown> = {}; try { m = JSON.parse(l.metadata ?? "{}"); } catch { /* keep empty */ } return { at: l.createdAt, ...m }; });
}

export function robotsSummary() {
  return { searchAgents: ROBOTS_SEARCH_AGENTS, trainingAgents: ROBOTS_TRAINING_AGENTS, privateDisallowCount: ROBOTS_PRIVATE_DISALLOW.length, indexNowKeyFile: `/${INDEXNOW_KEY}.txt`, llmsTxt: "/llms.txt" };
}

export type GscReport =
  | { status: "not_connected" | "no_site" | "reconnect" | "unavailable" | "error" }
  | { status: "other_site"; siteUrl: string }
  | { status: "ok"; siteUrl: string; start: string; end: string; totals: { clicks: number; impressions: number; ctr: number; position: number }; queries: GscRow[]; pages: GscRow[] };
type GscRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };

/** Search Console data is only for aifekr.com itself (sc-domain:aifekr.com or https://aifekr.com/). */
export function isOwnSite(siteUrl: string): boolean {
  const s = siteUrl.toLowerCase();
  return s === "sc-domain:aifekr.com" || /^https?:\/\/(www\.)?aifekr\.com\/?$/.test(s);
}

/**
 * Google search queries for aifekr.com from the REQUESTING admin's own Search Console
 * connection (the same one /seo uses). Never another user's connection, never another site.
 */
export async function searchConsoleReport(adminId: string, days: number, deps?: {
  token?: (refresh: string) => Promise<string>;
  query?: (token: string, site: string, start: string, end: string, dims: string[], limit: number) => Promise<{ rows: { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[] }>;
}): Promise<GscReport> {
  const conn = await prisma.gscConnection.findUnique({ where: { userId: adminId } });
  if (!conn) return { status: "not_connected" };
  if (!conn.siteUrl) return { status: "no_site" };
  if (!isOwnSite(conn.siteUrl)) return { status: "other_site", siteUrl: conn.siteUrl };
  const gsc = await import("@/lib/googleSearchConsole");
  const { decryptSecret } = await import("@/lib/crypto/secretBox");
  const getToken = deps?.token ?? gsc.getGscAccessToken;
  const query = deps?.query ?? gsc.querySearchAnalytics;
  // Search Console data lags about two days.
  const end = new Date(Date.now() - 2 * 86400000), start = new Date(end.getTime() - (days - 1) * 86400000);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  try {
    const token = await getToken(deps?.token ? conn.refreshToken : decryptSecret(conn.refreshToken));
    const [byDate, queries, pages] = await Promise.all([
      query(token, conn.siteUrl, ymd(start), ymd(end), ["date"], days),
      query(token, conn.siteUrl, ymd(start), ymd(end), ["query"], 50),
      query(token, conn.siteUrl, ymd(start), ymd(end), ["page"], 20),
    ]);
    const clicks = byDate.rows.reduce((s, r) => s + r.clicks, 0), impressions = byDate.rows.reduce((s, r) => s + r.impressions, 0);
    const position = impressions ? byDate.rows.reduce((s, r) => s + r.position * r.impressions, 0) / impressions : 0;
    const map = (r: { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }): GscRow => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr * 100, position: r.position });
    return { status: "ok", siteUrl: conn.siteUrl, start: ymd(start), end: ymd(end), totals: { clicks, impressions, ctr: impressions ? (clicks / impressions) * 100 : 0, position }, queries: queries.rows.map(map), pages: pages.rows.map(map) };
  } catch (e) {
    if (e instanceof gsc.GscReconnectRequiredError) return { status: "reconnect" };
    if (e instanceof gsc.GscApiUnavailableError) return { status: "unavailable" };
    console.error("[ai-visibility] search console failed:", e instanceof Error ? e.message : e);
    return { status: "error" };
  }
}
