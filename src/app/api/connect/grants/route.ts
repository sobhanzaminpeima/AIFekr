export const dynamic = "force-dynamic";
// Connected Apps (AIFekr settings): the signed-in user's own Connect grants. No tokens are ever returned.
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const grants = await prisma.connectGrant.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, clientId: true, businessId: true, scopes: true, createdAt: true, lastUsedAt: true, revokedAt: true } });
  const clients = await prisma.connectClient.findMany({ where: { id: { in: grants.map((g) => g.clientId) } }, select: { id: true, clientName: true } });
  const names = new Map(clients.map((c) => [c.id, c.clientName]));
  return NextResponse.json({ grants: grants.map((g) => ({ id: g.id, client: names.get(g.clientId) ?? "MCP client", scopes: g.scopes.split(" "), workspaceId: g.businessId, linkedAt: g.createdAt, lastUsedAt: g.lastUsedAt, revoked: !!g.revokedAt })) });
}
