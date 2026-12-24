import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const provider = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/sms/send", () => ({ sendSingleSms: provider }));
import { prisma } from "@/lib/db/prisma";
import { GET as stopPage, POST as stop } from "@/app/api/x/[code]/route";
import { resolveAudience } from "@/lib/sms/audience";
import { sendWelcomeSms, WELCOME_SETTING } from "@/lib/sms/welcome";
import { TRIAL_SMS_SETTING } from "@/lib/sms/trialSetting";
import { crmSegmentUserIds, dueStep, isSendingHour, isTestAccount, markCrmVisit, runTrialSms, saveTrialSmsSettings, TRIAL_SMS, TRIAL_SMS_IDS, trialSmsReport, type TrialSmsId } from "./trialSms";

const HOUR = 3_600_000, MIN = 60_000;
// 10:00 in Tehran, far from every real row so the shared daily cap is not touched by other files.
const START = new Date("2031-05-10T06:30:00Z");
const at = (ms: number) => new Date(START.getTime() + ms);
const run = Date.now().toString(36);
const ids: string[] = [];
let n = 0, sms: { to: string; text: string }[] = [];
const send = async (to: string, text: string) => { sms.push({ to, text }); return true; };
const go = (ms: number) => runTrialSms({ now: at(ms), send, userIds: ids });
const settings = (on: TrialSmsId[]) => saveTrialSmsSettings(Object.fromEntries(TRIAL_SMS_IDS.map((id) => [id, { enabled: on.includes(id), text: TRIAL_SMS[id].text }])));

async function trial(over: { consent?: boolean; user?: object; start?: Date } = {}) {
  const start = over.start ?? START, end = new Date(start.getTime() + 72 * HOUR);
  const u = await prisma.user.create({ data: { email: `sms-${run}-${++n}@customer.ir`, firstName: "سارا", name: "سارا محمدی", phone: `0935${String(Date.now() + n).slice(-7)}`, crmPlan: "SOLO", crmPlanExpiry: end, ...over.user } });
  ids.push(u.id);
  await prisma.crmTrial.create({ data: { userId: u.id, startedAt: start, expiresAt: end, smsConsentAt: over.consent === false ? null : start } });
  return u;
}
const pay = (userId: string, when: Date) => prisma.payment.create({ data: { userId, plan: "CRM_SOLO", status: "SUCCESS", amount: 1000, gateway: "zarinpal", createdAt: when } as never });

