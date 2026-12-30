export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { recordLinkTouch } from "@/lib/growth/serverTouch";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

interface CampaignLink { id: string; label: string; url: string; clicks: number }

const PREVIEW_BOT_RE = /facebookexternalhit|facebot|instagram|twitterbot|slackbot|whatsapp|telegrambot|googlebot|bingbot|linkedinbot|discordbot|preview|crawler|spider|curl\/|wget\//i;

function isPreviewOrBot(req: NextRequest): boolean {
  if (req.method === "HEAD") return true;
  const ua = req.headers.get("user-agent") || "";
  if (!ua || PREVIEW_BOT_RE.test(ua)) return true;
  const purpose = (req.headers.get("purpose") || req.headers.get("sec-purpose") || "").toLowerCase();
  return purpose.includes("prefetch") || purpose.includes("preview");
}

// Tracked short link sent inside campaign DMs — ignores automated link-preview
// crawlers so only likely human clicks increment counters & attribution touches.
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
  let target: URL;
  try { target = new URL(link.url); } catch { return NextResponse.redirect(appUrl); }
  if (!["http:", "https:"].includes(target.protocol) || !campaign.isActive) return NextResponse.redirect(appUrl);

  const res = NextResponse.redirect(target.toString());
  if (!isPreviewOrBot(req)) {
    const updated = links.map((l) => (l.id === linkId ? { ...l, clicks: (l.clicks || 0) + 1 } : l));
    await prisma.instagramCommentCampaign.update({
      where: { id: campaignId },
      data: { links: JSON.stringify(updated) },
    }).catch(() => {});
    await recordLinkTouch(req, res, target);
  }
  return res;
}
