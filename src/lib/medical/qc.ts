import type { MedicalMeasurement, MedicalReport } from "./schema";

const BANNED_FABRICATION_PATTERNS = [
  /\b\d{1,3}\s*%\s*(?:chance|probability|risk)\s+of\s+(?:cancer|death|mortality|organ failure)/i,
  /\boverall health score\s*[:=]\s*\d+/i,
  /احتمال\s*سرطان\s*\d+\s*درصد/,
  /امتیاز\s*سلامت\s*کل\s*[:=]\s*\d+/,
];

/**
 * Independent post-analysis medical QC validator.
 * Checks for missing units, missing reference ranges, uncertain readings,
 * unsupported probabilities/scores, and potential urgent-flag mismatches.
 */
export function runMedicalQualityControl(report: MedicalReport): string[] {
  const flags: string[] = [...report.qc_flags];

  for (const m of report.measurements) {
    if (m.numeric_value !== null && !m.unit.trim()) {
      flags.push(`missing_unit:${m.original_name}`);
    }
    if (!m.reference_range.trim()) {
      flags.push(`missing_reference_range:${m.original_name}`);
    }
    if (m.extraction_confidence === "uncertain" || m.extraction_confidence === "low") {
      flags.push(`verify_measurement:${m.original_name}`);
    }
    if (m.status === "urgent" && !report.urgent_findings.length) {
      flags.push(`urgent_banner_missing:${m.original_name}`);
    }
    if (m.status === "normal" && m.reported_flag && /\b(high|low|critical|abnormal|h|l|\+)\b/i.test(m.reported_flag)) {
      flags.push(`flag_conflict:${m.original_name}`);
    }
  }

  const text = `${report.executive_summary}\n${report.markdown_report}`;
  for (const pat of BANNED_FABRICATION_PATTERNS) {
    if (pat.test(text)) flags.push("unsupported_probability_or_score_detected");
  }

  if (report.document_quality.prompt_injection_detected) {
    flags.push("prompt_injection_sanitized");
  }

  return Array.from(new Set(flags));
}

export interface ComparisonRow {
  measurement: string;
  previous: string;
  current: string;
  unit: string;
  change: string;
  percentChange: number | null;
  status: "compared" | "unit_mismatch" | "missing_numeric" | "new" | "resolved";
  interpretation: string;
}

export interface ComparisonResult {
  comparable: boolean;
  reason?: string;
  daysBetween: number | null;
  rows: ComparisonRow[];
  warnings: string[];
}

function normalizeUnit(u: string): string {
  return u.trim().toLowerCase().replace(/µ|μ/g, "u").replace(/\s+/g, "");
}

function normalizeName(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, " ").trim();
}

/**
 * Compares two verified medical reports belonging to the SAME confirmed patient.
 * Refuses to mix different patients and flags incompatible units rather than
 * computing misleading percentage changes.
 */
export function compareMedicalReports(
  previous: MedicalReport,
  current: MedicalReport,
  samePatientConfirmed: boolean,
): ComparisonResult {
  if (!samePatientConfirmed) {
    return {
      comparable: false,
      reason: "DIFFERENT_OR_UNCONFIRMED_PATIENT",
      daysBetween: null,
      rows: [],
      warnings: ["Cannot compare reports unless both are confirmed to belong to the same patient."],
    };
  }

  const warnings: string[] = [];
  let daysBetween: number | null = null;
  if (previous.report_date && current.report_date) {
    const t1 = Date.parse(previous.report_date);
    const t2 = Date.parse(current.report_date);
    if (Number.isFinite(t1) && Number.isFinite(t2)) {
      daysBetween = Math.round((t2 - t1) / 86_400_000);
      if (daysBetween < 0) {
        warnings.push("Previous report date is newer than current report date — verify order.");
      }
    }
  }

  const prevMap = new Map<string, MedicalMeasurement>();
  for (const m of previous.measurements) prevMap.set(normalizeName(m.standardized_name || m.original_name), m);
  const seen = new Set<string>();
  const rows: ComparisonRow[] = [];

  for (const cur of current.measurements) {
    const key = normalizeName(cur.standardized_name || cur.original_name);
    seen.add(key);
    const prev = prevMap.get(key);
    const label = cur.standardized_name || cur.original_name;

    if (!prev) {
      rows.push({
        measurement: label,
        previous: "—",
        current: `${cur.original_value} ${cur.unit}`.trim(),
        unit: cur.unit,
        change: "New",
        percentChange: null,
        status: "new",
        interpretation: "Not documented in previous report.",
      });
      continue;
    }

    if (normalizeUnit(prev.unit) !== normalizeUnit(cur.unit)) {
      warnings.push(`Unit mismatch for ${label}: ${prev.unit || "none"} vs ${cur.unit || "none"}`);
      rows.push({
        measurement: label,
        previous: `${prev.original_value} ${prev.unit}`.trim(),
        current: `${cur.original_value} ${cur.unit}`.trim(),
        unit: `${prev.unit} ≠ ${cur.unit}`,
        change: "Incompatible units",
        percentChange: null,
        status: "unit_mismatch",
        interpretation: "Verify laboratory units before comparing numerically.",
      });
      continue;
    }

    if (prev.numeric_value === null || cur.numeric_value === null) {
      rows.push({
        measurement: label,
        previous: `${prev.original_value} ${prev.unit}`.trim(),
        current: `${cur.original_value} ${cur.unit}`.trim(),
        unit: cur.unit,
        change: "Qualitative / unreadable",
        percentChange: null,
        status: "missing_numeric",
        interpretation: "One or both values are non-numeric or uncertain.",
      });
      continue;
    }

    const diff = Number((cur.numeric_value - prev.numeric_value).toFixed(4));
    const pct =
      prev.numeric_value !== 0
        ? Number((((cur.numeric_value - prev.numeric_value) / Math.abs(prev.numeric_value)) * 100).toFixed(1))
        : null;
    const sign = diff > 0 ? "+" : "";
    rows.push({
      measurement: label,
      previous: `${prev.original_value} ${prev.unit}`.trim(),
      current: `${cur.original_value} ${cur.unit}`.trim(),
      unit: cur.unit,
      change: `${sign}${diff}${pct !== null ? ` (${sign}${pct}%)` : ""}`,
      percentChange: pct,
      status: "compared",
      interpretation:
        prev.reference_range !== cur.reference_range
          ? "Reference range differs between labs — interpret in lab context."
          : diff === 0
            ? "Unchanged."
            : "Numerical change recorded — interpret clinically (decrease is not always improvement).",
    });
  }

  for (const [key, prev] of prevMap.entries()) {
    if (seen.has(key)) continue;
    rows.push({
      measurement: prev.standardized_name || prev.original_name,
      previous: `${prev.original_value} ${prev.unit}`.trim(),
      current: "—",
      unit: prev.unit,
      change: "Not repeated",
      percentChange: null,
      status: "resolved",
      interpretation: "Present in previous report only.",
    });
  }

  return { comparable: true, daysBetween, rows, warnings };
}
