export const dynamic = "force-dynamic";
import { after, NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { recordInbound } from "@/lib/events/inbound";
import { drainInstagramJobs, enqueueInstagramEvents, type InstagramWebhookEntry } from "@/lib/instagram/webhookQueue";

// Meta's one-time webhook subscription check (GET with hub.mode=subscribe).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

function verifySignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.INSTAGRAM_APP_SECRET || "";
  if (!secret || !signatureHeader) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
  } catch {
    return false;
  }
}

/**
 * Meta expects a fast 200 and stops delivering to endpoints that are slow, so
 * the signed event is only written to the durable queue here. Sending happens
 * after the response; whatever a restart interrupts is picked up again by
 * /api/cron/instagram-comments.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!verifySignature(rawBody, req.headers.get("x-hub-signature-256"))) {
    await recordInbound({ source: "instagram", type: "invalid_signature", status: "rejected" });
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: { object?: string; entry?: InstagramWebhookEntry[] };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (payload.object !== "instagram") return NextResponse.json({ ok: true });

  // Not stored means not accepted: a 500 makes Meta deliver the event again.
  let queued: number;
  try {
    queued = await enqueueInstagramEvents(payload.entry || []);
  } catch (e) {
    console.error("instagram webhook could not be stored:", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "Event not stored" }, { status: 500 });
  }
  const accounts = (payload.entry || []).map((e) => e.id);
  if (queued) after(() => drainInstagramJobs({ accounts }).catch((e) => console.error("instagram queue error:", e)));
  return NextResponse.json({ ok: true });
}
