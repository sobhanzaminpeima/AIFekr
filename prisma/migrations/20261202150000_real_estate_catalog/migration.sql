-- CreateTable
CREATE TABLE "CatalogDeveloper" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "country" TEXT,
    "website" TEXT,
    "reviewState" TEXT NOT NULL DEFAULT 'draft',
    "submittedBy" TEXT,
    "reviewedBy" TEXT,
    "reviewNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CatalogProject" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "developerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "country" TEXT,
    "city" TEXT,
    "district" TEXT,
    "constructionStatus" TEXT,
    "deliveryDate" DATETIME,
    "reviewState" TEXT NOT NULL DEFAULT 'draft',
    "submittedBy" TEXT,
    "reviewedBy" TEXT,
    "reviewNote" TEXT,
    "sourceKind" TEXT,
    "sourceRef" TEXT,
    "lastSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CatalogProject_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "CatalogDeveloper" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CatalogUnit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "sourceUnitKey" TEXT NOT NULL,
    "category" TEXT,
    "floor" INTEGER,
    "bedrooms" INTEGER,
    "bathrooms" INTEGER,
    "area" REAL,
    "areaUnit" TEXT,
    "priceAmount" TEXT,
    "currency" TEXT,
    "status" TEXT NOT NULL DEFAULT 'unknown',
    "missingSince" DATETIME,
    "observedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CatalogUnit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "CatalogProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CatalogUnitRevision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "unitId" TEXT NOT NULL,
    "snapshot" TEXT NOT NULL,
    "changes" TEXT,
    "issues" TEXT,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "importBatchId" TEXT,
    "reviewState" TEXT NOT NULL DEFAULT 'pending_review',
    "submittedBy" TEXT,
    "reviewedBy" TEXT,
    "reviewNote" TEXT,
    "reviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CatalogUnitRevision_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "CatalogUnit" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TenantCatalogGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "grantedBy" TEXT NOT NULL,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TenantCatalogGrant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "CatalogProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogDeveloper_slug_key" ON "CatalogDeveloper"("slug");

-- CreateIndex
CREATE INDEX "CatalogDeveloper_reviewState_idx" ON "CatalogDeveloper"("reviewState");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProject_slug_key" ON "CatalogProject"("slug");

-- CreateIndex
CREATE INDEX "CatalogProject_developerId_reviewState_idx" ON "CatalogProject"("developerId", "reviewState");

-- CreateIndex
CREATE INDEX "CatalogProject_city_reviewState_idx" ON "CatalogProject"("city", "reviewState");

-- CreateIndex
CREATE INDEX "CatalogUnit_projectId_status_idx" ON "CatalogUnit"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogUnit_projectId_sourceUnitKey_key" ON "CatalogUnit"("projectId", "sourceUnitKey");

-- CreateIndex
CREATE INDEX "CatalogUnitRevision_unitId_createdAt_idx" ON "CatalogUnitRevision"("unitId", "createdAt");

-- CreateIndex
CREATE INDEX "CatalogUnitRevision_reviewState_createdAt_idx" ON "CatalogUnitRevision"("reviewState", "createdAt");

-- CreateIndex
CREATE INDEX "TenantCatalogGrant_projectId_idx" ON "TenantCatalogGrant"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "TenantCatalogGrant_businessId_projectId_key" ON "TenantCatalogGrant"("businessId", "projectId");

