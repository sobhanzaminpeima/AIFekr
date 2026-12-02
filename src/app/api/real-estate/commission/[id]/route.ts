export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { agreedCommission, canTransition, summarise } from "@/lib/realEstate/commission";

type P = { params: Promise<{ id: string }> };

/** Moves a milestone to its next state and keeps CrmDeal.commissionPaymentStatus in step. Manager/owner only. */
export async function PATCH(req: NextRequest, { params }: P) {
  const ctx = await requireRealEstate(req, "realestate.portal", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can edit commission", code: "RE_FORBIDDEN" }, { status: 403 });
  const { id } = await params;
  const scope = contactScope(ctx);
  const body = await req.json().catch(() => ({})) as { status?: unknown };
  const to = typeof body.status === "string" ? body.status : "";
  const m = await prisma.dealCommissionMilestone.findFirst({ where: { id, businessId: scope.businessId } });
  if (!m) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canTransition(m.status, to)) return NextResponse.json({ error: `Cannot move from ${m.status} to ${to}`, code: "RE_BAD_TRANSITION" }, { status: 409 });

  const result = await prisma.$transaction(async (tx) => {
    // Compare-and-set on the old state so two concurrent clicks cannot both apply.
    const upd = await tx.dealCommissionMilestone.updateMany({ where: { id, status: m.status }, data: { status: to, receivedAt: to === "received" ? new Date() : null } });
    if (!upd.count) return null;
    const deal = await tx.crmDeal.findFirst({ where: { id: m.dealId, ...scope }, select: { id: true, value: true, commissionAmount: true, commissionRate: true } });
    if (!deal) return null;
    const all = await tx.dealCommissionMilestone.findMany({ where: { dealId: deal.id, businessId: scope.businessId }, select: { amount: true, status: true } });
    const summary = summarise(agreedCommission(deal), all);
    await tx.crmDeal.update({ where: { id: deal.id }, data: { commissionPaymentStatus: summary.paymentStatus } });
    return summary;
  });
  if (!result) return NextResponse.json({ error: "Changed by someone else, reload", code: "RE_CONFLICT" }, { status: 409 });
  return NextResponse.json({ ok: true, summary: result });
}
