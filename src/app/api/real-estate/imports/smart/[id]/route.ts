export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { decideTextImportRow, getTextImport } from "@/lib/realEstate/smartImportService";

/** One smart-import batch of the caller's business with candidates and evidence; other businesses → 404. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.view");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Forbidden", code: "RE_FORBIDDEN" }, { status: 403 });
  const { id } = await params;
  const batch = await getTextImport(ctx.org.businessId, id);
  if (!batch) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ batch });
}

const DECISION_STATUS: Record<string, number> = {
  RE_BAD_DECISION: 400, RE_REASON_REQUIRED: 400, RE_REASON_TOO_LONG: 400, RE_UNREADABLE_CANDIDATE: 422,
  RE_NOT_FOUND: 404, RE_BATCH_CLOSED: 409, RE_ALREADY_DECIDED: 409,
};

/**
 * Reviewer decision on one candidate: PATCH JSON { rowId, decision: "approve" | "reject", reason? }.
 * Reject needs a reason; each row is decided once (compare-and-set). Nothing is applied to the catalog/CRM here.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can review imports", code: "RE_FORBIDDEN" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => null) as { rowId?: unknown; decision?: unknown; reason?: unknown } | null;
  if (!body || typeof body.rowId !== "string" || !body.rowId) return NextResponse.json({ error: "rowId required", code: "RE_BAD_DECISION" }, { status: 400 });
  const res = await decideTextImportRow({ businessId: ctx.org.businessId, userId: ctx.userId, batchId: id, rowId: body.rowId, decision: body.decision, reason: body.reason });
  if (!res.ok) return NextResponse.json({ error: res.code, code: res.code }, { status: DECISION_STATUS[res.code] ?? 400 });
  return NextResponse.json(res);
}
