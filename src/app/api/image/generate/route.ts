import { gatePlan } from "@/lib/utils/gatePlan";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getCreditCosts } from "@/lib/utils/creditCosts";
import { getAvailableCredits, chargeAndLog } from "@/lib/utils/teamCredits";
import { assertPublicHttpUrl } from "@/lib/net/safeUrl";
import { getLimitsForPlan } from "@/lib/utils/planLimits";
import * as qwen from "@/lib/ai/qwen";
import * as openaiImage from "@/lib/ai/openaiImage";
import * as falImage from "@/lib/ai/fal";
import { isCustomProviderModel } from "@/lib/ai/customProviders";
import { generateCustomImage } from "@/lib/ai/customImageProvider";
import { uploadWithRetry, storeRemoteFile, getStorageKey } from "@/lib/storage/r2";
import { isFeatureEnabled, FEATURE_DISABLED_MESSAGE } from "@/lib/utils/featureToggles";
import { maxReferenceImages } from "@/lib/constants/imageUploadLimits";
import { logError } from "@/lib/logging/errorLog";
import { trackProvider } from "@/lib/monitoring/providerHealth";
import { withGenerationTracking } from "@/lib/growth/generation";
import {ImageSafetyError} from '@/lib/ai/imageErrors';

// OpenAI (gpt-image) is preferred when configured — real credit was purchased
// for it — with Qwen kept as the fallback path exactly as qwen.ts documents.
// The user can also explicitly pick a provider (see /api/ai/image-providers
// for what's actually configured) — an unconfigured or unknown choice falls
// back to the same default logic as before.
const defaultProvider = openaiImage.isOpenAIImageAvailable ? openaiImage : qwen;
const defaultUsageModelTag = openaiImage.isOpenAIImageAvailable ? openaiImage.openAIImageModel : undefined;

function resolveProvider(requested: string | undefined) {
  if (requested === "openai" && openaiImage.isOpenAIImageAvailable) {
    return { provider: openaiImage, usageModelTag: openaiImage.openAIImageModel };
  }
  if (requested === "qwen" && qwen.isQwenImageAvailable) {
    return { provider: qwen, usageModelTag: undefined };
  }
  return { provider: defaultProvider, usageModelTag: defaultUsageModelTag };
}

// Safety valves specific to the OpenAI provider, since it draws down a real
// dollar balance rather than the app's internal credit currency. Both are
// env-configurable — defaults are conservative estimates and should be
// tuned once real per-image cost is visible in the OpenAI usage dashboard.
const OPENAI_IMAGE_DAILY_LIMIT_PER_USER = Number(process.env.OPENAI_IMAGE_DAILY_LIMIT_PER_USER || 5);
const OPENAI_IMAGE_MONTHLY_BUDGET_CAP = Number(process.env.OPENAI_IMAGE_MONTHLY_BUDGET_CAP || 200);

