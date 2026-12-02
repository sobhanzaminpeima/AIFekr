export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { processOutbox } from "@/lib/realEstate/outbox";

// System crontab (every minute), shared-secret header like the other /api/cron routes.
// Only in-app notifications; it never sends an external message.
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (process.env.REAL_ESTATE_KILL_SWITCH === "1") return NextResponse.json({ skipped: "kill_switch" });
  return NextResponse.json(await processOutbox());
}
