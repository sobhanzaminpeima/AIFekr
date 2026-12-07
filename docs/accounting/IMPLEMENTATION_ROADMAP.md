# Accounting — Implementation Roadmap

Each phase ships behind a kill switch, with tests, and never writes without the user's confirmation.

1. **Phase 0 — Audit** (done): FEATURE_AUDIT, GAP_ANALYSIS, this roadmap, ARCHITECTURE, SECURITY_MODEL, TEST_MATRIX.
2. **Phase 1 — Voice accounting** (in progress): backend done and unit-tested; next the panel with preview + confirm, local end-to-end test, deploy with `accounting_voice_enabled`.
3. **Phase 2 — Atomic approval** for all AI proposals (fix `approveProposal`).
4. **Phase 3 — Receipt scanner**: photo → OCR → expense draft → same confirm flow.
5. **Phase 4 — AI CFO briefing**: daily digest built from existing reports, delivered through the follow-up engine.
6. **Phase 5 — Smart workflow and financial goals.**
7. **Phase 6 — POS, Moadian** (needs business/legal decisions first).
