export const dynamic = "force-dynamic";
export const maxDuration = 300;

import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { catchUpComments } from "@/lib/instagram/commentCatchUp";
import { recoverInterruptedComments } from "@/lib/instagram/inboundHandlers";
import { drainInstagramJobs, requeueInterruptedJobs, STALE_MS } from "@/lib/instagram/webhookQueue";

/**
 * Every 2 minutes: finish what a restart interrupted, then answer comments
 * Meta never told us about. Without `send=1` it only lists what it would do
 * and changes nothing, so a first run can be read before it is allowed to send.
 */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (req.nextUrl.searchParams.get("send") !== "1") return NextResponse.json(await catchUpComments({ dryRun: true }));

  // Half-done comments first: a requeued tap finds its row waiting again.
  const recovered = await recoverInterruptedComments(new Date(Date.now() - STALE_MS));
  const requeued = await requeueInterruptedJobs();
  const jobs = await drainInstagramJobs({ budgetMs: 30_000 });
  const { items, ...catchUp } = await catchUpComments({ dryRun: false });
  const counts = items.reduce<Record<string, number>>((n, i) => ({ ...n, [i.action]: (n[i.action] ?? 0) + 1 }), {});
  return NextResponse.json({ requeued, jobs, recovered, catchUp: { ...catchUp, counts } });
}
