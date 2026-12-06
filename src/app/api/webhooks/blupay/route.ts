export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { verifyBlupaySignature } from "@/lib/payment/blupay";
import { settleBlupayPayment } from "@/lib/payment/blupaySettle";
import { logError } from "@/lib/logging/errorLog";

/**
 * BluPay invoice webhook. The signature proves the call came from BluPay; the order is still
 * settled only from BluPay's API record of the invoice (see settleBlupayPayment), so a replayed
 * or reordered event can never grant anything twice or out of order.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyBlupaySignature(raw, req.headers.get("x-blupay-timestamp"), req.headers.get("x-blupay-signature"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  let event: { event_id?: string; data?: { order_id?: string; invoice_link?: string } };
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const headerId = req.headers.get("x-blupay-event-id");
  if (headerId && event.event_id && headerId !== event.event_id) return NextResponse.json({ error: "event mismatch" }, { status: 400 });
  const orderId = event.data?.order_id;
  if (!orderId) return NextResponse.json({ ok: true });
  try {
    await settleBlupayPayment(orderId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError({ source: "/api/webhooks/blupay", error: err });
    return NextResponse.json({ error: "retry" }, { status: 503 });
  }
}
