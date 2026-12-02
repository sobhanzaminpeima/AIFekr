/**
 * Real Estate OS — Smart Import persistence (paste → private review batch). Pure parsing lives in ./smartImport.ts.
 * A pasted text becomes an ImportBatch (kind "smart_text", status "review") with one ImportBatchRow per candidate
 * (action "pending", raw = candidate JSON with evidence). Nothing is created in the catalog, CRM or properties here:
 * candidates wait for a human decision. Batches are private to the business; the same text pasted twice in the
 * same business returns the existing batch (idempotency key = parser version + source hash).
 */
import { prisma } from "@/lib/db/prisma";
import { extractFromText, MAX_TEXT_CHARS, type CandidateUnit } from "./smartImport";

export const SMART_TEXT_KIND = "smart_text";

export type CreateTextImportResult =
  | { ok: true; batchId: string; replayed: boolean; candidates: number; warnings: string[] }
  | { ok: false; code: "RE_EMPTY" | "RE_TEXT_TOO_LARGE" };

export async function createTextImport(input: { businessId: string; userId: string; text: string; fileName?: string | null }): Promise<CreateTextImportResult> {
  const text = input.text ?? "";
  if (!text.trim()) return { ok: false, code: "RE_EMPTY" };
  if (text.length > MAX_TEXT_CHARS) return { ok: false, code: "RE_TEXT_TOO_LARGE" };

  const extraction = extractFromText(text);
  const idempotencyKey = `smart:${extraction.parserVersion}:${extraction.sourceHash}`;
  const { businessId } = input;
  const existing = async () => prisma.importBatch.findUnique({ where: { businessId_idempotencyKey: { businessId, idempotencyKey } }, select: { id: true, totalRows: true, summary: true } });
  const replay = (b: { id: string; totalRows: number; summary: string | null }): CreateTextImportResult =>
    ({ ok: true, batchId: b.id, replayed: true, candidates: b.totalRows, warnings: parseSummary(b.summary).warnings });

  const prior = await existing();
  if (prior) return replay(prior);

  try {
    const batch = await prisma.$transaction(async (tx) => {
      const b = await tx.importBatch.create({
        data: {
          businessId, userId: input.userId, kind: SMART_TEXT_KIND, status: "review", idempotencyKey,
          fileName: input.fileName ? String(input.fileName).slice(0, 200) : null, fileHash: extraction.sourceHash,
          totalRows: extraction.candidates.length,
          summary: JSON.stringify({ parserVersion: extraction.parserVersion, warnings: extraction.warnings, blocks: extraction.blocks }),
        },
      });
      if (extraction.candidates.length) {
        await tx.importBatchRow.createMany({
          data: extraction.candidates.map((c, i) => ({ batchId: b.id, rowNumber: i + 1, action: "pending", targetType: null, raw: JSON.stringify(c) })),
        });
      }
      return b;
    });
    return { ok: true, batchId: batch.id, replayed: false, candidates: extraction.candidates.length, warnings: extraction.warnings };
  } catch (e) {
    // Concurrent paste of the same text: the unique (businessId, idempotencyKey) wins once; return that batch.
    if ((e as { code?: string })?.code === "P2002") {
      const again = await existing();
      if (again) return replay(again);
    }
    throw e;
  }
}

function parseSummary(s: string | null): { parserVersion: string | null; warnings: string[]; blocks: unknown[] } {
  try {
    const v = s ? JSON.parse(s) : {};
    return { parserVersion: typeof v.parserVersion === "string" ? v.parserVersion : null, warnings: Array.isArray(v.warnings) ? v.warnings : [], blocks: Array.isArray(v.blocks) ? v.blocks : [] };
  } catch {
    return { parserVersion: null, warnings: [], blocks: [] };
  }
}

function parseCandidate(raw: string | null): CandidateUnit | null {
  try { return raw ? (JSON.parse(raw) as CandidateUnit) : null; } catch { return null; }
}

/** Lists the business's smart-import batches (newest first). Scoped by the server-derived businessId only. */
export async function listTextImports(businessId: string, take = 20) {
  const rows = await prisma.importBatch.findMany({
    where: { businessId, kind: SMART_TEXT_KIND }, orderBy: { createdAt: "desc" }, take,
    select: { id: true, status: true, fileName: true, totalRows: true, createdAt: true, summary: true },
  });
  return rows.map((b) => ({ id: b.id, status: b.status, fileName: b.fileName, candidates: b.totalRows, createdAt: b.createdAt.toISOString(), warnings: parseSummary(b.summary).warnings }));
}

