import { publicAppUrl } from "@/lib/utils/publicAppUrl";
// AIFekr Connect configuration: origins, scopes and the redirect allowlist. Everything here is derived
// from server env; nothing is taken from the client. Disabled unless CONNECT_ENABLED=true (fail closed).

export const CONNECT_SCOPES = {
  "account:read": { fa: "دیدن نام حساب و ماژول‌های فعال", en: "See your account name and enabled modules" },
  "crm:read": { fa: "خواندن آمار، سرنخ‌ها و پیگیری‌های CRM", en: "Read CRM metrics, leads and follow-ups" },
  "crm:tasks:write": { fa: "ساخت تسک پیگیری بعد از تأیید شما", en: "Create follow-up tasks after you confirm" },
  "realestate:read": { fa: "خواندن ملک‌های پرتفوی شما", en: "Read the properties in your portfolio" },
  "accounting:read": { fa: "خواندن خلاصهٔ فاکتورها و هزینه‌ها", en: "Read invoice and expense summaries" },
  "seo:read": { fa: "خواندن وضعیت سئو و رتبهٔ سایت‌های شما", en: "Read SEO status and rankings of your sites" },
  "social:read": { fa: "خواندن گزارش شبکه‌های اجتماعی و کمپین‌های کامنت‌به‌دایرکت", en: "Read social and comment-to-DM campaign reports" },
  "student:read": { fa: "خواندن خلاصهٔ درس، امتحان و تکلیف‌های خودتان", en: "Read your own courses, exams and assignments summary" },
  "fitness:read": { fa: "خواندن خلاصهٔ تمرین‌های خودتان (بدون اندازه‌گیری بدنی یا یادداشت سلامت)", en: "Read your own training summary (no body measurements or health notes)" },
} as const;
export type ConnectScope = keyof typeof CONNECT_SCOPES;
export const ALL_SCOPES = Object.keys(CONNECT_SCOPES) as ConnectScope[];
export const DEFAULT_SCOPES: ConnectScope[] = ["account:read", "crm:read", "realestate:read", "accounting:read", "seo:read", "social:read", "student:read", "fitness:read"];

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_DAYS = 60;
export const CODE_SECONDS = 5 * 60;
export const PREVIEW_SECONDS = 15 * 60;

export function connectEnabled(): boolean {
  return process.env.CONNECT_ENABLED === "true";
}

/** Public origin of this deployment (no trailing slash). */
export function issuer(): string {
  return (process.env.CONNECT_ISSUER || publicAppUrl()).replace(/\/+$/, "");
}
export const MCP_PATH = "/api/connect/mcp";
export function resourceUrl(): string {
  return `${issuer()}${MCP_PATH}`;
}

const CHATGPT_REDIRECTS = [/^https:\/\/chatgpt\.com\/connector_platform_oauth_redirect$/, /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/];

/** Exact-match allowlist: ChatGPT callbacks plus any extra URIs the operator lists (staging / MCP Inspector). */
export function redirectAllowed(uri: string): boolean {
  if (typeof uri !== "string" || uri.length > 500) return false;
  if (CHATGPT_REDIRECTS.some((r) => r.test(uri))) return true;
  const extra = (process.env.CONNECT_EXTRA_REDIRECTS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return extra.includes(uri);
}

export function parseScopes(raw: string | null | undefined): ConnectScope[] | null {
  const parts = (raw || "").split(/\s+/).filter(Boolean);
  if (!parts.length) return [...DEFAULT_SCOPES];
  if (parts.some((p) => !(p in CONNECT_SCOPES))) return null;
  return [...new Set(parts)] as ConnectScope[];
}
