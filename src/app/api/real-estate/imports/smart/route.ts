export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { createTextImport, listTextImports } from "@/lib/realEstate/smartImportService";

/**
 * Smart Import (paste). POST JSON { text, fileName? } → private review batch with candidate units + evidence.
 * Nothing is created in the catalog/CRM; same text in the same business replays the existing batch.
 * Embedded URLs are never fetched and instruction-like text is only flagged (see smartImport.ts).
 */
export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can import", code: "RE_FORBIDDEN" }, { status: 403 });

  const body = await req.json().catch(() => null) as { text?: unknown; fileName?: unknown } | null;
  if (!body || typeof body.text !== "string") return NextResponse.json({ error: "text required", code: "RE_EMPTY" }, { status: 400 });
  const res = await createTextImport({
    businessId: ctx.org.businessId, userId: ctx.userId, text: body.text,
    fileName: typeof body.fileName === "string" ? body.fileName : null,
  });
  if (!res.ok) return NextResponse.json({ error: res.code === "RE_EMPTY" ? "Empty text" : "Text too large", code: res.code }, { status: res.code === "RE_EMPTY" ? 400 : 413 });
  return NextResponse.json(res, { status: res.replayed ? 200 : 201 });
}

export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.import", "crm.view");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Forbidden", code: "RE_FORBIDDEN" }, { status: 403 });
  return NextResponse.json({ batches: await listTextImports(ctx.org.businessId) });
}
