import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ payment: vi.fn(), pkg: vi.fn(), tier: vi.fn(), audit: vi.fn(), auditCreate: vi.fn(), config: vi.fn(), pattern: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { payment: { findUnique: m.payment }, package: { findUnique: m.pkg }, creditPricingTier: { findUnique: m.tier }, auditLog: { findFirst: m.audit, create: m.auditCreate } } }));
vi.mock("./config", () => ({ getSmsConfig: m.config }));
vi.mock("./onesmsApi", () => ({ onesmsPattern: m.pattern }));
import { notifyPaymentSms, sendEventSms, SMS_EVENTS } from "./events";

const onesms = { provider: "onesms", apiKey: "k", lineNumber: "9890007612", otpTemplateId: "x", otpParam: "1", source: "admin" };
const pay = (over: Record<string, unknown>) => ({ id: "pay_12345678", plan: "PRO", status: "SUCCESS", gateway: "zarinpal", amount: 490000, refId: "A1", receiptAt: null, reviewNote: null, entitlementSnapshot: "{}", user: { phone: "09121234567" }, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  m.config.mockResolvedValue(onesms);
  m.audit.mockResolvedValue(null);
  m.pattern.mockResolvedValue({ code: 0 });
  m.pkg.mockResolvedValue({ name: "حرفه‌ای" });
});

describe("sendEventSms", () => {
  it("sends the pattern with numbered values and records it once", async () => {
    expect(await sendEventSms("team_invite", "09121234567", ["علی", "تیم الف"], "inv1")).toBe(true);
    expect(m.pattern).toHaveBeenCalledWith("k", "9890007612", "09121234567", SMS_EVENTS.team_invite, { "1": "علی", "2": "تیم الف" });
    expect(m.auditCreate).toHaveBeenCalledWith({ data: { actorId: "SYSTEM", action: "sms.team_invite", targetId: "inv1" } });
  });

  it("skips an already sent event, a non-Iranian number and a non-OneSMS provider", async () => {
    m.audit.mockResolvedValueOnce({ id: "a" });
    expect(await sendEventSms("plan_expired", "09121234567", ["x"], "k1")).toBe(false);
    expect(await sendEventSms("plan_expired", "+905551112233", ["x"], "k2")).toBe(false);
    m.config.mockResolvedValueOnce({ ...onesms, provider: "smsir" });
    expect(await sendEventSms("plan_expired", "09121234567", ["x"], "k3")).toBe(false);
    expect(m.pattern).not.toHaveBeenCalled();
  });

  it("never throws when OneSMS fails, and does not record a failed send", async () => {
    m.pattern.mockRejectedValueOnce(new Error("down"));
    expect(await sendEventSms("plan_expired", "09121234567", ["x"], "k")).toBe(false);
    expect(m.auditCreate).not.toHaveBeenCalled();
  });
});

describe("notifyPaymentSms", () => {
  it("maps a successful package payment to payment_success", async () => {
    m.payment.mockResolvedValue(pay({}));
    await notifyPaymentSms("pay_12345678");
    expect(m.pattern).toHaveBeenCalledWith("k", "9890007612", "09121234567", SMS_EVENTS.payment_success, { "1": "۴۹۰٬۰۰۰", "2": "حرفه‌ای", "3": "A1" });
  });

  it("maps a credit top-up to credit_topup with the credit count", async () => {
    m.payment.mockResolvedValue(pay({ plan: "CREDITS_t1", entitlementSnapshot: JSON.stringify({ credits: 500 }) }));
    await notifyPaymentSms("pay_12345678");
    expect(m.pattern.mock.calls[0][3]).toBe(SMS_EVENTS.credit_topup);
    expect(m.pattern.mock.calls[0][4]).toEqual({ "1": "۵۰۰", "2": "A1" });
  });

  it("sends receipt_received, receipt_rejected with the reason, and payment_failed", async () => {
    m.payment.mockResolvedValueOnce(pay({ status: "PENDING", gateway: "bank_transfer", receiptAt: new Date() }));
    await notifyPaymentSms("p");
    m.payment.mockResolvedValueOnce(pay({ status: "REJECTED", gateway: "bank_transfer", receiptAt: new Date(), reviewNote: "مبلغ ناقص" }));
    await notifyPaymentSms("p");
    m.payment.mockResolvedValueOnce(pay({ status: "FAILED" }));
    await notifyPaymentSms("p");
    expect(m.pattern.mock.calls.map((c) => c[3])).toEqual([SMS_EVENTS.receipt_received, SMS_EVENTS.receipt_rejected, SMS_EVENTS.payment_failed]);
    expect(m.pattern.mock.calls[1][4]).toEqual({ "1": "۴۹۰٬۰۰۰", "2": "مبلغ ناقص" });
  });

  it("sends nothing for non-Toman gateways", async () => {
    m.payment.mockResolvedValue(pay({ gateway: "blupay" }));
    await notifyPaymentSms("p");
    expect(m.pattern).not.toHaveBeenCalled();
  });
});
