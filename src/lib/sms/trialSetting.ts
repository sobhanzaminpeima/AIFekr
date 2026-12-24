import { prisma } from "@/lib/db/prisma";

export const TRIAL_SMS_SETTING = "smsCrmTrial";

/** This account is about to get the CRM trial's own first SMS, so the general welcome stays out of the way. */
export async function trialSmsReplacesWelcome(userId: string): Promise<boolean> {
  const row = await prisma.siteSetting.findUnique({ where: { key: TRIAL_SMS_SETTING } });
  let on = false;
  try { on = JSON.parse(row?.value ?? "{}")["1"]?.enabled === true; } catch { on = false; }
  return on && !!(await prisma.crmTrial.findFirst({ where: { userId, denied: null }, select: { id: true } }));
}
