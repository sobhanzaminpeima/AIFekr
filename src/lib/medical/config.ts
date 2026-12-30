import { prisma } from "@/lib/db/prisma";

/**
 * Feature flag for AIFekr – AI Medical Report Analyst.
 * Kept OFF by default until clinical safety, privacy, and legal review are completed.
 * Can be enabled either via env `MEDICAL_REPORT_ANALYSIS_ENABLED=true` or via
 * `SiteSetting` key `medicalReportAnalysis` = `{"enabled":true,"persistentMemory":false}`.
 */
export const MEDICAL_SETTING_KEY = "medicalReportAnalysis";
export const MAX_MEDICAL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_MEDICAL_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "heic",
  "pdf",
]);
export const ALLOWED_MEDICAL_MIME_PREFIXES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
];

export interface MedicalFeatureConfig {
  enabled: boolean;
  persistentMemory: boolean;
  maxFileBytes: number;
  retentionDays: number;
}

export async function getMedicalFeatureConfig(): Promise<MedicalFeatureConfig> {
  const envEnabled = process.env.MEDICAL_REPORT_ANALYSIS_ENABLED === "true";
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: MEDICAL_SETTING_KEY },
      select: { value: true },
    });
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<MedicalFeatureConfig>;
      return {
        enabled: parsed.enabled === true || envEnabled,
        persistentMemory: parsed.persistentMemory === true,
        maxFileBytes: MAX_MEDICAL_FILE_BYTES,
        retentionDays:
          typeof parsed.retentionDays === "number" && parsed.retentionDays > 0
            ? Math.min(365, Math.floor(parsed.retentionDays))
            : 30,
      };
    }
  } catch {
    // Fail closed if setting lookup fails.
  }
  return {
    enabled: envEnabled,
    persistentMemory: false,
    maxFileBytes: MAX_MEDICAL_FILE_BYTES,
    retentionDays: 30,
  };
}
