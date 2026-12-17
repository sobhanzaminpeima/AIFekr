export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireRealEstate } from "@/lib/realEstate/context";
import { adoptCatalogProject } from "@/lib/realEstate/catalogService";

/** body: { projectId } — copies a visible catalog project into the caller's Properties (idempotent). */
export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.catalog", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.projectId !== "string") return NextResponse.json({ error: "projectId is required" }, { status: 400 });
  const r = await adoptCatalogProject({ workspaceUserId: ctx.crm.workspaceUserId, businessId: ctx.org.businessId }, body.projectId);
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.code, code: r.code }, { status: 404 });
}
