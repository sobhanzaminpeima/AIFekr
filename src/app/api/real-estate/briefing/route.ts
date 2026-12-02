export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { buildPersonalBriefing, parseDismissInput, setBriefingDismissal } from "@/lib/realEstate/briefing";

/** Business Doctor daily briefing for the caller's own business (rule-based, free, no external action). */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json(await buildPersonalBriefing(ctx));
}

/** The caller's own dismiss / snooze / restore of one insight. Personal: never hides it from teammates. */
export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  const parsed = parseDismissInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: "Invalid request", code: parsed.code }, { status: 400 });
  const res = await setBriefingDismissal(ctx, parsed.value);
  if (!res.ok) return NextResponse.json({ error: "Conflict", code: res.code }, { status: res.status });
  return NextResponse.json(await buildPersonalBriefing(ctx));
}
