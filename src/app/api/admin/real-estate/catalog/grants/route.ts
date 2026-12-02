export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, forbiddenResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";

/** Grant or revoke a business's access to a catalog project. body: { businessId, projectId, revoke?: boolean } */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return forbiddenResponse(req);
  const body = await req.json().catch(() => null);
  const businessId = typeof body?.businessId === "string" ? body.businessId : "";
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  if (!businessId || !projectId) return NextResponse.json({ error: "businessId and projectId required" }, { status: 400 });
  const [biz, proj] = await Promise.all([
    prisma.businessWorkspace.findUnique({ where: { id: businessId }, select: { id: true } }),
    prisma.catalogProject.findUnique({ where: { id: projectId }, select: { id: true } }),
  ]);
  if (!biz || !proj) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (body.revoke === true) {
    const r = await prisma.tenantCatalogGrant.updateMany({ where: { businessId, projectId, revokedAt: null }, data: { revokedAt: new Date() } });
    return NextResponse.json({ revoked: r.count });
  }
  const grant = await prisma.tenantCatalogGrant.upsert({
    where: { businessId_projectId: { businessId, projectId } },
    create: { businessId, projectId, grantedBy: admin.id },
    update: { revokedAt: null, grantedBy: admin.id },
  });
  return NextResponse.json({ grant });
}
