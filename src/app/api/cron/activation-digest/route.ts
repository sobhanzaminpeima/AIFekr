import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cronAuth";
import { activationRows, sendActivationDigest } from "@/lib/growth/activationDigest";
export const dynamic = "force-dynamic";

/** Daily owner email: new sign-ups of the last three days and which of them are stuck. */
export async function POST(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await sendActivationDigest());
}

/** Preview without sending: the same rows the email would contain. */
export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rows = await activationRows();
  return NextResponse.json({ total: rows.length, byStatus: rows.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {}) });
}
