# Real Estate OS — roadmap and status

Status values: implemented+tested / implemented-not-verified / externally blocked / deferred / not implemented.

## P0 — foundations (this branch)
| Item | Status |
|---|---|
| Repository audit + matrix (`audit.md`) | implemented |
| Architecture, acceptance, operations docs | implemented (draft) |
| Baseline build/lint/test record | implemented — see audit.md §4 |
| Feature flags `realestate.*` (default off, kill switch `REAL_ESTATE_KILL_SWITCH`) + server guard `src/lib/realEstate/flags.ts` | implemented + tested (6 unit tests) |
| Workspace type `BusinessWorkspace.realEstateType` | implemented (migration 20261202100000) |
| `OutboxEvent`, `ImportBatch`, `ImportBatchRow` with idempotency keys | schema implemented; worker not yet |
| `ConsentRecord` table | schema implemented; not yet written by forms |
| `VoiceProperty.lifecycle` + `PropertyPriceRevision` | schema implemented; not yet written by APIs |
| Migration applied to production | not done (needs owner approval) |

## P1 — workspace, CRM import, catalog, matching
| Item | Status |
|---|---|
| Tenant context guard `src/lib/realEstate/context.ts` (server-derived business, flag, permission, CRM/business mismatch → 409) | implemented + tested |
| Lead CSV import: header aliases (fa/en/tr), Persian digits, phone normalization with country, preview, skip/update duplicates, idempotent commit, no consent created — `POST /api/real-estate/leads/import` | implemented + tested (unit + integration) |
| Safe rollback — `POST /api/real-estate/imports/{id}/rollback` (keeps contacts with later activity/edits) | implemented + tested |
| Matching with reasons/mismatches/uncertainty, excludes sold/draft — `GET /api/real-estate/match?contactId=` / `?propertyId=` | implemented + tested |
| Portal status endpoint `GET /api/real-estate/status` (flags, workspace type, Today counts scoped to caller's business; null = not computable) | implemented + tested — integration test: 404 when portal flag off, counts scoped per tenant, fresh tenant sees zeros (`RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate` → 30/30 passed, 2026-12-02) |
| XLSX import | not implemented (no spreadsheet parser dependency yet; needs approval to add one) |
| Portal Home + nav (AIFekr_UI) | implemented + tested — UI 44e6d5e + 86dd648, backend 3eb5f379; verified in local browser by the student-audit session (Home KPIs, CSV preview/commit, Persian headers+digits, undo, lead→property matching with sold excluded, 375px no overflow) |
| Match reasons/mismatches as structured codes `{code, values}` (matching.ts) + localized in `components/live-real-estate.tsx` | implemented + tested — 13 codes (price_within_budget/above_budget/below_range, city/type/bedrooms match+mismatch, currency_mismatch, price/city/bedrooms_unknown); unit tests assert exact codes+values (`npx vitest run src/lib/realEstate` → 27 passed, 4 integration skipped, 2026-12-02); UI `matchText()` fa/en localizer, UI tsc exit 0; not yet browser-verified |
| Developer catalog — domain rules `src/lib/realEstate/catalog.ts` (unit normalization fa/en/tr, unknown≠0, no invented keys/currency; review state machine with reason + four-eyes; diff + missing-row≠sold; allowlisted tenant projection with freshness, stale→unknown) | implemented + tested — 13 unit tests (`npx vitest run src/lib/realEstate` → 40 passed, 4 integration skipped, 2026-12-02); backend tsc only known uploadRouting.test.ts error |
| Developer catalog — schema (CatalogDeveloper, CatalogProject, CatalogUnit, CatalogUnitRevision, TenantCatalogGrant) + local migration `20261202150000_real_estate_catalog` | implemented + tested — additive only (5 CREATE TABLE + indexes, no ALTER/DROP); fresh SQLite `prisma migrate deploy` OK, `prisma migrate diff` DB→schema: no difference; 5 integration tests (defaults draft/unknown, NULL price≠0, unique (project,unitKey), Restrict developer delete, revision cascade, grant unique + revoked grant hides units, stale→unknown projection) — `RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate` → 49/49 passed, 2026-12-02; backend tsc only known uploadRouting.test.ts error. Production migration: not applied (needs owner approval) |
| Developer catalog — admin API (`GET/POST /api/admin/real-estate/catalog`: create draft developer/project, submit unit rows as pending revisions, duplicates refused, missing rows→missingSince), review API (`POST .../catalog/review`, four-eyes, reject needs reason, atomic conflict check, approval applies snapshot), grants (`POST .../catalog/grants`), tenant read `GET /api/real-estate/catalog` (flag realestate.catalog; approved+granted only; allowlisted fields; stale/missing→unknown) — `src/lib/realEstate/catalogService.ts` | implemented + tested — integration `catalogApi.integration.test.ts` (non-admin 403, full flow, self-approval 403, double-approve 409, revoke hides, other tenant empty, flag off 404) → `RUN_BANK_INTEGRATION=1 ... vitest run src/lib/realEstate` 51/51 passed 2026-12-02; tsc only known error |
| Developer catalog — tenant UI (CRM tab `catalog`, UI 11f97ff) | implemented + tested — UI tsc exit 0; browser-verified locally with synthetic data: granted project listed, stale 'available' shown as unknown, sold/reserved labelled, missing price → 'on request', Persian dates/digits |
| Developer catalog — admin UI `/admin/real-estate-catalog` (review queue with diffs/warnings, developers/projects with state actions, reject needs reason, unit CSV upload → pending revisions, grant/revoke) — UI 70be20a, backend route 8eef2d85 | implemented + tested — UI tsc 0; browser-verified locally: create developer, submit for review, self-approval blocked with message. Not linked from the admin sidebar yet (reachable by URL) |
| Smart Import — deterministic first stage `src/lib/realEstate/smartImport.ts` (parser `text-v1`): `sniffUpload` magic-byte check vs declared MIME (pdf/png/jpeg/webp/xlsx/docx/csv/text; spoofed/EXE/unsupported/empty/>20MB rejected), `sourceHash` SHA-256, `extractFromText` paste/chat-export → blocks (unit / price_list / unrelated) and candidate units with per-field evidence (line+offsets+snippet) and confidence; fa/en/tr, Persian digits, 2+1, k/m multipliers; price without currency, multi-currency and conflicting status stay unknown; status only from explicit markers; instruction-like lines excluded from extraction + flagged, URLs never fetched; `candidateToRawRow` → catalog `normalizeUnit` | implemented + tested — 11 unit tests (`npx vitest run src/lib/realEstate` → 65 passed, 19 integration skipped, 2026-12-02); backend tsc only known uploadRouting.test.ts error. Not yet wired: upload/paste API, persistence (ImportBatch), review UI |
| Smart Import — paste API + ImportBatch persistence `src/lib/realEstate/smartImportService.ts`: `POST /api/real-estate/imports/smart` JSON {text, fileName?} (flag realestate.import, crm.edit, restricted agents 403, empty 400, >50k chars 413) → private batch kind `smart_text`, status `review`, one ImportBatchRow per candidate (action `pending`, raw = candidate + evidence), summary = parser version + warnings + blocks; idempotent per business (key = parser version + SHA-256 of the text, P2002 race → replay); `GET .../imports/smart` list, `GET .../imports/smart/{id}` detail (other business → 404). Creates nothing in catalog/CRM. Status card `lastImport` now limited to kind `leads` so lead undo never targets a smart batch | implemented + tested — `smartImport.integration.test.ts` (3 tests: flag off 404, empty/oversized, persisted evidence incl. sold only from its own marker with the injected line ignored, catalog untouched, replay, cross-tenant 404, list scoped) — fresh vitest.db `RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate --no-file-parallelism` → 87/87 passed twice, 2026-12-02; unit-only run 65 passed/22 skipped; backend tsc only known uploadRouting.test.ts error. Note: `inbox.integration.test.ts` is intermittent (timeout under parallel files; 'unknown topics … dead' failed once sequentially, passed on rerun; also fails with the new file removed) — pre-existing, not changed |
| Smart Import — row decisions: `PATCH /api/real-estate/imports/smart/{id}` JSON {rowId, decision approve|reject, reason?} (flag realestate.import, crm.edit, restricted agents 403); reject needs a reason (≤500 chars); batch must be smart_text in status `review` (else 409); compare-and-set `pending` → `approved`/`rejected` (concurrent/repeat → 409); other business / unknown row → 404; unreadable candidate cannot be approved (422); decision note {decidedBy, decidedAt, reason} kept in `ImportBatchRow.error` (no schema change) and returned as `decisionNote` in the detail GET; writes nothing to catalog/properties — `decideTextImportRow`, `validateRowDecision` in smartImportService.ts | implemented + tested — unit `smartImportDecision.test.ts` (3) + 2 integration tests (cross-tenant 404, validation, concurrent approve/reject → exactly one 200 + one 409, Persian reason trimmed, catalog/revisions/properties counts unchanged, closed batch 409) — fresh vitest.db `RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/realEstate --no-file-parallelism` → 93/93 passed (first run: only the known-flaky inbox dead-letter test failed), unit-only 68 passed/25 skipped; backend tsc only known uploadRouting.test.ts error, 2026-12-02 |
| Smart Import — apply approved rows → catalog pending revision (platform) / tenant property, idempotent per row (targetType/targetId) | not implemented |
| Smart Import — review UI (paste box, candidates with highlighted evidence, warnings, approve/reject) | not implemented |
| Smart Import — PDF/DOCX/XLSX text extraction, OCR/vision | not implemented (needs parser dependency or paid OCR → owner approval) |
| Drive sync | not implemented (Drive live: externally blocked) |
| Legacy properties/contacts with null `businessId` are not visible to the new routes (fail-closed) | known limitation — needs backfill before enabling flag |

Portal Home + nav in v2 theme; lead XLSX/CSV import wizard (preview → commit → rollback batch); Developer/Project/Unit
catalog with admin review; Smart Import (deterministic parsers first); matching with reasons.
Drive sync: adapter + fixtures only until a Google OAuth app is approved (**externally blocked** for live).

## P2 — public site, sharing, inbox, Sales Agent
`/agent/{slug}` site with allowlisted projection; share links with opaque tokens; consent-aware lead form;
canonical message model; Sales Agent draft/approval modes. WhatsApp **externally blocked** (Meta verification/BSP).

| Item | Status |
|---|---|
| Agent site `/agent/{slug}` (AgentSite, flag realestate.site, publish toggle, allowlisted listing projection without street address, reserved slugs) | implemented + tested — integration + browser-verified locally (UI 3bf6790, backend cfe7e3d2) |
| Opaque share links `/s/{token}` (PropertyShareLink stores SHA-256 only, expiry, revoke, view count, only published+available) | implemented + tested — integration (raw token never stored, other tenant 404, revoke → 404) + browser-verified |
| Consent-aware public lead form (explicit inquiry consent, separate marketing, policy version, honeypot, rate limit, hashed-IP evidence, ConsentRecord, OutboxEvent `realestate.lead.public`, contact dedupe per business) | implemented + tested — `site.integration.test.ts`; 61/61 real-estate tests 2026-12-02; browser-verified submit |
| Outbox worker `src/lib/realEstate/outbox.ts` + `GET /api/cron/realestate-outbox` (atomic claim, backoff 1m×5^n, dead after 5, stuck-processing recovery, kill switch; handler `realestate.lead.public` → one idempotent in-app notification) | implemented + tested — `inbox.integration.test.ts`. Needs a crontab entry on the server (operator step) |
| Canonical inbox (InboxConversation/InboxMessage, flag realestate.inbox, web_form channel from public leads, unread, close/reopen, restricted agents see only assigned contacts) + CRM tab `inbox` (UI 24b08d0) | implemented + tested — integration (tenant isolation, flag off 404, mark read) + browser-verified locally |
| Draft-and-approve replies (draft → approved with approver; nothing sent, `channel_unavailable`) | implemented + tested — browser-verified. AI-drafted replies (Sales Agent) not implemented (needs credit pricing decision) |
| WhatsApp channel | externally blocked (Meta verification) |
| Google Drive sync | OAuth client created by owner 2026-12-02 (stored as GOOGLE_DRIVE_CLIENT_ID/SECRET in local .env.local only); connector not implemented |
| Known: legacy `/p/{id}` page exposes street address, accepts guessable ids, has no consent | pre-existing; not changed — recommend retiring once share links are live |

## P3 — marketing, Business Doctor, automation, team, commission
| Item | Status |
|---|---|
| Business Doctor daily briefing `GET /api/real-estate/briefing` + portal home panel (unanswered conversations, overdue follow-ups, new public leads 7d, unassigned leads, strong matches ≥80%, visits next 48h, stale listings 30d; each with count, range, source, link; uncomputable → omitted; empty business → setup actions; restricted agents don't see team-wide counts) | implemented + tested — `briefing.integration.test.ts` + unit; browser-verified locally (UI 4f9b6f5) |
| Briefing dismiss/snooze, weekly report, AI Sales Coach | not implemented |
| Commission ledger: `DealCommissionMilestone` (expected → invoiced → received / cancelled, compare-and-set), agreed = deal amount or rate × value, keeps `CrmDeal.commissionPaymentStatus` in step; `GET/POST /api/real-estate/commission`, `PATCH [id]`; restricted agents read own deals only; agent splits stay in AccountingCommissionSplit | implemented + tested (backend b5d1e8f2, UI 517f3df) |
| Automation templates (post-viewing follow-up with static draft, first contact with new lead, stale listing, deal with no activity): `CrmAutomationRule` with `re.*` triggers, internal tasks only, one task per (rule, subject) via `RealEstateAutomationRun`, skipped when the business's portal flag is off; `api/real-estate/automations`, cron `api/cron/realestate-automation` | implemented + tested — needs a crontab entry on the server; price-change alert not done (no price history yet) |
| Marketing Studio (property-context posts/carousel/brochure via existing engines) | not implemented — uses paid engines; needs credit pricing decision |

## P4 — broker network, custom domains (separate flags, off)
## P5 — regression, security, load, migration rehearsal, staged rollout

## Operator steps required (cannot be done by code)
- Google Cloud OAuth client + Drive scopes + verification.
- Meta: WhatsApp Business account, verification, BSP choice; fix Instagram webhook subscription.
- Legal: consent texts per market (KVKK/GDPR), advertising rules.
- Commercial: real-estate add-on prices (no prices invented here).
