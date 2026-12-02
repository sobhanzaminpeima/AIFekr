export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate } from "@/lib/realEstate/context";

/** Revokes a share link of the caller's business. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const ctx = await requireRealEstate(req, "realestate.site", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await props.params;
  const r = await prisma.propertyShareLink.updateMany({ where: { id, businessId: ctx.org.businessId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count ? NextResponse.json({ revoked: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
