export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { cleanPatch, toDto } from "@/lib/social/contentProject";

type Ctx = { params: Promise<{ id: string }> };
// Every query is scoped to the signed-in owner: another account's id answers 404.
async function own(req: NextRequest, ctx: Ctx) {
  const user = await requireAuth(req);
  if (!user) return { res: unauthorizedResponse(req) };
  const { id } = await ctx.params;
  const row = await prisma.contentProject.findFirst({ where: { id, userId: user.id } });
  return row ? { row } : { res: NextResponse.json({ error: "Not found" }, { status: 404 }) };
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const r = await own(req, ctx);
  return r.res ?? NextResponse.json({ project: toDto(r.row!) });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const r = await own(req, ctx);
  if (r.res) return r.res;
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const row = await prisma.contentProject.update({ where: { id: r.row!.id }, data: cleanPatch(body) });
  return NextResponse.json({ project: toDto(row) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const r = await own(req, ctx);
  if (r.res) return r.res;
  await prisma.contentProject.delete({ where: { id: r.row!.id } });
  return NextResponse.json({ ok: true });
}
