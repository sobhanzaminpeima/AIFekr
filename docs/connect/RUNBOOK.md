# Runbook
- Suspected abuse of one connection: /admin/connect → Revoke on its row (or `DELETE /api/admin/connect?grantId=`).
- Bad tool: add its name to `CONNECT_DISABLED_TOOLS`, `pm2 restart ai-platform --update-env`.
- Incident: `CONNECT_ENABLED=false` + restart; preserve `ConnectAudit` rows; rotate `CONNECT_TOKEN_SECRET` to invalidate all access tokens (refresh tokens remain hashed; revoke grants if needed).
- Users are told to revoke in Settings → Connections; revoking does not delete their ChatGPT chats.
