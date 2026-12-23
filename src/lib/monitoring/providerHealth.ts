import { prisma } from "@/lib/db/prisma";
import { logError } from "@/lib/logging/errorLog";
import { notify } from "@/lib/notifications/create";
import { sendEmail } from "@/lib/email/resend";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

/**
 * What the last real calls to each outside provider told us. Kept in
 * SiteSetting (`providerHealth:<id>`), so no table is needed. Admins read the
 * exact reason; customers never see it.
 */
export type ProviderHealth = {
  id: string;
  name: string;
  /** Failures in a row since the last success. */
  failures: number;
  /** Safe code, e.g. ELEVENLABS_QUOTA_EXCEEDED or HTTP_401. */
  code: string | null;
  httpStatus: number | null;
  /** The provider's own words, shortened and with key-like strings removed. Admin only. */
  detail: string | null;
  lastFailureAt: string | null;
  lastSuccessAt: string | null;
  alertedAt: string | null;
  /** An admin fixed something: let the next request through before the pause ends. */
  retryNow?: boolean;
  /** The service was reopened by our own free check, not by an admin (see `reopenAfterProbe`). */
  probed?: boolean;
  /** A real request failed right after such a check: the free check cannot see this problem, so only the timed retry or an admin reopens. */
  probeFailed?: boolean;
};
export type ProviderFailure = { code: string; httpStatus?: number | null; detail?: string | null };

export const ALERT_AFTER = 3;
/** While down, one attempt is let through after this long, so the service comes back by itself. */
export const RETRY_AFTER_MS = 15 * 60_000;
/** A missing permission is fixed in the provider's own panel, where we cannot see it: try again sooner. A refused attempt is refunded. */
export const PERMISSION_RETRY_MS = 3 * 60_000;
const PROBE_AFTER_MS = 2 * 60_000;
/** Problems of the account (key, permission, payment, quota) that a person fixes elsewhere. */
const ACCOUNT = /(API_KEY|PERMISSION|AUTHORIZATION|UNUSUAL_ACTIVITY|PAYMENT|SUBSCRIPTION|QUOTA|HTTP_401|HTTP_403)/;
const REALERT_AFTER_MS = 24 * 60 * 60_000;
const PREFIX = "providerHealth:";
/** These do not fix themselves, so one is enough to stop taking orders. */
const DEFINITIVE = /(INVALID_API_KEY|MISSING_PERMISSIONS|NEEDS_AUTHORIZATION|UNUSUAL_ACTIVITY|PAYMENT|INVALID_SUBSCRIPTION|HTTP_401|HTTP_403)$/;

export function redact(text: string | null | undefined): string | null {
  if (!text) return null;
  return text.replace(/\b(sk|xi|key|pk|r8)[-_][A-Za-z0-9_-]{6,}/gi, "[key]").replace(/[A-Za-z0-9_-]{28,}/g, "[key]").replace(/\s+/g, " ").trim().slice(0, 300) || null;
}

/** HTTP status named in a provider error's message, if any ("… HTTP 401", "error 429", "IMAGE_PROVIDER_HTTP_500"). */
export function statusOf(error: unknown): number | null {
  const e = error as { httpStatus?: unknown; status?: unknown; message?: unknown } | null;
  if (typeof e?.httpStatus === "number") return e.httpStatus;
  const hit = /(?:HTTP[\s_:]*|error\s+|status\s+)([45]\d\d)\b/i.exec(String(e?.message ?? error ?? ""));
  if (hit) return Number(hit[1]);
  return typeof e?.status === "number" ? e.status : null;
}
/** False when the request itself was refused (bad text, unknown voice): that says nothing about the provider. */
export function isProviderFault(status: number | null): boolean {
  return status === null || ![400, 404, 409, 413, 422].includes(status);
}

function parse(id: string, value: string | undefined | null): ProviderHealth | null {
  if (!value) return null;
  try { return { ...(JSON.parse(value) as ProviderHealth), id }; } catch { return null; }
}
export async function providerHealth(id: string): Promise<ProviderHealth | null> {
  const row = await prisma.siteSetting.findUnique({ where: { key: PREFIX + id } });
  return parse(id, row?.value);
}
export async function allProviderHealth(): Promise<ProviderHealth[]> {
  const rows = await prisma.siteSetting.findMany({ where: { key: { startsWith: PREFIX } } });
  return rows.flatMap((r) => parse(r.key.slice(PREFIX.length), r.value) ?? []);
}
export function isFailing(h: ProviderHealth | null): boolean {
  return !!h && h.failures > 0 && (h.failures >= ALERT_AFTER || DEFINITIVE.test(h.code ?? ""));
}
/** Should new paid requests be refused right now? */
export function isPaused(h: ProviderHealth | null, now = Date.now()): boolean {
  if (!h || !isFailing(h) || h.retryNow || !h.lastFailureAt) return false;
  return now - Date.parse(h.lastFailureAt) < (/MISSING_PERMISSIONS$/.test(h.code ?? "") ? PERMISSION_RETRY_MS : RETRY_AFTER_MS);
}
/** Is it worth asking the provider, with free read-only calls, whether the account problem is fixed? */
export function shouldProbe(h: ProviderHealth | null, now = Date.now()): h is ProviderHealth {
  return !!h && isPaused(h, now) && !h.probeFailed && ACCOUNT.test(h.code ?? "") && !/text_to_speech/i.test(h.detail ?? "") && now - Date.parse(h.lastFailureAt!) >= PROBE_AFTER_MS;
}
export const providerPaused = async (id: string) => isPaused(await providerHealth(id).catch(() => null));

