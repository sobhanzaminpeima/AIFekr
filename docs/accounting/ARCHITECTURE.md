# Accounting — Architecture of AI-assisted writes

```
sentence / audio ──► /api/accounting/voice/transcribe (credits reserved, refunded on failure)
                 └─► /api/accounting/voice  (withToolCredits "accounting.voice")
                        draftFromSentence: AI extracts JSON only
                        → deterministic checks (amount present in sentence, currency said, valid dates)
                        → matching (vendors, contacts, open invoices, products)
                        → AccountingAiProposal(type voice_action, status pending) + AuditLog
user reviews/edits ─► PUT /api/accounting/voice/[id] {action: confirm|reject}
                        executeVoiceDraft: re-validate → atomic claim (pending→approved)
                        → existing writers: createExpense/payExpense · recordInvoicePayment · cheque + postChequeEvent
                        → on error the proposal returns to pending · AuditLog finance_ai_voice_confirmed
```

No new accounting engine: every write goes through the same functions the manual screens use, so ledger idempotency (`sourceRef`), approval thresholds and business scoping apply unchanged.
