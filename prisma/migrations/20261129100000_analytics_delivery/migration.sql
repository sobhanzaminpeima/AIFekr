-- One row per verified event already sent to Google Analytics. Expand-only.
CREATE TABLE "AnalyticsDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "AnalyticsDelivery_key_key" ON "AnalyticsDelivery"("key");
CREATE INDEX "AnalyticsDelivery_userId_createdAt_idx" ON "AnalyticsDelivery"("userId", "createdAt");
