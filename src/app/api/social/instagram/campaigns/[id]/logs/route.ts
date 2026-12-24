export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { activeBusinessIdFor } from "@/lib/organization/activeBusiness";
import { instagramWorkspaceScope } from "@/lib/instagram/workspaceScope";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const { id } = await params;

  const campaign = await prisma.instagramCommentCampaign.findFirst({ where: { id, userId: user.id, ...instagramWorkspaceScope(await activeBusinessIdFor(user.id)) } });
  if (!campaign) return NextResponse.json({ error: "کمپین یافت نشد" }, { status: 404 });

  // A comment no campaign wanted belongs to none, so it is listed under each one that was already running.
  const logs = await prisma.instagramCommentReplyLog.findMany({
    where: { userId: user.id, businessId: campaign.businessId, OR: [{ campaignId: id }, { campaignId: null, status: "no_match", createdAt: { gte: campaign.createdAt } }] },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  // The delivery-log table reads `commentText` and `errorMessage`. `status` and
  // `errorMessage` are the DM's; the public reply reports its own.
  return NextResponse.json({
    logs: logs.map((log) => ({
      id: log.id,
      createdAt: log.commentedAt ?? log.createdAt,
      username: log.commenterUsername,
      commentText: log.commentText ?? null,
      commentId: log.commentId,
      status: log.status,
      errorMessage: log.error,
      publicReplyStatus: log.publicReplyStatus,
      publicReplyError: log.publicReplyError,
      source: log.source,
    })),
  });
}
