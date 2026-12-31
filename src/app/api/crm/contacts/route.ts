import { gatePlan } from "@/lib/utils/gatePlan";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { crmContactLimit } from "@/lib/utils/planGates";
import { countUserContacts } from "@/lib/repositories/crmRepository";
import { resolveCrmWorkspace, hasCrmAccess, agentFilter, businessFilter, crmWriteBlock } from "@/lib/crm/workspace";
import { notify } from "@/lib/notifications/create";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);

  const { searchParams } = new URL(req.url);
  const query = searchParams.get("q")?.trim();
  const status = searchParams.get("status");
  // "hide test data": test/demo records stay stored, they are just left out.
  const hideTest = searchParams.get("hideTest") === "1";

  const contacts = await prisma.crmContact.findMany({
    where: { userId: ws.workspaceUserId, ...businessFilter(ws),
      ...(query ? { OR: [{ name: { contains: query } }, { firstName: { contains: query } },
        { lastName: { contains: query } }, { company: { contains: query } }] } : {}),
      ...(status ? { status } : {}), ...(hideTest ? { isTest: false } : {}), ...agentFilter(ws) },
    orderBy: { updatedAt: "desc" },
    take: 500,
    include: { _count: { select: { properties: true, propertyInterests: true } } },
  });
  return NextResponse.json({ contacts });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const ws = await resolveCrmWorkspace(user.id);
  const blocked = await crmWriteBlock(ws);
  if (blocked) return blocked;
  const lang = await getServerLang();

  // A CRM plan (bought or on trial) has no contact cap; the cap is for the free CRM.
  const limit = hasCrmAccess(ws) ? -1 : crmContactLimit(gatePlan(user));
  if (limit !== -1) {
    const count = await countUserContacts(ws.workspaceUserId, ws.businessId);
    if (count >= limit) {
      return NextResponse.json(
        { error: tri(lang, `پلن شما حداکثر ${limit} مخاطب CRM را پشتیبانی می‌کند. برای مخاطب نامحدود ارتقا دهید.`, `Your plan supports up to ${limit} CRM contacts. Upgrade for unlimited contacts.`, `Ihr Plan unterstützt bis zu ${limit} CRM-Kontakte. Upgraden Sie für unbegrenzte Kontakte.`) },
        { status: 402 }
      );
    }
  }

  const body = await req.json();
  const { phone, email, whatsapp, telegram, company, source, status, assignedToId, customFields, sourceDetails } = body;
  const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
  const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
  const name = (typeof body.name === "string" && body.name.trim()) ||
    [firstName, lastName].filter(Boolean).join(" ") || (typeof company === "string" && company.trim());
  if (!name || firstName.length > 120 || lastName.length > 120) return NextResponse.json({ error: tri(lang, "نام مخاطب الزامی است", "Contact name is required", "Kontaktname ist erforderlich") }, { status: 400 });

  const contact = await prisma.crmContact.create({
    data: {
      userId: ws.workspaceUserId,
      ...businessFilter(ws),
      name, firstName: firstName || null, lastName: lastName || null,
      phone: phone || undefined,
      email: email || undefined,
      whatsapp: whatsapp || undefined,
      telegram: telegram || undefined,
      company: company || undefined,
      source: source || "manual",
      sourceDetails: sourceDetails ? JSON.stringify(sourceDetails) : undefined,
      status: status || "lead",
      // An AGENT's own new contacts default to themselves — they still can't reassign to someone else.
      assignedToId: ws.isAgentRestricted ? ws.actingUserId : assignedToId || undefined,
      customFields: customFields ? JSON.stringify(customFields) : undefined,
      // Sample records from "first result" are created already marked as test data.
      isTest: body.isTest === true,
    },
  });

  // Notify the workspace owner (not necessarily the caller — an AGENT can
  // create contacts on behalf of the owner's workspace) that a new lead came in.
  notify(ws.workspaceUserId, {
    type: "crm_lead",
    title: `سرنخ جدید: ${contact.name}`,
    body: contact.company || contact.phone || contact.email || undefined,
    link: `/crm?contact=${contact.id}`,
  }).catch(() => {});

  return NextResponse.json({ contact });
}
