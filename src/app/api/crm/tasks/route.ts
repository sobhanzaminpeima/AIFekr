export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace, businessFilter, crmWriteBlock } from "@/lib/crm/workspace";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const contactId = searchParams.get("contactId");

  const tasks = await prisma.crmTask.findMany({
    where: {
      userId: ws.workspaceUserId,
      ...businessFilter(ws),
      ...(status ? { status } : {}),
      ...(contactId ? { contactId } : {}),
      // CrmTask has no assignedToId of its own — an AGENT only sees tasks
      // tied to a contact assigned to them (workspace-level tasks with no
      // contact stay manager/owner-only).
      ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}),
    },
    include: { contact: { select: { id: true, name: true } } },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
  return NextResponse.json({ tasks });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const blocked = await crmWriteBlock(ws);
  if (blocked) return blocked;
  const lang = await getServerLang();

  const { contactId, title, dueDate, draftMessage } = await req.json();
  if (!title?.trim()) return NextResponse.json({ error: tri(lang, "عنوان تسک الزامی است", "Task title is required", "Aufgabentitel ist erforderlich") }, { status: 400 });

  if (contactId) {
    const contact = await prisma.crmContact.findFirst({ where: { id: contactId, userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { assignedToId: ws.actingUserId } : {}) } });
    if (!contact) return NextResponse.json({ error: tri(lang, "مخاطب یافت نشد", "Contact not found", "Kontakt nicht gefunden") }, { status: 404 });
  } else if (ws.isAgentRestricted) {
    return NextResponse.json({ error: tri(lang, "تسک بدون مخاطب فقط برای مدیران قابل ساخت است", "A task with no contact can only be created by managers", "Eine Aufgabe ohne Kontakt kann nur von Managern erstellt werden") }, { status: 403 });
  }

  const task = await prisma.crmTask.create({
    data: {
      userId: ws.workspaceUserId,
      ...businessFilter(ws),
      contactId: contactId || undefined,
      title: title.trim(),
      dueDate: dueDate ? new Date(dueDate) : undefined,
      draftMessage: typeof draftMessage === "string" && draftMessage.trim() ? draftMessage.trim() : undefined,
    },
  });
  return NextResponse.json({ task });
}

export async function PUT(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const blocked = await crmWriteBlock(ws);
  if (blocked) return blocked;
  const lang = await getServerLang();

  const { id, status, title, dueDate } = await req.json();
  if (!id) return NextResponse.json({ error: tri(lang, "شناسه تسک الزامی است", "Task id is required", "Aufgaben-ID ist erforderlich") }, { status: 400 });

  const existing = await prisma.crmTask.findFirst({
    where: { id, userId: ws.workspaceUserId, ...businessFilter(ws), ...(ws.isAgentRestricted ? { contact: { assignedToId: ws.actingUserId } } : {}) },
  });
  if (!existing) return NextResponse.json({ error: tri(lang, "پیدا نشد", "Not found", "Nicht gefunden") }, { status: 404 });

  const data: Record<string, unknown> = {};
  if (status) {
    data.status = status;
    // completedAt tracks exactly when a task was marked done, and clears
    // if it's reopened -- so "done" always means "done at this timestamp".
    data.completedAt = status === "done" ? new Date() : null;
  }
  if (title) data.title = title;
  if (dueDate !== undefined) data.dueDate = dueDate ? new Date(dueDate) : null;

  const task = await prisma.crmTask.update({ where: { id }, data });
  return NextResponse.json({ task });
}
