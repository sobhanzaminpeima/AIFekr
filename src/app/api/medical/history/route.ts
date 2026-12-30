export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { clearUserMedicalCache } from "@/lib/medical/analyzer";
import { getMedicalFeatureConfig } from "@/lib/medical/config";

/**
 * Ephemeral privacy-first medical session history control.
 * Persistent medical storage stays OFF by default until explicit user consent
 * and legal/privacy review are completed.
 */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const cfg = await getMedicalFeatureConfig();
  return NextResponse.json(
    {
      persistentMemory: cfg.persistentMemory,
      retentionDays: cfg.retentionDays,
      reports: [],
      notice:
        "Ephemeral mode active: medical documents are processed in memory and not stored permanently without explicit consent.",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const removed = clearUserMedicalCache(user.id);
  return NextResponse.json(
    { deleted: true, cacheEntriesCleared: removed },
    { headers: { "Cache-Control": "no-store" } },
  );
}
