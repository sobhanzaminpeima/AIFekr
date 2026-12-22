export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { netUsageByType } from "@/lib/billing/netUsage";
import { getWalletBalances } from "@/lib/utils/teamCredits";

/**
 * Phase 4 of the monetization overhaul: the user-facing "Usage & Credits"
 * dashboard the master prompt calls for. Reuses data that already exists
 * from Phase 1 (the credit ledger, netted per job) and Phase 2 (the three
 * wallets) rather than tracking anything new -- this route is a read-only
 * aggregation, not a new source of truth.
 */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // Net per kind of work: a voice reservation and its refund are one number, not two rows.
  const [wallets, breakdown] = await Promise.all([getWalletBalances(user.id), netUsageByType(user.id, since)]);

  const totalCreditsSpent30d = breakdown.reduce((sum, row) => sum + row.creditsSpent, 0);

  return NextResponse.json({ wallets, breakdown, totalCreditsSpent30d, sinceIso: since.toISOString() });
}
