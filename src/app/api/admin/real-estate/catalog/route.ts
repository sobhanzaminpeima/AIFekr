export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireAdmin, forbiddenResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { isReviewState, submitUnitRows } from "@/lib/realEstate/catalogService";
import { CONSTRUCTION_STATUSES } from "@/lib/realEstate/catalog";

const slugify = (s: string) => `${s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item"}-${randomUUID().slice(0, 8)}`;
const str = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Admin catalog overview: developers, projects (with unit counts) and pending unit revisions. `?state=` filters. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return forbiddenResponse(req);
  const state = req.nextUrl.searchParams.get("state");
  const where = isReviewState(state) ? { reviewState: state } : {};
  const [developers, projects, pendingRevisions] = await Promise.all([
    prisma.catalogDeveloper.findMany({ where, orderBy: { updatedAt: "desc" }, take: 200 }),
    prisma.catalogProject.findMany({ where, orderBy: { updatedAt: "desc" }, take: 200, include: { _count: { select: { units: true, grants: true } } } }),
    prisma.catalogUnitRevision.findMany({ where: { reviewState: "pending_review" }, orderBy: { createdAt: "asc" }, take: 200, include: { unit: { select: { sourceUnitKey: true, projectId: true } } } }),
  ]);
  return NextResponse.json({ developers, projects, pendingRevisions });
}

/**
 * Create a draft developer or project, or submit unit rows for review.
 * body: { kind: "developer", name, country?, website? } | { kind: "project", developerId, name, city?, ... }
 *     | { kind: "units", projectId, rows: [...] (max 2000), source? }
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return forbiddenResponse(req);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  if (body.kind === "developer") {
    const name = str(body.name);
    if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });
    const dev = await prisma.catalogDeveloper.create({ data: { name, slug: slugify(name), country: str(body.country, 2)?.toUpperCase() ?? null, website: str(body.website, 300), submittedBy: admin.id } });
    return NextResponse.json({ developer: dev }, { status: 201 });
  }
  if (body.kind === "project") {
    const name = str(body.name);
    const developerId = str(body.developerId, 64);
    if (!name || !developerId) return NextResponse.json({ error: "name and developerId required" }, { status: 400 });
    if (!(await prisma.catalogDeveloper.findUnique({ where: { id: developerId }, select: { id: true } }))) return NextResponse.json({ error: "Developer not found" }, { status: 404 });
    const cs = str(body.constructionStatus, 40);
    const delivery = str(body.deliveryDate, 40);
    const deliveryDate = delivery && !Number.isNaN(Date.parse(delivery)) ? new Date(delivery) : null;
    const proj = await prisma.catalogProject.create({
      data: {
        developerId, name, slug: slugify(name), country: str(body.country, 2)?.toUpperCase() ?? null, city: str(body.city, 100), district: str(body.district, 100),
        constructionStatus: cs && (CONSTRUCTION_STATUSES as readonly string[]).includes(cs) ? cs : null, deliveryDate, sourceKind: "manual", submittedBy: admin.id,
      },
    });
    return NextResponse.json({ project: proj }, { status: 201 });
  }
  if (body.kind === "units") {
    const projectId = str(body.projectId, 64);
    if (!projectId || !Array.isArray(body.rows) || !body.rows.length) return NextResponse.json({ error: "projectId and rows required" }, { status: 400 });
    if (body.rows.length > 2000) return NextResponse.json({ error: "Too many rows (max 2000)" }, { status: 413 });
    if (!(await prisma.catalogProject.findUnique({ where: { id: projectId }, select: { id: true } }))) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    const rows = body.rows.filter((r: unknown) => r && typeof r === "object");
    const result = await submitUnitRows(projectId, rows, admin.id, str(body.source, 40) ?? "manual");
    return NextResponse.json(result, { status: result.ok ? 200 : 422 });
  }
  return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
}
