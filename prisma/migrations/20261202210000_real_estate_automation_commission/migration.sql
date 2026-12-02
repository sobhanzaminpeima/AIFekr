-- CreateTable
CREATE TABLE "RealEstateAutomationRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ruleId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "taskId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DealCommissionMilestone" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "workspaceUserId" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "dueDate" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'expected',
    "receivedAt" DATETIME,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "RealEstateAutomationRun_ruleId_subjectId_key" ON "RealEstateAutomationRun"("ruleId", "subjectId");

-- CreateIndex
CREATE INDEX "RealEstateAutomationRun_businessId_createdAt_idx" ON "RealEstateAutomationRun"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "DealCommissionMilestone_businessId_dealId_idx" ON "DealCommissionMilestone"("businessId", "dealId");

-- CreateIndex
CREATE INDEX "DealCommissionMilestone_businessId_status_idx" ON "DealCommissionMilestone"("businessId", "status");
