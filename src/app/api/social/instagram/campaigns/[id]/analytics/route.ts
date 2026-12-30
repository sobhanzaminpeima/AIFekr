export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { activeBusinessIdFor } from "@/lib/organization/activeBusiness";
import { instagramWorkspaceScope } from "@/lib/instagram/workspaceScope";

interface CampaignLink { id: string; label: string; url: string; clicks?: number }

function rangeStart(range: string | null): Date | null {
  const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
  return days ? new Date(Date.now() - days * 86_400_000) : null;
}

function extractUtmCampaign(links: CampaignLink[], dmMessage: string): string | null {
  for (const l of links) {
    try {
      const u = new URL(l.url);
      const v = u.searchParams.get("utm_campaign");
      if (v) return v.toLowerCase();
    } catch { /* ignore */ }
  }
  const m = dmMessage.match(/utm_campaign=([A-Za-z0-9_.-]+)/);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Real, tenant-scoped conversion funnel & error analytics for one Instagram
 * Comment-to-DM campaign. Never fabricates delivery/read/revenue figures.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const { id } = await params;

  const businessId = await activeBusinessIdFor(user.id);
  const campaign = await prisma.instagramCommentCampaign.findFirst({
    where: { id, userId: user.id, ...instagramWorkspaceScope(businessId) },
  });
  if (!campaign) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  const { searchParams } = new URL(req.url);
  const range = searchParams.get("range") || "all";
  const since = rangeStart(range);
  const timeFilter = since ? { createdAt: { gte: since } } : {};

  let links: CampaignLink[] = [];
  try { links = campaign.links ? JSON.parse(campaign.links) : []; } catch { links = []; }
  const utmCampaign = extractUtmCampaign(links, campaign.dmMessage);

  const [campaignLogs, mediaNoMatch] = await Promise.all([
    prisma.instagramCommentReplyLog.findMany({
      where: { campaignId: campaign.id, userId: user.id, ...timeFilter },
      orderBy: { createdAt: "desc" },
      take: 1000,
      select: {
        id: true,
        commentId: true,
        commenterId: true,
        commenterUsername: true,
        commentText: true,
        status: true,
        error: true,
        publicReplyStatus: true,
        publicReplyError: true,
        source: true,
        createdAt: true,
      },
    }),
    campaign.postId
      ? prisma.instagramCommentReplyLog.count({
          where: { userId: user.id, mediaId: campaign.postId, status: "no_match", ...timeFilter },
        })
      : Promise.resolve(0),
  ]);

  const matchingComments = campaignLogs.length;
  const totalReceivedComments = matchingComments + mediaNoMatch;
  const uniqueMatchedUsers = new Set(campaignLogs.map((l) => l.commenterId || l.commenterUsername || l.commentId)).size;
  const privateRepliesAccepted = campaignLogs.filter((l) => l.status === "sent").length;
  const publicRepliesSent = campaignLogs.filter((l) => l.publicReplyStatus === "accepted").length;
  const failedMessages = campaignLogs.filter((l) => l.status === "failed" || l.publicReplyStatus === "failed").length;
  const duplicatesPrevented = campaignLogs.filter((l) => l.error === "duplicate_recipient_in_campaign").length;
  const outsideWindowSkipped = campaignLogs.filter((l) => l.error === "outside_7_day_window").length;
  const humanLinkClicks = links.reduce((sum, l) => sum + (Number(l.clicks) || 0), 0);

  let registrations = 0;
  let activatedUsers = 0;
  let paidConversions = 0;
  let attributedRevenueToman = 0;
  if (utmCampaign) {
    const touches = await prisma.growthTouch.findMany({
      where: { utmCampaign, ...(since ? { createdAt: { gte: since } } : {}) },
      select: { userId: true },
    });
    const userIds = Array.from(new Set(touches.map((t) => t.userId).filter((u): u is string => !!u)));
    registrations = userIds.length;
    if (userIds.length) {
      const [events, payments] = await Promise.all([
        prisma.growthEvent.findMany({
          where: { userId: { in: userIds }, name: { in: ["onboarding_completed", "feature_activated", "first_value_created"] } },
          select: { userId: true },
        }),
        prisma.payment.findMany({
          where: { userId: { in: userIds }, status: "SUCCESS" },
          select: { userId: true, amount: true },
        }),
      ]);
      activatedUsers = new Set(events.map((e) => e.userId).filter(Boolean)).size;
      paidConversions = new Set(payments.map((p) => p.userId)).size;
      attributedRevenueToman = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    }
  }

  const pct = (num: number, den: number) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : null);

  return NextResponse.json({
    campaign: {
      id: campaign.id,
      name: campaign.name,
      keyword: campaign.keyword,
      postId: campaign.postId,
      isActive: campaign.isActive,
      utmCampaign,
      triggerCount: campaign.triggerCount,
      updatedAt: campaign.updatedAt,
    },
    range,
    metrics: {
      totalReceivedComments,
      matchingComments,
      uniqueMatchedUsers,
      privateRepliesAccepted,
      publicRepliesSent,
      failedMessages,
      duplicatesPrevented,
      outsideWindowSkipped,
      humanLinkClicks,
      registrations,
      activatedUsers,
      paidConversions,
      attributedRevenueToman,
      ctrPct: pct(humanLinkClicks, privateRepliesAccepted),
      registrationRatePct: pct(registrations, humanLinkClicks),
      paidConversionRatePct: pct(paidConversions, registrations),
    },
    links,
    recentActivity: campaignLogs.slice(0, 30),
    errorLogs: campaignLogs.filter((l) => l.status === "failed" || l.publicReplyStatus === "failed").slice(0, 20),
  });
}