/** Ids known to be healthy, so a working provider costs no database write per request. */
const healthyUntil = new Map<string, number>();

export async function recordProviderFailure(id: string, name: string, failure: ProviderFailure): Promise<void> {
  healthyUntil.delete(id);
  try {
    const key = PREFIX + id, now = new Date();
    const { health, alert } = await prisma.$transaction(async (tx) => {
      const old = parse(id, (await tx.siteSetting.findUnique({ where: { key } }))?.value);
      const health: ProviderHealth = {
        id, name, failures: (old?.failures ?? 0) + 1, code: failure.code, httpStatus: failure.httpStatus ?? null, detail: redact(failure.detail),
        lastFailureAt: now.toISOString(), lastSuccessAt: old?.lastSuccessAt ?? null, alertedAt: old?.alertedAt ?? null,
        ...(old?.probeFailed || (old?.retryNow && old.probed) ? { probeFailed: true } : {}),
      };
      const alert = health.failures >= ALERT_AFTER && (!health.alertedAt || now.getTime() - Date.parse(health.alertedAt) > REALERT_AFTER_MS);
      if (alert) health.alertedAt = now.toISOString();
      const value = JSON.stringify(health);
      await tx.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
      return { health, alert };
    });
    await logError({ source: `provider:${id}`, error: `${name}: ${health.code}${health.detail ? ` (${health.detail})` : ""}` });
    if (alert) await alertAdmins(health);
  } catch (e) {
    console.error("provider_health_record_failed", id, e instanceof Error ? e.message : e);
  }
}

export async function recordProviderSuccess(id: string, name: string): Promise<void> {
  if ((healthyUntil.get(id) ?? 0) > Date.now()) return;
  try {
    const value = JSON.stringify({ id, name, failures: 0, code: null, httpStatus: null, detail: null, lastFailureAt: null, lastSuccessAt: new Date().toISOString(), alertedAt: null } satisfies ProviderHealth);
    await prisma.siteSetting.upsert({ where: { key: PREFIX + id }, create: { key: PREFIX + id, value }, update: { value } });
    healthyUntil.set(id, Date.now() + 60_000);
  } catch (e) {
    console.error("provider_health_record_failed", id, e instanceof Error ? e.message : e);
  }
}

/** After an admin changed the key or tested the connection: try real requests again, keeping the last reason until one works. */
export async function allowProviderRetry(id: string): Promise<void> {
  const old = await providerHealth(id);
  if (!old || !old.failures) return;
  await prisma.siteSetting.update({ where: { key: PREFIX + id }, data: { value: JSON.stringify({ ...old, retryNow: true, probed: undefined, probeFailed: undefined }) } });
}

/** Our free check passed: open again without waiting for an admin. */
export async function reopenAfterProbe(id: string): Promise<void> {
  const old = await providerHealth(id);
  if (!old || !shouldProbe(old)) return;
  await prisma.siteSetting.update({ where: { key: PREFIX + id }, data: { value: JSON.stringify({ ...old, retryNow: true, probed: true }) } });
}

/** Runs one provider call and records how it went. A null result means "not configured" and records nothing. */
export async function trackProvider<T>(id: string, name: string, call: () => Promise<T>, ignore: (e: unknown) => boolean = () => false): Promise<T> {
  try {
    const result = await call();
    if (result != null) await recordProviderSuccess(id, name);
    return result;
  } catch (e) {
    const status = statusOf(e);
    if (!ignore(e) && isProviderFault(status)) await recordProviderFailure(id, name, { code: status ? `HTTP_${status}` : "UNREACHABLE", httpStatus: status, detail: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

async function alertAdmins(h: ProviderHealth): Promise<void> {
  const admins = await prisma.user.findMany({ where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, isBlocked: false }, select: { id: true, email: true } });
  const title = `سرویس ${h.name} از کار افتاده است`;
  const body = `${h.failures} درخواست پشت سر هم ناموفق بود. علت: ${h.code}${h.detail ? ` - ${h.detail}` : ""}`;
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  for (const a of admins) {
    await notify(a.id, { type: "provider_outage", title, body, link: "/admin/system" });
    if (a.email) await sendEmail(a.email, title, `<div dir="rtl" style="font-family:Tahoma;padding:24px"><h2>${esc(title)}</h2><p>${esc(body)}</p><a href="${publicAppUrl()}/admin/system">وضعیت سیستم</a></div>`).catch(() => false);
  }
}
