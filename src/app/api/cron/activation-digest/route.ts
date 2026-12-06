import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { sendActivationDigest } from "@/lib/growth/activationDigest";
export const dynamic = "force-dynamic";

/** Daily owner email: new sign-ups of the last three days and which of them are stuck. */
export async function POST(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await sendActivationDigest());
}
