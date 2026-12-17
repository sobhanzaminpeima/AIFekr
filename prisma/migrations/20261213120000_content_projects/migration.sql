-- Content studio projects (social). Additive only: a new table, no change to existing data.
CREATE TABLE "ContentProject" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'idea',
    "title" TEXT NOT NULL,
    "topic" TEXT NOT NULL DEFAULT '',
    "sourceUrl" TEXT,
    "sourceText" TEXT,
    "tone" TEXT NOT NULL DEFAULT '',
    "stage" TEXT NOT NULL DEFAULT 'idea',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "angles" TEXT NOT NULL DEFAULT '[]',
    "pickedAngle" INTEGER,
    "script" TEXT NOT NULL DEFAULT '',
    "hashtags" TEXT NOT NULL DEFAULT '',
    "versions" TEXT NOT NULL DEFAULT '{}',
    "reviews" TEXT NOT NULL DEFAULT '{}',
    "campaign" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentProject_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ContentProject_userId_updatedAt_idx" ON "ContentProject"("userId", "updatedAt");
