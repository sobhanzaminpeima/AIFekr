export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { REAL_ESTATE_FLAGS, isRealEstateFlagEnabled } from "@/lib/realEstate/flags";

/** Portal entry: enabled flags, workspace type and Today counts for the caller's own business only. 404 when the portal flag is off. */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  const scope = contactScope(ctx);
  const agent = ctx.crm.isAgentRestricted ? { assignedToId: ctx.crm.actingUserId } : {};
  const now = new Date();
  const dayEnd = new Date(now.getTime() + 86_400_000);
  const flags: Record<string, boolean> = {};
  for (const f of REAL_ESTATE_FLAGS) flags[f] = await isRealEstateFlagEnabled(ctx.org.organizationId, f);
  const [business, leads, newLeads7d, properties, available, tasksDue, viewings, lastImport] = await Promise.all([
    prisma.businessWorkspace.findUnique({ where: { id: ctx.org.businessId }, select: { name: true, realEstateType: true } }),
    prisma.crmContact.count({ where: { ...scope, ...agent } }),
    prisma.crmContact.count({ where: { ...scope, ...agent, createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } } }),
    prisma.property.count({ where: scope }),
    prisma.property.count({ where: { ...scope, status: "available", lifecycle: "published" } }),
    // Tasks have no per-agent assignee field, so restricted agents get null rather than the whole team's count.
    ctx.crm.isAgentRestricted ? Promise.resolve(null) : prisma.crmTask.count({ where: { userId: scope.userId, status: { not: "done" }, dueDate: { lte: dayEnd } } }).catch(() => null),
    prisma.propertyViewing.count({ where: { property: scope, scheduledAt: { gte: now, lte: new Date(now.getTime() + 7 * 86_400_000) } } }).catch(() => null),
    prisma.importBatch.findFirst({ where: { businessId: ctx.org.businessId, kind: "leads" }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, createdCount: true, createdAt: true } }),
  ]);
  return NextResponse.json({
    business: { name: business?.name ?? "", realEstateType: business?.realEstateType ?? null },
    role: ctx.crm.crmRole,
    flags,
    // null = could not be computed; never shown as 0.
    today: { leads, newLeads7d, properties, available, tasksDue, viewings7d: viewings },
    lastImport,
  });
}
