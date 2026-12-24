import { prisma } from "@/lib/db/prisma";
import { getMediaComments, getRecentMediaIds, InstagramSendError, type IgComment } from "@/lib/instagram";
import { campaignContext, handleComment, isOwnComment, matchCampaign } from "@/lib/instagram/inboundHandlers";

/**
 * Meta does not deliver every comment webhook. This reads the comments
 * themselves and hands the ones we never saw to the same handleComment, so
 * matching, the hourly cap and the one-send-per-comment rule are shared.
 */
const DAY = 86_400_000;
/** Meta accepts a private reply for 7 days; an hour is kept in hand. */
const WINDOW_MS = 7 * DAY - 3_600_000;
/** Leaves a new comment to its webhook, which also carries the commenter's id. */
const SETTLE_MS = 30_000;
const MAX_SENDS_PER_RUN = 10;

export type CatchUpAction = "send" | "answered_by_owner" | "reply_author_unknown" | "no_match";
export interface CatchUpItem { account: string | null; commentId: string; username: string | null; text: string; commentedAt: Date; campaign: string | null; action: CatchUpAction }
export interface CatchUpReport { dryRun: boolean; accounts: number; items: CatchUpItem[]; handled: number; postponed: number; errors: string[] }

/** Whether the account owner already answered this comment. "unknown" when Meta hides who wrote a reply. */
export function ownerAnswer(comment: IgComment, all: IgComment[], own: (username: string | null) => boolean): "yes" | "no" | "unknown" {
  const later = comment.parentId
    ? all.filter((c) => c.parentId === comment.parentId && c.id !== comment.id && c.timestamp >= comment.timestamp)
    : comment.replies;
  if (later.some((r) => own(r.username))) return "yes";
  return later.some((r) => !r.username) ? "unknown" : "no";
}

export async function catchUpComments({ dryRun, accounts, now = new Date(), budgetMs = 80_000 }: { dryRun: boolean; accounts?: string[]; now?: Date; budgetMs?: number }): Promise<CatchUpReport> {
  const report: CatchUpReport = { dryRun, accounts: 0, items: [], handled: 0, postponed: 0, errors: [] };
  const until = Date.now() + budgetMs;
  const windowStart = new Date(now.getTime() - WINDOW_MS);
  const connections = await prisma.instagramConnection.findMany({ where: { ...(accounts ? { igUserId: { in: accounts } } : {}), OR: [{ tokenExpiry: null }, { tokenExpiry: { gt: now } }] }, select: { igUserId: true } });

  for (const { igUserId } of connections) {
    const ctx = await campaignContext(igUserId);
    if (!ctx) continue;
    const { conn, campaigns } = ctx;
    report.accounts++;
    const firstCampaign = new Date(Math.min(...campaigns.map((c) => c.createdAt.getTime())));
    const since = firstCampaign > windowStart ? firstCampaign : windowStart;
    let sends = 0;
    try {
      const recent = campaigns.some((c) => !c.postId) ? await getRecentMediaIds(conn.accessToken, new Date(now.getTime() - 7 * DAY)) : [];
      const mediaIds = [...new Set([...recent, ...campaigns.flatMap((c) => (c.postId ? [c.postId] : []))])];
      for (const mediaId of mediaIds) {
        const { comments, truncated } = await getMediaComments(mediaId, conn.accessToken, since);
        if (truncated) report.errors.push(`${conn.igUsername ?? igUserId}: post ${mediaId} has more new comments than one run reads`);
        const fresh = comments.filter((c) => c.text && c.timestamp >= since && c.timestamp.getTime() <= now.getTime() - SETTLE_MS && !isOwnComment(conn, { id: c.fromId, username: c.username }));
        const logged = new Set((await prisma.instagramCommentReplyLog.findMany({ where: { commentId: { in: fresh.map((c) => c.id) } }, select: { commentId: true } })).map((r) => r.commentId));
        // Oldest first: that person has waited longest.
        for (const c of fresh.filter((x) => !logged.has(x.id)).reverse()) {
          const campaign = matchCampaign(campaigns, c.text, mediaId, c.timestamp);
          const answered = campaign ? ownerAnswer(c, comments, (username) => isOwnComment(conn, { username })) : "no";
          const action: CatchUpAction = !campaign ? "no_match" : answered === "yes" ? "answered_by_owner" : answered === "unknown" ? "reply_author_unknown" : "send";
          report.items.push({ account: conn.igUsername, commentId: c.id, username: c.username, text: c.text.slice(0, 200), commentedAt: c.timestamp, campaign: campaign ? campaign.name || campaign.keyword : null, action });
          if (dryRun) continue;
          if (action === "answered_by_owner" || action === "reply_author_unknown") {
            await prisma.instagramCommentReplyLog.create({
              data: { campaignId: campaign!.id, userId: conn.userId, businessId: conn.businessId, commentId: c.id, commenterId: c.fromId ?? "", commenterUsername: c.username, commentText: c.text.slice(0, 500), mediaId, commentedAt: c.timestamp, source: "catchup", status: "skipped", error: action },
            }).catch((e) => { if ((e as { code?: string }).code !== "P2002") throw e; });
            report.handled++;
            continue;
          }
          if (action === "send" && (sends >= MAX_SENDS_PER_RUN || Date.now() > until)) { report.postponed++; continue; }
          if (action === "send") sends++;
          await handleComment(igUserId, { id: c.id, text: c.text, from: { id: c.fromId ?? undefined, username: c.username ?? undefined }, media: { id: mediaId } }, { source: "catchup", commentedAt: c.timestamp });
          report.handled++;
        }
      }
    } catch (e) {
      // One account's rate limit or expired token must not stop the others.
      report.errors.push(`${conn.igUsername ?? igUserId}: ${e instanceof InstagramSendError ? e.describe() : e instanceof Error ? e.message : "unknown error"}`.slice(0, 400));
    }
  }
  return report;
}
