-- CreateTable
CREATE TABLE "AccountingCheque" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceUserId" TEXT NOT NULL,
    "businessId" TEXT,
    "direction" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "bankName" TEXT,
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL,
    "issueDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" DATETIME NOT NULL,
    "partyName" TEXT NOT NULL,
    "contactId" TEXT,
    "vendorId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "statusAt" DATETIME,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AccountingFixedAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceUserId" TEXT NOT NULL,
    "businessId" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'equipment',
    "propertyId" TEXT,
    "cost" REAL NOT NULL,
    "salvageValue" REAL NOT NULL DEFAULT 0,
    "purchaseDate" DATETIME NOT NULL,
    "usefulLifeMonths" INTEGER NOT NULL,
    "paidWith" TEXT NOT NULL DEFAULT 'cash',
    "status" TEXT NOT NULL DEFAULT 'active',
    "disposedAt" DATETIME,
    "disposalAmount" REAL,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "AccountingCheque_workspaceUserId_idx" ON "AccountingCheque"("workspaceUserId");

-- CreateIndex
CREATE INDEX "AccountingCheque_businessId_idx" ON "AccountingCheque"("businessId");

-- CreateIndex
CREATE INDEX "AccountingCheque_dueDate_idx" ON "AccountingCheque"("dueDate");

-- CreateIndex
CREATE INDEX "AccountingFixedAsset_workspaceUserId_idx" ON "AccountingFixedAsset"("workspaceUserId");

-- CreateIndex
CREATE INDEX "AccountingFixedAsset_businessId_idx" ON "AccountingFixedAsset"("businessId");

