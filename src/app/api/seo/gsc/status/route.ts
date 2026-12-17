export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { revokeGscToken } from "@/lib/googleSearchConsole";
import { decryptSecret } from "@/lib/crypto/secretBox";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  const conn = await prisma.gscConnection.findUnique({ where: { userId: user.id } });
  return NextResponse.json({ connected: !!conn, siteUrl: conn?.siteUrl || null });
}

/** Disconnect this user's own Search Console connection (to switch Google accounts). */
export async function DELETE(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const conn = await prisma.gscConnection.findUnique({ where: { userId: user.id } });
  if (!conn) return NextResponse.json({ disconnected: true, revoked: false });
  let token: string | null = null;
  try { token = decryptSecret(conn.refreshToken); } catch { /* undecryptable: just delete */ }
  await prisma.gscConnection.delete({ where: { userId: user.id } });
  const revoked = token ? await revokeGscToken(token) : false;
  return NextResponse.json({ disconnected: true, revoked });
}
