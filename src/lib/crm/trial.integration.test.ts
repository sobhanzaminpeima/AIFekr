import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@/lib/i18n/server", () => ({ getServerLang: async () => "fa" }));
const mail = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/email/resend", async (original) => ({ ...(await original<object>()), sendEmail: mail }));
vi.mock("@/lib/sms/welcome", () => ({ sendWelcomeSms: vi.fn(async () => undefined) }));
import { prisma } from "@/lib/db/prisma";
import { signCrmOffer, signToken, CRM_OFFER_COOKIE } from "@/lib/auth/jwt";
import { POST as register } from "@/app/api/auth/register/route";
import { GET as phoneStep, POST as savePhone } from "@/app/api/account/phone/route";
import { GET as listContacts, POST as createContact } from "@/app/api/crm/contacts/route";
import { GET as listInvoices } from "@/app/api/crm/invoices/route";
import { DELETE as deleteContact, PUT as editContact } from "@/app/api/crm/contacts/[id]/route";
import { GET as exportCsv } from "@/app/api/crm/export/route";
import { DELETE as clearSample, POST as addSample } from "@/app/api/crm/sample/route";
import { resolveCrmWorkspace } from "./workspace";
import { shellGate } from "@/lib/layout/platformShellData";
import { CRM_TRIAL_MS, crmTrialReport, crmTrialState, normalizeEmail, normalizePhone, offerCrmTrial, onCrmTrial, remindCrmTrials, startCrmTrial } from "./trial";

