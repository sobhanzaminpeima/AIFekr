export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { buildBriefing } from "@/lib/realEstate/briefing";

/** Business Doctor daily briefing for the caller's own business (rule-based, free, no external action). */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json(await buildBriefing(ctx));
}
