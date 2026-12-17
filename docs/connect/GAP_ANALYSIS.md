# Gap analysis (Phase 0)

| Capability | Evidence | State before | Change | Phase |
|---|---|---|---|---|
| Stack | Next.js 16 app router, Prisma 5 (SQLite prod, WAL), PM2, separate v2 UI app | exists | reuse | — |
| Session auth | `src/lib/auth/jwt.ts`, `middleware.ts` (cookie JWT + mobile bearer) | exists | Connect tokens excluded by `tokenKind` | 1 |
| OAuth AS / OIDC | none (only Google sign-in client) | missing | `src/lib/connect/oauth.ts` | 1 |
| Refresh rotation pattern | `MobileSession` hashed refresh + previous hash | exists | same pattern in `ConnectGrant` | 1 |
| Tenant scoping | `resolveCrmWorkspace`, `businessFilter`, agent filters | exists | reused in every tool | 1 |
| CRM leads/deals/tasks | `CrmContact`, `CrmDeal`, `CrmTask` | exists | read tools + task create | 1 |
| Properties | `Property` (`VoiceProperty`), catalog | exists | read tools | 1 |
| Content drafts | social/seo modules | exists | not exposed (phase 1 scope) | 2 |
| Credits ledger | `lib/utils/credits.ts` | exists | untouched; no metered tool | 2 |
| Media jobs | video-factory, voice-studio | exists | not exposed | 2 |
| Admin panel | v2 admin + `requireAdmin` | exists | `/admin/connect` | 1 |
| Feature flags | org flags, `/admin/modules` | exists | env flags for Connect | 1 |
| Rate limits | `src/proxy.ts`, `rateLimit` | exists | `/api/connect` rule + per-grant | 1 |
| Privacy/terms/contact | `/privacy`, `/terms`, `/contact` | exists | need Connect section (owner) | 8 |
| Staging | none dedicated | missing | owner action | 9 |
