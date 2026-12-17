-- AlterTable
ALTER TABLE "BusinessWorkspace" ADD COLUMN "realEstateType" TEXT;

-- CreateTable
CREATE TABLE "PropertyPriceRevision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "propertyId" TEXT NOT NULL,
    "businessId" TEXT,
    "price" BIGINT,
    "currency" TEXT,
    "availability" TEXT,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "actorId" TEXT,
    "observedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PropertyPriceRevision_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "VoiceProperty" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "crmContactId" TEXT,
    "channel" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "policyVersion" TEXT,
    "source" TEXT NOT NULL,
    "evidence" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'preview',
    "idempotencyKey" TEXT NOT NULL,
    "fileName" TEXT,
    "fileHash" TEXT,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME
);

-- CreateTable
CREATE TABLE "ImportBatchRow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "error" TEXT,
    "raw" TEXT,
    CONSTRAINT "ImportBatchRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT,
    "topic" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" DATETIME
);

-- AlterTable (expand-only; no table rebuild)
ALTER TABLE "VoiceProperty" ADD COLUMN "lifecycle" TEXT NOT NULL DEFAULT 'published';

-- CreateIndex
CREATE INDEX "PropertyPriceRevision_propertyId_observedAt_idx" ON "PropertyPriceRevision"("propertyId", "observedAt");

-- CreateIndex
CREATE INDEX "ConsentRecord_businessId_crmContactId_channel_purpose_createdAt_idx" ON "ConsentRecord"("businessId", "crmContactId", "channel", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "ImportBatch_businessId_createdAt_idx" ON "ImportBatch"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_businessId_idempotencyKey_key" ON "ImportBatch"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ImportBatchRow_batchId_rowNumber_idx" ON "ImportBatchRow"("batchId", "rowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_idempotencyKey_key" ON "OutboxEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "OutboxEvent_status_nextAttemptAt_idx" ON "OutboxEvent"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_businessId_createdAt_idx" ON "OutboxEvent"("businessId", "createdAt");

