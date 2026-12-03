---
name: aifekr-business-workflows
description: How to use the AIFekr tools for CRM summaries, follow-up tasks and property questions in the user's own AIFekr workspace.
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
5. If a tool returns `scope_denied`, explain that the permission was not granted and the user can reconnect
   AIFekr to allow it. If it returns `tenant_forbidden`, the user switched workspaces and should reconnect.
6. These tools cannot send messages, publish, purchase, or change plans or credits. Say so plainly if asked,
   without suggesting upgrades.
