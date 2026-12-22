export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getPredictionStatus } from "@/lib/ai/replicate";
import { logError } from "@/lib/logging/errorLog";
import { storeRemoteFile, getStorageKey } from "@/lib/storage/r2";
import { refundCredits } from "@/lib/utils/teamCredits";
import { recordGenerationFailed, recordGenerationSucceeded } from "@/lib/growth/generation";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const predictionId = new URL(req.url).searchParams.get("predictionId");
  const musicId = new URL(req.url).searchParams.get("musicId");

  if (!predictionId) return NextResponse.json({ error: "predictionId required" }, { status: 400 });

  const { status, output, error } = await getPredictionStatus(predictionId);

  if (status === "succeeded" && output && musicId) {
    let finalUrl = Array.isArray(output) ? output[0] : output;
    try {
      if (!finalUrl.includes("placehold.co")) {
        finalUrl = await storeRemoteFile(finalUrl, getStorageKey(user.id, "music", `${musicId}.mp3`), "audio/mpeg");
      }
    } catch (e) { await logError({ source: "music:save", error: e, userId: user.id }); /* the provider's own link still works for now */ }

    await prisma.generatedMusic.updateMany({
      where: { id: musicId, userId: user.id },
      data: { url: finalUrl },
    });
    await recordGenerationSucceeded(user.id, "music", musicId);

    return NextResponse.json({ status, output: finalUrl });
  }

  if ((status === "failed" || status === "canceled") && musicId) {
    await recordGenerationFailed(user.id, "music", "provider", musicId);
    // Credits were charged up-front in generate/route.ts before the async
    // job's outcome was known — refund now that it's terminally failed.
    // Same idempotency trick as video/status: `refunded: false` in the where
    // clause means repeated polls can only ever refund once.
    const { count } = await prisma.generatedMusic.updateMany({
      where: { id: musicId, userId: user.id, refunded: false },
      data: { refunded: true },
    });
    if (count > 0) {
      const music = await prisma.generatedMusic.findUnique({ where: { id: musicId }, select: { credits: true } });
      if (music) await refundCredits(user.id, music.credits, undefined, { module: "music" });
    }
  }

  return NextResponse.json({ status, output, error });
}
