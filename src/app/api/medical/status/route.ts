export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import {
  ALLOWED_MEDICAL_EXTENSIONS,
  MAX_MEDICAL_FILE_BYTES,
  getMedicalFeatureConfig,
} from "@/lib/medical/config";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const cfg = await getMedicalFeatureConfig();
  return NextResponse.json(
    {
      enabled: cfg.enabled,
      persistentMemory: cfg.persistentMemory,
      maxFileBytes: MAX_MEDICAL_FILE_BYTES,
      supportedExtensions: Array.from(ALLOWED_MEDICAL_EXTENSIONS),
      visionConfigured: Boolean(process.env.OPENAI_API_KEY),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
