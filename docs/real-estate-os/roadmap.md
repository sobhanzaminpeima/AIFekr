# Real Estate OS — roadmap and status

Status values: implemented+tested / implemented-not-verified / externally blocked / deferred / not implemented.

## P0 — foundations (this branch)
| Item | Status |
|---|---|
| Repository audit + matrix (`audit.md`) | implemented |
| Architecture, acceptance, operations docs | implemented (draft) |
| Baseline build/lint/test record | not implemented |
| Feature flags `realestate.portal`, `.catalog`, `.site`, `.inbox`, `.agent_auto` (default off) + server guard | not implemented |
| Workspace type on `BusinessWorkspace` (expand-only migration) | not implemented |
| `OutboxEvent` + `ImportBatch` tables with idempotency keys | not implemented |
| `ConsentRecord` table | not implemented |
| Property lifecycle/availability split + `PriceRevision` | not implemented |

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
