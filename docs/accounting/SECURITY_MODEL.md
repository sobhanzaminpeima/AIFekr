# Accounting — AI Security Model

- **AI never writes.** It only proposes; a human confirms each draft. AI never moves money.
- **AI never invents values.** An amount is accepted only if the sentence contains a number; the currency only if it was said; a defaulted date is listed under assumptions. Small Toman amounts are flagged as ambiguous (x vs x·1000).
- **Prompt injection:** the sentence is wrapped as untrusted data; the model returns JSON that is validated field by field.
- **Exactly-once:** confirmation claims the proposal atomically; double clicks or parallel requests get 409. Ledger posting is idempotent by `sourceRef`.
- **Scope:** every query is filtered by workspace owner and business (`bizScope`); referenced accounts, vendors and invoices are re-checked at confirm time.
- **Audit:** draft and confirmation each write an AuditLog row.
- **Kill switch:** SiteSetting `accounting_voice_enabled = "false"` disables the feature immediately.
- **Credits:** parsing is charged via `withToolCredits`; transcription reserves and refunds.
