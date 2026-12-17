import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { resolveOrganizationContext, hasOrganizationPermission, type OrganizationContext } from "@/lib/organization/context";
import { resolveCrmWorkspace, type CrmWorkspace } from "@/lib/crm/workspace";
import { isRealEstateFlagEnabled, type RealEstateFlag } from "./flags";

export interface RealEstateContext {
  userId: string;
  org: OrganizationContext;
  crm: CrmWorkspace;
}

/**
 * Server-derived Real Estate OS context. Tenant = the caller's verified active business;
 * no client-supplied business/org id is accepted. Fails closed: 401 / 403 / 404 (flag off).
 */
export async function requireRealEstate(
  req: NextRequest,
  flag: RealEstateFlag,
  permission: "crm.view" | "crm.edit" = "crm.view",
): Promise<RealEstateContext | NextResponse> {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const org = await resolveOrganizationContext(user.id);
  if (!org) return NextResponse.json({ error: "No active business workspace", code: "RE_NO_WORKSPACE" }, { status: 403 });
  if (!(await isRealEstateFlagEnabled(org.organizationId, flag))) return NextResponse.json({ error: "Not found", code: "RE_FEATURE_OFF" }, { status: 404 });
  if (!hasOrganizationPermission(org, permission)) return NextResponse.json({ error: "Forbidden", code: "RE_FORBIDDEN" }, { status: 403 });
  const crm = await resolveCrmWorkspace(user.id);
  // The CRM workspace must point at the same verified business; otherwise refuse rather than mix tenants.
  if (crm.businessId !== org.businessId) return NextResponse.json({ error: "Workspace mismatch", code: "RE_WORKSPACE_MISMATCH" }, { status: 409 });
  return { userId: user.id, org, crm };
}

export function contactScope(ctx: RealEstateContext) {
  return { userId: ctx.crm.workspaceUserId, businessId: ctx.org.businessId };
}
