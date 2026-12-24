export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { runTrialSms } from "@/lib/crm/trialSms";

/** Every 5 minutes: the automatic SMS of the free CRM trial. Does nothing while every one of them is off in /admin/sms. */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runTrialSms());
}
