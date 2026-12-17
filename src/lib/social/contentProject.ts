// Content studio projects: validation and (de)serialization for /api/social/content-projects.
// The JSON fields are stored as text; every write goes through cleanPatch so a client cannot store
// arbitrary shapes or oversized blobs, and every read goes through toDto.

export const MODES = ["idea", "repurpose", "campaign"] as const;
export const STAGES = ["idea", "angle", "script", "channels", "review", "done"] as const;
export const STATUSES = ["draft", "approved", "queued", "archived"] as const;
export const CHANNELS = ["instagram", "reels", "story", "telegram", "linkedin", "email"] as const;
export const MAX_PROJECTS = 300;

const LIMIT = { title: 160, topic: 2000, source: 20000, tone: 120, script: 8000, hashtags: 600, version: 8000, angle: 4000, campaign: 30000 };

export type Angle = { title: string; body: string };
export type Review = { score: number; band: string; findings: { code: string; message: string }[] };
export type ContentProjectDto = {
  id: string; mode: string; title: string; topic: string; sourceUrl: string | null; sourceText: string | null; tone: string;
  stage: string; status: string; angles: Angle[]; pickedAngle: number | null; script: string; hashtags: string;
  versions: Record<string, string>; reviews: Record<string, Review>; campaign: string | null; images: Record<string, string>; createdAt: string; updatedAt: string;
};

type Row = {
  id: string; mode: string; title: string; topic: string; sourceUrl: string | null; sourceText: string | null; tone: string;
  stage: string; status: string; angles: string; pickedAngle: number | null; script: string; hashtags: string;
  versions: string; reviews: string; campaign: string | null; images?: string; createdAt: Date; updatedAt: Date;
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
const oneOf = <T extends readonly string[]>(v: unknown, list: T) => (typeof v === "string" && (list as readonly string[]).includes(v) ? v : undefined);
function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function cleanAngles(v: unknown): Angle[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 5).flatMap((a) => (a && typeof a === "object" && typeof (a as Angle).title === "string" && typeof (a as Angle).body === "string"
    ? [{ title: (a as Angle).title.slice(0, 200), body: (a as Angle).body.slice(0, LIMIT.angle) }] : []));
}
function cleanVersions(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const c of CHANNELS) { const t = (v as Record<string, unknown>)[c]; if (typeof t === "string") out[c] = t.slice(0, LIMIT.version); }
  return out;
}
function cleanReviews(v: unknown): Record<string, Review> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, Review> = {};
  for (const c of CHANNELS) {
    const r = (v as Record<string, unknown>)[c] as Review | undefined;
    if (!r || typeof r.score !== "number" || typeof r.band !== "string") continue;
    const findings = Array.isArray(r.findings) ? r.findings.slice(0, 10).filter((f) => f && typeof f.code === "string" && typeof f.message === "string")
      .map((f) => ({ code: f.code.slice(0, 60), message: f.message.slice(0, 300) })) : [];
    out[c] = { score: Math.max(0, Math.min(100, Math.round(r.score))), band: r.band.slice(0, 20), findings };
  }
  return out;
}

/** Image URLs per channel; only http(s) or site-relative paths. */
function cleanImages(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const c of CHANNELS) { const u = (v as Record<string, unknown>)[c]; if (typeof u === "string" && /^(https?:\/\/|\/)[^\s]*$/i.test(u) && !u.startsWith("//")) out[c] = u.slice(0, 2000); }
  return out;
}

/** Only the known fields, trimmed to their limits; unknown or malformed fields are dropped. */
export function cleanPatch(body: unknown, creating = false) {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  const title = str(b.title, LIMIT.title)?.trim();
  if (title) data.title = title;
  const mode = oneOf(b.mode, MODES); if (mode) data.mode = mode;
  const stage = oneOf(b.stage, STAGES); if (stage) data.stage = stage;
  const status = oneOf(b.status, STATUSES); if (status) data.status = status;
  for (const [k, max] of [["topic", LIMIT.topic], ["tone", LIMIT.tone], ["script", LIMIT.script], ["hashtags", LIMIT.hashtags]] as const) {
    const v = str(b[k], max); if (v !== undefined) data[k] = v;
  }
  if (b.sourceText === null || typeof b.sourceText === "string") data.sourceText = b.sourceText === null ? null : (b.sourceText as string).slice(0, LIMIT.source);
  if (b.sourceUrl === null) data.sourceUrl = null;
  else if (typeof b.sourceUrl === "string" && /^https?:\/\//i.test(b.sourceUrl)) data.sourceUrl = b.sourceUrl.slice(0, 2000);
  if (b.campaign === null || typeof b.campaign === "string") data.campaign = b.campaign === null ? null : (b.campaign as string).slice(0, LIMIT.campaign);
  if (b.pickedAngle === null) data.pickedAngle = null;
  else if (Number.isInteger(b.pickedAngle) && (b.pickedAngle as number) >= 0 && (b.pickedAngle as number) < 5) data.pickedAngle = b.pickedAngle;
  const angles = cleanAngles(b.angles); if (angles) data.angles = JSON.stringify(angles);
  const versions = cleanVersions(b.versions); if (versions) data.versions = JSON.stringify(versions);
  const reviews = cleanReviews(b.reviews); if (reviews) data.reviews = JSON.stringify(reviews);
  const images = cleanImages(b.images); if (images) data.images = JSON.stringify(images);
  if (creating && !data.title) {
    const from = String(data.topic || data.sourceText || "").trim().split(/\n|[.!؟?]/)[0];
    data.title = (from || "Untitled").slice(0, 80);
  }
  return data;
}

export function toDto(r: Row): ContentProjectDto {
  return {
    id: r.id, mode: r.mode, title: r.title, topic: r.topic, sourceUrl: r.sourceUrl, sourceText: r.sourceText, tone: r.tone,
    stage: r.stage, status: r.status, angles: parse<Angle[]>(r.angles, []), pickedAngle: r.pickedAngle, script: r.script, hashtags: r.hashtags,
    versions: parse<Record<string, string>>(r.versions, {}), reviews: parse<Record<string, Review>>(r.reviews, {}), campaign: r.campaign, images: parse<Record<string, string>>(r.images ?? "{}", {}),
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  };
}

/** Readable text from an HTML page: drops scripts, styles, nav chrome and tags; keeps paragraphs. */
export function htmlToText(html: string, max = LIMIT.source) {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "";
  const body = (html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html)
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|aside|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|h[1-6]|li|div|section|br|tr)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").split("\n").map((l) => l.trim()).filter((l) => l.length > 1).join("\n");
  return { title: decode(title).slice(0, 200), text: body.slice(0, max) };
}
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
