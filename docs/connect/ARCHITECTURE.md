# Architecture and threat model

ChatGPT → `POST /api/connect/mcp` (Bearer) → `verifyAccessToken` (sig, iss, aud, exp, grant active, user not
blocked) → `handleRpc` → `callTool` (scope check, zod input, current workspace == grant workspace) → existing
Prisma models with existing tenant filters → redacted `ConnectAudit` row.

OAuth: `register` (DCR, allowlisted ChatGPT callbacks) → `authorize` GET (login redirect if needed, consent HTML,
CSRF cookie) → POST allow/deny (Origin + double-submit check) → redirect with `code`, `state`, `iss` →
`token` (PKCE S256, single-use code, redirect/client binding) → access 15 min + refresh (rotating, reuse revokes).

## Threats and controls
| Threat | Control | Test |
|---|---|---|
| Cross-tenant read by guessed ID | every query includes workspace user + business + agent filter | property/contact cross-tenant tests |
| Token reuse as web session | `tokenKind` rejected by `verifyToken`/`requireAuth` | yes |
| Stolen refresh token | rotation + reuse detection revokes grant | yes |
| Code interception | PKCE S256, single use, 5 min, redirect binding | yes |
| Open redirect | exact allowlist at registration and authorize | yes |
| CSRF on consent | SameSite cookie + double-submit + Origin check; CSP `frame-ancestors 'none'` | yes |
| Prompt injection asking to message clients | no send/publish tools exist; writes need server preview | by construction |
| Model-forged confirmation | preview id bound to grant/user/hash; no `confirmed` flag | yes |
| Model passing tenant/user ids | zod `.strict()` rejects unknown fields | yes |
| Revocation lag | grant checked on every call | yes |
| Abuse / DoS | proxy limit + per-grant 60/min + 256 KB body + 20 batch max | partial (not load-tested) |
| PII leakage | no phone/email/address in outputs; audit stores no arguments | yes (phone/address asserts) |
