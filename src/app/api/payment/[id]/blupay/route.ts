export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { bankError } from "@/lib/payment/bankErrors";
import { blupayConfigured, startBlupayCheckout } from "@/lib/payment/blupay";
import { rateLimit } from "@/lib/utils/rateLimit";
import { logError } from "@/lib/logging/errorLog";

/** Pays one of the buyer's own pending orders with USDT (BluPay) instead of the bank transfer it was opened with. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await requireAuth(req);
  if (!user) return bankError(req, "Unauthorized", 401);
  if (!blupayConfigured()) return bankError(req, "Payment gateway unavailable", 503);
  if (!rateLimit(`blupay:${user.id}`, 10, 300000).allowed) return bankError(req, "Too many requests", 429);
  const p = await prisma.payment.findFirst({ where: { id, userId: user.id }, select: { id: true, status: true, gateway: true } });
  if (!p) return bankError(req, "Not found", 404);
  if (p.status !== "PENDING" || !["bank_transfer", "blupay"].includes(p.gateway)) return bankError(req, "Payment is processing", 409);
  try {
    return NextResponse.json(await startBlupayCheckout(p.id));
  } catch (e) {
    if (e instanceof Error && e.message === "RECEIPT_ALREADY_SENT") return bankError(req, "RECEIPT_ALREADY_SENT", 409);
    logError({ source: "/api/payment/[id]/blupay", error: e, userId: user.id });
    return bankError(req, "Payment gateway unavailable", 503);
  }
}
