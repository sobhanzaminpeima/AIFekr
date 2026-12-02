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
    include: { rows: { orderBy: { rowNumber: "asc" }, select: { id: true, rowNumber: true, action: true, raw: true } } },
  });
  if (!b) return null;
  const summary = parseSummary(b.summary);
  return {
    id: b.id, status: b.status, fileName: b.fileName, sourceHash: b.fileHash, createdAt: b.createdAt.toISOString(),
    parserVersion: summary.parserVersion, warnings: summary.warnings, blocks: summary.blocks,
    candidates: b.rows.map((r) => ({ rowId: r.id, rowNumber: r.rowNumber, decision: r.action, candidate: parseCandidate(r.raw) })),
  };
}
