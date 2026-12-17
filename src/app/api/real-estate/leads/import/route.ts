export const dynamic = "force-dynamic";

import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { csvToObjects } from "@/lib/utils/csv";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { buildLeadPreview, mapHeaders, COUNTRY_CODES, type LeadField } from "@/lib/realEstate/leadImport";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;

/**
 * POST multipart: file (CSV), country, onDuplicate (skip|update), mode (preview|commit), idempotencyKey (commit).
 * Preview writes nothing. Commit is idempotent per (business, idempotencyKey). Import never creates consent.
 */
export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can import", code: "RE_FORBIDDEN" }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "CSV file required", code: "RE_FILE_REQUIRED" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File too large", code: "RE_FILE_TOO_LARGE" }, { status: 413 });
  if (!/\.csv$/i.test(file.name) && file.type && !/csv|text\/plain/.test(file.type)) return NextResponse.json({ error: "Only CSV is supported", code: "RE_FILE_TYPE" }, { status: 415 });

  const country = String(form?.get("country") || "IR").toUpperCase();
  if (!COUNTRY_CODES[country]) return NextResponse.json({ error: "Unsupported country", code: "RE_COUNTRY" }, { status: 400 });
  const onDuplicate = form?.get("onDuplicate") === "update" ? "update" : "skip";
  const mode = form?.get("mode") === "commit" ? "commit" : "preview";

  const bytes = Buffer.from(await file.arrayBuffer());
  const text = bytes.toString("utf8").replace(/^﻿/, "");
  const rows = csvToObjects(text);
  if (!rows.length) return NextResponse.json({ error: "No rows", code: "RE_EMPTY" }, { status: 400 });
  if (rows.length > MAX_ROWS) return NextResponse.json({ error: `Max ${MAX_ROWS} rows`, code: "RE_TOO_MANY_ROWS" }, { status: 400 });

  const { mapping: auto, unmapped } = mapHeaders(Object.keys(rows[0]));
  let mapping: Record<string, LeadField> = auto;
  const override = form?.get("mapping");
  if (typeof override === "string" && override) {
    try { mapping = JSON.parse(override); } catch { return NextResponse.json({ error: "Invalid mapping", code: "RE_MAPPING" }, { status: 400 }); }
  }

  const scope = contactScope(ctx);
  const existing = await prisma.crmContact.findMany({ where: scope, select: { id: true, phone: true, email: true } });
  const preview = buildLeadPreview(rows, mapping, { country, onDuplicate, existing });

  if (mode === "preview") {
    return NextResponse.json({ mapping, unmapped, counts: preview.counts, totalRows: rows.length, rows: preview.rows.slice(0, 200) });
  }

  const idempotencyKey = String(form?.get("idempotencyKey") || "").slice(0, 100);
  if (!idempotencyKey) return NextResponse.json({ error: "idempotencyKey required", code: "RE_IDEMPOTENCY" }, { status: 400 });
  const businessId = ctx.org.businessId;
  const prior = await prisma.importBatch.findUnique({ where: { businessId_idempotencyKey: { businessId, idempotencyKey } } });
  if (prior) return NextResponse.json({ batchId: prior.id, status: prior.status, replayed: true });

  const batch = await prisma.importBatch.create({
    data: { businessId, userId: ctx.userId, kind: "leads", status: "committing", idempotencyKey, fileName: file.name.slice(0, 200), fileHash: createHash("sha256").update(bytes).digest("hex"), totalRows: rows.length },
  });

  const counts = { create: 0, update: 0, skip: 0, error: 0 };
  for (const r of preview.rows) {
    try {
      await prisma.$transaction(async (tx) => {
        let targetId: string | undefined = r.duplicateOf;
        let raw: Record<string, unknown> = { lead: r.lead };
        if (r.action === "create" && r.lead) {
          const c = await tx.crmContact.create({
            data: {
              ...scope, name: r.lead.name, phone: r.lead.phone, email: r.lead.email, status: "lead", source: "import",
              sourceDetails: JSON.stringify({ importBatchId: batch.id, phoneOriginal: r.lead.phoneOriginal }),
              notes: r.lead.notes, customFields: JSON.stringify({ realEstate: r.lead.preferences }),
            },
          });
          targetId = c.id;
        } else if (r.action === "update" && r.lead && targetId) {
          const before = await tx.crmContact.findFirst({ where: { id: targetId, ...scope }, select: { phone: true, email: true, customFields: true } });
          if (!before) throw new Error("target_not_in_scope");
          let cf: Record<string, unknown> = {};
          try { cf = before.customFields ? JSON.parse(before.customFields) : {}; } catch { /* keep empty */ }
          await tx.crmContact.update({
            where: { id: targetId },
            data: { phone: before.phone || r.lead.phone, email: before.email || r.lead.email, customFields: JSON.stringify({ ...cf, realEstate: { ...(cf.realEstate as object), ...r.lead.preferences } }) },
          });
          raw = { lead: r.lead, before };
        }
        await tx.importBatchRow.create({ data: { batchId: batch.id, rowNumber: r.rowNumber, action: r.action, targetType: targetId ? "CrmContact" : null, targetId, error: r.reason, raw: JSON.stringify(raw) } });
      });
      counts[r.action]++;
    } catch {
      counts.error++;
      await prisma.importBatchRow.create({ data: { batchId: batch.id, rowNumber: r.rowNumber, action: "error", error: "write_failed" } });
    }
  }

  const done = await prisma.importBatch.update({
    where: { id: batch.id },
    data: { status: "committed", createdCount: counts.create, updatedCount: counts.update, skippedCount: counts.skip, errorCount: counts.error, completedAt: new Date() },
  });
  return NextResponse.json({ batchId: done.id, status: done.status, counts });
}
