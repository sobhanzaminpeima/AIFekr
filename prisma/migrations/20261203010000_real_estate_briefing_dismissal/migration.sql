-- CreateTable
CREATE TABLE "RealEstateBriefingDismissal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "countAtAction" INTEGER NOT NULL,
    "until" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "RealEstateBriefingDismissal_businessId_userId_code_key" ON "RealEstateBriefingDismissal"("businessId", "userId", "code");

