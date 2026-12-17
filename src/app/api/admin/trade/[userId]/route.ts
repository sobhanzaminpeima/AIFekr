export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";

const DAY = 86_400_000;

/** Manual Trade Pro grant / extension / revoke (comped access, support cases). Audited.
 *  action "grant": `days` from now, or from the current expiry when Pro is still active (an extension
 *  never shortens paid time). "revoke": back to NONE now. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const admin = await requireAdmin(req);
  if (!admin) return unauthorizedResponse(req);
  const { userId } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== "grant" && action !== "revoke") return NextResponse.json({ error: "action نامعتبر" }, { status: 400 });
  const days = body?.days;
  if (action === "grant" && (!Number.isInteger(days) || days < 1 || days > 3650)) return NextResponse.json({ error: "مدت اشتراک نامعتبر است" }, { status: 400 });
  const note = typeof body?.note === "string" ? body.note.slice(0, 300) : "";
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, tradePlan: true, tradePlanExpiry: true } });
  if (!user) return NextResponse.json({ error: "کاربر یافت نشد" }, { status: 404 });
  const now = Date.now();
  const current = user.tradePlan === "PRO" && user.tradePlanExpiry && user.tradePlanExpiry.getTime() > now ? user.tradePlanExpiry.getTime() : now;
  const data = action === "grant" ? { tradePlan: "PRO", tradePlanExpiry: new Date(current + days * DAY) } : { tradePlan: "NONE", tradePlanExpiry: null };
  const updated = await prisma.user.update({ where: { id: userId }, data, select: { tradePlan: true, tradePlanExpiry: true } });
  await prisma.auditLog.create({ data: { actorId: admin.id, action: action === "grant" ? "trade_pro_granted" : "trade_pro_revoked", targetId: userId,
    metadata: JSON.stringify({ days: action === "grant" ? days : undefined, before: { tradePlan: user.tradePlan, tradePlanExpiry: user.tradePlanExpiry }, after: updated, note }) } });
  return NextResponse.json(updated);
}
