export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { getMedicalFeatureConfig } from "@/lib/medical/config";
import { compareMedicalReports } from "@/lib/medical/qc";
import { MedicalReportSchema } from "@/lib/medical/schema";

const CompareBodySchema = z.object({
  previous: MedicalReportSchema,
  current: MedicalReportSchema,
  samePatientConfirmed: z.boolean(),
});

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const cfg = await getMedicalFeatureConfig();
  if (!cfg.enabled) {
    return NextResponse.json({ error: "MEDICAL_FEATURE_DISABLED" }, { status: 503 });
  }

  try {
    const body = CompareBodySchema.parse(await req.json());
    const result = compareMedicalReports(
      body.previous,
      body.current,
      body.samePatientConfirmed,
    );
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "INVALID_COMPARISON_REQUEST" }, { status: 400 });
  }
}
