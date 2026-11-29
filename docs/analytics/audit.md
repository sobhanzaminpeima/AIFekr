# AIFekr analytics audit — 2026-11-29

| # | Observation | Evidence | Root cause | Sev | Fix | Status |
|---|---|---|---|---|---|---|
| 1 | GA shows 0 key events and no purchase data | No `gtag('event')`, `dataLayer.push({event})` or Measurement Protocol call exists in either app (grep of main `src/` and AIFekr_UI). Business events live only in first-party `GrowthEvent` / `Payment` | Verified events were never sent to GA | P0 | Server outbox (`/api/analytics/ga-pending`, `/api/analytics/ga-ack`, table `AnalyticsDelivery`) + `GaBridge` in the signed-in shell forwards `sign_up`, `first_value_achieved`, `purchase` once each | Implemented, unit-tested; not deployed |
| 2 | Possible duplicate page_view | Both GTM `GTM-5KPJ94DJ` and direct gtag `G-PEZ7X47VRX` load on every page (main `src/app/layout.tsx`, UI `app/layout.tsx`) | If the GTM container also fires a GA4 config tag for the same ID, page views count twice | P1 | Owner must check the GTM container (no access) | Hypothesis, pending GTM check |
| 3 | No Consent Mode defaults | No `gtag('consent','default',…)` before config | Not implemented | P1 | Needs owner/legal decision (EU visitors present: DE, CY) | Pending decision |
| 4 | Toman vs ISO currency | `Payment.amount` stores toman (199000 for a 199,000-toman plan) | GA has no toman | P0 | Purchases sent as IRR (×10); TRY/EUR/USD transfers use transferred minor units | Implemented + tests |
| 5 | Free/QA grants could look like sales | `qa_grant` rows with amount 0 | — | P0 | Only zarinpal/bank_transfer/nowpayments with amount > 0 and status SUCCESS | Implemented + tests |
| 6 | Staff traffic in reports | Admins use the product daily | — | P2 | Outbox returns nothing for ADMIN/SUPER_ADMIN | Implemented |

## Event contract (GA4)
| Event | Source of truth | Params | Key event |
|---|---|---|---|
| `sign_up` | `GrowthEvent user_signed_up` (idempotent per account) | `method` (email/google/phone), `module` | yes (to mark in GA) |
| `first_value_achieved` | `GrowthEvent first_value_achieved` (once per account) | `module` | yes |
| `purchase` | `Payment.status = SUCCESS`, real gateway | `transaction_id` (= Payment.id), `value`, `currency` (IRR/TRY/EUR/USD), `items[]` | yes |

No prompts, emails, phone numbers, card data or free text are sent. Events older than 3 days are not forwarded.

## Delivery
Browser → `GET /api/analytics/ga-pending` → `gtag('event', …, {event_callback})` → `POST /api/analytics/ga-ack` (only for events GA confirmed). Blocked GA ⇒ no ack ⇒ retried on a later page view within the window. GA4 also dedupes `purchase` by `transaction_id`.

## GA admin steps (owner)
1. Admin → Events: mark `sign_up`, `first_value_achieved`, `purchase` as key events (they appear after the first occurrence).
2. Tag Manager `GTM-5KPJ94DJ`: if a GA4 Configuration/Google tag for `G-PEZ7X47VRX` exists, remove either it or the direct gtag (one transport only).
3. Admin → Data streams → Enhanced measurement: keep "Page changes based on browser history events" ON (the app is a SPA).
4. Admin → Data filters: define internal traffic for the office IP in Testing mode first.
5. Decide Consent Mode for EU visitors.

## Rollback
Remove `<GaBridge />` from `components/shell.tsx` (UI) or return `[]` from `/api/analytics/ga-pending`. The `AnalyticsDelivery` table is additive and harmless to older builds.
