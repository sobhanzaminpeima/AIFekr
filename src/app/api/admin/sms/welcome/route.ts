export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { forbiddenResponse, requireAdmin, requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_WELCOME_TEXT, getWelcomeSettings, saveWelcomeSettings } from "@/lib/sms/welcome";

/** Admin switch and text for the automatic welcome SMS (Iranian mobiles, self sign-ups only). */
async function admin(req: NextRequest) {
  const a = await requireAdmin(req);
  if (a) return { a };
  return { res: (await requireAuth(req)) ? forbiddenResponse(req) : unauthorizedResponse(req) };
}

export async function GET(req: NextRequest) {
  const { a, res } = await admin(req); if (!a) return res;
  const sent = await prisma.auditLog.count({ where: { action: "sms.welcome" } });
  return NextResponse.json({ ...(await getWelcomeSettings()), defaultText: DEFAULT_WELCOME_TEXT, sent });
}

export async function PUT(req: NextRequest) {
  const { a, res } = await admin(req); if (!a) return res;
  try {
    const saved = await saveWelcomeSettings(await req.json().catch(() => null));
    await prisma.auditLog.create({ data: { actorId: a.id, action: "sms_welcome_settings", metadata: JSON.stringify({ enabled: saved.enabled, length: saved.text.length }) } });
    return NextResponse.json(saved);
  } catch { return NextResponse.json({ code: "INVALID_REQUEST" }, { status: 400 }); }
}
