export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { voicePolicy } from "@/lib/voice-studio/config";

/**
 * Public price list of credit packs for the pricing page (visitors are not signed in yet).
 * Only what a price list shows: amount, Toman price, discount and badge. Buying still needs
 * an account and goes through the authenticated /api/credits/purchase.
 */
export async function GET() {
  const [tiers, voice] = await Promise.all([
    prisma.creditPricingTier.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, creditsAmount: true, priceToman: true, discountPercent: true, badge: true } }),
    voicePolicy().catch(() => null),
  ]);
  return NextResponse.json(
    { tiers, voice: voice ? { credits: voice.creditsPerInterval, seconds: voice.billingInterval } : null },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
