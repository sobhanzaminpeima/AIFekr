export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { businessFilter, crmWriteBlock, resolveCrmWorkspace, type CrmWorkspace } from "@/lib/crm/workspace";
import { createPipelineFromTemplate } from "@/lib/repositories/crmRepository";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";

/** Marks what this route created; clearing touches nothing else, not even contacts the user marked as test. */
const SOURCE = "sample";
const scope = (ws: CrmWorkspace) => ({ userId: ws.workspaceUserId, ...businessFilter(ws) });
const sampleContacts = (ws: CrmWorkspace) => prisma.crmContact.findMany({ where: { ...scope(ws), source: SOURCE, isTest: true }, select: { id: true } });

async function workspace(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return { error: unauthorizedResponse(req) };
  const ws = await resolveCrmWorkspace(user.id);
  // Workspace-wide records, so owner or manager only (same rule as creating a pipeline).
  if (ws.isAgentRestricted) return { error: NextResponse.json({ error: tri(await getServerLang(), "فقط مدیر یا مالک می‌تواند دادهٔ نمونه بسازد یا پاک کند", "Only a manager or owner can add or clear sample data", "Nur Manager oder Eigentümer können Beispieldaten anlegen oder löschen") }, { status: 403 }) };
  return { ws };
}

/** Three sample customers with a deal each and two follow-ups for today. Repeating it adds nothing. */
export async function POST(req: NextRequest) {
  const { ws, error } = await workspace(req);
  if (!ws) return error;
  const blocked = await crmWriteBlock(ws);
  if (blocked) return blocked;
  const lang = await getServerLang();
  if ((await sampleContacts(ws)).length) return NextResponse.json({ created: 0 });

  const pipelines = await prisma.crmPipeline.findMany({ where: scope(ws), include: { stages: { orderBy: { order: "asc" } } }, orderBy: { createdAt: "asc" } });
  const pipeline = pipelines.find((p) => p.isDefault && p.stages.length) ?? pipelines.find((p) => p.stages.length)
    ?? await createPipelineFromTemplate(ws.workspaceUserId, null, pipelines.length === 0, ws.businessId);
  const open = pipeline.stages.filter((s) => !s.isWon && !s.isLost);
  const today = new Date(); today.setHours(today.getHours() + 1, 0, 0, 0);
  const rows = [
    { name: tri(lang, "نمونه: سارا محمدی", "Sample: Sara Mohammadi", "Beispiel: Sara Mohammadi"), deal: tri(lang, "سفارش اول", "First order", "Erste Bestellung"), value: 12_000_000, task: tri(lang, "به سارا زنگ بزن و پیش‌فاکتور رو یادآوری کن", "Call Sara about the quote", "Sara wegen des Angebots anrufen") },
    { name: tri(lang, "نمونه: علی رضایی", "Sample: Ali Rezaei", "Beispiel: Ali Rezaei"), deal: tri(lang, "قرارداد سالانه", "Yearly contract", "Jahresvertrag"), value: 48_000_000, task: tri(lang, "جواب سؤال علی رو بده", "Answer Ali's question", "Alis Frage beantworten") },
    { name: tri(lang, "نمونه: فروشگاه نگین", "Sample: Negin Store", "Beispiel: Negin Store"), deal: tri(lang, "خرید عمده", "Bulk purchase", "Großeinkauf"), value: 30_000_000, task: null },
  ];
  await prisma.$transaction(async (tx) => {
    for (const [i, r] of rows.entries()) {
      const contact = await tx.crmContact.create({ data: { ...scope(ws), name: r.name, source: SOURCE, status: "lead", isTest: true } });
      const stage = open[Math.min(i, open.length - 1)] ?? pipeline.stages[0];
      if (stage) await tx.crmDeal.create({ data: { ...scope(ws), contactId: contact.id, pipelineId: pipeline.id, stageId: stage.id, title: r.deal, value: r.value, currency: "IRT" } });
      if (r.task) await tx.crmTask.create({ data: { ...scope(ws), contactId: contact.id, title: r.task, dueDate: today } });
    }
  });
  return NextResponse.json({ created: rows.length });
}

/** One click: removes the sample customers with their deals and follow-ups. Allowed after the trial too, like every delete. */
export async function DELETE(req: NextRequest) {
  const { ws, error } = await workspace(req);
  if (!ws) return error;
  const all = (await sampleContacts(ws)).map((c) => c.id);
  // A sample customer that got a real invoice or contract stays, as in the normal delete.
  const [invoices, contracts] = await Promise.all([
    prisma.crmInvoice.findMany({ where: { contactId: { in: all } }, select: { contactId: true } }),
    prisma.crmContract.findMany({ where: { contactId: { in: all } }, select: { contactId: true } }),
  ]);
  const kept = new Set([...invoices, ...contracts].map((r) => r.contactId));
  const ids = all.filter((id) => !kept.has(id));
  const of = { contactId: { in: ids } };
  await prisma.$transaction(async (tx) => {
    const deals = (await tx.crmDeal.findMany({ where: of, select: { id: true } })).map((d) => d.id);
    await tx.crmActivity.deleteMany({ where: { OR: [of, { dealId: { in: deals } }] } });
    await tx.crmDocument.deleteMany({ where: { OR: [of, { dealId: { in: deals } }] } });
    await tx.crmTask.deleteMany({ where: of });
    await tx.crmNote.deleteMany({ where: of });
    await tx.crmDeal.deleteMany({ where: of });
    await tx.crmContact.deleteMany({ where: { id: { in: ids }, ...scope(ws) } });
  });
  return NextResponse.json({ removed: ids.length, kept: kept.size });
}
