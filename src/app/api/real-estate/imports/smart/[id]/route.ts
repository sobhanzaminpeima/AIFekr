export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { getTextImport } from "@/lib/realEstate/smartImportService";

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
