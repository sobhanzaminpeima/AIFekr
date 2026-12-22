export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { recentNetUsage } from "@/lib/billing/netUsage";

/**
 * Itemised credit-consumption ledger for the signed-in user.
 *
 * The sibling `/api/user/usage` route only returns 30-day totals grouped by
 * type, and the credits page's "Transactions" list only ever read
 * `/api/user/payments` (purchases). So a user could watch their balance drop
 * by 4 per chat message with nothing anywhere in the product accounting for
 * where it went -- QA report 2026-09-15, finding U06. Amounts are net per job
 * and signed (positive = spent, negative = returned), from the same ledger as
 * the table above it on /credits.
 */

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const limitParam = parseInt(req.nextUrl.searchParams.get("limit") || "", 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), MAX_LIMIT) : DEFAULT_LIMIT;

  return NextResponse.json({ entries: await recentNetUsage(user.id, limit) });
}
