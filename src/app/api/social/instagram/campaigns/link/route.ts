export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { recordLinkTouch } from "@/lib/growth/serverTouch";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

interface CampaignLink { id: string; label: string; url: string; clicks: number }

// Tracked short link sent inside campaign DMs — increments the click counter
// for that specific link, then redirects the visitor to the real URL.
export async function GET(req: NextRequest) {
  const appUrl = publicAppUrl();
  const { searchParams } = new URL(req.url);
  const campaignId = searchParams.get("c");
  const linkId = searchParams.get("l");
  if (!campaignId || !linkId) return NextResponse.redirect(appUrl);

  const campaign = await prisma.instagramCommentCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign?.links) return NextResponse.redirect(appUrl);

  let links: CampaignLink[] = [];
  try {
    links = JSON.parse(campaign.links);
  } catch {
    return NextResponse.redirect(appUrl);
  }

  const link = links.find((l) => l.id === linkId);
  if (!link) return NextResponse.redirect(appUrl);
  // The destination is the campaign owner's own link, but this endpoint lives
  // on aifekr.com — only plain web URLs may be redirected to, never
  // javascript:, data: or other schemes, and only while the campaign is live.
  let target: URL;
  try { target = new URL(link.url); } catch { return NextResponse.redirect(appUrl); }
  if (!["http:", "https:"].includes(target.protocol) || !campaign.isActive) return NextResponse.redirect(appUrl);

  const updated = links.map((l) => (l.id === linkId ? { ...l, clicks: (l.clicks || 0) + 1 } : l));
  await prisma.instagramCommentCampaign.update({
    where: { id: campaignId },
    data: { links: JSON.stringify(updated) },
  }).catch(() => {});

  const res = NextResponse.redirect(target.toString());
  // Links to AIFekr itself (e.g. the Live launch DM → /live) are attributed here,
  // before any sign-in redirect can drop the UTM. Tenant sites are untouched.
  await recordLinkTouch(req, res, target);
  return res;
}
