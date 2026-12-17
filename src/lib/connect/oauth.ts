// AIFekr Connect OAuth 2.1 service: DCR clients, PKCE (S256) authorization codes, short-lived audience-bound
// access tokens, rotating refresh tokens with reuse detection, revocation. Secrets are stored only as SHA-256.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "@/lib/db/prisma";
import { ACCESS_TOKEN_SECONDS, CODE_SECONDS, REFRESH_TOKEN_DAYS, issuer, parseScopes, redirectAllowed, resourceUrl, type ConnectScope } from "./config";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const b64url = (buf: Buffer) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const secret = () => {
  const s = process.env.CONNECT_TOKEN_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error("CONNECT_TOKEN_SECRET or JWT_SECRET is required");
  return s;
};

export class OAuthError extends Error {
  constructor(public code: string, public description: string, public status = 400) { super(description); }
}

export async function registerClient(input: unknown) {
  const body = (input && typeof input === "object" ? input : {}) as { client_name?: unknown; redirect_uris?: unknown; token_endpoint_auth_method?: unknown; grant_types?: unknown };
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || uris.length > 5 || !uris.every(redirectAllowed)) throw new OAuthError("invalid_redirect_uri", "redirect_uris must be allowlisted callback URLs");
  if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== "none") throw new OAuthError("invalid_client_metadata", "only public clients (token_endpoint_auth_method=none) are supported");
  const name = typeof body.client_name === "string" ? body.client_name.slice(0, 80) : "MCP client";
  const c = await prisma.connectClient.create({ data: { clientName: name, redirectUris: JSON.stringify(uris) } });
  return { client_id: c.id, client_name: name, redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], client_id_issued_at: Math.floor(c.createdAt.getTime() / 1000) };
}

export interface AuthorizeRequest { clientId: string; clientName: string; redirectUri: string; scopes: ConnectScope[]; state: string; codeChallenge: string; resource: string }

/** Validates an authorization request. Errors before the redirect URI is trusted must NOT redirect. */
export async function validateAuthorize(q: URLSearchParams): Promise<AuthorizeRequest> {
  const clientId = q.get("client_id") || "";
  const client = clientId ? await prisma.connectClient.findUnique({ where: { id: clientId } }) : null;
  if (!client) throw new OAuthError("invalid_client", "Unknown client");
  const redirectUri = q.get("redirect_uri") || "";
  const registered: string[] = JSON.parse(client.redirectUris);
  if (!registered.includes(redirectUri) || !redirectAllowed(redirectUri)) throw new OAuthError("invalid_request", "redirect_uri is not registered");
  if (q.get("response_type") !== "code") throw new OAuthError("unsupported_response_type", "response_type must be code");
  const codeChallenge = q.get("code_challenge") || "";
  if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) throw new OAuthError("invalid_request", "PKCE S256 is required");
  const scopes = parseScopes(q.get("scope"));
  if (!scopes) throw new OAuthError("invalid_scope", "Unknown scope requested");
  const resource = q.get("resource") || resourceUrl();
  if (resource !== resourceUrl()) throw new OAuthError("invalid_target", "Unknown resource");
  const state = (q.get("state") || "").slice(0, 500);
  return { clientId, clientName: client.clientName, redirectUri, scopes, state, codeChallenge, resource };
}

export async function issueCode(req: AuthorizeRequest, userId: string, businessId: string | null): Promise<string> {
  const code = b64url(randomBytes(32));
  await prisma.connectAuthCode.create({ data: { codeHash: sha(code), clientId: req.clientId, userId, businessId, scopes: req.scopes.join(" "), redirectUri: req.redirectUri, codeChallenge: req.codeChallenge, resource: req.resource, expiresAt: new Date(Date.now() + CODE_SECONDS * 1000) } });
  return code;
}

export function redirectWith(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  u.searchParams.set("iss", issuer());
  return u.toString();
}

function signAccess(grant: { id: string; userId: string; businessId: string | null; scopes: string }) {
  return jwt.sign({ tokenKind: "connect-access", gid: grant.id, bid: grant.businessId, scope: grant.scopes }, secret(), { algorithm: "HS256", subject: grant.userId, issuer: issuer(), audience: resourceUrl(), expiresIn: ACCESS_TOKEN_SECONDS });
}
function tokenResponse(grant: { id: string; userId: string; businessId: string | null; scopes: string }, refresh: string) {
  return { access_token: signAccess(grant), token_type: "Bearer", expires_in: ACCESS_TOKEN_SECONDS, refresh_token: refresh, scope: grant.scopes };
}
const newRefresh = () => `cr_${b64url(randomBytes(32))}`;
const pkceOk = (verifier: string, challenge: string) => {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(b64url(createHash("sha256").update(verifier).digest())), b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
};

