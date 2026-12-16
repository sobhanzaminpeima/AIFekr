import { createHash } from "crypto";

/**
 * Parses GA4 and Search Console CSV exports into an SEO report. Stateless: nothing is stored.
 * Every report carries its provenance (file name, sha256, property, date range) so numbers can be
 * traced back to the export they came from. Unknown files are rejected, never guessed.
 */
export type ImportKind = "gsc_landing" | "gsc_queries" | "ga_pages" | "ga_events" | "ai_landing";
export type Metric = { key: string; clicks: number; impressions: number; ctr: number; position: number };
export type Opportunity = { key: string; reason: "striking_distance" | "low_ctr" | "zero_click"; clicks: number; impressions: number; position: number };
export type ImportReport = {
  kind: ImportKind;
  provenance: { fileName: string; sha256: string; property: string | null; start: string | null; end: string | null; rows: number };
  totals: Record<string, number>;
  rows: Record<string, string | number>[];
  brand?: { clicks: number; impressions: number; nonBrandClicks: number; nonBrandImpressions: number };
  opportunities?: Opportunity[];
};

export const MAX_IMPORT_BYTES = 2_000_000;
export const AIFEKR_BRAND = /ai ?fe?kr|aifaker|آی ?فکر|ای ?فکر/i;

/** Brand terms a customer typed ("acme, اکمه") as a case-insensitive pattern; null when none. */
export function brandPattern(terms: string | undefined): RegExp | null {
  const list = (terms ?? "").split(/[,،\n]/).map(t => t.trim()).filter(t => t.length >= 2).slice(0, 10);
  if (!list.length) return null;
  return new RegExp(list.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, " ?")).join("|"), "i");
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) { if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true; else if (ch === ",") { out.push(cell); cell = ""; } else cell += ch;
  }
  out.push(cell); return out;
}

/** Numbers as GA4 ("0.52") or Search Console ("52%", "1,234") write them. */
function num(v: string | undefined): number {
  if (!v) return 0; const s = v.trim().replace(/,/g, "");
  if (s.endsWith("%")) return (Number(s.slice(0, -1)) || 0) / 100;
  return Number(s) || 0;
}
const ymd = (s: string) => /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s;

function firstBlock(text: string) {
  const meta: Record<string, string> = {}; let header: string[] | null = null; const rows: string[][] = [];
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#")) { if (header) break; const m = /^#\s*([^:]+):\s*(.+)$/.exec(line); if (m) meta[m[1].trim().toLowerCase()] = m[2].trim(); continue; }
    if (!line) { if (header) break; continue; }
    const cells = parseCsvLine(raw); if (!header) header = cells.map(c => c.trim()); else rows.push(cells);
  }
  return { meta, header: header ?? [], rows };
}

function detect(h: string[]): ImportKind | null {
  const a = h.map(x => x.toLowerCase()); const has = (s: string) => a.some(x => x.includes(s)); const first = a[0] ?? "";
  if (!first.startsWith("landing page") && (first.includes("query") || first === "top queries")) return has("clicks") && has("impressions") ? "gsc_queries" : null;
  if (first.startsWith("landing page") && has("search clicks")) return "gsc_landing";
  if ((first.startsWith("landing page") || first === "top pages" || first === "pages") && has("clicks") && has("impressions") && has("position")) return "gsc_landing";
  if (first.startsWith("landing page") && has("impressions")) return "ai_landing";
  if (first.startsWith("page path") && has("views")) return "ga_pages";
  if (first === "event name" && has("event count")) return "ga_events";
  return null;
}

function col(h: string[], ...names: string[]) {
  const a = h.map(x => x.toLowerCase());
  for (const n of names) { const i = a.findIndex(x => x === n || x.endsWith(n)); if (i >= 0) return i; }
  return -1;
}

function searchMetrics(h: string[], rows: string[][]): Metric[] {
  const c = col(h, "clicks"), i = col(h, "impressions"), r = col(h, "click through rate", "ctr"), p = col(h, "average position", "position");
  return rows.filter(x => x[0]?.trim()).map(x => {
    const clicks = num(x[c]), impressions = num(x[i]);
    return { key: x[0].trim(), clicks, impressions, ctr: r >= 0 ? num(x[r]) : impressions ? clicks / impressions : 0, position: num(x[p]) };
  });
}

