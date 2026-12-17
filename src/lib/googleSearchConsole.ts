// Thin wrapper around Google's OAuth2 + Search Console API (webmasters/v3).
// Requires GOOGLE_SEARCH_CONSOLE_CLIENT_ID / GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET,
// a Google Cloud OAuth client (Web application) with the Search Console API enabled.

const OAUTH_BASE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
/**
 * Google rejects www.googleapis.com from the production server's IP with an HTML 403
 * (even unauthenticated requests), so production routes Search Console through the
 * relay: GSC_API_BASE_URL = <relay>/googleapis/webmasters/v3 (the relay maps
 * /googleapis/ to https://www.googleapis.com/). Unset = direct.
 */
const SC_BASE = (process.env.GSC_API_BASE_URL || "https://www.googleapis.com/webmasters/v3").replace(/\/+$/, "");
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

function getClientId(): string {
  return process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID || "";
}
function getClientSecret(): string {
  return process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET || "";
}

export function getGscOAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: getClientId(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    access_type: "offline",
    // select_account: always show Google's account chooser, so the owner can switch accounts.
    prompt: "consent select_account",
    state,
  });
  return `${OAUTH_BASE}?${params}`;
}

/** Best effort: tell Google to drop the grant. Never throws; disconnecting locally does not depend on it. */
export async function revokeGscToken(refreshToken: string): Promise<boolean> {
  try {
    const res = await fetch(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(8000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function exchangeGscCode(code: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string | null }> {
  const form = new URLSearchParams({
    code,
    client_id: getClientId(),
    client_secret: getClientSecret(),
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.error || "Could not exchange the Google authorization code");
  return { accessToken: data.access_token, refreshToken: data.refresh_token || null };
}

/**
 * Thrown whenever the connected Google account needs to go through OAuth
 * consent again — invalid/revoked refresh token, or Google's edge rejecting
 * the request before it reaches the API (API not enabled for the OAuth
 * client's project, or the app is in Testing mode and this account isn't a
 * test user). The caller should surface a "reconnect" CTA, not a raw error.
 */
/**
 * Google's edge rejected the request before it reached the API. This is a
 * server-side setup problem (Search Console API not enabled on the Google
 * Cloud project behind our OAuth client, or the OAuth app is still in Testing
 * mode and this user is not a listed tester). Reconnecting cannot fix it.
 */
export class GscApiUnavailableError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "GscApiUnavailableError";
  }
}

export class GscReconnectRequiredError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "GscReconnectRequiredError";
  }
}

/** The subset of Google OAuth / Search Console response fields this module reads. */
interface GoogleJson {
  /** A string code from the OAuth token endpoint, an object from the Search Console API. */
  error?: string | { message?: string };
  error_description?: string;
  access_token?: string;
  siteEntry?: { siteUrl: string; permissionLevel: string }[];
  rows?: GscQueryRow[];
}

async function parseJsonOrThrow(res: Response, label: string): Promise<GoogleJson> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // Full body only goes to the server log — truncating it in the thrown
    // message (as before) meant the actual "Error 403 (Forbidden)" HTML page
    // Google returns from its edge (API not enabled / OAuth app in Testing
    // mode with this account not added as a tester) was shown raw to users.
    console.error(`GSC ${label} — non-JSON ${res.status} response:`, text.slice(0, 2000));
    if (res.status === 401 || res.status === 403) {
      throw new GscApiUnavailableError(`${label} ${res.status}: Google rejected the request before reaching the API — either Google blocks this server's IP (an unauthenticated request also gets this HTML 403; route through the relay with GSC_API_BASE_URL), the Search Console API isn't enabled for this project, or the OAuth app is in Testing mode without this account as a tester.`);
    }
    throw new Error(`${label} ${res.status}: unexpected non-JSON response from Google`);
  }
}

export async function getGscAccessToken(refreshToken: string): Promise<string> {
  const form = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: getClientId(),
    client_secret: getClientSecret(),
    grant_type: "refresh_token",
  });
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  const data = await parseJsonOrThrow(res, "token refresh");
  if (!res.ok) {
    // invalid_grant = refresh token was revoked/expired (user revoked app
    // access, or password change invalidated it) — only real fix is reconnecting.
    if (data.error === "invalid_grant") {
      throw new GscReconnectRequiredError(data.error_description || "Refresh token no longer valid");
    }
    throw new Error(data.error_description || (typeof data.error === "string" ? data.error : undefined) || "Could not refresh the Google token");
  }
  if (!data.access_token) throw new Error("Google token refresh returned no access token");
  return data.access_token;
}

export interface GscSite {
  siteUrl: string;
  permissionLevel: string;
}

export async function listGscSites(accessToken: string): Promise<GscSite[]> {
  const res = await fetch(`${SC_BASE}/sites`, { headers: { Authorization: `Bearer ${accessToken}` } });
  const data = await parseJsonOrThrow(res, "list sites");
  if (!res.ok) {
    if (res.status === 401) throw new GscReconnectRequiredError((typeof data.error === "object" ? data.error.message : undefined) || "Access token rejected");
    throw new Error((typeof data.error === "object" ? data.error.message : undefined) || "Could not list Search Console sites");
  }
  return (data.siteEntry || []).map((s) => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel }));
}

export interface GscQueryRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscSearchAnalytics {
  rows: GscQueryRow[];
}

export async function querySearchAnalytics(
  accessToken: string,
  siteUrl: string,
  startDate: string,
  endDate: string,
  dimensions: string[],
  rowLimit = 25
): Promise<GscSearchAnalytics> {
  const res = await fetch(`${SC_BASE}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ startDate, endDate, dimensions, rowLimit }),
  });
  const data = await parseJsonOrThrow(res, "search analytics query");
  if (!res.ok) {
    if (res.status === 401) throw new GscReconnectRequiredError((typeof data.error === "object" ? data.error.message : undefined) || "Access token rejected");
    throw new Error((typeof data.error === "object" ? data.error.message : undefined) || "Could not fetch Search Console data");
  }
  return { rows: data.rows || [] };
}
