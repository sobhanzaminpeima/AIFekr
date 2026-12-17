/**
 * Real Estate OS — Smart Import persistence (paste → private review batch). Pure parsing lives in ./smartImport.ts.
 * A pasted text becomes an ImportBatch (kind "smart_text", status "review") with one ImportBatchRow per candidate
 * (action "pending", raw = candidate JSON with evidence). Nothing is created in the catalog, CRM or properties here:
 * candidates wait for a human decision. Batches are private to the business; the same text pasted twice in the
 * same business returns the existing batch (idempotency key = parser version + source hash).
 */
import { prisma } from "@/lib/db/prisma";
import { extractFromText, candidateToRawRow, MAX_TEXT_CHARS, type CandidateUnit } from "./smartImport";
import { normalizeUnit, type RawUnitRow } from "./catalog";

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

// ---------------- Apply approved rows → tenant draft properties ----------------
// Approved candidates become the business's own Property rows in lifecycle "draft" (not on the public site, not in
// matching) — nothing is written to the platform catalog. Fail-closed: Property.price is non-null, so a row without
// a known price, a supported currency or an explicit status is skipped with a code instead of guessing (unknown ≠ 0,
// never "available" by default). Each row is applied at most once: compare-and-set approved → applied, with the
// created property recorded in targetType/targetId; a failure inside the transaction leaves the row approved.

export const PROPERTY_CURRENCIES = ["IRT", "IRR", "USD", "GBP", "EUR"] as const;
const STATUS_TO_PROPERTY: Record<string, string | undefined> = { available: "available", reserved: "pending", sold: "sold" };
export type ApplySkipCode = "unreadable_candidate" | "unit_key_missing" | "price_unknown" | "currency_unsupported" | "status_unknown" | "possible_duplicate";

/** Decimal string → whole units (half-up). null for anything that is not a positive decimal. */
export function decimalToWhole(s: string | null | undefined): bigint | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const whole = BigInt(m[1]) + (m[2] && Number(m[2][0]) >= 5 ? BigInt(1) : BigInt(0));
  return whole > BigInt(0) ? whole : null;
}

export type DraftPropertyPlan = {
  title: string; listingType: "sell"; propertyType: string; price: bigint; currency: string; status: string;
  bedrooms: number | null; areaSqm: number | null; sourceStatus: string;
};

/** Pure: reviewed candidate → draft property fields via the catalog's canonical normalizeUnit, or a skip code. */
export function planDraftProperty(candidate: CandidateUnit | null, observedAt = new Date()): { ok: true; plan: DraftPropertyPlan } | { ok: false; code: ApplySkipCode } {
  if (!candidate) return { ok: false, code: "unreadable_candidate" };
  const { unit } = normalizeUnit(candidateToRawRow(candidate) as RawUnitRow, observedAt);
  if (!unit) return { ok: false, code: "unit_key_missing" };
  const price = decimalToWhole(unit.priceAmount);
  if (price === null) return { ok: false, code: "price_unknown" };
  if (!unit.currency || !(PROPERTY_CURRENCIES as readonly string[]).includes(unit.currency)) return { ok: false, code: "currency_unsupported" };
  const status = STATUS_TO_PROPERTY[unit.status];
  if (!status) return { ok: false, code: "status_unknown" };
  const areaSqm = unit.area && unit.areaUnit === "sqm" ? Math.round(unit.area) : null;
  return {
    ok: true,
    plan: {
      title: `Unit ${unit.sourceUnitKey}`.slice(0, 200), listingType: "sell", propertyType: unit.category ?? "apartment",
      price, currency: unit.currency, status, bedrooms: unit.bedrooms, areaSqm, sourceStatus: unit.status,
    },
  };
}

export type ApplyTextImportResult =
  | { ok: true; applied: { rowId: string; propertyId: string }[]; skipped: { rowId: string; code: ApplySkipCode }[]; alreadyApplied: number; pending: number; status: string }
  | { ok: false; code: "RE_NOT_FOUND" | "RE_BATCH_CLOSED" | "RE_NOTHING_APPROVED" };

