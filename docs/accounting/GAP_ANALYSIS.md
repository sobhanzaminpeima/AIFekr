# Accounting — Gap Analysis

Compared with the master prompt (sections 1–52). Only real gaps are listed; anything in FEATURE_AUDIT.md as Live is reused, never rebuilt.

| Priority | Gap | Reuse instead of rebuilding |
|---|---|---|
| P0 | Voice accounting (speak a transaction, review, confirm) | `transcribeMobile`, `createExpense/payExpense`, `recordInvoicePayment`, `postChequeEvent`, `AccountingAiProposal` |
| P0 | Atomic AI-proposal approval (`approveProposal` can double-post on a race) | claim with `updateMany(status: pending→approved)` as voice does |
| P0 | Receipt / invoice scanner → expense draft | existing OCR route pattern + `createExpense` |
| P1 | AI CFO daily briefing (cash, overdue, anomalies, forecast) | `reports.ts` cash-flow forecast + anomalies + follow-up engine for delivery |
| P1 | Smart workflow: sale → invoice → stock decrement → payment | CRM invoice + inventory + ledger posting |
| P1 | Financial goals (target vs actual) | `budget.ts` |
| P2 | POS | CRM products + invoices |
| P2 | Moadian e-invoice submission | CRM invoices; needs a certified integration |
