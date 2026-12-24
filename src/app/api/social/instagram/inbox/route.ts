export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { activeBusinessIdFor } from "@/lib/organization/activeBusiness";
import { instagramWorkspaceScope } from "@/lib/instagram/workspaceScope";
import { buildThreads } from "@/lib/instagram/inbox";

const ROWS = 1000;

/** Both sides of every conversation, one thread per contact, newest first. */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const scope = { userId: user.id, ...instagramWorkspaceScope(await activeBusinessIdFor(user.id)) };
  const [rows, earlier, campaigns] = await Promise.all([
    prisma.instagramDirectMessageLog.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: ROWS }),
    prisma.instagramCommentReplyLog.findMany({
      where: { ...scope, status: "sent", dmText: null }, orderBy: { createdAt: "desc" }, take: ROWS,
      select: { id: true, campaignId: true, commenterId: true, commenterUsername: true, dmText: true, createdAt: true },
    }),
    prisma.instagramCommentCampaign.findMany({ where: scope, select: { id: true, name: true, keyword: true } }),
  ]);
  return NextResponse.json({ threads: buildThreads(rows, earlier, new Map(campaigns.map((c) => [c.id, c.name || c.keyword]))) });
}
