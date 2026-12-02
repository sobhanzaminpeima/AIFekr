export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { applyTextImport } from "@/lib/realEstate/smartImportService";

const APPLY_STATUS: Record<string, number> = { RE_NOT_FOUND: 404, RE_BATCH_CLOSED: 409, RE_NOTHING_APPROVED: 409 };

/**
 * Applies the approved candidates of one smart-import batch as draft properties of the caller's business
 * (POST, no body). Draft = not public, not matched; nothing is written to the platform catalog. Idempotent per row.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can apply imports", code: "RE_FORBIDDEN" }, { status: 403 });
  const { id } = await params;
  const res = await applyTextImport({ businessId: ctx.org.businessId, userId: ctx.userId, batchId: id });
  if (!res.ok) return NextResponse.json({ error: res.code, code: res.code }, { status: APPLY_STATUS[res.code] ?? 400 });
  return NextResponse.json(res);
}
