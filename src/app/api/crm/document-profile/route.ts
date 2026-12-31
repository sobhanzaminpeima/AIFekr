import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { resolveCrmWorkspace, hasCrmAccess } from "@/lib/crm/workspace";
import { resolveOrganizationContext } from "@/lib/organization/context";
import { documentProfile, preferences } from "@/lib/crm/documentProfile";
import { prisma } from "@/lib/db/prisma";

async function profile(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  if (!hasCrmAccess(ws) || ws.crmRole !== "OWNER") return forbiddenResponse(req);
  const { workspaceUserId: userId, businessId } = ws;
  if (businessId) {
    const ctx = await resolveOrganizationContext(user.id, businessId);
    if (!ctx?.permissions.has("business.manage")) return forbiddenResponse(req);
  }
  if (req.method === "GET") return NextResponse.json(await documentProfile(prisma, userId, businessId));
  const body = await req.json().catch(() => null);
  const invalid = () => NextResponse.json({ error: "Invalid business details" }, { status: 400 });
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
  const values: Record<string, string> = {};
  for (const key of ["name", "industry", "phone", "email", "website", ...preferences]) {
    const value = body[key] ?? "";
    if (typeof value !== "string" || value.length > 1000) return invalid();
    values[key] = value.trim();
  }
  const { name, industry, phone, email, website, ...settings } = values;
  if (!name || !industry || (settings.days && !/^\d{1,3}$/.test(settings.days))) return invalid();
  for (const address of [email, settings.financeEmail]) {
    if (address && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return invalid();
  }
  const data = { name, industry, phone, email, website, documentSettings: JSON.stringify(settings) };
  if (businessId) await prisma.businessWorkspace.update({ where: { id: businessId }, data });
  else await prisma.company.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return NextResponse.json({ ok: true });
}

export { profile as GET, profile as PUT };
