export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";

/**
 * Rolls back a committed lead batch safely: created contacts are removed only if nothing was
 * done with them since (no deals, tasks, notes, activities, edits); updated contacts get their
 * previous phone/email/customFields back only if not edited since. Everything else is kept and reported.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Forbidden", code: "RE_FORBIDDEN" }, { status: 403 });
  const { id } = await params;

  const batch = await prisma.importBatch.findFirst({ where: { id, businessId: ctx.org.businessId, kind: "leads" }, include: { rows: true } });
  if (!batch) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (batch.status !== "committed") return NextResponse.json({ error: "Batch is not committed", code: "RE_BATCH_STATE" }, { status: 409 });

  const scope = contactScope(ctx);
  const result = { removed: 0, restored: 0, kept: [] as { rowNumber: number; reason: string }[] };
  for (const row of batch.rows) {
    if (!row.targetId || (row.action !== "create" && row.action !== "update")) continue;
    const c = await prisma.crmContact.findFirst({
      where: { id: row.targetId, ...scope },
      select: { id: true, updatedAt: true, _count: { select: { deals: true, tasks: true, notesList: true, activities: true } } },
    });
    if (!c) { result.kept.push({ rowNumber: row.rowNumber, reason: "gone" }); continue; }
    const editedAfter = batch.completedAt && c.updatedAt.getTime() > batch.completedAt.getTime() + 1000;
    if (editedAfter) { result.kept.push({ rowNumber: row.rowNumber, reason: "edited_after_import" }); continue; }
    if (row.action === "create") {
      const used = Object.values(c._count).some((n) => n > 0);
      if (used) { result.kept.push({ rowNumber: row.rowNumber, reason: "has_later_activity" }); continue; }
      await prisma.crmContact.delete({ where: { id: c.id } });
      result.removed++;
    } else {
      let before: { phone: string | null; email: string | null; customFields: string | null } | undefined;
      try { before = JSON.parse(row.raw || "{}").before; } catch { /* ignore */ }
      if (!before) { result.kept.push({ rowNumber: row.rowNumber, reason: "no_snapshot" }); continue; }
      await prisma.crmContact.update({ where: { id: c.id }, data: { phone: before.phone, email: before.email, customFields: before.customFields } });
      result.restored++;
    }
  }
  await prisma.importBatch.update({ where: { id: batch.id }, data: { status: "rolled_back", summary: JSON.stringify(result) } });
  return NextResponse.json(result);
}
