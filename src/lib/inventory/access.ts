import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { resolveCrmWorkspace, hasCrmAccess, type CrmWorkspace } from "@/lib/crm/workspace";
import { getServerLang, type Lang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";

type Ok = { user: { id: string }; ws: CrmWorkspace; lang: Lang; scope: { workspaceUserId: string; businessId: string | null } };

/** Inventory and purchasing are the business's books: the owner and managers only, never a restricted agent. */
export async function inventoryAccess(req: NextRequest): Promise<Ok | { error: Response }> {
  const user = await requireAuth(req);
  if (!user) return { error: unauthorizedResponse(req) };
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return { error: NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 }) };
  if (ws.isAgentRestricted) return { error: NextResponse.json({ error: tri(lang, "دسترسی به انبار و خرید فقط برای مدیر است", "Only managers can use inventory and purchasing", "Nur Manager haben Zugriff auf Lager und Einkauf") }, { status: 403 }) };
  return { user, ws, lang, scope: { workspaceUserId: ws.workspaceUserId, businessId: ws.businessId ?? null } };
}

export const fail = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
export const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
