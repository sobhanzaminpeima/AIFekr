export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";
import { settleBlupayPayment } from "@/lib/payment/blupaySettle";

/** The buyer's return from BluPay's page: re-checks the invoice with BluPay, then shows the order. */
export async function GET(req: NextRequest) {
  const id = new URL(req.url).searchParams.get("paymentId") || "";
  const app = publicAppUrl();
  const p = id ? await prisma.payment.findUnique({ where: { id }, select: { id: true, plan: true, entitlementSnapshot: true } }) : null;
  if (!p) return NextResponse.redirect(new URL("/payments", app));
  const outcome = await settleBlupayPayment(p.id).catch(() => "pending" as const);
  let fitness = p.plan.startsWith("FIT_");
  try { fitness ||= String(JSON.parse(p.entitlementSnapshot || "{}").returnPath || "").startsWith("/fitness"); } catch {}
  const url = new URL(`${fitness ? "/fitness/checkout" : "/checkout"}/${p.id}`, app);
  url.searchParams.set("crypto", outcome);
  return NextResponse.redirect(url);
}
