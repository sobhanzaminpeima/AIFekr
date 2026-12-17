export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { buildWeeklyReport } from "@/lib/realEstate/weeklyReport";

/** Business Doctor weekly report for the caller's own business: this week vs last week (rule-based, free, read-only). */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json(await buildWeeklyReport(ctx));
}