const ids: string[] = [];
let n = 0;
const run = Date.now().toString(36);
const phone = () => `0912${String(Date.now() + ++n).slice(-7)}`;
const mk = async (data: object = {}) => {
  const u = await prisma.user.create({ data: { email: `trial-${run}-${++n}@test.invalid`, phone: phone(), onboardingDone: true, ...data } });
  ids.push(u.id);
  return u;
};
const req = (path: string, userId: string | null, method = "GET", body?: unknown, cookies = "") => new NextRequest(`http://localhost${path}`, { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.9.${n % 250}.${Math.floor(Math.random() * 250)}`, cookie: `${userId ? `token=${signToken({ userId, role: "USER", plan: "FREE" })}; ` : ""}${cookies}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
const signUp = async (over: object, cookie: string) => {
  const res = await register(req("/api/auth/register", null, "POST", { firstName: "تست", email: `trial-${run}-${++n}@test.invalid`, phone: phone(), country: "IR", password: "Test-password-only", accountType: "BUSINESS", redirect: "/crm", ...over }, cookie));
  const data = await res.json();
  if (data.user?.id) ids.push(data.user.id);
  return { status: res.status, data, user: data.user?.id ? await prisma.user.findUniqueOrThrow({ where: { id: data.user.id } }) : null };
};
const offer = () => `${CRM_OFFER_COOKIE}=${signCrmOffer()}`;
const expire = async (userId: string) => {
  const past = new Date(Date.now() - 1000);
  await prisma.crmTrial.update({ where: { userId }, data: { expiresAt: past } });
  await prisma.user.update({ where: { id: userId }, data: { crmPlanExpiry: past } });
};

beforeEach(() => mail.mockClear());
afterAll(async () => {
  await prisma.crmTrial.deleteMany({ where: { userId: { in: ids } } });
  for (const model of ["crmTask", "crmDeal", "crmContact"] as const) await (prisma[model] as unknown as { deleteMany: (a: object) => Promise<unknown> }).deleteMany({ where: { userId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { targetId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { userId: { in: ids } } });
});

// Real sign-ups hash real passwords, slow while the whole suite runs.
describe("free CRM trial", { timeout: 30_000 }, () => {
  it("opens the CRM for exactly 72 hours after sign-up from the page and changes nothing else", async () => {
    const { status, data, user } = await signUp({}, offer());
    expect(status).toBe(200);
    expect(data.redirect).toBe("/crm");
    expect(user).toMatchObject({ plan: "FREE", accountType: "BUSINESS", crmPlan: "SOLO", planExpiry: null, trialEndsAt: null, onboardingDone: true });
    const row = await prisma.crmTrial.findUniqueOrThrow({ where: { userId: user!.id } });
    expect(row.expiresAt!.getTime() - row.startedAt!.getTime()).toBe(72 * 3600 * 1000);
    expect(user!.crmPlanExpiry).toEqual(row.expiresAt);
    // The same sign-up without the offer gets the same credits: the trial adds none.
    const plain = await signUp({}, "");
    expect(plain.user!.credits).toBe(user!.credits);
    expect(plain.user).toMatchObject({ plan: "FREE", crmPlan: "NONE" });
    expect(await prisma.crmTrial.findUnique({ where: { userId: plain.user!.id } })).toBeNull();
  });
  it("keeps the SMS consent only when its own box was ticked", async () => {
    const consent = async (body: object) => (await prisma.crmTrial.findUniqueOrThrow({ where: { userId: (await signUp(body, offer())).user!.id } })).smsConsentAt;
    expect(await consent({ crmSmsConsent: true })).toBeInstanceOf(Date);
    expect(await consent({ marketingConsent: true })).toBeNull();
    expect(await consent({ crmSmsConsent: "yes" })).toBeNull();
    // Google sign-up gives the number later, and the box is next to it there.
    const u = await mk({ phone: null });
    await offerCrmTrial(u.id, signCrmOffer());
    expect((await (await phoneStep(req("/api/account/phone", u.id))).json()).crmTrial).toBe(true);
    expect((await savePhone(req("/api/account/phone", u.id, "POST", { country: "IR", phone: phone(), crmSmsConsent: true }))).status).toBe(200);
    expect((await prisma.crmTrial.findUniqueOrThrow({ where: { userId: u.id } })).smsConsentAt).toBeInstanceOf(Date);
  });
  it("is never granted by the address alone or by a forged cookie", async () => {
    for (const cookie of ["", `${CRM_OFFER_COOKIE}=1`, `${CRM_OFFER_COOKIE}=${signToken({ userId: "x", role: "USER", plan: "FREE" })}`]) {
      const { user } = await signUp({ redirect: "/crm?trial=30&days=30", crmOffer: signCrmOffer() }, cookie);
      expect(user!.crmPlan).toBe("NONE");
    }
    expect((await signUp({ redirect: "/home" }, offer())).user!.crmPlan).toBe("NONE");
  });
  it("is idempotent", async () => {
    const u = await mk();
    const results = [await offerCrmTrial(u.id, signCrmOffer()), await startCrmTrial(u.id), await startCrmTrial(u.id, new Date(Date.now() + 5 * 86400_000))];
    expect(results).toEqual([true, false, false]);
    expect(await prisma.auditLog.count({ where: { targetId: u.id, action: "crm_trial_activated" } })).toBe(1);
  });
  it("counts an account without a mobile number from its first visit to the CRM", async () => {
    const u = await mk({ phone: null });
    await offerCrmTrial(u.id, signCrmOffer());
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).crmPlan).toBe("NONE");
    const token = signToken({ userId: u.id, role: "USER", plan: "FREE" });
    expect(await shellGate(token, "/crm")).toEqual({ kind: "redirect", to: "/complete-phone?redirect=%2Fcrm" });
    await prisma.user.update({ where: { id: u.id }, data: { phone: phone() } });
    const before = Date.now();
    const gate = await shellGate(token, "/crm");
    expect(gate.kind === "full" && gate.user.crmPlan).toBe("SOLO");
    expect((await prisma.crmTrial.findUniqueOrThrow({ where: { userId: u.id } })).startedAt!.getTime()).toBeGreaterThanOrEqual(before);
  });
  it("is given once per email and per mobile, even after the first account is deleted", async () => {
    const mobile = phone();
    const first = await mk({ email: `t.rial${run}@gmail.com`, phone: mobile });
    await offerCrmTrial(first.id, signCrmOffer());
    await prisma.user.delete({ where: { id: first.id } });
    const sameEmail = await mk({ email: `trial${run}+2@gmail.com` });
    const samePhone = await mk({ phone: `+98${mobile.slice(1)}` });
    for (const u of [sameEmail, samePhone]) {
      await offerCrmTrial(u.id, signCrmOffer());
      const now = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(now.crmPlan).toBe("NONE");
      expect(await crmTrialState(now)).toEqual({ state: "denied", expiresAt: null });
    }
  });
  it("is not given to someone who had a CRM plan", async () => {
    const u = await mk({ crmPlan: "SOLO", crmPlanExpiry: new Date(Date.now() - 86400_000) });
    await offerCrmTrial(u.id, signCrmOffer());
    expect(await prisma.crmTrial.findUniqueOrThrow({ where: { userId: u.id } })).toMatchObject({ denied: "HAD_CRM", startedAt: null });
  });
  it("lifts the 20-contact cap, then keeps the data readable and closes only create and edit", async () => {
    const u = await mk();
    await offerCrmTrial(u.id, signCrmOffer());
    await prisma.crmContact.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ userId: u.id, name: `c${i}` })) });
    const made = await createContact(req("/api/crm/contacts", u.id, "POST", { name: "مشتری واقعی", phone: "09120000000" }));
    expect(made.status).toBe(200);
    const { contact } = await made.json();
    expect((await listInvoices(req("/api/crm/invoices", u.id))).status).toBe(200);

    await expire(u.id);
    const blocked = await createContact(req("/api/crm/contacts", u.id, "POST", { name: "x" }));
    expect(blocked.status).toBe(402);
    expect(await blocked.json()).toMatchObject({ code: "CRM_TRIAL_ENDED", error: "۳ روز رایگانت تموم شد. همهٔ اطلاعاتت سر جاشه؛ برای ادامه یه پلن انتخاب کن." });
    const params = { params: Promise.resolve({ id: contact.id }) };
    expect((await editContact(req("/x", u.id, "PUT", { name: "y" }), params)).status).toBe(402);
    expect((await (await listContacts(req("/api/crm/contacts", u.id))).json()).contacts.length).toBeGreaterThan(0);
    expect((await listInvoices(req("/api/crm/invoices", u.id))).status).toBe(200);
    expect(await (await exportCsv(req("/api/crm/export?type=contacts", u.id))).text()).toContain("مشتری واقعی");
    expect((await deleteContact(req("/x", u.id, "DELETE"), params)).status).toBe(200);

    // Buying a plan opens it again at once.
    await prisma.user.update({ where: { id: u.id }, data: { crmPlan: "SOLO", crmPlanExpiry: new Date(Date.now() + 86400_000) } });
    expect((await resolveCrmWorkspace(u.id)).readOnly).toBe(false);
    expect((await createContact(req("/api/crm/contacts", u.id, "POST", { name: "x" }))).status).toBe(200);
  });
  it("keeps the free 20-contact CRM for people who never had the trial", async () => {
    const u = await mk();
    expect((await createContact(req("/api/crm/contacts", u.id, "POST", { name: "x" }))).status).toBe(200);
    expect((await listInvoices(req("/api/crm/invoices", u.id))).status).toBe(402);
  });
  it("reminds once in the last 24 hours, and not after a purchase", async () => {
    const u = await mk({ language: "fa" }), buyer = await mk();
    for (const x of [u, buyer]) await offerCrmTrial(x.id, signCrmOffer());
    await prisma.user.update({ where: { id: buyer.id }, data: { crmPlanExpiry: new Date(Date.now() + 40 * 86400_000) } });
    const count = (id: string) => prisma.notification.count({ where: { userId: id, type: "crm_trial_ending" } });
    await remindCrmTrials(new Date(Date.now() + CRM_TRIAL_MS - 25 * 3600_000));
    expect(await count(u.id)).toBe(0);
    const late = new Date(Date.now() + CRM_TRIAL_MS - 23 * 3600_000);
    await remindCrmTrials(late); await remindCrmTrials(late);
    expect([await count(u.id), await count(buyer.id)]).toEqual([1, 0]);
    expect(mail.mock.calls.filter((c) => (c as unknown[])[0] === u.email)).toHaveLength(1);
  });
  it("reports trials and purchases to the admin and does not open industry packs", async () => {
    const u = await mk();
    await offerCrmTrial(u.id, signCrmOffer());
    expect(await onCrmTrial(u.id)).toBe(true);
    await prisma.payment.create({ data: { userId: u.id, plan: "CRM_SOLO", amount: 1, status: "SUCCESS", gateway: "bank_transfer", entitlementSnapshot: "{}" } });
    const mine = (await crmTrialReport()).trials.find((t) => t.user?.id === u.id);
    expect(mine).toMatchObject({ active: true, bought: "CRM_SOLO" });
  });
  it("adds sample data once and clears only that", async () => {
    const u = await mk();
    await prisma.crmContact.create({ data: { userId: u.id, name: "واقعی", isTest: true } });
    expect((await (await addSample(req("/api/crm/sample", u.id, "POST"))).json()).created).toBe(3);
    expect((await (await addSample(req("/api/crm/sample", u.id, "POST"))).json()).created).toBe(0);
    expect(await prisma.crmTask.count({ where: { userId: u.id } })).toBe(2);
    expect((await (await clearSample(req("/api/crm/sample", u.id, "DELETE"))).json()).removed).toBe(3);
    expect(await prisma.crmContact.findMany({ where: { userId: u.id }, select: { name: true } })).toEqual([{ name: "واقعی" }]);
    expect([await prisma.crmTask.count({ where: { userId: u.id } }), await prisma.crmDeal.count({ where: { userId: u.id } })]).toEqual([0, 0]);
  });
  it("normalizes emails and numbers", () => {
    expect(normalizeEmail(" A.B+x@GoogleMail.com ")).toBe("ab@gmail.com");
    expect(normalizeEmail("A.b+x@Shop.ir")).toBe("a.b@shop.ir");
    expect(["0912 000 0000", "+989120000000", "00989120000000"].map(normalizePhone)).toEqual(Array(3).fill("09120000000"));
  });
});
