export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { agreedCommission, summarise, validateMilestone } from "@/lib/realEstate/commission";

/** Commission ledger for won/open deals in the caller's business. Restricted agents see only their own deals. */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  const scope = contactScope(ctx);
  const own = ctx.crm.isAgentRestricted ? { ownerId: ctx.crm.actingUserId } : {};
  const deals = await prisma.crmDeal.findMany({
    where: { ...scope, ...own, status: { in: ["open", "won"] }, OR: [{ commissionAmount: { not: null } }, { commissionRate: { not: null } }, { status: "won" }] },
    select: { id: true, title: true, value: true, status: true, wonAt: true, commissionAmount: true, commissionRate: true, commissionPaymentStatus: true, contact: { select: { name: true } } },
    orderBy: { updatedAt: "desc" }, take: 200,
  });
  const ms = deals.length ? await prisma.dealCommissionMilestone.findMany({
    where: { businessId: scope.businessId, dealId: { in: deals.map((d) => d.id) } }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  }) : [];
  const byDeal = new Map<string, typeof ms>();
  for (const m of ms) byDeal.set(m.dealId, [...(byDeal.get(m.dealId) ?? []), m]);
  const rows = deals.map((d) => {
    const list = byDeal.get(d.id) ?? [];
    return { deal: { id: d.id, title: d.title, value: d.value, status: d.status, wonAt: d.wonAt, contact: d.contact?.name ?? null },
      milestones: list.map((m) => ({ id: m.id, label: m.label, amount: m.amount, currency: m.currency, dueDate: m.dueDate, status: m.status, receivedAt: m.receivedAt })),
      summary: summarise(agreedCommission(d), list) };
  });
  const totals = rows.reduce((t, r) => ({ agreed: t.agreed + (r.summary.agreed ?? 0), received: t.received + r.summary.received, outstanding: t.outstanding + r.summary.outstanding }), { agreed: 0, received: 0, outstanding: 0 });
  return NextResponse.json({ deals: rows, totals, canEdit: !ctx.crm.isAgentRestricted });
}

/** Adds a milestone to one of the business's deals (manager/owner only). */
export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can edit commission", code: "RE_FORBIDDEN" }, { status: 403 });
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const v = validateMilestone(body);
  if (typeof v === "string") return NextResponse.json({ error: v, code: "RE_BAD_MILESTONE" }, { status: 400 });
  const scope = contactScope(ctx);
  const deal = typeof body?.dealId === "string" ? await prisma.crmDeal.findFirst({ where: { id: body.dealId, ...scope }, select: { id: true } }) : null;
  if (!deal) return NextResponse.json({ error: "Deal not found" }, { status: 404 });
  const m = await prisma.dealCommissionMilestone.create({
    data: { businessId: scope.businessId, workspaceUserId: scope.userId, dealId: deal.id, ...v, createdBy: ctx.userId },
  });
  return NextResponse.json({ milestone: m }, { status: 201 });
}
