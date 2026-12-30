import { z } from "zod";

export const DocumentKindSchema = z.enum([
  "written_medical_report",
  "raw_diagnostic_image",
  "laboratory_results_table",
  "prescription",
  "mixed_medical_document",
  "non_medical",
]);

export const MedicalModuleSchema = z.enum([
  "cbc",
  "kidney",
  "liver",
  "metabolic",
  "thyroid",
  "vitamins",
  "radiology_ultrasound",
  "urology",
  "cardiovascular",
  "pregnancy_womens",
  "pathology_oncology",
  "general_medical",
]);

export const MeasurementStatusSchema = z.enum([
  "normal",
  "mild_deviation",
  "evaluation_needed",
  "urgent",
  "unreadable",
]);

export const ExtractionConfidenceSchema = z.enum([
  "high",
  "medium",
  "low",
  "uncertain",
]);

export const MedicalMeasurementSchema = z.object({
  original_name: z.string(),
  standardized_name: z.string(),
  original_value: z.string(),
  numeric_value: z.number().nullable(),
  unit: z.string(),
  reference_range: z.string(),
  reference_source: z.string(),
  reported_flag: z.string(),
  status: MeasurementStatusSchema.default("normal"),
  interpretation: z.string(),
  extraction_confidence: ExtractionConfidenceSchema,
  source_page: z.number().int().positive().nullable(),
  source_text: z.string(),
});

export const VerifiedReferenceSchema = z.object({
  title: z.string(),
  organization: z.string(),
  publication_date: z.string().nullable(),
  version: z.string().nullable(),
  url: z.string().url(),
  retrieved_at: z.string(),
  supporting_passage: z.string(),
});

export const PossibleExplanationSchema = z.object({
  explanation: z.string(),
  supporting_evidence: z.string(),
  missing_information: z.string(),
});

export const MedicalReportSchema = z.object({
  document_kind: DocumentKindSchema,
  document_type: z.string(),
  document_language: z.string(),
  report_date: z.string().nullable(),
  modules_activated: z.array(MedicalModuleSchema).default(["general_medical"]),
  patient_context: z.object({
    profile_label: z.string().nullable().default(null),
    age: z.number().nonnegative().nullable().default(null),
    sex: z.enum(["female", "male", "other"]).nullable().default(null),
    pregnancy_status: z.enum(["pregnant", "not_pregnant", "unknown"]).nullable().default(null),
    known_conditions: z.array(z.string()).default([]),
    current_medications: z.array(z.string()).default([]),
    reported_symptoms: z.array(z.string()).default([]),
  }),
  document_quality: z.object({
    readability: z.enum(["clear", "moderate", "poor", "unreadable"]),
    missing_pages: z.boolean().default(false),
    uncertain_fields: z.array(z.string()).default([]),
    prompt_injection_detected: z.boolean().default(false),
  }),
  measurements: z.array(MedicalMeasurementSchema).default([]),
  reported_findings: z.array(z.string()).default([]),
  reported_impression: z.array(z.string()).default([]),
  possible_explanations: z.array(PossibleExplanationSchema).default([]),
  urgent_findings: z.array(z.string()).default([]),
  recommended_follow_up: z.array(z.string()).default([]),
  limitations: z.array(z.string()).default([]),
  follow_up_questions: z.array(z.string()).default([]),
  verified_references: z.array(VerifiedReferenceSchema).default([]),
  qc_flags: z.array(z.string()).default([]),
  executive_summary: z.string().default(""),
  markdown_report: z.string().default(""),
});

export type DocumentKind = z.infer<typeof DocumentKindSchema>;
export type MedicalModule = z.infer<typeof MedicalModuleSchema>;
export type MeasurementStatus = z.infer<typeof MeasurementStatusSchema>;
export type MedicalMeasurement = z.infer<typeof MedicalMeasurementSchema>;
export type MedicalReport = z.infer<typeof MedicalReportSchema>;

export const STATUS_BADGE_MAP: Record<
  MeasurementStatus,
  { emoji: string; fa: string; en: string }
> = {
  normal: { emoji: "🟢", fa: "در محدوده مرجع / اطمینان‌بخش", en: "Within reference range" },
  mild_deviation: { emoji: "🟡", fa: "انحراف خفیف / نیازمند زمینه", en: "Mild deviation" },
  evaluation_needed: { emoji: "🟠", fa: "نیازمند بررسی پزشکی", en: "Requires medical evaluation" },
  urgent: { emoji: "🔴", fa: "بالقوه اورژانسی", en: "Potentially urgent" },
  unreadable: { emoji: "⚪", fa: "اطلاعات ناقص یا ناخوانا", en: "Insufficient / unreadable" },
};
