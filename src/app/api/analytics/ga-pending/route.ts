export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { pendingGaEvents } from "@/lib/analytics/gaOutbox";

const STAFF_ROLES = new Set(["ADMIN", "SUPER_ADMIN"]);

/**
 * GA4 outbox for the signed-in user: verified sign-up, first value and
 * successful payments that have not been handed to GA yet. The browser sends
 * them with the existing gtag (same GA client and session) and acknowledges
 * them via POST, so each is sent once. Staff accounts are internal traffic.
 */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  if (STAFF_ROLES.has(String(user.role))) return NextResponse.json({ events: [] }, { headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json({ events: await pendingGaEvents(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
}