function totals(m: Metric[]) {
  const clicks = m.reduce((s, x) => s + x.clicks, 0), impressions = m.reduce((s, x) => s + x.impressions, 0);
  const position = impressions ? m.reduce((s, x) => s + x.position * x.impressions, 0) / impressions : 0;
  return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: Math.round(position * 10) / 10 };
}

/** Pages or queries worth work: page 1-2 rankings (4-20), visible but rarely clicked, or never clicked. */
export function findOpportunities(m: Metric[], minImpressions = 5): Opportunity[] {
  const out: Opportunity[] = [];
  for (const x of m) {
    if (x.impressions < minImpressions) continue;
    const base = { key: x.key, clicks: x.clicks, impressions: x.impressions, position: Math.round(x.position * 10) / 10 };
    if (x.position >= 4 && x.position <= 20) out.push({ ...base, reason: "striking_distance" });
    else if (x.clicks === 0) out.push({ ...base, reason: "zero_click" });
    else if (x.position < 4 && x.ctr < 0.1) out.push({ ...base, reason: "low_ctr" });
  }
  return out.sort((a, b) => b.impressions - a.impressions).slice(0, 50);
}

export function parseAnalyticsCsv(fileName: string, text: string, brand: RegExp | null = AIFEKR_BRAND): ImportReport {
  if (Buffer.byteLength(text, "utf8") > MAX_IMPORT_BYTES) throw new Error("TOO_LARGE");
  const { meta, header, rows } = firstBlock(text);
  const kind = detect(header); if (!kind) throw new Error("UNKNOWN_FORMAT");
  const provenance = { fileName: fileName.slice(0, 200), sha256: createHash("sha256").update(text).digest("hex"), property: meta.property ?? null, start: meta["start date"] ? ymd(meta["start date"]) : null, end: meta["end date"] ? ymd(meta["end date"]) : null, rows: rows.length };
  if (kind === "gsc_landing" || kind === "gsc_queries") {
    const m = searchMetrics(header, rows);
    const report: ImportReport = { kind, provenance, totals: totals(m), rows: m.slice(0, 500), opportunities: findOpportunities(m) };
    if (kind === "gsc_queries" && brand) {
      const b = m.filter(x => brand.test(x.key)); const bt = totals(b), all = totals(m);
      report.brand = { clicks: bt.clicks, impressions: bt.impressions, nonBrandClicks: all.clicks - bt.clicks, nonBrandImpressions: all.impressions - bt.impressions };
    }
    return report;
  }
  if (kind === "ai_landing") {
    const i = col(header, "impressions"), c = col(header, "clicks");
    const m = rows.filter(x => x[0]?.trim()).map(x => ({ key: x[0].trim(), impressions: num(x[i]), clicks: c >= 0 ? num(x[c]) : 0 }));
    return { kind, provenance, totals: { impressions: m.reduce((s, x) => s + x.impressions, 0), clicks: m.reduce((s, x) => s + x.clicks, 0) }, rows: m.slice(0, 500) };
  }
  if (kind === "ga_pages") {
    const v = col(header, "views"), u = col(header, "active users"), k = col(header, "key events");
    const m = rows.filter(x => x[0]?.trim()).map(x => ({ key: x[0].trim(), views: num(x[v]), users: num(x[u]), keyEvents: num(x[k]) }));
    return { kind, provenance, totals: { views: m.reduce((s, x) => s + x.views, 0), pages: m.length }, rows: m.slice(0, 500) };
  }
  const c = col(header, "event count"), u = col(header, "total users"), r = col(header, "total revenue");
  const m = rows.filter(x => x[0]?.trim()).map(x => ({ key: x[0].trim(), count: num(x[c]), users: num(x[u]), revenue: num(x[r]) }));
  const get = (n: string) => m.find(x => x.key === n);
  return { kind, provenance, totals: { events: m.length, signUps: get("sign_up")?.count ?? 0, purchases: get("purchase")?.count ?? 0, purchaseRevenue: get("purchase")?.revenue ?? 0 }, rows: m.slice(0, 500) };
}
