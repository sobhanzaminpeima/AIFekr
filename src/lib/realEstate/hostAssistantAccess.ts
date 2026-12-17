import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, hasCrmAccess, businessFilter } from "@/lib/crm/workspace";
import { isModuleEnabled } from "@/lib/industry/moduleAccess";
import { tri } from "@/lib/i18n/tri";
import type { Lang } from "@/lib/i18n/server";
import type { PropertyRef } from "@/lib/realEstate/hostAssistant";

/** Same gates as the booking calendar: CRM add-on, short-term module, no restricted agents. */
export async function hostAssistantContext(user: { id: string; role: string }, lang: Lang) {
  const ws = await resolveCrmWorkspace(user.id);
  if (!hasCrmAccess(ws)) return { error: NextResponse.json({ error: tri(lang, "این قابلیت نیاز به خرید افزونه CRM دارد", "This feature requires the CRM add-on", "Diese Funktion erfordert das CRM-Add-on") }, { status: 402 }) } as const;
  if (ws.isAgentRestricted) return { error: NextResponse.json({ error: tri(lang, "دسترسی ندارید", "Not authorized", "Nicht autorisiert") }, { status: 403 }) } as const;
  const owner = await prisma.user.findUnique({ where: { id: ws.workspaceUserId }, select: { industryPackId: true } });
  if (!isModuleEnabled({ id: user.id, role: user.role, industryPackId: owner?.industryPackId ?? null }, "crm.shortTermCalendar")) {
    return { error: NextResponse.json({ error: tri(lang, "این ماژول برای شما فعال نیست", "This module is not enabled for you", "Dieses Modul ist für Sie nicht aktiviert") }, { status: 403 }) } as const;
  }
  const props = await prisma.property.findMany({
    where: { userId: ws.workspaceUserId, ...businessFilter(ws) },
    select: { id: true, title: true, address: true, currency: true },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const counts = new Map<string, number>();
  for (const p of props) if (p.currency) counts.set(p.currency, (counts.get(p.currency) || 0) + 1);
  const defaultCurrency = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "GBP";
  const properties: PropertyRef[] = props.map((p) => ({ id: p.id, title: p.title, address: p.address }));
  return { ws, properties, defaultCurrency } as const;
}
