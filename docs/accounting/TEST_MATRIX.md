# Accounting — Test Matrix (voice accounting)

| Case | Type | Status |
|---|---|---|
| Persian/Arabic digits normalised | unit | ✅ `voiceCommand.test.ts` |
| Currency only from words said; no false hits ("entry", "country") | unit | ✅ |
| Amount requires a number in the sentence | unit | ✅ |
| Small Toman amount flagged ambiguous | unit | ✅ |
| Missing fields per intent (expense, customer payment, cheque, inquiry) | unit | ✅ |
| Typecheck of routes and writers | tsc | ✅ |
| Draft → confirm expense posts once; second confirm 409 | local e2e | ⏳ |
| Reject leaves books unchanged | local e2e | ⏳ |
| Customer payment currency mismatch refused | local e2e | ⏳ |
| Duplicate cheque number refused | local e2e | ⏳ |
| Kill switch returns 503 | local e2e | ⏳ |
