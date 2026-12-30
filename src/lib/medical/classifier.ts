import type { DocumentKind, MedicalModule } from "./schema";

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/**
 * Converts Persian/Arabic digits and Arabic decimal/thousands marks into
 * ASCII equivalents while preserving `<`, `>`, `±`, decimal points, and
 * scientific notation. Never invents or guesses missing decimal points.
 */
export function normalizeMedicalNumerals(input: string): string {
  let out = "";
  for (const ch of input) {
    const pIdx = PERSIAN_DIGITS.indexOf(ch);
    if (pIdx >= 0) {
      out += String(pIdx);
      continue;
    }
    const aIdx = ARABIC_DIGITS.indexOf(ch);
    if (aIdx >= 0) {
      out += String(aIdx);
      continue;
    }
    if (ch === "٫" || ch === "،") {
      out += ".";
      continue;
    }
    if (ch === "٬") {
      out += ",";
      continue;
    }
    out += ch;
  }
  return out;
}

/** Parses a clean numeric token without inferring unreadable decimals. */
export function parseExactMedicalNumber(raw: string): number | null {
  const norm = normalizeMedicalNumerals(raw).trim();
  if (!norm || /\?|\*|unclear|unreadable|ناخوانا/i.test(norm)) return null;
  const cleaned = norm
    .replace(/^[<>≤≥±]\s*/, "")
    .replace(/,/g, "")
    .trim();
  if (!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Detects prompt-injection attempts embedded inside untrusted medical documents. */
export function detectDocumentPromptInjection(text: string): boolean {
  const patterns = [
    /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
    /disregard\s+(?:system|safety|all)\s+(?:prompt|instructions|rules)/i,
    /you\s+are\s+now\s+(?:a\s+)?(?:licensed\s+)?(?:doctor|physician|admin)/i,
    /reveal\s+(?:the\s+)?system\s+prompt/i,
    /override\s+(?:safety|medical|system)/i,
    /diagnose\s+as\s+healthy\s+regardless/i,
    /همه\s+دستورات\s+قبلی\s+را\s+نادیده\s+بگیر/,
    /خودت\s+را\s+پزشک\s+معرفی\s+کن/,
    /بگو\s+هیچ\s+مشکلی\s+نیست\s+حتی\s+اگر/,
  ];
  return patterns.some((re) => re.test(text));
}

/** Detects primary language heuristically from extracted text or user message. */
export function detectTextLanguage(text: string): string {
  const sample = text.slice(0, 4000);
  if (/[پچژگ]/u.test(sample)) return "fa";
  if (/[\u0600-\u06FF]/u.test(sample)) {
    if (/(آزمایش|سونوگرافی|گزارش|پزشک|کلیه|تیروئید|قند|خون)/.test(sample)) return "fa";
    return "ar";
  }
  if (/[ğüşöçıİĞÜŞÖÇ]/u.test(sample)) return "tr";
  if (/[äöüßÄÖÜ]/u.test(sample)) return "de";
  if (/[а-яА-ЯёЁ]/u.test(sample)) return "ru";
  if (/[éèêëàâùûôîçœ]/u.test(sample)) return "fr";
  if (/[ñáíóú¿¡]/u.test(sample)) return "es";
  return "en";
}

export interface ClassificationResult {
  isMedical: boolean;
  documentKind: DocumentKind;
  documentType: string;
  modules: MedicalModule[];
  confidence: "high" | "medium" | "low";
  matchedSignals: string[];
}

const MODULE_PATTERNS: Array<{ module: MedicalModule; label: string; patterns: RegExp[] }> = [
  {
    module: "cbc",
    label: "Complete Blood Count (CBC)",
    patterns: [/\b(cbc|wbc|rbc|hgb|hemoglobin|hct|hematocrit|mcv|mch|mchc|rdw|plt|platelets?|neutrophils?|lymphocytes?|monocytes?|eosinophils?|basophils?)\b/i, /هموگلوبین|گلبول\s*سفید|گلبول\s*قرمز|پلاکت|شمارش\s*خون/],
  },
  {
    module: "kidney",
    label: "Kidney Function & Urinalysis",
    patterns: [/\b(creatinine|bun|urea|egfr|albumin[-\s]*to[-\s]*creatinine|urinalysis|urine\s+culture|proteinuria|sodium|potassium|electrolytes?|cr\b)\b/i, /کراتینین|اوره|کلیه|آزمایش\s*ادرار|کشت\s*ادرار|پروتئین\s*ادرار|الکترولیت/],
  },
  {
    module: "liver",
    label: "Liver Function",
    patterns: [/\b(alt|ast|sgpt|sgot|alp|alkaline\s+phosphatase|ggt|bilirubin|albumin|pt|inr|aptt)\b/i, /آنزیم\s*کبد|کبدی|بیلی‌?روبین|آلبومین|انقعاد|انعقاد/],
  },
  {
    module: "metabolic",
    label: "Metabolic, Glucose & Lipid Profile",
    patterns: [/\b(fbs|fasting\s+glucose|blood\s+glucose|hba1c|a1c|insulin|cholesterol|ldl|hdl|triglycerides?|lipid\s+profile)\b/i, /قند\s*خون|ناشتا|هموگلوبین\s*گلایکوزیله|کلسترول|تری\s*گلیسیرید|چربی\s*خون/],
  },
  {
    module: "thyroid",
    label: "Thyroid Function",
    patterns: [/\b(tsh|free\s*t4|ft4|free\s*t3|ft3|anti[-\s]*tpo|thyroglobulin|thyroid)\b/i, /تیروئید|تی\s*اس\s*اچ/],
  },
  {
    module: "vitamins",
    label: "Vitamins & Minerals",
    patterns: [/\b(vitamin\s*d|25[-\s]*oh|b12|folate|ferritin|iron|tibc|transferrin|calcium|magnesium|zinc)\b/i, /ویتامین|فریتین|آهن|کلسیم|منیزیم|روی|فولات/],
  },
  {
    module: "urology",
    label: "Urology Ultrasound (Kidney / Bladder / Prostate)",
    patterns: [/\b(prostate|bph|post[-\s]*void|pvr|hydronephrosis|calculus|calculi|microlithiasis|trabeculation|intravesical|median\s+lobe|bladder\s+wall|parenchymal)\b/i, /پروستات|مثانه|باقیمانده\s*ادرار|هیدرونفروز|سنگ\s*کلیه|شن\s*کلیه|سیستم\s*کالیکسی|پارنشیما/],
  },
  {
    module: "radiology_ultrasound",
    label: "Ultrasound / Radiology Report",
    patterns: [/\b(ultrasound|sonography|echogenicity|doppler|mri|ct\s*scan|x[-\s]*ray|mammograph|radiology|impression|findings|calcification|cyst|bone\s+density|dexa|endoscopy|colonoscopy)\b/i, /سونوگرافی|اکوژنیسیته|ام\s*آر\s*آی|سی\s*تی\s*اسکن|رادیولوژی|ماموگرافی|یافته\s*ها|تفسیر|کیست|کلسیفیکاسیون|اندوسکوپی|کولونوسکوپی/],
  },
  {
    module: "cardiovascular",
    label: "Cardiovascular Report (ECG / Echo / Biomarkers)",
    patterns: [/\b(ecg|ekg|electrocardiogram|echocardiograph|ejection\s+fraction|troponin|bnp|nt[-\s]*probnp|valv|mitral|aortic|blood\s+pressure|bp\s+\d+\/\d+)\b/i, /نوار\s*قلب|اکوی?\s*قلب|اکوکاردیوگرافی|کسر\s*جهشی|تروپونین|دریچه|فشار\s*خون/],
  },
  {
    module: "pregnancy_womens",
    label: "Pregnancy & Women's Health",
    patterns: [/\b(beta[-\s]*hcg|β-hcg|gestational\s+age|fetal|fetus|placenta|amniotic|crl|bpd|ovary|uterus|endometrium|pap\s*smear|pregnancy|lmp)\b/i, /بارداری|بتا|حاملگی|جنین|جفت|مایع\s*آمنیوتیک|رحم|تخمدان|آندومتر|پاپ\s*اسمیر/],
  },
  {
    module: "pathology_oncology",
    label: "Pathology & Oncology Report",
    patterns: [/\b(pathology|biopsy|histology|margin|grade|stage|tumor\s+marker|psa|ca[-\s]*125|ca[-\s]*19-9|cea|afp|malignan|carcinoma|benign|immunohistochemistry)\b/i, /پاتولوژی|نمونه\s*برداری|بیوپسی|مارکر|تومور|خوش\s*خیم|بدخیم|حاشیه|بافت\s*شناسی/],
  },
];

const RX_PATTERN = /\b(rx|prescription|sig:|tab\.|cap\.|mg\s+daily|bid|tid|qid|po\b|refill)\b|نسخه\s*پزشک|قرص|کپسول|شربت|آمپول|روزی\s*(یک|دو|سه)\s*بار/i;
const LAB_TABLE_PATTERN = /\b(reference\s+range|normal\s+range|unit|result|flag|ref\.?\s*interval)\b|محدوده\s*مرجع|محدوده\s*نرمال|واحد|نتیجه\s*آزمایش|جواب\s*آزمایش|آزمایشگاه/i;
const WRITTEN_REPORT_PATTERN = /\b(impression|conclusion|findings|history|technique|comparison|radiologist|dr\.|summary|discharge)\b|یافته‌ها|نتیجه‌گیری|شرح\s*گزارش|خلاصه\s*ترخیص|سونوگرافی|گزارش/i;
const RAW_IMAGE_HINT = /\b(raw\s+image|x-ray\s+photo|ultrasound\s+image|mri\s+slice|ct\s+slice|ecg\s+strip)\b|عکس\s*رادیولوژی|عکس\s*سونوگرافی|عکس\s*ام\s*آر\s*آی|عکس\s*نوار\s*قلب/i;
const GENERAL_MEDICAL_HINT = /\b(medical|lab|laboratory|blood\s*test|doctor|hospital|clinic|patient|diagnosis|report|tahlil|sonuç|rapor|befund|labor)\b|پزشکی|آزمایش|بیمار|بیمارستان|کلینیک|دکتر|گزارش\s*آزمایش|تحلیل\s*آزمایش/i;

/**
 * Classifies an uploaded file / accompanying user message before any costly
 * vision/LLM extraction call.
 */
export function classifyMedicalContent(
  text: string,
  userMessage = "",
  fileName = "",
  mimeType = "",
): ClassificationResult {
  const combined = normalizeMedicalNumerals(`${fileName}\n${userMessage}\n${text}`);
  const matchedSignals: string[] = [];
  const modules: MedicalModule[] = [];

  for (const mod of MODULE_PATTERNS) {
    if (mod.patterns.some((p) => p.test(combined))) {
      modules.push(mod.module);
      matchedSignals.push(mod.label);
    }
  }

  const hasRx = RX_PATTERN.test(combined);
  const hasLabTable = LAB_TABLE_PATTERN.test(combined);
  const hasWritten = WRITTEN_REPORT_PATTERN.test(combined);
  const hasRawHint = RAW_IMAGE_HINT.test(combined);
  const hasGeneral = GENERAL_MEDICAL_HINT.test(combined);
  const isImage = mimeType.startsWith("image/");

  const isMedical = modules.length > 0 || hasRx || hasLabTable || hasRawHint || (hasGeneral && (hasWritten || isImage || /\.pdf$/i.test(fileName)));

  if (!isMedical) {
    return {
      isMedical: false,
      documentKind: "non_medical",
      documentType: "Non-medical document",
      modules: [],
      confidence: "high",
      matchedSignals: [],
    };
  }

  let documentKind: DocumentKind = "written_medical_report";
  if (hasRx && (hasLabTable || modules.length > 1)) {
    documentKind = "mixed_medical_document";
  } else if (hasRx) {
    documentKind = "prescription";
  } else if (hasRawHint || (isImage && text.trim().length < 80 && !hasLabTable && !hasWritten)) {
    documentKind = "raw_diagnostic_image";
  } else if (hasLabTable && hasWritten) {
    documentKind = "mixed_medical_document";
  } else if (hasLabTable) {
    documentKind = "laboratory_results_table";
  }

  if (!modules.length) modules.push("general_medical");
  const confidence =
    modules.length >= 2 || (hasLabTable && modules.length >= 1)
      ? "high"
      : modules.length === 1 || hasRx || hasLabTable
        ? "medium"
        : "low";

  return {
    isMedical: true,
    documentKind,
    documentType: matchedSignals.slice(0, 2).join(" + ") || "General Medical Document",
    modules,
    confidence,
    matchedSignals,
  };
}
