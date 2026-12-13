export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { cleanPatch, toDto, MAX_PROJECTS } from "@/lib/social/contentProject";

/** The owner's content studio projects (library), newest first; archived ones only on request. */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const archived = req.nextUrl.searchParams.get("archived") === "1";
  const rows = await prisma.contentProject.findMany({
    where: { userId: user.id, ...(archived ? { status: "archived" } : { NOT: { status: "archived" } }) },
    orderBy: { updatedAt: "desc" }, take: 100,
  });
  return NextResponse.json({ projects: rows.map(toDto) });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if ((await prisma.contentProject.count({ where: { userId: user.id } })) >= MAX_PROJECTS)
    return NextResponse.json({ error: "Project limit reached; archive or delete older projects.", code: "LIMIT" }, { status: 409 });
  const data = cleanPatch(body, true) as { title: string } & Record<string, unknown>;
  const row = await prisma.contentProject.create({ data: { ...data, userId: user.id } });
  return NextResponse.json({ project: toDto(row) }, { status: 201 });
}
