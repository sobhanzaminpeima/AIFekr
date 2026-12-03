-- AIFekr Connect: OAuth clients, codes, grants, previews, audit (additive)
CREATE TABLE "ConnectClient" ("id" TEXT NOT NULL PRIMARY KEY, "clientName" TEXT NOT NULL, "redirectUris" TEXT NOT NULL, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ConnectAuthCode" ("codeHash" TEXT NOT NULL PRIMARY KEY, "clientId" TEXT NOT NULL, "userId" TEXT NOT NULL, "businessId" TEXT, "scopes" TEXT NOT NULL, "redirectUri" TEXT NOT NULL, "codeChallenge" TEXT NOT NULL, "resource" TEXT NOT NULL, "expiresAt" DATETIME NOT NULL, "usedAt" DATETIME, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "ConnectAuthCode_expiresAt_idx" ON "ConnectAuthCode"("expiresAt");
CREATE TABLE "ConnectGrant" ("id" TEXT NOT NULL PRIMARY KEY, "clientId" TEXT NOT NULL, "userId" TEXT NOT NULL, "businessId" TEXT, "scopes" TEXT NOT NULL, "refreshTokenHash" TEXT NOT NULL, "previousRefreshTokenHash" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastUsedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "revokedAt" DATETIME);
CREATE UNIQUE INDEX "ConnectGrant_refreshTokenHash_key" ON "ConnectGrant"("refreshTokenHash");
CREATE INDEX "ConnectGrant_userId_revokedAt_idx" ON "ConnectGrant"("userId", "revokedAt");
CREATE TABLE "ConnectPreview" ("id" TEXT NOT NULL PRIMARY KEY, "grantId" TEXT NOT NULL, "userId" TEXT NOT NULL, "operation" TEXT NOT NULL, "payloadHash" TEXT NOT NULL, "payload" TEXT NOT NULL, "expiresAt" DATETIME NOT NULL, "consumedAt" DATETIME, "resultJson" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "ConnectPreview_grantId_createdAt_idx" ON "ConnectPreview"("grantId", "createdAt");
CREATE TABLE "ConnectAudit" ("id" TEXT NOT NULL PRIMARY KEY, "grantId" TEXT, "userId" TEXT, "tool" TEXT NOT NULL, "decision" TEXT NOT NULL, "result" TEXT NOT NULL, "requestId" TEXT NOT NULL, "durationMs" INTEGER NOT NULL DEFAULT 0, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "ConnectAudit_createdAt_idx" ON "ConnectAudit"("createdAt");
CREATE INDEX "ConnectAudit_grantId_createdAt_idx" ON "ConnectAudit"("grantId", "createdAt");
