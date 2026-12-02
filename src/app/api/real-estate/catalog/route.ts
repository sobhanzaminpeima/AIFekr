export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { isMarketCategory, tenantCatalog } from "@/lib/realEstate/catalogService";

/**
 * Developer catalog for the caller's business: approved projects that are granted to it or open to all;
 * allowlisted unit fields. Optional filters: ?developer=<company name>&category=off_plan|new_build|resale|rental.
 */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.catalog");
  if (ctx instanceof NextResponse) return ctx;
  const q = req.nextUrl.searchParams;
  const developer = q.get("developer")?.trim().slice(0, 120) || undefined;
  const cat = q.get("category");
  const projects = await tenantCatalog(ctx.org.businessId, new Date(), { developer, category: isMarketCategory(cat) ? cat : undefined });
  // Company list for the picker comes from the unfiltered set so the dropdown never shrinks to one name.
  const all = developer || cat ? await tenantCatalog(ctx.org.businessId) : projects;
  return NextResponse.json({ projects, developers: [...new Set(all.map((p) => p.developer))].sort() });
}
