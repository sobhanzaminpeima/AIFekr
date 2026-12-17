# Accounting — Feature Audit (Phase 0, 2026-12-07)

Status key: **Live** = shipped and reachable · **Partial** = backend exists, UI or flow incomplete · **Missing**.

| Area | Status | Where |
|---|---|---|
| Double-entry ledger, idempotent by `sourceRef` | Live | `src/lib/accounting/ledger.ts` |
| Chart of accounts (default seeding) | Live | `chartOfAccounts.ts`, `/api/accounting/accounts` |
| Journal entries (manual) | Live | `/api/accounting/journal-entries` |
| Expenses with approval threshold (5,000,000 IRT) and payment posting | Live | `expenses.ts` |
| Vendors | Live | `/api/accounting/vendors` |
| Cheques (received/issued, lifecycle events, posting) | Live | `cheques.ts` |
| Bank accounts, transactions, reconciliation | Live | `bankReconciliation.ts` |
| Fiscal periods / closing | Live | `fiscalPeriod.ts` |
| Budgets | Live | `budget.ts` |
| Fixed assets & depreciation | Live | `fixedAssets.ts` |
| Payroll, payslips, employees | Live | `payroll.ts` |
| Tax rates & tax packs | Live | `tax.ts`, `taxPacks.ts` |
| Commissions, owner statements, management fees (real estate) | Live | `commission.ts`, `ownerStatement.ts` |
| Multi-currency reporting with FX | Live | `ledgerCurrency.ts`, `reportingFx.ts` |
| Reports (P&L, balance sheet, cash-flow forecast, anomalies, audit copilot) | Live | `reports.ts`, `/api/accounting/reports/*` |
| Scheduled reports, BI tokens | Live | `scheduledReports.ts`, `biApi.ts` |
| Branches / business isolation | Live | `scope.ts` (+ isolation tests) |
| CSV/Excel import | Live | `importer.ts` |
| CRM invoices, payments, inventory (CrmProduct) | Live | `src/lib/crm/*`, `/api/crm/*` |
| AI proposals with human approval (`AccountingAiProposal`) | Partial — `approveProposal` not atomic | `financeAgent.ts` |
| Ask-the-finance-agent Q&A, anomaly detection, cash-flow narrative | Live | `financeAgent.ts` |
| **Voice / text accounting (sentence → reviewed draft → post)** | **New in this phase (backend)** | `voiceCommand.ts`, `/api/accounting/voice/*` |
| Receipt/invoice scanner (OCR → draft) | Missing | — |
| AI CFO daily briefing | Missing (pieces exist in reports) | — |
| Smart business workflow (order → invoice → stock → payment) | Missing as one flow | — |
| POS | Missing | — |
| Moadian (Iran e-invoice) integration | Missing | — |
| Financial goals tracking | Missing | — |
