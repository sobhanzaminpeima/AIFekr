export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { aiReferralReport, crawlerSummary, indexNowHistory, robotsSummary, searchConsoleReport } from "@/lib/seo/aiVisibility";

/** SEO & AI visibility report for admins: bot policy, crawler counts, AI referrals, IndexNow history. Aggregates only. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return (await requireAuth(req)) ? forbiddenResponse(req) : unauthorizedResponse(req);
  const d = Number(req.nextUrl.searchParams.get("days"));
  const days = [7, 30, 90].includes(d) ? d : 30;
  const [crawlers, referrals, indexNow, searchConsole] = await Promise.all([crawlerSummary(), aiReferralReport(days), indexNowHistory(), searchConsoleReport(admin.id, days)]);
  return NextResponse.json({ robots: robotsSummary(), crawlers, referrals, indexNow, searchConsole });
}
