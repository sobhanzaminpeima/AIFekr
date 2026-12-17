-- CreateTable
CREATE TABLE "AgentSite" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "displayName" TEXT NOT NULL,
    "bio" TEXT,
    "publicPhone" TEXT,
    "publicEmail" TEXT,
    "policyVersion" TEXT NOT NULL DEFAULT 'v1',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PropertyShareLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "expiresAt" DATETIME,
    "revokedAt" DATETIME,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "AgentSite_businessId_key" ON "AgentSite"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentSite_slug_key" ON "AgentSite"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "PropertyShareLink_tokenHash_key" ON "PropertyShareLink"("tokenHash");

-- CreateIndex
CREATE INDEX "PropertyShareLink_businessId_propertyId_idx" ON "PropertyShareLink"("businessId", "propertyId");

