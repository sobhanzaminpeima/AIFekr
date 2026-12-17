export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { runRealEstateAutomations } from "@/lib/realEstate/automation";

// System crontab (e.g. every 15 minutes), shared-secret header like the other /api/cron routes.
// Creates internal CrmTasks only; it never sends a message.
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (process.env.REAL_ESTATE_KILL_SWITCH === "1") return NextResponse.json({ skipped: "kill_switch" });
  return NextResponse.json(await runRealEstateAutomations());
}
