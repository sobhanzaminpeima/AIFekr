export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getCreditCosts } from "@/lib/utils/creditCosts";
import { reserveToolCredits } from "@/lib/utils/toolCredits";
import { rateLimit } from "@/lib/utils/rateLimit";

const DEFAULT_STT_PER_MINUTE = 4;
const DEFAULT_STT_MIC = 2;
const DEFAULT_STT_MIN = 2;
const MAX_DURATION_SEC = 4 * 60 * 60; // 4 hours max single file

async function readSttPricing() {
  const costs = await getCreditCosts();
  const perMinute = Math.max(1, Number(costs.stt_per_minute ?? DEFAULT_STT_PER_MINUTE) || DEFAULT_STT_PER_MINUTE);
  const mic = Math.max(1, Number(costs.stt_mic ?? DEFAULT_STT_MIC) || DEFAULT_STT_MIC);
  const min = Math.max(1, Number(costs.stt_min ?? DEFAULT_STT_MIN) || DEFAULT_STT_MIN);
  return { perMinute, mic, min };
}

/**
 * Returns live admin-editable STT credit pricing and the signed-in user's balance.
 */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const [pricing, acct] = await Promise.all([
    readSttPricing(),
    prisma.user.findUnique({ where: { id: user.id }, select: { credits: true } }),
  ]);
  return NextResponse.json({
    ok: true,
    pricing,
    balance: acct?.credits ?? 0,
  });
}

/**
 * Atomically charges credits for speech-to-text / video-subtitle jobs through
 * AIFekr's standard credit ledger (reserveToolCredits / chargeAndLog).
 * Admin can adjust stt_per_minute / stt_mic / stt_min inside SiteSetting("creditCosts").
 */
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const rl = rateLimit(`voice-stt:${user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.", code: "RATE_LIMITED" }, { status: 429 });
  }

  let body: { mode?: string; durationSec?: number; requestId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
  }

  const mode = body.mode === "mic" ? "mic" : body.mode === "file" ? "file" : null;
  if (!mode) {
    return NextResponse.json({ error: "حالت نامعتبر است." }, { status: 400 });
  }

  const requestId = typeof body.requestId === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(body.requestId)
    ? `stt-${body.requestId}`
    : undefined;

  // Idempotency guard: if this exact requestId was already charged, don't double-charge.
  if (requestId) {
    const existing = await prisma.usageLog.findFirst({
      where: { userId: user.id, requestId },
      select: { credits: true },
    }).catch(() => null);
    if (existing) {
      const acct = await prisma.user.findUnique({ where: { id: user.id }, select: { credits: true } });
      return NextResponse.json({
        ok: true,
        alreadyCharged: true,
        creditsUsed: Math.abs(existing.credits),
        balance: acct?.credits ?? 0,
      });
    }
  }

  const pricing = await readSttPricing();
  let cost = pricing.mic;
  if (mode === "file") {
    const sec = Number(body.durationSec);
    if (!Number.isFinite(sec) || sec <= 0 || sec > MAX_DURATION_SEC) {
      return NextResponse.json({ error: "مدت زمان فایل صوتی نامعتبر است." }, { status: 400 });
    }
    const minutes = Math.max(1, Math.ceil(sec / 60));
    cost = Math.max(pricing.min, minutes * pricing.perMinute);
  }

  const charge = await reserveToolCredits(user.id, mode === "file" ? "stt.file" : "stt.mic", {
    cost,
    requestId,
  });
  if (!charge.ok) {
    return NextResponse.json(
      {
        error: `اعتبار شما کافی نیست (نیاز به ${cost} کردیت).`,
        code: "INSUFFICIENT_CREDITS",
        required: cost,
      },
      { status: 402 },
    );
  }

  const acct = await prisma.user.findUnique({ where: { id: user.id }, select: { credits: true } });
  return NextResponse.json({
    ok: true,
    creditsUsed: charge.credits,
    balance: acct?.credits ?? 0,
  });
}
