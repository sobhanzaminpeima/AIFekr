import { gatePlan } from "@/lib/utils/gatePlan";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { generateVideo as generateVideoQwen, generateVideoFromReference } from "@/lib/ai/qwen";
import { generateVideo as generateVideoReplicate } from "@/lib/ai/replicate";
import { isCustomProviderModel } from "@/lib/ai/customProviders";
import { startCustomVideoJob } from "@/lib/ai/customVideoProvider";
import { getCreditCosts } from "@/lib/utils/creditCosts";
import { getAvailableCredits, chargeAndLog } from "@/lib/utils/teamCredits";
import { getLimitsForPlan } from "@/lib/utils/planLimits";
import { isFeatureEnabled, FEATURE_DISABLED_MESSAGE } from "@/lib/utils/featureToggles";
import { trackProvider } from "@/lib/monitoring/providerHealth";
import { withGenerationTracking } from "@/lib/growth/generation";

const VIDEO_DURATIONS = [5, 10, 30];
type VideoDuration = 5 | 10 | 30;

async function generateVideo(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  if (!(await isFeatureEnabled("video"))) {
    return NextResponse.json({ error: FEATURE_DISABLED_MESSAGE.video }, { status: 503 });
  }

  // Referral-trial accounts (activated via /admin/invites with the "limited"
  // package) get everything except Video Generator and Website Designer --
  // see prisma schema's User.trialLimited comment for the full flag lifecycle.
  if (user.trialLimited) {
    return NextResponse.json({ error: "برای استفاده از این بخش باید اکانت خود را ارتقا دهید", requiresUpgrade: true }, { status: 403 });
  }

  try {
    const { prompt, duration: rawDuration = 5, ratio = "16:9", style = "واقعی", sourceImageUrl, provider = "qwen" } = await req.json();
    if (!prompt?.trim()) return NextResponse.json({ error: "توضیحات ویدیو الزامی است" }, { status: 400 });
    // Price tiers are 5/10/30s; any other value used to be billed at a tier
    // while the provider was asked for the raw (possibly much longer) length.
    if (!VIDEO_DURATIONS.includes(rawDuration)) return NextResponse.json({ error: "Invalid video duration" }, { status: 400 });
    const duration = rawDuration as VideoDuration;

    const costs = await getCreditCosts();
    const creditCost = duration <= 5 ? costs.video_5s : duration <= 10 ? costs.video_10s : costs.video_30s;

    if ((await getAvailableCredits(user.id)) < creditCost) {
      return NextResponse.json({ error: `اعتبار کافی ندارید. نیاز به ${creditCost} اعتبار دارید` }, { status: 402 });
    }

    const planLimit = await getLimitsForPlan(gatePlan(user));
    if (planLimit.monthlyVideos !== -1) {
      if (planLimit.monthlyVideos === 0) {
        return NextResponse.json({ error: "تولید ویدیو برای پلن شما در دسترس نیست" }, { status: 402 });
      }
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const monthlyVideos = await prisma.generatedVideo.count({ where: { userId: user.id, createdAt: { gte: monthStart } } });
      if (monthlyVideos >= planLimit.monthlyVideos) {
        return NextResponse.json({ error: `سقف ${planLimit.monthlyVideos} ویدیو ماهانهٔ پلن شما تمام شد` }, { status: 402 });
      }
    }

    // Image-to-video always goes through Replicate — Qwen's I2V endpoint isn't
    // wired up yet (see qwen.ts). Text-to-video respects the user's provider choice.
    // Admin-added custom providers (model string "custom:<id>") bypass the
    // built-in provider table and go through the generic async job-based
    // contract in customVideoProvider.ts — reference-image (image-to-video)
    // isn't part of that contract.
    const { predictionId, status } = isCustomProviderModel(provider)
      ? await startCustomVideoJob(provider.slice("custom:".length), prompt, { duration, ratio, style })
      : sourceImageUrl
      ? await trackProvider("qwen-video", "ویدیو (Qwen)", () => generateVideoFromReference({ prompt, duration, ratio, style, imageUrl: sourceImageUrl }))
      : provider === "replicate"
      ? await trackProvider("replicate-video", "ویدیو (Replicate)", () => generateVideoReplicate({ prompt, duration, ratio, style }))
      : await trackProvider("qwen-video", "ویدیو (Qwen)", () => generateVideoQwen({ prompt, duration, ratio, style }));

    // Charge immediately (the provider job is already running) together with
    // the usage row, so the two can't drift apart. A declined charge means a
    // concurrent request drained the balance after this one's pre-flight
    // check — the job is left to finish but nothing is saved, so it never
    // reaches the user's gallery uncharged.
    const charged = await chargeAndLog(user.id, creditCost, {
      type: "video",
      metadata: { predictionId, duration, ratio, style },
      provider: isCustomProviderModel(provider) ? provider.slice("custom:".length) : sourceImageUrl ? "qwen-video-i2v" : provider,
      mediaSeconds: duration,
    });
    if (!charged) {
      return NextResponse.json({ error: "اعتبار کافی ندارید" }, { status: 402 });
    }

    // Save with pending status
    const video = await prisma.generatedVideo.create({
      data: {
        userId: user.id,
        prompt,
        duration,
        url: predictionId, // temporarily store predictionId as url
        sourceImageUrl: sourceImageUrl || null,
        credits: creditCost,
      },
    });

    return NextResponse.json({ videoId: video.id, predictionId, status, credits_used: creditCost });
  } catch (err) {
    console.error("video generate error:", err);
    return NextResponse.json({ error: "خطا در تولید ویدیو" }, { status: 500 });
  }
}

// Activation measurement: a queued video only counts as started; video/status records its outcome.
export const POST = withGenerationTracking("video", generateVideo, () => null);
