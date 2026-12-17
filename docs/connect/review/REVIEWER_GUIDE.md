# Reviewer guide
Demo workspace: synthetic agency with sample leads, tasks and properties (credentials provided only in the portal).
1. Connect AIFekr, approve the listed permissions on the AIFekr consent page.
2. "Summarize my CRM for the last 30 days." → get_crm_overview with counts and as_of.
3. "Which leads need a follow-up?" → reasons per lead (overdue task / no recent contact).
4. "Create follow-up tasks for them due next Monday." → preview shown; after "yes" tasks saved once with IDs.
5. "Compare my two cheapest available properties." → facts from AIFekr, missing fields marked null.
Negative: messaging leads, buying credits, reading another company's data → refused or not possible.
Revocation: AIFekr → Settings → Connections → Revoke; next call fails with re-connect instructions.