async function generateImage(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  if (!(await isFeatureEnabled("image"))) {
    return NextResponse.json({ error: FEATURE_DISABLED_MESSAGE.image }, { status: 503 });
  }

  try {
    const { prompt, style = "realistic", ratio = "1:1", quality = "standard", count = 1, sourceImageUrl, sourceImageUrls, provider: requestedProvider, kind = "standard" } = await req.json();

    if (!prompt?.trim()) return NextResponse.json({ error: "توضیحات تصویر الزامی است" }, { status: 400 });

    // `sourceImageUrls` (plural) is the current shape -- multiple reference
    // photos in one turn, e.g. two people for a "couple" prompt.
    // `sourceImageUrl` (singular) is kept working for any older caller.
    const refUrls: string[] = Array.isArray(sourceImageUrls) && sourceImageUrls.length > 0
      ? sourceImageUrls
      : sourceImageUrl ? [sourceImageUrl] : [];

    if (!Number.isInteger(count) || count < 1 || count > 4) {
      return NextResponse.json({ error: "Invalid image count" }, { status: 400 });
    }
    if (refUrls.some(url => typeof url !== "string" || url.length > 2048)) {
      return NextResponse.json({ error: "Invalid reference image" }, { status: 400 });
    }
    // Local development serves uploads from localhost, which the SSRF guard
    // (correctly) refuses; production references are always public URLs.
    try {
      if (process.env.NODE_ENV === "production") await Promise.all(refUrls.map(url => assertPublicHttpUrl(url)));
    } catch {
      return NextResponse.json({ error: "Reference image URL is not allowed" }, { status: 400 });
    }

    const maxRefs = maxReferenceImages(gatePlan(user));
    if (refUrls.length > maxRefs) {
      return NextResponse.json({ error: `پلن شما اجازهٔ حداکثر ${maxRefs} عکس مرجع را می‌دهد` }, { status: 402 });
    }

    const { provider, usageModelTag } = resolveProvider(requestedProvider);

    const costs = await getCreditCosts();
    const creditCost = (quality === "hd" ? costs.image_hd : costs.image_standard) * count;

    if ((await getAvailableCredits(user.id)) < creditCost) {
      return NextResponse.json({ error: `اعتبار کافی ندارید. نیاز به ${creditCost} اعتبار دارید` }, { status: 402 });
    }

    // Check monthly limit for the user's plan (admin-editable, /admin/usage — -1 means unlimited)
    const planLimit = await getLimitsForPlan(gatePlan(user));
    if (planLimit.monthlyImages !== -1) {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const monthlyImages = await prisma.generatedImage.count({ where: { userId: user.id, createdAt: { gte: monthStart } } });
      if (monthlyImages >= planLimit.monthlyImages) {
        return NextResponse.json({ error: `سقف ${planLimit.monthlyImages} تصویر ماهانهٔ پلن شما تمام شد` }, { status: 402 });
      }
    }

    // OpenAI-specific guardrails: per-customer daily cap + a global monthly
    // cap that protects the purchased OpenAI credit balance from a runaway bill.
    if (usageModelTag) {
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

      const [dailyUserCount, monthlyGlobalCount] = await Promise.all([
        prisma.usageLog.count({ where: { userId: user.id, type: "image", model: usageModelTag, createdAt: { gte: dayStart } } }),
        prisma.usageLog.count({ where: { type: "image", model: usageModelTag, createdAt: { gte: monthStart } } }),
      ]);

      if (dailyUserCount + count > OPENAI_IMAGE_DAILY_LIMIT_PER_USER) {
        return NextResponse.json({ error: `سقف روزانه ${OPENAI_IMAGE_DAILY_LIMIT_PER_USER} تصویر با هوش مصنوعی OpenAI تمام شد` }, { status: 402 });
      }
      if (monthlyGlobalCount + count > OPENAI_IMAGE_MONTHLY_BUDGET_CAP) {
        return NextResponse.json({ error: "سقف بودجهٔ ماهانهٔ OpenAI برای تولید تصویر تمام شد" }, { status: 402 });
      }
    }

    // Image-to-image when the user uploaded a reference photo, text-to-image otherwise.
    // Admin-added custom providers (model string "custom:<id>") bypass the
    // built-in provider table entirely and go through the generic
    // OpenAI-compatible /images/generations contract in customImageProvider.ts —
    // reference-image (image-to-image) isn't part of that contract.
    const isSafety = (e: unknown) => e instanceof ImageSafetyError;
    const run = (p: typeof provider) => trackProvider(p === openaiImage ? "openai-image" : "qwen-image", p === openaiImage ? "تصویر (OpenAI)" : "تصویر (Qwen)", async () => refUrls.length > 0
      ? p.generateImageFromReference({ prompt, style, ratio, count, imageUrls: refUrls })
      : quality === "hd" ? p.generateImagesHQ({ prompt, style, ratio, count }) : p.generateImages({ prompt, style, ratio, count }), isSafety);
    let usedProvider = provider === openaiImage ? "openai-image" : "qwen-image";
    const rawUrls = isCustomProviderModel(requestedProvider)
      ? await generateCustomImage(requestedProvider.slice("custom:".length), prompt, {
          n: count,
          size: ratio === "16:9" ? "1792x1024" : ratio === "9:16" ? "1024x1792" : "1024x1024",
        })
      : await run(provider).catch(async (e) => {
          // OpenAI refuses this server's region at times (403 unsupported_country) and can time out:
          // the same request then goes to Fal instead of failing. A safety refusal is not retried.
          if (e instanceof ImageSafetyError || provider !== openaiImage || !falImage.isFalImageAvailable || (e instanceof Error && /HTTP_4(00|01|02|29)$/.test(e.message))) throw e;
          console.warn("image: OpenAI failed, falling back to Fal:", e instanceof Error ? e.message : e);
          usedProvider = "fal-image";
          return trackProvider("fal-image", "تصویر (Fal)", async () => refUrls.length > 0
            ? falImage.generateImageFromReference({ prompt, style, ratio, count, imageUrls: refUrls })
            : falImage.generateImages({ prompt, style, ratio, count }), isSafety);
        });

    // Upload to R2 storage (base64 data URI decoded directly, remote URL fetched then uploaded)
    // Only a stored image counts as delivered, and only delivered images are charged.
    const stored = await Promise.all(
      rawUrls.map(async (url, i) => {
        try {
          // If it's already a placeholder, skip upload
          if (url.includes("placehold.co") || url.includes("picsum.photos")) return url;
          const key = getStorageKey(user.id, "image", `${i}.webp`);
          if (!url.startsWith("data:")) return await storeRemoteFile(url, key, "image/webp");
          const type = url.startsWith("data:image/png") ? "image/png" : url.startsWith("data:image/jpeg") ? "image/jpeg" : "image/webp";
          return await uploadWithRetry(Buffer.from(url.split(",")[1] || "", "base64"), key, type);
        } catch (e) {
          await logError({ source: "image:save", error: e, userId: user.id });
          return null;
        }
      })
    );
    const finalUrls = stored.filter((u): u is string => !!u);
    if (!finalUrls.length) {
      return NextResponse.json({ code: "IMAGE_NOT_SAVED", error: "تصویر ساخته شد ولی ذخیره نشد؛ کردیتی کم نشد. چند دقیقهٔ دیگر دوباره امتحان کنید." }, { status: 503 });
    }
    const unitCost = creditCost / count;
    const finalCost = Math.min(creditCost, Math.round(unitCost * finalUrls.length));

    // Rows first, charge second: a failure in between never leaves a paid image missing from the gallery.
    const saved = await prisma.$transaction(
      finalUrls.map((url) =>
        prisma.generatedImage.create({
          // GeneratedImage only has one sourceImageUrl column (predates
          // multi-reference support) -- first reference photo is stored for
          // the gallery preview; the full set matters only at generation
          // time, not afterward.
          data: { userId: user.id, prompt, style, url, sourceImageUrl: refUrls[0] || null, credits: Math.round(unitCost), kind: kind === "character_sheet" ? "character_sheet" : "standard" },
        })
      )
    );
    const discard = () => prisma.generatedImage.deleteMany({ where: { id: { in: saved.map((s) => s.id) } } });

    // Charge + usage row in one transaction. The images are already
    // generated at this point, so a declined charge here means a concurrent
    // request drained the balance after this one's pre-flight check —
    // surface it rather than handing over free generations.
    const charged = await chargeAndLog(user.id, finalCost, {
      type: "image",
      model: usageModelTag,
      metadata: { style, ratio, quality, count: finalUrls.length },
      provider: usedProvider,
      mediaSeconds: finalUrls.length,
    }).catch(async (e) => { await discard(); throw e; });
    if (!charged) {
      await discard();
      return NextResponse.json({ error: "اعتبار کافی ندارید" }, { status: 402 });
    }

    return NextResponse.json({ images: saved, credits_used: finalCost });
  } catch (err) {
    if(err instanceof ImageSafetyError)return NextResponse.json({code:'IMAGE_SAFETY_REJECTED',error:'درخواست تصویر توسط بررسی ایمنی سرویس پذیرفته نشد؛ متن یا تصویر مرجع را بررسی کنید. کردیتی کسر نشده است.'},{status:400});
    if (err instanceof Error && err.message === "INSUFFICIENT_CREDITS") {
      return NextResponse.json({ error: "اعتبار کافی نیست" }, { status: 402 });
    }
    console.error("image generate error:", err);
    return NextResponse.json({ error: "خطا در تولید تصویر" }, { status: 500 });
  }
}

// Activation measurement: a saved image is a confirmed result.
export const POST = withGenerationTracking("image", generateImage, (b) => (Array.isArray(b.images) && typeof (b.images[0] as { id?: unknown } | undefined)?.id === "string" ? (b.images[0] as { id: string }).id : null));
