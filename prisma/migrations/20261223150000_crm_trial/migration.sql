-- One free CRM trial per person. Access itself stays on User.crmPlan / crmPlanExpiry; this only records who had it.
CREATE TABLE "CrmTrial" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "emailKey" TEXT,
    "phoneKey" TEXT,
    "denied" TEXT,
    "startedAt" DATETIME,
    "expiresAt" DATETIME,
    "remindedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CrmTrial_userId_key" ON "CrmTrial"("userId");
CREATE UNIQUE INDEX "CrmTrial_emailKey_key" ON "CrmTrial"("emailKey");
CREATE UNIQUE INDEX "CrmTrial_phoneKey_key" ON "CrmTrial"("phoneKey");
CREATE INDEX "CrmTrial_expiresAt_idx" ON "CrmTrial"("expiresAt");
