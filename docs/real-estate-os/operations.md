# Real Estate OS — operations (draft)

- Kill switches: per-workspace flags `realestate.*`; global off by removing flag rows' effect in guard.
- Migrations: expand-only; backup with `sqlite3 .backup` + `pragma quick_check` before applying; record in `_prisma_migrations`.
- Rollback: previous `.next-rel-*` build via `NEXT_DIST_DIR` + pm2 restart; additive tables are harmless to old builds.
- Secrets: provider tokens encrypted at rest, never logged; env names documented per adapter, never values.
- Production deploy, external sends, paid API runs: only with explicit owner approval per release.
