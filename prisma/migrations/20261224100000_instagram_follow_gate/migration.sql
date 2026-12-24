-- Additive only: the steps of a "follow first, then the link" conversation.
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "lockedAt" DATETIME;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "gateSentAt" DATETIME;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "followReminders" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InstagramCommentReplyLog" ADD COLUMN "followCheck" TEXT;
CREATE INDEX "InstagramCommentReplyLog_commenterId_status_idx" ON "InstagramCommentReplyLog"("commenterId", "status");
