export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import sitemap from "@/app/sitemap";
import { indexNowUrls, submitIndexNow } from "@/lib/seo/indexNow";

const MIN_GAP_MS = 30 * 60 * 1000;

/**
 * Sends the sitemap's public URLs to IndexNow. Manual, admin-only, at most once per 30 minutes,
 * audited. Only URLs on aifekr.com are sent; the sitemap already excludes private areas.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return (await requireAuth(req)) ? forbiddenResponse(req) : unauthorizedResponse(req);
  const last = await prisma.auditLog.findFirst({ where: { action: "indexnow_submit" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (last && Date.now() - last.createdAt.getTime() < MIN_GAP_MS) {
    return NextResponse.json({ error: "Submitted recently; try again later", code: "TOO_SOON", retryAfterSec: Math.ceil((MIN_GAP_MS - (Date.now() - last.createdAt.getTime())) / 1000) }, { status: 429 });
  }
  const { accepted, rejected } = indexNowUrls((await sitemap()).map(e => e.url));
  if (!accepted.length) return NextResponse.json({ error: "No public URLs to submit", code: "EMPTY" }, { status: 400 });
  const result = await submitIndexNow(accepted);
  await prisma.auditLog.create({ data: { actorId: admin.id, action: "indexnow_submit", metadata: JSON.stringify({ urls: accepted.length, rejected: rejected.length, ...result }) } });
  return NextResponse.json({ urls: accepted.length, rejected: rejected.length, ...result });
}
