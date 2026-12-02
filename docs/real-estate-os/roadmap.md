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
Portal Home + nav in v2 theme; lead XLSX/CSV import wizard (preview → commit → rollback batch); Developer/Project/Unit
catalog with admin review; Smart Import (deterministic parsers first); matching with reasons.
Drive sync: adapter + fixtures only until a Google OAuth app is approved (**externally blocked** for live).

## P2 — public site, sharing, inbox, Sales Agent
`/agent/{slug}` site with allowlisted projection; share links with opaque tokens; consent-aware lead form;
canonical message model; Sales Agent draft/approval modes. WhatsApp **externally blocked** (Meta verification/BSP).

## P3 — marketing, Business Doctor, automation, team, commission
## P4 — broker network, custom domains (separate flags, off)
## P5 — regression, security, load, migration rehearsal, staged rollout

## Operator steps required (cannot be done by code)
- Google Cloud OAuth client + Drive scopes + verification.
- Meta: WhatsApp Business account, verification, BSP choice; fix Instagram webhook subscription.
- Legal: consent texts per market (KVKK/GDPR), advertising rules.
- Commercial: real-estate add-on prices (no prices invented here).