/** One batch with its candidates; null when it does not exist in this business (callers answer 404). */
export async function getTextImport(businessId: string, id: string) {
  const b = await prisma.importBatch.findFirst({
    where: { id, businessId, kind: SMART_TEXT_KIND },
    include: { rows: { orderBy: { rowNumber: "asc" }, select: { id: true, rowNumber: true, action: true, raw: true, error: true } } },
  });
  if (!b) return null;
  const summary = parseSummary(b.summary);
  return {
    id: b.id, status: b.status, fileName: b.fileName, sourceHash: b.fileHash, createdAt: b.createdAt.toISOString(),
    parserVersion: summary.parserVersion, warnings: summary.warnings, blocks: summary.blocks,
    candidates: b.rows.map((r) => ({ rowId: r.id, rowNumber: r.rowNumber, decision: r.action, decisionNote: parseDecisionNote(r.error), candidate: parseCandidate(r.raw) })),
  };
}

// ---------------- Row decisions (human review; nothing is applied here) ----------------
// A candidate row moves pending → approved | rejected exactly once (compare-and-set on action "pending").
// The decision note {decidedBy, decidedAt, reason} is kept in ImportBatchRow.error (free-text column, no schema
// change); approved rows are applied to the catalog/properties in a later, separate step.

export const MAX_REASON_CHARS = 500;
export type RowDecision = "approve" | "reject";
export type DecisionNote = { decidedBy: string; decidedAt: string; reason: string | null };
export type RowDecisionCode = "RE_BAD_DECISION" | "RE_REASON_REQUIRED" | "RE_REASON_TOO_LONG";

/** Pure validation of a reviewer's decision input. Rejecting needs a non-empty reason; approving may carry a note. */
export function validateRowDecision(input: { decision?: unknown; reason?: unknown }):
  | { ok: true; decision: RowDecision; reason: string | null }
  | { ok: false; code: RowDecisionCode } {
  if (input.decision !== "approve" && input.decision !== "reject") return { ok: false, code: "RE_BAD_DECISION" };
  if (input.reason != null && typeof input.reason !== "string") return { ok: false, code: "RE_BAD_DECISION" };
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length > MAX_REASON_CHARS) return { ok: false, code: "RE_REASON_TOO_LONG" };
  if (input.decision === "reject" && !reason) return { ok: false, code: "RE_REASON_REQUIRED" };
  return { ok: true, decision: input.decision, reason: reason || null };
}

function parseDecisionNote(s: string | null): DecisionNote | null {
  try {
    const v = s ? JSON.parse(s) : null;
    if (!v || typeof v.decidedBy !== "string" || typeof v.decidedAt !== "string") return null;
    return { decidedBy: v.decidedBy, decidedAt: v.decidedAt, reason: typeof v.reason === "string" ? v.reason : null };
  } catch {
    return null;
  }
}

export type DecideRowResult =
  | { ok: true; rowId: string; decision: "approved" | "rejected"; pending: number }
  | { ok: false; code: RowDecisionCode | "RE_NOT_FOUND" | "RE_BATCH_CLOSED" | "RE_ALREADY_DECIDED" | "RE_UNREADABLE_CANDIDATE" };

/**
 * Records one reviewer decision on a candidate row of the caller's business. Batch must be a smart_text batch in
 * status "review"; other businesses / unknown rows → RE_NOT_FOUND. Concurrent or repeated decisions on the same row:
 * only the first wins, the rest get RE_ALREADY_DECIDED. Writes nothing outside ImportBatchRow.
 */
export async function decideTextImportRow(input: {
  businessId: string; userId: string; batchId: string; rowId: string; decision?: unknown; reason?: unknown; now?: Date;
}): Promise<DecideRowResult> {
  const v = validateRowDecision(input);
  if (!v.ok) return v;
  const batch = await prisma.importBatch.findFirst({ where: { id: input.batchId, businessId: input.businessId, kind: SMART_TEXT_KIND }, select: { id: true, status: true } });
  if (!batch) return { ok: false, code: "RE_NOT_FOUND" };
  if (batch.status !== "review") return { ok: false, code: "RE_BATCH_CLOSED" };
  const row = await prisma.importBatchRow.findFirst({ where: { id: input.rowId, batchId: batch.id }, select: { id: true, action: true, raw: true } });
  if (!row) return { ok: false, code: "RE_NOT_FOUND" };
  if (row.action !== "pending") return { ok: false, code: "RE_ALREADY_DECIDED" };
  if (v.decision === "approve" && !parseCandidate(row.raw)) return { ok: false, code: "RE_UNREADABLE_CANDIDATE" };

  const action = v.decision === "approve" ? "approved" : "rejected";
  const note: DecisionNote = { decidedBy: input.userId, decidedAt: (input.now ?? new Date()).toISOString(), reason: v.reason };
  const res = await prisma.importBatchRow.updateMany({ where: { id: row.id, batchId: batch.id, action: "pending" }, data: { action, error: JSON.stringify(note) } });
  if (res.count !== 1) return { ok: false, code: "RE_ALREADY_DECIDED" };
  const pending = await prisma.importBatchRow.count({ where: { batchId: batch.id, action: "pending" } });
  return { ok: true, rowId: row.id, decision: action, pending };
}
