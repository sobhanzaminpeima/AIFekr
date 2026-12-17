export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRealEstate, contactScope } from "@/lib/realEstate/context";
import { isReTemplate, normaliseDelay } from "@/lib/realEstate/automation";

type P = { params: Promise<{ id: string }> };

async function load(req: NextRequest, id: string) {
  const ctx = await requireRealEstate(req, "realestate.portal", "crm.edit");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.crm.isAgentRestricted) return NextResponse.json({ error: "Only a manager or owner can manage automations", code: "RE_FORBIDDEN" }, { status: 403 });
  const rule = await prisma.crmAutomationRule.findFirst({ where: { id, ...contactScope(ctx), trigger: { startsWith: "re." } } });
  if (!rule || !isReTemplate(rule.trigger)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return { rule, template: rule.trigger };
}

export async function PATCH(req: NextRequest, { params }: P) {
  const r = await load(req, (await params).id);
  if (r instanceof NextResponse) return r;
  const body = await req.json().catch(() => ({})) as { isActive?: unknown; delay?: unknown };
  const data: { isActive?: boolean; condition?: string } = {};
  if (typeof body.isActive === "boolean") data.isActive = body.isActive;
  if (body.delay !== undefined) {
    const delay = normaliseDelay(r.template, body.delay);
    if (delay === null) return NextResponse.json({ error: "Delay must be a number", code: "RE_BAD_DELAY" }, { status: 400 });
    data.condition = JSON.stringify({ delay });
  }
  const rule = await prisma.crmAutomationRule.update({ where: { id: r.rule.id }, data });
  return NextResponse.json({ rule: { id: rule.id, isActive: rule.isActive, condition: rule.condition } });
}

export async function DELETE(req: NextRequest, { params }: P) {
  const r = await load(req, (await params).id);
  if (r instanceof NextResponse) return r;
  await prisma.crmAutomationRule.delete({ where: { id: r.rule.id } });
  return NextResponse.json({ ok: true });
}
