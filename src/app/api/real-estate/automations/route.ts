export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { RE_TEMPLATES, isReTemplate, normaliseDelay } from "@/lib/realEstate/automation";

/** Automation templates + this business's rules. Templates only create internal tasks; nothing is sent. */
export async function GET(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal");
  if (ctx instanceof NextResponse) return ctx;
  const scope = contactScope(ctx);
  const rules = await prisma.crmAutomationRule.findMany({
    where: { ...scope, trigger: { startsWith: "re." } }, orderBy: { createdAt: "asc" },
    select: { id: true, name: true, trigger: true, condition: true, isActive: true, createdAt: true },
  });
  const since = new Date(Date.now() - 30 * 86_400_000);
  const runs = await prisma.realEstateAutomationRun.groupBy({ by: ["ruleId"], where: { businessId: scope.businessId, createdAt: { gte: since } }, _count: { _all: true } });
  const counts = new Map(runs.map((r) => [r.ruleId, r._count._all]));
  return NextResponse.json({
    templates: Object.entries(RE_TEMPLATES).map(([key, t]) => ({ key, ...t })),
    canEdit: !ctx.crm.isAgentRestricted,
    rules: rules.map((r) => {
      let delay: number | null = null;
      try { delay = JSON.parse(r.condition || "{}").delay ?? null; } catch { /* ignore */ }
      return { id: r.id, name: r.name, template: r.trigger, delay, isActive: r.isActive, tasksLast30d: counts.get(r.id) ?? 0 };
    }),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await requireRealEstate(req, "realestate.portal", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can manage automations", code: "RE_FORBIDDEN" }, { status: 403 });
  const body = await req.json().catch(() => null) as { template?: unknown; delay?: unknown; name?: unknown } | null;
  if (!body || !isReTemplate(body.template)) return NextResponse.json({ error: "Unknown template", code: "RE_BAD_TEMPLATE" }, { status: 400 });
  const delay = body.delay === undefined ? RE_TEMPLATES[body.template].def : normaliseDelay(body.template, body.delay);
  if (delay === null) return NextResponse.json({ error: "Delay must be a number", code: "RE_BAD_DELAY" }, { status: 400 });
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : body.template;
  const scope = contactScope(ctx);
  // One rule per template per business: enabling again updates the existing rule.
  const existing = await prisma.crmAutomationRule.findFirst({ where: { ...scope, trigger: body.template } });
  const rule = existing
    ? await prisma.crmAutomationRule.update({ where: { id: existing.id }, data: { name, condition: JSON.stringify({ delay }), isActive: true } })
    : await prisma.crmAutomationRule.create({ data: { ...scope, name, trigger: body.template, condition: JSON.stringify({ delay }), action: "create_task" } });
  return NextResponse.json({ rule: { id: rule.id, template: rule.trigger, delay, isActive: rule.isActive } }, { status: existing ? 200 : 201 });
}
