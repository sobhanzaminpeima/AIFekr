/**
 * Crawler and AI-assistant classification for AIFekr's public SEO surface.
 *
 * Sources (checked 2026-12-07; operators rename bots, re-check before changing policy):
 *  - OpenAI:     https://developers.openai.com/api/docs/bots  (OAI-SearchBot = search, GPTBot = training, ChatGPT-User = user fetch)
 *  - Anthropic:  https://support.claude.com/en/articles/8896518 (Claude-SearchBot = search, ClaudeBot = training, Claude-User = user fetch)
 *  - Perplexity: https://docs.perplexity.ai/docs/resources/perplexity-crawlers (PerplexityBot = search, Perplexity-User = user fetch)
 *  - Google-Extended / Applebot-Extended are robots.txt control tokens for AI training, not separate crawlers.
 *
 * A User-Agent is only a claim. Nothing here grants access: classification feeds robots.txt
 * groups and privacy-safe counts. Auth decides access to private pages, always.
 */

export type BotPurpose = "search" | "training" | "user_fetch" | "seo_tool" | "other";
export type BotInfo = { token: string; operator: string; purpose: BotPurpose };

export const KNOWN_BOTS: BotInfo[] = [
  { token: "OAI-SearchBot", operator: "OpenAI", purpose: "search" },
  { token: "Claude-SearchBot", operator: "Anthropic", purpose: "search" },
  { token: "PerplexityBot", operator: "Perplexity", purpose: "search" },
  { token: "Googlebot", operator: "Google", purpose: "search" },
  { token: "bingbot", operator: "Microsoft", purpose: "search" },
  { token: "DuckDuckBot", operator: "DuckDuckGo", purpose: "search" },
  { token: "YandexBot", operator: "Yandex", purpose: "search" },
  { token: "Applebot", operator: "Apple", purpose: "search" },
  { token: "GPTBot", operator: "OpenAI", purpose: "training" },
  { token: "ClaudeBot", operator: "Anthropic", purpose: "training" },
  { token: "CCBot", operator: "Common Crawl", purpose: "training" },
  { token: "Bytespider", operator: "ByteDance", purpose: "training" },
  { token: "meta-externalagent", operator: "Meta", purpose: "training" },
  { token: "ChatGPT-User", operator: "OpenAI", purpose: "user_fetch" },
  { token: "Claude-User", operator: "Anthropic", purpose: "user_fetch" },
  { token: "Perplexity-User", operator: "Perplexity", purpose: "user_fetch" },
  { token: "AhrefsBot", operator: "Ahrefs", purpose: "seo_tool" },
  { token: "SemrushBot", operator: "Semrush", purpose: "seo_tool" },
];

/** robots.txt-only tokens that opt content out of AI training without touching search crawling. */
export const TRAINING_CONTROL_TOKENS = ["Google-Extended", "Applebot-Extended"];

// Longest token first so "Claude-SearchBot" is not read as a shorter match.
const BY_LENGTH = [...KNOWN_BOTS].sort((a, b) => b.token.length - a.token.length);

