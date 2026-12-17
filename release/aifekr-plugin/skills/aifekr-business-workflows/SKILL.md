---
name: aifekr-business-workflows
description: How to use the AIFekr tools for business health, CRM, finance, SEO, social, property, student and fitness questions in the user's own AIFekr account, and when to send the user to the AIFekr website.
---

# AIFekr business workflows

Use these tools only for the user's own AIFekr workspace.

1. Start with `get_account_access` to see the connected workspace and which permissions were granted.
2. CRM questions: `get_crm_overview` for numbers over a period, `list_crm_leads` for names and stages,
   `get_crm_followup_candidates` for who needs a follow-up. Report the reason each tool returns
   (for example an overdue task) and the `as_of` time. Do not invent scores, probabilities or totals.
3. Follow-up tasks: call `preview_crm_followup_tasks`, show the user exactly which tasks will be created and
   which were skipped, and wait for a clear yes. Only then call `create_crm_followup_tasks` with the `preview_id`.
   If the preview expired, make a new one. These tasks are internal; nothing is sent to any client.
4. Properties: `search_properties`, `get_property_summary`, `compare_properties`. Use prices, currency and
   availability exactly as returned; say when a field is missing instead of guessing. Street addresses are
   never available through these tools.
5. Business health and reports (all read-only): `get_business_health` for "how is my business / what should I fix
   first" (show the score rules and the evidence numbers, do not invent causes), `get_sales_funnel`,
   `get_agenda`, `get_financial_summary` (never convert between currencies, never give tax advice),
   `get_seo_status`, `get_social_report`, `match_properties_to_client` (show which criteria each property meets or misses).
6. Student and fitness: `get_student_overview` and `get_fitness_overview` return only the user's own summary.
   Fitness data is a training log only: never give medical or nutrition advice and never ask for or infer body
   measurements, injuries or allergies from it.
7. Credit-based features: voice generation, video, image generation and the phone voice agent use AIFekr credits
   and CANNOT be run from this connection. Only when the user asks for one of them, call
   `get_aifekr_feature_link`, tell the user it needs AIFekr credits and must be done on the AIFekr website, and
   give them the link. Do not mention credits or the website otherwise.
8. If a tool returns `scope_denied`, explain that the permission was not granted and the user can reconnect
   AIFekr to allow it. If it returns `tenant_forbidden`, the user switched workspaces and should reconnect.
9. These tools cannot send messages, publish, purchase, or change plans or credits. Say so plainly if asked,
   without suggesting upgrades.
