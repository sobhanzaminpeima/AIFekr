export const dynamic = "force-dynamic";
// Admin → AIFekr Connect: health, active connections, tool-call outcomes and redacted audit. No tokens, no arguments.
import { NextRequest, NextResponse } from "next/server";
import { forbiddenResponse, requireAdmin } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { connectEnabled, issuer, resourceUrl } from "@/lib/connect/config";
import { TOOLS } from "@/lib/connect/tools";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return forbiddenResponse();
  const since = new Date(Date.now() - 7 * 86400000);
  const [activeGrants, revokedGrants, byTool, recent] = await Promise.all([
    prisma.connectGrant.count({ where: { revokedAt: null } }),
    prisma.connectGrant.count({ where: { revokedAt: { not: null } } }),
    prisma.connectAudit.groupBy({ by: ["tool", "result"], where: { createdAt: { gte: since } }, _count: { _all: true }, _avg: { durationMs: true } }),
    prisma.connectAudit.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, tool: true, decision: true, result: true, requestId: true, durationMs: true, createdAt: true, grantId: true } }),
  ]);
  const off = new Set((process.env.CONNECT_DISABLED_TOOLS || "").split(",").map((s) => s.trim()).filter(Boolean));
  return NextResponse.json({
    enabled: connectEnabled(), issuer: issuer(), mcpUrl: resourceUrl(),
    connections: { active: activeGrants, revoked: revokedGrants },
    tools: TOOLS.map((t) => ({ name: t.name, scope: t.scope, readOnly: t.annotations.readOnlyHint, enabled: !off.has(t.name) })),
    last7Days: byTool.map((r) => ({ tool: r.tool, result: r.result, count: r._count._all, avgMs: Math.round(r._avg.durationMs ?? 0) })),
    recent,
  });
}

/** Emergency revoke of one grant by an admin (audited in server logs). */
export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return forbiddenResponse();
  const id = req.nextUrl.searchParams.get("grantId") || "";
  const r = await prisma.connectGrant.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  console.info("[connect] admin revoke", { admin: admin.id, grantId: id, revoked: r.count });
  return NextResponse.json({ revoked: r.count === 1 });
}
