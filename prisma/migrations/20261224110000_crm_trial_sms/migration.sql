-- Additive only: SMS consent for the free CRM trial and one row per automatic SMS.
ALTER TABLE "CrmTrial" ADD COLUMN "smsConsentAt" DATETIME;
ALTER TABLE "CrmTrial" ADD COLUMN "smsStoppedAt" DATETIME;
ALTER TABLE "CrmTrial" ADD COLUMN "smsCode" TEXT;
CREATE UNIQUE INDEX "CrmTrial_smsCode_key" ON "CrmTrial"("smsCode");
CREATE TABLE "CrmTrialSms" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "variant" TEXT NOT NULL,
    "accepted" BOOLEAN,
    "sentAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "visitedAt" DATETIME
);
CREATE UNIQUE INDEX "CrmTrialSms_userId_step_key" ON "CrmTrialSms"("userId", "step");
CREATE INDEX "CrmTrialSms_sentAt_idx" ON "CrmTrialSms"("sentAt");