beforeEach(async () => { sms = []; provider.mockClear(); await settings(TRIAL_SMS_IDS); });
afterEach(async () => {
  await prisma.crmTrialSms.deleteMany({ where: { userId: { in: ids } } });
  await prisma.crmTrial.deleteMany({ where: { userId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { targetId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { userId: { in: ids } } });
  await prisma.crmContact.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  ids.length = 0;
});
afterAll(() => prisma.siteSetting.deleteMany({ where: { key: { in: [TRIAL_SMS_SETTING, WELCOME_SETTING] } } }));

// Real rows on a shared database: slow while the whole suite runs.
describe("CRM trial SMS", { timeout: 30_000 }, () => {
  it("runs all four steps on a simulated clock, each once, recorded before it is sent", async () => {
    const u = await trial();
    for (let t = 0; t <= 200 * HOUR; t += 2 * HOUR) { await go(t); await go(t); }
    expect(sms).toHaveLength(4);
    expect(sms.every((s) => s.to === u.phone && s.text.startsWith("سارا عزیز") && /aifekr\.com\/api\/x\/[\w-]{8}$/.test(s.text))).toBe(true);
    expect(sms.map((s) => ["باز شد", "فقط یک اسم", "فردا", "پاک نشده"].findIndex((k) => s.text.includes(k)))).toEqual([0, 1, 2, 3]);
    expect((await prisma.auditLog.findMany({ where: { targetId: u.id, action: { startsWith: "sms.crm_trial_" } }, orderBy: { action: "asc" } })).map((a) => a.action)).toEqual([1, 2, 3, 4].map((s) => `sms.crm_trial_${s}`));
  });
  it("counts real customers in the second one, and sends once when two runs overlap", async () => {
    const u = await trial();
    await prisma.crmContact.createMany({ data: [{ userId: u.id, name: "a" }, { userId: u.id, name: "b" }, { userId: u.id, name: "نمونه", isTest: true }] });
    await Promise.all([go(25 * HOUR), go(25 * HOUR), go(25 * HOUR)]);
    expect(sms).toHaveLength(1);
    expect(sms[0].text).toContain("۲ مشتری");
  });
  it("stops as soon as the account buys, during or after the trial", async () => {
    const paid = await trial(), upgraded = await trial();
    await go(HOUR); expect(sms).toHaveLength(2);
    await pay(paid.id, at(2 * HOUR));
    await prisma.user.update({ where: { id: upgraded.id }, data: { crmPlan: "TEAM", crmPlanExpiry: at(900 * HOUR) } });
    for (const h of [25, 49, 97]) await go(h * HOUR);
    expect(sms).toHaveLength(2);
  });
  it("sends only the first one without the SMS consent, whatever the email consent says", async () => {
    const u = await trial({ consent: false });
    await prisma.growthProfile.create({ data: { userId: u.id, marketingConsent: true } });
    for (const h of [1, 25, 49, 97]) await go(h * HOUR);
    expect(sms).toHaveLength(1);
    await prisma.growthProfile.deleteMany({ where: { userId: u.id } });
  });
  it("never sends at night; the third waits for morning but never outlives the trial", async () => {
    expect([8.99, 9, 20.99, 21, 3].map((h) => isSendingHour(new Date(Date.UTC(2031, 4, 10) + (h - 3.5) * HOUR)))).toEqual([false, true, true, false, false]);
    // Started at 22:00 Tehran: step 3 falls at 22:00 and goes at 9:00.
    const late = new Date(START.getTime() + 12 * HOUR);
    await trial({ start: late });
    expect(await runTrialSms({ now: new Date(late.getTime() + 49 * HOUR), send, userIds: ids })).toMatchObject({ skipped: "night" });
    await runTrialSms({ now: new Date(late.getTime() + 59 * HOUR), send, userIds: ids });
    expect(sms).toHaveLength(1);
    expect(sms[0].text).toContain("امروز ۳ روز رایگانت تمام می‌شود");
    const span = { startedAt: START, expiresAt: at(72 * HOUR) };
    expect([5 * MIN, 10 * MIN, 24 * HOUR, 48 * HOUR, 72 * HOUR - 1, 72 * HOUR, 96 * HOUR, 144 * HOUR].map((t) => dueStep(span, at(t)))).toEqual([null, 1, 2, 3, 3, null, 4, null]);
  });
  it("leaves out admins, blocked and opted-out accounts and foreign numbers, and does nothing while off", async () => {
    await trial({ user: { role: "ADMIN" } }); await trial({ user: { isBlocked: true } }); await trial({ user: { phone: "+4915112345678" + n } });
    const out = await trial();
    await prisma.followupSuppression.create({ data: { userId: out.id, channel: "all", reason: "x", source: "user" } });
    await go(HOUR);
    expect(sms).toHaveLength(0);
    await settings([]); await trial();
    expect(await go(HOUR)).toMatchObject({ skipped: "off" });
    await settings(["2a"]); await go(HOUR);
    expect(sms).toHaveLength(0);
  });
  it("the stop link asks first, then ends these and every admin SMS", async () => {
    const u = await trial(); await go(HOUR);
    const code = sms[0].text.slice(-8), params = { params: Promise.resolve({ code }) }, url = `https://aifekr.test/api/x/${code}`;
    expect(await (await stopPage()).text()).toContain("<form method=\"post\">");
    expect((await prisma.crmTrial.findUniqueOrThrow({ where: { userId: u.id } })).smsStoppedAt).toBeNull();
    expect((await stop(new NextRequest(url, { method: "POST" }), params)).status).toBe(200);
    for (const h of [25, 49, 97]) await go(h * HOUR);
    expect(sms).toHaveLength(1);
    expect((await resolveAudience({ type: "users", userIds: [u.id] })).reasons.optedOut).toBe(1);
    expect((await stop(new NextRequest(url, { method: "POST" }), { params: Promise.resolve({ code: "zzzzzzzz" }) })).status).toBe(404);
  });
  it("and the general welcome never both go out", async () => {
    await prisma.siteSetting.upsert({ where: { key: WELCOME_SETTING }, create: { key: WELCOME_SETTING, value: '{"enabled":true}' }, update: { value: '{"enabled":true}' } });
    const u = await trial();
    expect(await sendWelcomeSms(u)).toBe(false);
    await settings(["2a"]);
    expect(await sendWelcomeSms(u)).toBe(true);
    await settings(TRIAL_SMS_IDS); await go(HOUR);
    expect(sms).toHaveLength(0);
  });
  it("groups accounts, and leaves test accounts out of the numbers", async () => {
    const now = at(50 * HOUR);
    const fresh = await trial({ start: at(40 * HOUR) }), ending = await trial(), ended = await trial({ start: at(-60 * HOUR) }), bought = await trial();
    const test = await trial({ user: { name: "تست CRM" } });
    await go(HOUR); await pay(bought.id, at(2 * HOUR)); await markCrmVisit(bought.id, at(3 * HOUR)); await markCrmVisit(ending.id, at(40 * HOUR));
    const mine = async (s: Parameters<typeof crmSegmentUserIds>[0]) => (await crmSegmentUserIds(s, now)).filter((id) => ids.includes(id)).sort();
    expect(await mine("trial")).toEqual([fresh.id, ending.id, test.id].sort());
    expect(await mine("ending")).toEqual([ending.id, test.id].sort());
    expect(await mine("ended")).toEqual([ended.id]);
    expect(await mine("bought")).toEqual([bought.id]);
    const r = await trialSmsReport(now);
    expect(r.rows.find((x) => x.id === test.id)).toMatchObject({ test: true, sms: [{ step: "1" }] });
    expect(r.rows.find((x) => x.id === ending.id)!.mobile).toMatch(/^0935\*\*\*\d{4}$/);
    expect(r.stats.find((s) => s.id === "1")).toEqual({ id: "1", sent: 2, visited: 1, bought: 1 });
    expect(isTestAccount({ name: "Testa Rossi", email: "a@b.ir" })).toBe(false);
  });
});
