export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { rateLimit } from "@/lib/utils/rateLimit";
import {
  MAX_MEDICAL_FILE_BYTES,
  getMedicalFeatureConfig,
} from "@/lib/medical/config";
import { analyzeMedicalReport, prepareMedicalFile } from "@/lib/medical/analyzer";

/**
 * Feature-flagged medical report analysis endpoint.
 * - Requires authentication & tenant isolation.
 * - Strips EXIF/GPS metadata from uploaded images.
 * - Never logs raw medical documents or patient identifiers.
 * - Never invents results when provider is unavailable.
 */
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) {
    return NextResponse.json({ error: "ORIGIN_FORBIDDEN" }, { status: 403 });
  }

  const cfg = await getMedicalFeatureConfig();
  if (!cfg.enabled) {
    return NextResponse.json(
      { error: "Medical report analysis is disabled pending safety review.", code: "MEDICAL_FEATURE_DISABLED" },
      { status: 503 },
    );
  }

  if (!rateLimit(`medical-analyze:${user.id}`, 10, 60_000).allowed) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    if (Number(req.headers.get("content-length") || 0) > MAX_MEDICAL_FILE_BYTES + 200_000) {
      return NextResponse.json({ error: "FILE_TOO_LARGE" }, { status: 413 });
    }
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "FILE_REQUIRED" }, { status: 400 });
    }

    const userMessage = String(form.get("message") || "").slice(0, 2000);
    const preferredLanguage = String(form.get("language") || "").slice(0, 8) || undefined;
    let patientContext: Record<string, unknown> | undefined;
    const rawCtx = form.get("patientContext");
    if (typeof rawCtx === "string" && rawCtx.trim()) {
      try {
        patientContext = JSON.parse(rawCtx);
      } catch {
        return NextResponse.json({ error: "INVALID_PATIENT_CONTEXT" }, { status: 400 });
      }
    }

    const prepared = await prepareMedicalFile(
      user.id,
      file.name,
      file.type,
      Buffer.from(await file.arrayBuffer()),
    );

    const result = await analyzeMedicalReport({
      userId: user.id,
      file: prepared,
      userMessage,
      preferredLanguage,
      patientContext: patientContext as Parameters<typeof analyzeMedicalReport>[0]["patientContext"],
    });

    return NextResponse.json(
      {
        report: result.report,
        cached: result.cached,
        metadataStripped: prepared.metadataStripped,
        providerUsed: result.providerUsed,
        aiGeneratedNotice:
          "AI-generated educational medical interpretation only — not a medical diagnosis, prescription, or substitute for a licensed physician.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    const code = e instanceof Error ? e.message : "ANALYSIS_FAILED";
    const status =
      code === "VISION_PROVIDER_UNAVAILABLE" || code === "VISION_PROVIDER_EMPTY_RESPONSE"
        ? 503
        : code === "FILE_TOO_LARGE"
          ? 413
          : 400;
    return NextResponse.json({ error: code }, { status });
  }
}
