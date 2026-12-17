# Decisions

1. **Adapter inside the existing Next.js backend** (`src/lib/connect`, `/api/connect/*`), not a new service.
   Reason: reuses Prisma, workspace resolution (`resolveCrmWorkspace`, `businessFilter`) and deploy. Status: done.
2. **Own minimal OAuth 2.1 AS** (DCR + PKCE S256 + rotating refresh, RFC 9207 `iss`, RFC 7009 revoke) instead of a
   third-party IdP. AIFekr has no OIDC provider today; the code is small and fully tested. Tokens: HS256 JWT,
   15 min, `aud` = MCP URL, `tokenKind=connect-access` so `verifyToken`/`requireAuth` never accept them as
   sessions (tested). Secret: `CONNECT_TOKEN_SECRET`, falls back to `JWT_SECRET`. Alternative (CIMD) deferred:
   `client_id_metadata_document_supported=false`. Risk: own AS must be maintained.
3. **Dependency-free MCP JSON-RPC handler** (initialize, ping, tools/list, tools/call; stateless, JSON responses)
   instead of `@modelcontextprotocol/sdk`. Reason: no new dependency in a production lockfile without a
   separate review; surface is 80 lines. Risk: protocol drift — if ChatGPT requires SSE or newer features,
   switch to the SDK (open item).
4. **Endpoint** `https://aifekr.com/api/connect/mcp`; metadata at `/.well-known/oauth-protected-resource[/api/connect/mcp]`
   and `/.well-known/oauth-authorization-server` (paths with a dot bypass the v2 UI proxy matcher, served by backend).
5. **Fail closed**: everything 404 unless `CONNECT_ENABLED=true`; per-tool kill switch `CONNECT_DISABLED_TOOLS`.
6. **Workspace binding**: the grant stores the business chosen at consent; if the user's active workspace
   differs at call time, tools return `tenant_forbidden` (no silent switch).
7. **Preview/confirm** for task creation: server-stored preview (15 min) bound to grant + user + payload hash,
   consumed atomically once; replays return the stored result (idempotent). The model cannot pass `confirmed`.
8. **PII minimization**: leads list has no phone/email; property tools never return the street address.
9. **Scopes v1**: account:read, crm:read, crm:tasks:write, realestate:read. Content/media scopes deferred.
10. **Rate limits**: proxy bucket `/api/connect` 1200/min/IP (ChatGPT shares egress IPs) + 60 calls/min/grant in MCP.