/**
 * Applies the approved rows of one smart-import batch of the caller's business as draft properties owned by the
 * acting user. Idempotent: re-running applies only rows still in "approved"; concurrent runs cannot double-create.
 * When no row is pending or approved any more, the batch is closed as "committed".
 */
export async function applyTextImport(input: { businessId: string; userId: string; batchId: string; now?: Date }): Promise<ApplyTextImportResult> {
  const now = input.now ?? new Date();
  const batch = await prisma.importBatch.findFirst({ where: { id: input.batchId, businessId: input.businessId, kind: SMART_TEXT_KIND }, select: { id: true, status: true } });
  if (!batch) return { ok: false, code: "RE_NOT_FOUND" };
  if (batch.status !== "review") return { ok: false, code: "RE_BATCH_CLOSED" };
  const rows = await prisma.importBatchRow.findMany({ where: { batchId: batch.id, action: "approved" }, orderBy: { rowNumber: "asc" }, select: { id: true, rowNumber: true, raw: true } });
  const alreadyApplied = await prisma.importBatchRow.count({ where: { batchId: batch.id, action: "applied" } });
  if (!rows.length && !alreadyApplied) return { ok: false, code: "RE_NOTHING_APPROVED" };

  const applied: { rowId: string; propertyId: string }[] = [];
  const skipped: { rowId: string; code: ApplySkipCode }[] = [];
  for (const row of rows) {
    const p = planDraftProperty(parseCandidate(row.raw), now);
    if (!p.ok) { skipped.push({ rowId: row.id, code: p.code }); continue; }
    const plan = p.plan;
    const outcome = await prisma.$transaction(async (tx) => {
      // Claim first: only one run can move this row out of "approved".
      const claim = await tx.importBatchRow.updateMany({ where: { id: row.id, batchId: batch.id, action: "approved" }, data: { action: "applied", targetType: "property" } });
      if (claim.count !== 1) return { raced: true as const };
      // Same title already in this business (e.g. pasted again in another batch): release the claim, create nothing.
      const dup = await tx.property.findFirst({ where: { businessId: input.businessId, title: plan.title }, select: { id: true } });
      if (dup) {
        await tx.importBatchRow.update({ where: { id: row.id }, data: { action: "approved", targetType: null } });
        return { duplicate: true as const };
      }
      const prop = await tx.property.create({
        data: {
          userId: input.userId, businessId: input.businessId, title: plan.title, listingType: plan.listingType, propertyType: plan.propertyType,
          price: plan.price, currency: plan.currency, status: plan.status, lifecycle: "draft", bedrooms: plan.bedrooms, areaSqm: plan.areaSqm,
          address: "", description: `Smart Import ${batch.id} #${row.rowNumber} — review before publishing`,
        },
        select: { id: true },
      });
      await tx.propertyPriceRevision.create({
        data: { propertyId: prop.id, businessId: input.businessId, price: plan.price, currency: plan.currency, availability: plan.sourceStatus, source: "import", sourceRef: `${batch.id}:${row.id}`, actorId: input.userId, observedAt: now },
      });
      await tx.importBatchRow.update({ where: { id: row.id }, data: { targetId: prop.id } });
      return { propertyId: prop.id };
    });
    if (outcome.propertyId) applied.push({ rowId: row.id, propertyId: outcome.propertyId });
    else if (outcome.duplicate) skipped.push({ rowId: row.id, code: "possible_duplicate" });
  }

  const [pending, approvedLeft, appliedTotal] = await Promise.all([
    prisma.importBatchRow.count({ where: { batchId: batch.id, action: "pending" } }),
    prisma.importBatchRow.count({ where: { batchId: batch.id, action: "approved" } }),
    prisma.importBatchRow.count({ where: { batchId: batch.id, action: "applied" } }),
  ]);
  let status = batch.status;
  if (pending === 0 && approvedLeft === 0) {
    const closed = await prisma.importBatch.updateMany({ where: { id: batch.id, status: "review" }, data: { status: "committed", completedAt: now, createdCount: appliedTotal } });
    if (closed.count === 1) status = "committed";
  } else {
    await prisma.importBatch.update({ where: { id: batch.id }, data: { createdCount: appliedTotal } });
  }
  return { ok: true, applied, skipped, alreadyApplied, pending, status };
}
