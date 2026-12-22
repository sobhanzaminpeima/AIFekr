import { gatePlan } from "@/lib/utils/gatePlan";
/* eslint-disable @typescript-eslint/no-explicit-any */
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { generateMusic } from "@/lib/ai/replicate";
import { generateMusicElevenLabs } from "@/lib/ai/elevenlabs";
import { uploadWithRetry, getStorageKey } from "@/lib/storage/r2";
import { getAvailableCredits, chargeAndLog, refundCredits } from "@/lib/utils/teamCredits";
import { getLimitsForPlan } from "@/lib/utils/planLimits";
import { isFeatureEnabled, FEATURE_DISABLED_MESSAGE } from "@/lib/utils/featureToggles";
import { getCreditCosts } from "@/lib/utils/creditCosts";
import { trackProvider } from "@/lib/monitoring/providerHealth";
import { withGenerationTracking } from "@/lib/growth/generation";

const MUSIC_DURATIONS = [30, 60, 120];
type MusicDuration = 30 | 60 | 120;

async function handleMusicRequest(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  if (!(await isFeatureEnabled("music"))) {
    return NextResponse.json({ error: FEATURE_DISABLED_MESSAGE.music }, { status: 503 });
  }

  try {
    const { prompt, genre = "pop", duration: rawDuration = 30 } = await req.json();
    if (!prompt?.trim()) return NextResponse.json({ error: "توضیحات موزیک الزامی است" }, { status: 400 });
    // Price tiers are 30/60/120s; any other value used to be billed at a tier
    // while the provider was asked for the raw (possibly much longer) length.
    if (!MUSIC_DURATIONS.includes(rawDuration)) return NextResponse.json({ error: "Invalid music duration" }, { status: 400 });
    const duration = rawDuration as MusicDuration;

    const costs = await getCreditCosts();
    const creditCost = duration <= 30 ? costs.music_30s : duration <= 60 ? costs.music_60s : costs.music_120s;

    if ((await getAvailableCredits(user.id)) < creditCost) {
      return NextResponse.json({ error: `اعتبار کافی ندارید. نیاز به ${creditCost} اعتبار دارید` }, { status: 402 });
    }

    const planLimit = await getLimitsForPlan(gatePlan(user));
    if (planLimit.monthlyMusics !== -1) {
      if (planLimit.monthlyMusics === 0) {
        return NextResponse.json({ error: "تولید موزیک برای پلن شما در دسترس نیست" }, { status: 402 });
      }
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const monthlyMusics = await prisma.generatedMusic.count({ where: { userId: user.id, createdAt: { gte: monthStart } } });
      if (monthlyMusics >= planLimit.monthlyMusics) {
        return NextResponse.json({ error: `سقف ${planLimit.monthlyMusics} موزیک ماهانهٔ پلن شما تمام شد` }, { status: 402 });
      }
    }

    // ElevenLabs returns finished audio synchronously — try it first when
    // configured, since it needs no webhook/polling round-trip. Falls back
    // to the existing Replicate (async prediction) path on any failure.
    const fullPrompt = genre ? `${genre} music, ${prompt}` : prompt;
    let elevenLabsResult: Awaited<ReturnType<typeof generateMusicElevenLabs>> = null;
    try {
      elevenLabsResult = await trackProvider("elevenlabs-music", "موسیقی (ElevenLabs)", () => generateMusicElevenLabs({ prompt: fullPrompt, durationMs: duration * 1000 }));
    } catch (err) {
      console.warn("ElevenLabs music generation failed, falling back to Replicate:", err);
    }

    const charged = await chargeAndLog(user.id, creditCost, {
      type: "music",
      metadata: { provider: elevenLabsResult ? "elevenlabs" : "replicate", genre, duration },
      provider: elevenLabsResult ? "elevenlabs" : "replicate",
      mediaSeconds: duration,
    });
    if (!charged) {
      return NextResponse.json({ error: "اعتبار کافی ندارید" }, { status: 402 });
    }

    if (elevenLabsResult) {
      const music = await prisma.generatedMusic.create({
        data: { userId: user.id, prompt, genre, duration, url: "", credits: creditCost },
      });

      const key = getStorageKey(user.id, "music", `${music.id}.mp3`);
      let finalUrl: string;
      try {
        finalUrl = await uploadWithRetry(elevenLabsResult.buffer, key, elevenLabsResult.contentType);
      } catch (err) {
        await prisma.generatedMusic.updateMany({ where: { id: music.id, refunded: false }, data: { refunded: true } });
        await refundCredits(user.id, creditCost, undefined, { module: "music" });
        throw err;
      }

      await prisma.generatedMusic.update({ where: { id: music.id }, data: { url: finalUrl } });

      return NextResponse.json({ musicId: music.id, status: "succeeded", output: finalUrl, credits_used: creditCost });
    }

    // Credits were charged above; if the job can't even be started, give them back.
    let started: Awaited<ReturnType<typeof generateMusic>>;
    try {
      started = await trackProvider("replicate-music", "موسیقی (Replicate)", () => generateMusic({ prompt, genre, duration }));
    } catch (err) {
      await refundCredits(user.id, creditCost, undefined, { module: "music" });
      console.error("music generate start error:", err);
      return NextResponse.json({ error: "سرویس تولید موزیک در دسترس نیست. اعتبار شما برگشت داده شد." }, { status: 503 });
    }
    const { predictionId, status } = started;

    const music = await prisma.generatedMusic.create({
      data: {
        userId: user.id,
        prompt,
        genre,
        duration,
        url: predictionId,
        credits: creditCost,
      },
    });

    return NextResponse.json({ musicId: music.id, predictionId, status, credits_used: creditCost });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_CREDITS") {
      return NextResponse.json({ error: "اعتبار کافی نیست" }, { status: 402 });
    }
    console.error("music generate error:", err);
    return NextResponse.json({ error: "خطا در تولید موزیک" }, { status: 500 });
  }
}

// Activation measurement: music that finished at once is a confirmed result; a queued one is recorded by music/status.
export const POST = withGenerationTracking("music", handleMusicRequest, (b) => (b.status === "succeeded" && typeof b.musicId === "string" ? b.musicId : null));