/** Bot for a User-Agent header, or null for a (claimed) human browser. Generic "bot/spider/crawler" UAs are "other". */
export function classifyUserAgent(ua: string | null | undefined): BotInfo | null {
  if (!ua) return null;
  const lower = ua.toLowerCase();
  for (const b of BY_LENGTH) if (lower.includes(b.token.toLowerCase())) return b;
  if (/bot\b|bot\/|crawler|spider|crawl|slurp|headless|python-requests|curl\/|wget\//i.test(ua)) return { token: "other", operator: "unknown", purpose: "other" };
  return null;
}

/** AI assistant / answer-engine referrers. Hostname match only (exact or subdomain); list is versioned. */
export const AI_REFERRERS_VERSION = "2026-12-07";
export const AI_REFERRERS: { host: string; source: string }[] = [
  { host: "chatgpt.com", source: "chatgpt" },
  { host: "chat.openai.com", source: "chatgpt" },
  { host: "claude.ai", source: "claude" },
  { host: "perplexity.ai", source: "perplexity" },
  { host: "copilot.microsoft.com", source: "copilot" },
  { host: "gemini.google.com", source: "gemini" },
  { host: "chat.deepseek.com", source: "deepseek" },
  { host: "chat.mistral.ai", source: "mistral" },
  { host: "you.com", source: "you" },
  { host: "phind.com", source: "phind" },
  { host: "grok.com", source: "grok" },
];

/** "chatgpt" for chatgpt.com / www.chatgpt.com; null for anything else. A missing referrer is never AI. */
export function aiSourceForHost(host: string | null | undefined): string | null {
  if (!host) return null;
  const h = host.toLowerCase().replace(/^www\./, "");
  for (const r of AI_REFERRERS) if (h === r.host || h.endsWith("." + r.host)) return r.source;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Access-log counting (nginx "combined" format). Keeps no IP, no query string, no full URL.

export type LogHit = { day: string; bot: string; purpose: BotPurpose; operator: string; route: string; status: number };

const MONTHS: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
const LINE = /^\S+ \S+ \S+ \[(\d{2})\/(\w{3})\/(\d{4}):[^\]]*\] "(?:[A-Z]+) ([^ "]+)[^"]*" (\d{3}) \S+ "[^"]*" "([^"]*)"/;

/** Bounded route label: a known public path, its first segment for public sections, else a coarse bucket. */
export function routeTemplate(rawPath: string, publicPaths: string[]): string {
  const path = (rawPath.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  const bare = path.replace(/^\/(en|de|tr)(?=\/|$)/, "") || "/";
  if (/^\/(_next|_v2|static|icons?|images?|fonts?)\//.test(bare) || /\.(js|css|png|jpe?g|webp|svg|ico|woff2?|map)$/.test(bare)) return "asset";
  if (bare.startsWith("/api/")) return "api";
  if (["/robots.txt", "/sitemap.xml", "/llms.txt"].includes(bare)) return bare;
  if (publicPaths.includes(bare)) return bare;
  const first = "/" + (bare.split("/")[1] || "");
  if (["/features", "/solutions", "/guides", "/industry"].includes(first)) return first + "/*";
  return "other";
}

export function parseLogLine(line: string, publicPaths: string[]): LogHit | null {
  const m = LINE.exec(line);
  if (!m) return null;
  const bot = classifyUserAgent(m[6]);
  if (!bot) return null;
  return { day: `${m[3]}-${MONTHS[m[2]] ?? "00"}-${m[1]}`, bot: bot.token, purpose: bot.purpose, operator: bot.operator, route: routeTemplate(m[4], publicPaths), status: Number(m[5]) };
}

export type BotSummary = { bot: string; operator: string; purpose: BotPurpose; hits: number; lastSeen: string; status: Record<string, number>; routes: Record<string, number> };

/** Per-bot counts. Routes are capped at 25 labels per bot so the summary stays small. */
export function summarizeHits(hits: LogHit[]): BotSummary[] {
  const by = new Map<string, BotSummary>();
  for (const h of hits) {
    const s = by.get(h.bot) ?? { bot: h.bot, operator: h.operator, purpose: h.purpose, hits: 0, lastSeen: h.day, status: {}, routes: {} };
    s.hits++;
    if (h.day > s.lastSeen) s.lastSeen = h.day;
    const cls = `${Math.floor(h.status / 100)}xx`;
    s.status[cls] = (s.status[cls] ?? 0) + 1;
    if (h.route in s.routes || Object.keys(s.routes).length < 25) s.routes[h.route] = (s.routes[h.route] ?? 0) + 1;
    by.set(h.bot, s);
  }
  return [...by.values()].sort((a, b) => b.hits - a.hits);
}
