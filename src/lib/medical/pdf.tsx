import React from "react";
import path from "node:path";
import fs from "node:fs";
import { Document, Font, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import type { MedicalReport } from "./schema";
import { STATUS_BADGE_MAP } from "./schema";

let fontRegistered = false;
function ensureFont(): string {
  if (fontRegistered) return "Vazirmatn";
  const fontPath = path.join(process.cwd(), "public", "fonts", "Vazirmatn-Regular.ttf");
  if (fs.existsSync(fontPath)) {
    try {
      Font.register({
        family: "Vazirmatn",
        fonts: [
          { src: fontPath, fontWeight: 400 },
          { src: fontPath, fontWeight: 700 },
        ],
      });
      fontRegistered = true;
      return "Vazirmatn";
    } catch {
      return "Helvetica";
    }
  }
  return "Helvetica";
}

const styles = StyleSheet.create({
  page: { padding: 32, fontSize: 10, color: "#18181b" },
  header: { borderBottom: "2pt solid #FF6B00", paddingBottom: 10, marginBottom: 14 },
  brand: { fontSize: 14, fontWeight: "bold", color: "#FF6B00" },
  title: { fontSize: 16, fontWeight: "bold", marginTop: 4 },
  meta: { fontSize: 9, color: "#52525b", marginTop: 3 },
  urgent: { backgroundColor: "#fee2e2", border: "1pt solid #ef4444", padding: 10, marginBottom: 12, borderRadius: 4 },
  urgentTitle: { fontSize: 11, fontWeight: "bold", color: "#991b1b", marginBottom: 4 },
  section: { marginTop: 12 },
  h2: { fontSize: 12, fontWeight: "bold", color: "#18181b", borderBottom: "1pt solid #e4e4e7", paddingBottom: 3, marginBottom: 6 },
  p: { lineHeight: 1.5, marginBottom: 4 },
  tableRow: { flexDirection: "row", borderBottom: "0.5pt solid #e4e4e7", paddingVertical: 4 },
  tableHeader: { flexDirection: "row", backgroundColor: "#f4f4f5", borderBottom: "1pt solid #d4d4d8", paddingVertical: 5, fontWeight: "bold" },
  c1: { width: "26%", paddingHorizontal: 3 },
  c2: { width: "16%", paddingHorizontal: 3 },
  c3: { width: "20%", paddingHorizontal: 3 },
  c4: { width: "16%", paddingHorizontal: 3 },
  c5: { width: "22%", paddingHorizontal: 3 },
  footer: { position: "absolute", bottom: 20, left: 32, right: 32, fontSize: 8, color: "#71717a", borderTop: "0.5pt solid #e4e4e7", paddingTop: 6 },
});

/**
 * Generates an A4 AI Medical Report Analyst summary PDF.
 * Clearly labeled as AI-generated — never includes fake physician signatures,
 * stamps, medical licenses, or official diagnostic certificates.
 */
export async function renderMedicalReportPdf(report: MedicalReport): Promise<Buffer> {
  const family = ensureFont();
  const generatedAt = new Date().toISOString().slice(0, 10);
  const doc = (
    <Document>
      <Page size="A4" style={[styles.page, { fontFamily: family }]}>
        <View style={styles.header}>
          <Text style={styles.brand}>AIFekr — AI Medical Report Analyst</Text>
          <Text style={styles.title}>{report.document_type || "Medical Report Analysis"}</Text>
          <Text style={styles.meta}>
            Generated: {generatedAt} | Original report date: {report.report_date || "Not specified"} | Readability: {report.document_quality.readability}
          </Text>
          {report.patient_context.profile_label && (
            <Text style={styles.meta}>Patient profile: {report.patient_context.profile_label}</Text>
          )}
        </View>

        {report.urgent_findings.length > 0 && (
          <View style={styles.urgent}>
            <Text style={styles.urgentTitle}>Urgent Attention Required</Text>
            {report.urgent_findings.map((u, i) => (
              <Text key={i} style={styles.p}>- {u}</Text>
            ))}
          </View>
        )}

        {report.executive_summary && (
          <View style={styles.section}>
            <Text style={styles.h2}>Executive Summary</Text>
            <Text style={styles.p}>{report.executive_summary}</Text>
          </View>
        )}

        {report.measurements.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.h2}>Extracted Measurements</Text>
            <View style={styles.tableHeader} fixed>
              <Text style={styles.c1}>Test / Finding</Text>
              <Text style={styles.c2}>Result</Text>
              <Text style={styles.c3}>Ref. Range</Text>
              <Text style={styles.c4}>Status</Text>
              <Text style={styles.c5}>Note</Text>
            </View>
            {report.measurements.map((m, i) => (
              <View key={i} style={styles.tableRow} wrap={false}>
                <Text style={styles.c1}>{m.original_name}</Text>
                <Text style={styles.c2}>{`${m.original_value} ${m.unit}`.trim()}</Text>
                <Text style={styles.c3}>{m.reference_range || "—"}</Text>
                <Text style={styles.c4}>{STATUS_BADGE_MAP[m.status]?.en ?? m.status}</Text>
                <Text style={styles.c5}>{m.interpretation.slice(0, 110)}</Text>
              </View>
            ))}
          </View>
        )}

        {report.recommended_follow_up.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.h2}>Recommended Next Steps</Text>
            {report.recommended_follow_up.map((s, i) => (
              <Text key={i} style={styles.p}>- {s}</Text>
            ))}
          </View>
        )}

        {report.follow_up_questions.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.h2}>Questions for Your Physician</Text>
            {report.follow_up_questions.map((q, i) => (
              <Text key={i} style={styles.p}>{i + 1}. {q}</Text>
            ))}
          </View>
        )}

        {report.limitations.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.h2}>Limitations & Notes</Text>
            {report.limitations.map((l, i) => (
              <Text key={i} style={styles.p}>- {l}</Text>
            ))}
          </View>
        )}

        <Text style={styles.footer} fixed>
          AI-generated educational interpretation only — not a medical diagnosis, prescription, or official certificate. Always consult a qualified physician.
        </Text>
      </Page>
    </Document>
  );
  return Buffer.from(await renderToBuffer(doc));
}
