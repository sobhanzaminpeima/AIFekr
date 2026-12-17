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
| get_business_health | crm:read | ✓ | ✗ | ✓ | "Business Doctor": 0–100 CRM-hygiene score, rules + evidence per finding; no contact details |
| get_sales_funnel | crm:read | ✓ | ✗ | ✓ | open deals per stage, stalled count, win rate, days to win |
| get_agenda | crm:read | ✓ | ✗ | ✓ | overdue/upcoming tasks, deals expected to close; names only |
| get_financial_summary | accounting:read | ✓ | ✗ | ✓ | invoices by status/currency, overdue list, expenses by month; no conversion, no tax advice |
| get_seo_status | seo:read | ✓ | ✗ | ✓ | latest audit and top queries per site |
| get_social_report | social:read | ✓ | ✗ | ✓ | posts per platform, comment-to-DM campaigns; no message text |
| match_properties_to_client | realestate:read | ✓ | ✗ | ✓ | explainable match: criteria met/missed; nothing saved |
| get_student_overview | student:read | ✓ | ✗ | ✓ | caller's own courses, exams, tasks, study time, quizzes |
| get_fitness_overview | fitness:read | ✓ | ✗ | ✓ | caller's own training aggregates; never weight, limitations, allergens or diary |
| get_aifekr_feature_link | account:read | ✓ | ✗ | ✓ | credit features (voice, video, image, voice agent) are not run here; returns the website link and the "needs AIFekr credits" wording |

All `openWorldHint: false`. Errors: `scope_denied`, `tenant_forbidden`, `not_found`, `invalid`, `disabled`,
`quote_expired`, `conflict`, `rate_limited`, `temporarily_unavailable`.
