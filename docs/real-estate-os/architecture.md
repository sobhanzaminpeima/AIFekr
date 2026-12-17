# Real Estate OS — architecture (draft, P0)

## Principles
- Extend existing CRM, Property, Organization, credits and AI gateway; no second CRM/billing/identity.
- Tenant context derived server-side from `BusinessMember`; every query scoped by `workspaceId`; deny by default.
- Feature flags (`OrganizationFeatureFlag`) separate from RBAC; all `realestate.*` flags default off.
- Expand → backfill → verify → contract migrations; applied in prod via sqlite3 with busy timeout.

## Bounded modules
1. **Workspace/Portal** — workspace type, switcher, Home.
2. **CRM** — contacts/deals (existing) + `LeadPreference`, `ConsentRecord`, `Suppression`, `ImportBatch/Row`.
3. **Private listings** — `Property` + `PriceRevision`, `AvailabilityRevision`, lifecycle field.
4. **Developer Catalog** — `Developer`, `CatalogSource`, `SourceRevision`, `Project`, `Unit`, `TenantCatalogGrant`, `TenantListingReference`. Canonical data never duplicated per tenant.
5. **Ingestion** — Smart Import pipeline + Drive adapter (interface `SourceAdapter { list, fetch, changes }`).
6. **Public projection** — `PublicSite`, `PublicListing`, `ShareLink`; explicit allowlisted serializer.
7. **Messaging** — canonical `Conversation/Message`; adapters Instagram (existing), Telegram, WhatsApp (gated).
8. **Agent** — existing agent engine + `AgentAction/Approval` (content hash, expiry).
9. **Outbox/jobs** — `OutboxEvent` (idempotency key, attempts, nextAttemptAt, DLQ state) polled by worker.

## ADR-001: no new queue service
SQLite + pm2 production. Use a DB outbox table with a single worker process and `BEGIN IMMEDIATE` claims.
Revisit if job volume exceeds what one worker can drain.
