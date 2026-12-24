-- Additive only. A webhook event is stored before Meta gets its 200, a comment is reserved before anything is sent,
-- and the DM and the public reply each keep their own result.
CREATE TABLE "InstagramWebhookJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dedupeKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "igUserId" TEXT NOT NULL,
    "payload" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "lockedAt" DATETIME,
    "doneAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "InstagramWebhookJob_dedupeKey_key" ON "InstagramWebhookJob"("dedupeKey");
CREATE INDEX "InstagramWebhookJob_status_createdAt_idx" ON "InstagramWebhookJob"("status", "createdAt");

ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "commentText" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "mediaId" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "commentedAt" DATETIME;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "source" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "dmText" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "dmStartedAt" DATETIME;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "dmMessageId" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "publicReplyText" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "publicReplyStatus" TEXT;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "publicReplyError" TEXT;
CREATE INDEX "InstagramCommentReplyLog_status_createdAt_idx" ON "InstagramCommentReplyLog"("status", "createdAt");

ALTER TABLE "InstagramDirectMessageLog" ADD COLUMN "messageId" TEXT;
ALTER TABLE "InstagramDirectMessageLog" ADD COLUMN "replyMessageId" TEXT;
ALTER TABLE "InstagramDirectMessageLog" ADD COLUMN "origin" TEXT;
ALTER TABLE "InstagramDirectMessageLog" ADD COLUMN "campaignId" TEXT;
ALTER TABLE "InstagramDirectMessageLog" ADD COLUMN "contactUsername" TEXT;
CREATE UNIQUE INDEX "InstagramDirectMessageLog_messageId_key" ON "InstagramDirectMessageLog"("messageId");
CREATE INDEX "InstagramDirectMessageLog_senderId_idx" ON "InstagramDirectMessageLog"("senderId");
