# Test report (2026-12-03, local)
Command (backend worktree): `RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/connect --no-file-parallelism`
Result: 2 files, 17 tests passed (15 Connect integration tests on an isolated SQLite DB with synthetic tenants A/B).
Covered: metadata + 401 challenge, kill switch, DCR redirect allowlist + public-client only, PKCE + single-use code +
redirect binding + iss, deny + CSRF, tool list annotations/scopes, CRM numbers reconcile + no phone, property no
address + cross-tenant denial, preview→create exactly once under concurrency + cross-tenant skip + duplicate skip,
expired preview, scope denial + strict input, refresh rotation + reuse revocation, revoke via settings and RFC 7009,
Connect token rejected as session, workspace switch refused.
`tsc --noEmit`: no errors in Connect files.
Not run: MCP Inspector / real ChatGPT, load test, staging, mobile host layouts.
Package: `python -I scripts/build_connect_plugin.py` → `dist/aifekr-plugin-1.0.0-draft.zip`,
SHA-256 f1d42c0ff758db0023ec6a9da7146fe07390abcd13c9193f47a7d15b9565c453 (draft: demo video URL + countries missing).
