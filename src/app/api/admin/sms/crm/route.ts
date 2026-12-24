export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { forbiddenResponse, requireAdmin, requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { saveTrialSmsSettings, TRIAL_SMS_IDS, trialSmsReport } from "@/lib/crm/trialSms";

/** CRM trial accounts, the texts and switches of their automatic SMS, and what each one led to. */
async function admin(req: NextRequest) {
  const a = await requireAdmin(req);
  return a ? { a } : { res: (await requireAuth(req)) ? forbiddenResponse(req) : unauthorizedResponse(req) };
}
export async function GET(req: NextRequest) {
  const { a, res } = await admin(req); if (!a) return res;
  return NextResponse.json(await trialSmsReport());
}
export async function PUT(req: NextRequest) {
  const { a, res } = await admin(req); if (!a) return res;
  try {
    const settings = await saveTrialSmsSettings(await req.json().catch(() => null));
    await prisma.auditLog.create({ data: { actorId: a.id, action: "sms_crm_trial_settings", metadata: JSON.stringify({ enabled: TRIAL_SMS_IDS.filter((id) => settings[id].enabled) }) } });
    return NextResponse.json({ settings });
  } catch { return NextResponse.json({ code: "INVALID_REQUEST" }, { status: 400 }); }
}
