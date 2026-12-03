# Deployment
1. Additive migration `20261203150000_aifekr_connect` (CREATE TABLE/INDEX only) — fits the existing expand-only deploy script.
2. Env (server `.env`, never in the repo): `CONNECT_ENABLED=true` (off by default), optional `CONNECT_TOKEN_SECRET`
   (random ≥32 bytes; else JWT_SECRET is used), `CONNECT_ISSUER=https://aifekr.com`, optional `CONNECT_DISABLED_TOOLS`,
   `CONNECT_EXTRA_REDIRECTS` only on staging (e.g. MCP Inspector callback).
3. Check reverse proxy passes `/.well-known/oauth-*` and `/api/connect/*` to the backend, no buffering issues for POST.
4. Smoke: `curl https://aifekr.com/.well-known/oauth-authorization-server`; `curl -X POST .../api/connect/mcp` → 401 with WWW-Authenticate.
5. Rollback: set `CONNECT_ENABLED=false` (instant) or switch back to the previous release; tables can stay.
