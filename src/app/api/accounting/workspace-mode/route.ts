export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { MODE_CURRENCIES, isAccountingMode, scopeKeyOf, suggestCurrency, suggestMode } from "@/lib/accounting/workspaceMode";

/** The workspace's accounting mode, or a suggestion from its own data when none is chosen yet. */
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });

  const saved = await prisma.accountingWorkspaceSetting.findUnique({ where: { scopeKey: scopeKeyOf(ws.workspaceUserId, ws.businessId) } });
  const scope = { userId: ws.workspaceUserId, ...businessFilter(ws) };
  const [props, invoices] = await Promise.all([
    prisma.property.findMany({ where: scope, select: { listingType: true, currency: true }, take: 500 }),
    prisma.crmInvoice.count({ where: scope }),
  ]);
  const shortTermUnits = props.filter((p) => p.listingType === "short_term_rent").length;
  return NextResponse.json({
    mode: saved?.mode ?? null,
    baseCurrency: saved?.baseCurrency ?? suggestCurrency(props.map((p) => p.currency), lang),
    suggested: suggestMode({ shortTermUnits, otherProperties: props.length - shortTermUnits, invoices }),
    canChange: !ws.isAgentRestricted,
  });
}

/** Chooses the mode. Owners and non-restricted members only; changes what is shown, never the books. */
export async function PUT(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const lang = await getServerLang();
  if (!hasCrmAccess(ws)) return NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 });
  if (ws.isAgentRestricted) return NextResponse.json({ error: tri(lang, "دسترسی ندارید", "Not authorized", "Nicht autorisiert") }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as { mode?: unknown; baseCurrency?: unknown };
  if (!isAccountingMode(body.mode)) return NextResponse.json({ error: tri(lang, "حالت نامعتبر است", "Invalid mode", "Ungültiger Modus") }, { status: 400 });
  const currency = typeof body.baseCurrency === "string" ? body.baseCurrency.toUpperCase() : "";
  if (currency && !(MODE_CURRENCIES as readonly string[]).includes(currency)) return NextResponse.json({ error: tri(lang, "ارز نامعتبر است", "Invalid currency", "Ungültige Währung") }, { status: 400 });

  const scopeKey = scopeKeyOf(ws.workspaceUserId, ws.businessId);
  const setting = await prisma.accountingWorkspaceSetting.upsert({
    where: { scopeKey },
    create: { scopeKey, workspaceUserId: ws.workspaceUserId, businessId: ws.businessId, mode: body.mode, baseCurrency: currency || "IRT", updatedBy: user.id },
    update: { mode: body.mode, ...(currency ? { baseCurrency: currency } : {}), updatedBy: user.id },
  });
  return NextResponse.json({ mode: setting.mode, baseCurrency: setting.baseCurrency });
}
