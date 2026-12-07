# Accounting — Test Matrix (voice accounting)

| Case | Type | Status |
|---|---|---|
| Persian/Arabic digits normalised | unit | ✅ `voiceCommand.test.ts` |
| Currency only from words said; no false hits ("entry", "country") | unit | ✅ |
| Amount requires a number in the sentence | unit | ✅ |
| Small Toman amount flagged ambiguous | unit | ✅ |
| Missing fields per intent (expense, customer payment, cheque, inquiry) | unit | ✅ |
| Typecheck of routes and writers | tsc | ✅ |
| Draft → confirm expense posts once; second confirm 409 | integration (`voiceRoutes.integration.test.ts`) | ✅ |
| Reject leaves books unchanged | integration (`voiceRoutes.integration.test.ts`) | ✅ |
| Customer payment currency mismatch refused | integration | ⏳ |
| Duplicate cheque number refused | integration | ⏳ |
| Kill switch returns 503 | integration (`voiceRoutes.integration.test.ts`) | ✅ |
| AI-invented amount / currency rejected | integration | ✅ |
