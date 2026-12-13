-- Brand memory fields and project images. Additive only: nullable/defaulted new columns.
ALTER TABLE "SocialBrandProfile" ADD COLUMN "offer" TEXT;
ALTER TABLE "SocialBrandProfile" ADD COLUMN "voiceDo" TEXT;
ALTER TABLE "SocialBrandProfile" ADD COLUMN "voiceDont" TEXT;
ALTER TABLE "SocialBrandProfile" ADD COLUMN "examples" TEXT;
ALTER TABLE "SocialBrandProfile" ADD COLUMN "primaryCta" TEXT;
ALTER TABLE "SocialBrandProfile" ADD COLUMN "ctaLink" TEXT;
ALTER TABLE "ContentProject" ADD COLUMN "images" TEXT NOT NULL DEFAULT '{}';
