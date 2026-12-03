# Tool catalog (v1)

| Tool | Scope | readOnly | destructive | idempotent | Notes |
|---|---|---|---|---|---|
| get_account_access | account:read | ✓ | ✗ | ✓ | profile tool (`_meta.openai/profile`) |
| get_crm_overview | crm:read | ✓ | ✗ | ✓ | days 1–365; deal values have no stored currency (stated in output) |
| list_crm_leads | crm:read | ✓ | ✗ | ✓ | ≤50/page, cursor; no phone/email |
| get_crm_followup_candidates | crm:read | ✓ | ✗ | ✓ | reasons: overdue_task, no_recent_contact |
| preview_crm_followup_tasks | crm:tasks:write | ✓ (no mutation of business data) | ✗ | ✓ | ≤20 items; skips not_found / duplicate_open_task |
| create_crm_followup_tasks | crm:tasks:write | ✗ | ✗ | ✓ | consumes preview once; re-checks ownership |
| search_properties | realestate:read | ✓ | ✗ | ✓ | ≤30/page; no street address |
| get_property_summary | realestate:read | ✓ | ✗ | ✓ | ≤8 photos (https only) |
| compare_properties | realestate:read | ✓ | ✗ | ✓ | 2–4 ids; missing ids listed |

All `openWorldHint: false`. Errors: `scope_denied`, `tenant_forbidden`, `not_found`, `invalid`, `disabled`,
`quote_expired`, `conflict`, `rate_limited`, `temporarily_unavailable`.
