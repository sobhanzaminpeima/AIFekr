# Real Estate OS — acceptance (draft)

Every row maps to a test or an explicit blocked state. Synthetic data only.

| Area | Gate | Evidence |
|---|---|---|
| Tenant isolation | Guessed IDs across workspaces return 404 on every RE endpoint | pending |
| Lead import | duplicate detection, invalid rows, no consent inference, batch rollback, CSV formula escape on export | pending |
| Catalog | missing row ≠ sold; older revision never overwrites; rights revocation unpublishes | pending |
| Public site | allowlist only; drafts noindex; revoked image 404 | pending |
| Messaging | no real sends in CI; opted-out recipient blocked; approval hash invalidated on edit | pending |
| Regression | auth, billing, CRM, student, fitness, voice still pass existing suites | pending |

Manual walkthrough (spec §18.1) recorded per phase with date and tester.
