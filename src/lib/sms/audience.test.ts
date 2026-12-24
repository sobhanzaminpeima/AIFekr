import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ users: vi.fn(), sum: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findMany: m.users }, crmTrialSms: { count: async () => 0 }, smsBroadcast: { aggregate: m.sum } } }));
import { audienceStats, dailyCap, normalizeMobile, smsQuota } from "./audience";

const row = (phone: string | null, over: { consent?: boolean; unsub?: boolean; suppressed?: number } = {}) => ({
  phone,
  growthProfile: over.consent === undefined && !over.unsub ? null : { marketingConsent: !!over.consent, unsubscribedAt: over.unsub ? new Date() : null },
  _count: { followupSuppressions: over.suppressed ?? 0 },
});

beforeEach(() => { vi.clearAllMocks(); delete process.env.ADMIN_SMS_DAILY_CAP; });

describe("normalizeMobile", () => {
  it("accepts every common way an Iranian mobile is written", () => {
    for (const v of ["09121234567", "9121234567", "+989121234567", "989121234567", "۰۹۱۲۱۲۳۴۵۶۷", "0912 123-4567"]) expect(normalizeMobile(v)).toBe("09121234567");
  });
  it("rejects landlines, foreign and short numbers", () => {
    for (const v of ["02112345678", "+905321234567", "0912123456", "abc", ""]) expect(normalizeMobile(v)).toBeNull();
  });
});

describe("audienceStats", () => {
  it("counts only real Iranian mobiles and separates opted-out, foreign and no-number customers", async () => {
    m.users.mockResolvedValue([
      row("09121111111", { consent: true }),
      row("+989121111111"), // same person as above, saved another way
      Object.assign(row("09122222222"), { credits: 0 }), // reachable and out of credits
      row("09123333333", { unsub: true }),
      row("09124444444", { suppressed: 1 }),
      row("+905321234567"),
      row(null),
    ]);
    const s = await audienceStats();
    expect(s).toEqual({ customers: 7, withNumber: 6, iranian: 4, notIranian: 1, optedOut: 2, reachable: 2, consented: 1, zeroCredit: 1 });
    expect(JSON.stringify(m.users.mock.calls[0][0].where)).toContain('"role":"USER"');
  });
});

describe("smsQuota", () => {
  it("uses the default cap and what the last 24 hours already reached", async () => {
    m.sum.mockResolvedValue({ _sum: { recipients: 1200 } });
    expect(await smsQuota()).toEqual({ used: 1200, cap: 5000, remaining: 3800 });
    expect(JSON.stringify(m.sum.mock.calls[0][0].where)).toContain('"status":{"not":"failed"}');
  });
  it("reads the cap from the environment and never goes below zero", async () => {
    process.env.ADMIN_SMS_DAILY_CAP = "100";
    m.sum.mockResolvedValue({ _sum: { recipients: 250 } });
    expect(await smsQuota()).toEqual({ used: 250, cap: 100, remaining: 0 });
  });
  it("ignores a bad cap value", () => {
    process.env.ADMIN_SMS_DAILY_CAP = "abc";
    expect(dailyCap()).toBe(5000);
  });
});

describe("segmentWhere zeroCredits", () => {
  it("adds a credits <= 0 filter only when asked", async () => {
    const { segmentWhere } = await import("./audience");
    const on = JSON.stringify(segmentWhere({ zeroCredits: true }));
    expect(on).toContain('"credits":{"lte":0}');
    expect(JSON.stringify(segmentWhere({}))).not.toContain("credits");
  });
});
