import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ admin: vi.fn(), users: vi.fn(), create: vi.fn(), update: vi.fn(), audit: vi.fn(), send: vi.fn(), sum: vi.fn(), first: vi.fn() }));
vi.mock("@/lib/auth/middleware", () => ({ requireAdmin: m.admin, unauthorizedResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findMany: m.users }, crmTrialSms: { count: async () => 0 }, smsBroadcast: { create: m.create, update: m.update, aggregate: m.sum, findFirst: m.first }, auditLog: { create: m.audit } } }));
vi.mock("@/lib/sms/send", () => ({ sendTextSms: m.send }));
vi.mock("@/lib/utils/rateLimit", () => ({ rateLimit: () => ({ allowed: true }) }));
import { POST } from "./route";

const post = (body: unknown) => POST(new NextRequest("http://localhost/api/admin/sms/send", { method: "POST", body: JSON.stringify(body) }));
const segment = { type: "segment", segment: { paid: "unpaid" } };

beforeEach(() => {
  vi.clearAllMocks();
  m.admin.mockResolvedValue({ id: "admin1", role: "ADMIN" });
  m.users.mockResolvedValue([{ phone: "09121111111" }, { phone: "09122222222" }, { phone: "09122222222" }, { phone: "bad" }]);
  m.create.mockResolvedValue({ id: "b1" });
  m.send.mockResolvedValue({ sent: 2, failed: 0, cost: 2, errors: [] });
  m.sum.mockResolvedValue({ _sum: { recipients: 0 } });
  m.first.mockResolvedValue(null);
});

describe("admin SMS send", () => {
  it("refuses anyone who is not an admin", async () => {
    m.admin.mockResolvedValue(null);
    expect((await post({ audience: segment, text: "سلام", preview: true })).status).toBe(401);
    expect(m.send).not.toHaveBeenCalled();
  });

  it("previews distinct valid numbers, masked, and sends nothing", async () => {
    const body = await (await post({ audience: segment, text: "سلام", preview: true })).json();
    expect(body.recipients).toBe(2);
    expect(body.sample).toEqual(["0912***1111", "0912***2222"]);
    expect(m.send).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
  });

  it("counts why numbers were left out: not an Iranian mobile, and repeated", async () => {
    const body = await (await post({ audience: segment, text: "سلام", preview: true })).json();
    expect(body.reasons).toEqual({ invalid: 1, duplicate: 1, optedOut: 0, excluded: 0 });
    expect(body.skipped).toBe(2);
  });

  it("never sends to a foreign number, even typed in by hand", async () => {
    const body = await (await post({ audience: { type: "phones", phones: ["+905321234567", "00491701234567", "09123334444", "۰۹۱۲۳۳۳۵۵۵۵"] }, text: "سلام", preview: true })).json();
    expect(body.recipients).toBe(2);
    expect(body.reasons.invalid).toBe(2);
  });

  it("refuses a send whose count no longer matches the preview", async () => {
    const res = await post({ audience: segment, text: "سلام", confirmCount: 5 });
    expect(res.status).toBe(409);
    expect(m.send).not.toHaveBeenCalled();
  });

  it("sends the confirmed audience once, records counts and audits, without storing numbers", async () => {
    const res = await post({ audience: segment, text: "سلام", confirmCount: 2 });
    expect(res.status).toBe(200);
    expect(m.send).toHaveBeenCalledWith(["09121111111", "09122222222"], "سلام");
    expect(JSON.stringify(m.create.mock.calls[0][0])).not.toContain("0912");
    expect(m.update.mock.calls[0][0].data).toMatchObject({ sent: 2, failed: 0, status: "done" });
    expect(m.audit).toHaveBeenCalledTimes(1);
  });

  it("only ever targets customers, never admins, blocked or opted-out users", async () => {
    await post({ audience: segment, text: "سلام", preview: true });
    const where = JSON.stringify(m.users.mock.calls[0][0].where);
    expect(where).toContain('"role":"USER"');
    expect(where).toContain('"followupSuppressions":{"none":{}}');
  });

  it("applies the same rules to picked users: customers only, opted-out counted and left out", async () => {
    m.users.mockResolvedValue([
      { phone: "09121111111", growthProfile: null, _count: { followupSuppressions: 0 } },
      { phone: "09122222222", growthProfile: { unsubscribedAt: new Date() }, _count: { followupSuppressions: 0 } },
      { phone: "09123333333", growthProfile: null, _count: { followupSuppressions: 1 } },
    ]);
    const body = await (await post({ audience: { type: "users", userIds: ["u1", "u2", "u3", "admin1"] }, text: "سلام", preview: true })).json();
    const where = JSON.stringify(m.users.mock.calls[0][0].where);
    expect(where).toContain('"role":"USER"');
    expect(where).toContain('"isBlocked":false');
    expect(body.recipients).toBe(1);
    expect(body.reasons).toMatchObject({ optedOut: 2, excluded: 1 });
  });

  it("records a send to one typed number as a single send", async () => {
    m.send.mockResolvedValue({ sent: 1, failed: 0, cost: 1, errors: [] });
    const res = await post({ audience: { type: "phones", phones: ["09121111111"] }, text: "سلام", confirmCount: 1 });
    expect(res.status).toBe(200);
    expect(m.send).toHaveBeenCalledWith(["09121111111"], "سلام");
    expect(JSON.parse(m.create.mock.calls[0][0].data.audience)).toMatchObject({ type: "single" });
  });

  it("estimates messages and shows what is left of today's quota", async () => {
    m.sum.mockResolvedValue({ _sum: { recipients: 1200 } });
    const body = await (await post({ audience: segment, text: "x".repeat(150), preview: true })).json();
    expect(body.segments).toBe(3);
    expect(body.estimatedMessages).toBe(6);
    expect(body.quota).toMatchObject({ used: 1200, cap: 5000, remaining: 3800 });
  });

  it("stops a send that would pass the daily limit", async () => {
    m.sum.mockResolvedValue({ _sum: { recipients: 4999 } });
    const res = await post({ audience: segment, text: "سلام", confirmCount: 2 });
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("DAILY_CAP");
    expect(m.send).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
  });

  it("refuses the same text to several people twice in a day unless confirmed", async () => {
    m.first.mockResolvedValue({ id: "old" });
    const preview = await (await post({ audience: segment, text: "سلام", preview: true })).json();
    expect(preview.duplicateRecent).toBe(true);
    const blocked = await post({ audience: segment, text: "سلام", confirmCount: 2 });
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).code).toBe("DUPLICATE_RECENT");
    expect(m.send).not.toHaveBeenCalled();
    const ok = await post({ audience: segment, text: "سلام", confirmCount: 2, allowDuplicate: true });
    expect(ok.status).toBe(200);
    expect(JSON.parse(m.audit.mock.calls[0][0].data.metadata).duplicateConfirmed).toBe(true);
  });

  it("does not treat a single message as a duplicate", async () => {
    m.first.mockResolvedValue({ id: "old" });
    const body = await (await post({ audience: { type: "phones", phones: ["09121111111"] }, text: "سلام", preview: true })).json();
    expect(body.duplicateRecent).toBe(false);
    expect(m.first).not.toHaveBeenCalled();
  });
});
