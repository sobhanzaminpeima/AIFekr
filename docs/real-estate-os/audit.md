# AIFekr Real Estate OS — P0 repository audit

Date: 2026-12-02 · Base: `origin/main` (bcbe16db) · Spec: Real Estate OS Master Prompt v1.0

Scope of this audit: code and schema inventory only. No production customer data was read for development
(row counts were taken earlier as aggregate numbers only; no records exported). No deploys, sends or paid calls.

## 1. Stack (verified)
- Backend/main site: Next.js (App Router) + Prisma on SQLite (WAL) in production. Auth: JWT cookies (`src/lib/auth/jwt.ts`, `middleware.ts`).
- New design (v2 theme): separate Next app `AIFekr_UI`, served under `/_v2`, calls the main API.
- Billing: credit ledger (`src/lib/utils/credits.ts`, `teamCredits.ts`), Zarinpal / bank transfer / NOWPayments, `Package.entitlements`.
- Tenancy: `Organization`, `BusinessWorkspace`, `BusinessMember`, `OrganizationFeatureFlag`, `AuditLog`.
- Analytics: first-party `GrowthEvent` + GA4 outbox (`AnalyticsDelivery`, see `docs/analytics/audit.md`).
- Jobs: no durable queue service; long tasks run as DB-backed job rows + cron/pm2. (Risk for Drive sync and imports — see §4.)

## 2. Implementation matrix

Legend: **E** exists and usable · **X** extend · **N** new · **B** blocked by external dependency · **R** retire after migration

| Spec area | Status | Existing code / model | Gap | Tests today |
|---|---|---|---|---|
| Workspace / tenant | E/X | `Organization`, `BusinessWorkspace`, `BusinessMember` | No workspace *type* (agent/agency/developer); no explicit portal switcher | partial |
| Feature flags | E/X | `OrganizationFeatureFlag` | Need `realestate.*` flag keys + server-side guard helper | none for RE |
| RBAC | X | `BusinessMember.role`, admin roles | Catalog editor / developer-user / marketing roles missing | partial |
| Property listing (private) | E/X | `Property` (table `VoiceProperty`): listingType, BigInt price, currency, status, commission | Lifecycle vs availability not separated; no price/availability revisions | few |
| CRM contacts/deals/pipeline | E | `CrmContact`, `CrmDeal`, `CrmPipeline` (real-estate industry pipeline exists), `CrmTask` | Lead preferences (budget range, bedrooms, purpose) not structured; no consent records | some |
| Viewings / bookings / interests | E | `PropertyViewing`, `PropertyBooking`, `PropertyInterest` | Timezone/conflict checks to verify | few |
| Property import (CSV) | E/X | `api/crm/properties/import` + template | No preview/mapping/rollback batch, no lead XLSX import wizard | none |
| Listing copy / pricing advice | E | `api/crm/properties/[id]/listing-copy`, `pricing-advice` | Must show source facts + review | none |
| Public property page / lead form | E/X | `public/property/[id]`, `public/property-lead`, `LeadForm` | Allowlisted projection audit; consent fields (inquiry vs marketing) | none |
| Agent mini-site `/agent/{slug}` | N | — | Whole module | — |
| Developer catalog (Developer/Project/Unit) | N | — | Whole module | — |
| Google Drive sync | N + B | — | Needs Google OAuth app, verification, scopes | — |
| Smart Import (PDF/XLSX/images) | N | OCR used by student module (`api/student/ocr`) can be reused | Pipeline, evidence, review UI | — |
| Matching engine | N | — | lead↔property ranking with reasons | — |
| Unified inbox | X | Instagram DM webhook + comment rules (business-scoped) | Canonical message model across channels | some |
| WhatsApp Cloud API | B | — | Meta business verification, BSP, AI-use eligibility | — |
| Telegram bot | N | — | Bot token per tenant, linking codes | — |
| Instagram | E/X | Instagram connection + auto-DM | Webhook delivery currently failing (Meta app mode / subscription) — open | — |
| AI Sales Agent | E/X | `VoiceAgent` + voice-agent/properties | Modes off/draft/approval/auto, approval object, kill switch | few |
| Business Doctor | E/X | `business-doctor` page + API | Real-estate briefing from scoped data; nav in v2 theme to verify | none |
| Marketing Studio | X | image/video/voice/video-factory engines | Property-context workflow + stale-asset flag | — |
| Commission ledger | N | commission fields on `Property` only | Decimal ledger with states | — |
| Broker network (P4) | N | — | Later, opt-in | — |
| Owner portal | E | `o/[token]`, owner pages | Review token expiry/scope | none |
| Mobile API | E | `api/mobile/v1/properties` | Keep compatible | none |
| UI (classic) | E | `live-crm.tsx`, `live-crm-estate.tsx`, `live-crm-ops.tsx` (v2 theme) | Portal IA, Home dashboard, mobile bottom nav | none |
| Billing / credits | E | credit ledger, packages | Reservation/settle for long jobs; RE add-on entitlements | yes |

## 3. Findings to fix early
1. **Lifecycle vs availability** share one `status` column on `Property` → split before adding catalog sync (expand-only migration).
2. **Money as BigInt without currency minor-unit rules** → define decimal/minor convention before commission ledger.
3. **No consent model**: public lead form and imports cannot prove opt-in → required before any automated outbound.
4. **No durable queue**: Drive sync / Smart Import need a DB-backed job + outbox table with idempotency keys.
5. **Instagram webhooks not arriving** (pre-existing, open).
6. Production migrations must be applied via sqlite3 with busy timeout (Prisma migrate hits `database is locked`).

## 4. Baseline
Recorded 2026-12-02 on origin/main bcbe16db, before P0 code:
- `npx tsc --noEmit`: 1 pre-existing error (`src/lib/video-factory/uploadRouting.test.ts` imports `next/experimental/testing/server`).
- `npx vitest run`: 1835 passed, 1 failed, 102 skipped; failing pre-existing: `uploadRouting.test.ts` (same import), `video-factory/projects/[id]/media/route.test.ts` › "downloads the prompt list for bulk tools".
- `eslint`: cannot run in this worktree (`eslint-config-next/core-web-vitals` ESM resolve error) — pre-existing tooling issue.
- Migration `20261202100000_real_estate_os_p0` is expand-only (ADD COLUMN / CREATE TABLE, no DROP); `prisma migrate diff` after it shows zero drift; applied cleanly to a blank SQLite DB.
