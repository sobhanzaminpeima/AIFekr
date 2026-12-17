-- AlterTable
ALTER TABLE "CatalogProject" ADD COLUMN "description" TEXT;
ALTER TABLE "CatalogProject" ADD COLUMN "documents" TEXT;
ALTER TABLE "CatalogProject" ADD COLUMN "images" TEXT;
ALTER TABLE "CatalogProject" ADD COLUMN "marketCategory" TEXT;
ALTER TABLE "CatalogProject" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'granted';

-- AlterTable
ALTER TABLE "VoiceProperty" ADD COLUMN "marketCategory" TEXT;