export async function exchangeToken(form: URLSearchParams) {
  const grantType = form.get("grant_type");
  if (grantType === "authorization_code") {
    const code = form.get("code") || "";
    const row = code ? await prisma.connectAuthCode.findUnique({ where: { codeHash: sha(code) } }) : null;
    if (!row || row.expiresAt <= new Date()) throw new OAuthError("invalid_grant", "Code is invalid or expired");
    if (row.clientId !== form.get("client_id") || row.redirectUri !== form.get("redirect_uri")) throw new OAuthError("invalid_grant", "Client or redirect mismatch");
    if (form.get("resource") && form.get("resource") !== row.resource) throw new OAuthError("invalid_target", "Resource mismatch");
    if (!pkceOk(form.get("code_verifier") || "", row.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE verification failed");
    // Single use: only the request that flips usedAt from null wins.
    const used = await prisma.connectAuthCode.updateMany({ where: { codeHash: row.codeHash, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new OAuthError("invalid_grant", "Code already used");
    const refresh = newRefresh();
    const grant = await prisma.connectGrant.create({ data: { clientId: row.clientId, userId: row.userId, businessId: row.businessId, scopes: row.scopes, refreshTokenHash: sha(refresh) } });
    return tokenResponse(grant, refresh);
  }
  if (grantType === "refresh_token") {
    const token = form.get("refresh_token") || "";
    const h = sha(token);
    const grant = await prisma.connectGrant.findUnique({ where: { refreshTokenHash: h } });
    if (!grant) {
      // Reuse of a rotated-out token: someone else holds this chain, so revoke it.
      const reused = await prisma.connectGrant.findFirst({ where: { previousRefreshTokenHash: h, revokedAt: null } });
      if (reused) await prisma.connectGrant.update({ where: { id: reused.id }, data: { revokedAt: new Date() } });
      throw new OAuthError("invalid_grant", "Refresh token is invalid");
    }
    if (grant.revokedAt || grant.clientId !== form.get("client_id") || grant.lastUsedAt.getTime() + REFRESH_TOKEN_DAYS * 86400000 < Date.now()) throw new OAuthError("invalid_grant", "Grant is no longer active");
    const user = await prisma.user.findUnique({ where: { id: grant.userId }, select: { isBlocked: true } });
    if (!user || user.isBlocked) throw new OAuthError("invalid_grant", "Account is not active");
    const refresh = newRefresh();
    const rotated = await prisma.connectGrant.updateMany({ where: { id: grant.id, refreshTokenHash: h, revokedAt: null }, data: { refreshTokenHash: sha(refresh), previousRefreshTokenHash: h, lastUsedAt: new Date() } });
    if (rotated.count !== 1) throw new OAuthError("invalid_grant", "Refresh token is invalid");
    return tokenResponse(grant, refresh);
  }
  throw new OAuthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported");
}

export interface ConnectIdentity { userId: string; grantId: string; businessId: string | null; scopes: ConnectScope[] }

/** Verifies signature, issuer, audience, expiry and that the grant is still active (revocation is immediate). */
export async function verifyAccessToken(token: string): Promise<ConnectIdentity | null> {
  let p: jwt.JwtPayload;
  try {
    const v = jwt.verify(token, secret(), { algorithms: ["HS256"], issuer: issuer(), audience: resourceUrl() });
    if (typeof v === "string") return null;
    p = v;
  } catch { return null; }
  if (p.tokenKind !== "connect-access" || typeof p.sub !== "string" || typeof p.gid !== "string" || typeof p.scope !== "string") return null;
  const grant = await prisma.connectGrant.findFirst({ where: { id: p.gid, userId: p.sub, revokedAt: null }, select: { id: true, businessId: true, scopes: true } });
  if (!grant) return null;
  const user = await prisma.user.findUnique({ where: { id: p.sub }, select: { isBlocked: true } });
  if (!user || user.isBlocked) return null;
  return { userId: p.sub, grantId: grant.id, businessId: grant.businessId, scopes: grant.scopes.split(" ") as ConnectScope[] };
}

export async function revokeByToken(token: string): Promise<void> {
  const h = sha(token);
  await prisma.connectGrant.updateMany({ where: { OR: [{ refreshTokenHash: h }, { previousRefreshTokenHash: h }], revokedAt: null }, data: { revokedAt: new Date() } });
  try {
    const v = jwt.verify(token, secret(), { algorithms: ["HS256"], issuer: issuer(), audience: resourceUrl() });
    if (typeof v !== "string" && v.tokenKind === "connect-access" && typeof v.gid === "string") await prisma.connectGrant.updateMany({ where: { id: v.gid, revokedAt: null }, data: { revokedAt: new Date() } });
  } catch { /* not an access token */ }
}
