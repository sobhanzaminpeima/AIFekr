-- CreateTable
CREATE TABLE "AccountingWorkspaceSetting" (
    "scopeKey" TEXT NOT NULL PRIMARY KEY,
    "workspaceUserId" TEXT NOT NULL,
    "businessId" TEXT,
    "mode" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL DEFAULT 'IRT',
    "updatedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "AccountingWorkspaceSetting_workspaceUserId_idx" ON "AccountingWorkspaceSetting"("workspaceUserId");
