export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { getMedicalFeatureConfig } from "@/lib/medical/config";
import { renderMedicalReportPdf } from "@/lib/medical/pdf";
import { MedicalReportSchema } from "@/lib/medical/schema";

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const cfg = await getMedicalFeatureConfig();
  if (!cfg.enabled) {
    return NextResponse.json({ error: "MEDICAL_FEATURE_DISABLED" }, { status: 503 });
  }

  try {
    const report = MedicalReportSchema.parse(await req.json());
    const pdfBuffer = await renderMedicalReportPdf(report);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="aifekr-medical-report-analysis.pdf"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "PDF_EXPORT_FAILED" }, { status: 400 });
  }
}
