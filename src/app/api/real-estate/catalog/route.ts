export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { tenantCatalog } from "@/lib/realEstate/catalogService";

/** Developer catalog for the caller's business: only approved, explicitly granted projects; allowlisted unit fields. */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.catalog");
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json({ projects: await tenantCatalog(ctx.org.businessId) });
}
