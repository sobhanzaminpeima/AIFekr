# Data inventory (Connect)
| Data | Direction | Purpose | Stored where / retention |
|---|---|---|---|
| Lead name, status, source, dates | AIFekr → ChatGPT | answer CRM questions | not stored by Connect |
| Aggregate counts, deal values | AIFekr → ChatGPT | summaries | not stored |
| Property facts, photos (public URLs), price | AIFekr → ChatGPT | property questions | not stored |
| Task title/date chosen by user | ChatGPT → AIFekr | create follow-up tasks | CrmTask (existing retention); preview row (`ConnectPreview`) |
| OAuth client name, redirect | ChatGPT → AIFekr | registration | `ConnectClient` |
| Grant: user, workspace, scopes, hashed refresh | internal | access control | `ConnectGrant` until revoked/deleted |
| Audit: tool name, result code, request id, ms | internal | security/ops | `ConnectAudit` (retention to be set by owner, proposed 90 days) |
Never sent: phone, email, street address, notes, payment data, credentials, conversation history.
