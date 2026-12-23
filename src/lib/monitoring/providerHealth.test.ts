import { beforeEach, describe, expect, it, vi } from "vitest";
const mail = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/email/resend", () => ({ sendEmail: mail }));
import { prisma } from "@/lib/db/prisma";
import { PERMISSION_RETRY_MS, reopenAfterProbe, shouldProbe, allowProviderRetry, isPaused, isProviderFault, providerHealth, providerPaused, recordProviderFailure, recordProviderSuccess, redact, statusOf, RETRY_AFTER_MS } from "./providerHealth";

const quota = { code: "ELEVENLABS_QUOTA_EXCEEDED", httpStatus: 401, detail: "This request exceeds your quota" };
let id = "";
beforeEach(async () => { id = `t-${Math.random().toString(36).slice(2)}`; mail.mockClear(); });

describe("provider health", () => {
  it("alerts every admin once, at the third failure in a row", async () => {
    const admin = await prisma.user.create({ data: { email: `${id}@test.local`, name: "Admin", role: "ADMIN" } });
    try {
      for (let i = 0; i < 5; i++) await recordProviderFailure(id, "Voice", quota);
      const count = await prisma.notification.count({ where: { userId: admin.id, type: "provider_outage" } });
      expect(count).toBe(1);
      expect(mail.mock.calls.filter((c) => (c as unknown[])[0] === admin.email)).toHaveLength(1);
      expect(await providerHealth(id)).toMatchObject({ failures: 5, code: "ELEVENLABS_QUOTA_EXCEEDED", httpStatus: 401 });
    } finally {
      await prisma.notification.deleteMany({ where: { userId: admin.id } });
      await prisma.user.delete({ where: { id: admin.id } });
    }
  });
  it("does not alert when a success comes in between", async () => {
    await recordProviderFailure(id, "Voice", quota); await recordProviderFailure(id, "Voice", quota);
    await recordProviderSuccess(id, "Voice");
    await recordProviderFailure(id, "Voice", quota);
    expect(mail).not.toHaveBeenCalled();
    expect((await providerHealth(id))?.failures).toBe(1);
  });
  it("pauses at once for a rejected key, only after three for other failures", async () => {
    await recordProviderFailure(id, "Voice", { code: "HTTP_500", httpStatus: 500 });
    expect(await providerPaused(id)).toBe(false);
    await recordProviderFailure(id, "Voice", { code: "ELEVENLABS_INVALID_API_KEY", httpStatus: 401 });
    expect(await providerPaused(id)).toBe(true);
  });
  it("lets an attempt through after the pause or an admin retry", async () => {
    await recordProviderFailure(id, "Voice", { code: "HTTP_401", httpStatus: 401 });
    const h = await providerHealth(id);
    expect(isPaused(h, Date.now() + RETRY_AFTER_MS + 1000)).toBe(false);
    await allowProviderRetry(id);
    expect(await providerPaused(id)).toBe(false);
    expect((await providerHealth(id))?.code).toBe("HTTP_401");
  });
  it("probes an account problem, reopens by itself, and does not flap when the real call still fails", async () => {
    const fail = (code: string, detail: string) => recordProviderFailure(id, "Voice", { code, httpStatus: 401, detail });
    const age = async () => { const key = `providerHealth:${id}`, h = await providerHealth(id); await prisma.siteSetting.update({ where: { key }, data: { value: JSON.stringify({ ...h, lastFailureAt: new Date(Date.now() - 121_000).toISOString() }) } }); };
    await fail("ELEVENLABS_INVALID_API_KEY", "Invalid API key");
    expect(shouldProbe(await providerHealth(id))).toBe(false);
    await age();
    expect(shouldProbe(await providerHealth(id))).toBe(true);
    await reopenAfterProbe(id);
    expect(await providerPaused(id)).toBe(false);
    await fail("ELEVENLABS_INVALID_API_KEY", "Invalid API key");
    await age();
    expect(await providerPaused(id)).toBe(true);
    expect(shouldProbe(await providerHealth(id))).toBe(false);
    await allowProviderRetry(id);
    expect(await providerPaused(id)).toBe(false);
  });
  it("retries a missing speech permission after three minutes without a free check", async () => {
    await recordProviderFailure(id, "Voice", { code: "ELEVENLABS_MISSING_PERMISSIONS", httpStatus: 401, detail: "missing the permission text_to_speech" });
    const h = await providerHealth(id);
    expect(isPaused(h)).toBe(true);
    expect(shouldProbe(h, Date.now() + 130_000)).toBe(false);
    expect(isPaused(h, Date.now() + PERMISSION_RETRY_MS + 1000)).toBe(false);
  });
  it("reads statuses, ignores refused requests and removes keys", () => {
    expect(statusOf(new Error("IMAGE_PROVIDER_HTTP_403"))).toBe(403);
    expect(statusOf(new Error("Claude error 429: slow down"))).toBe(429);
    expect(statusOf(new Error("fetch failed"))).toBeNull();
    expect(isProviderFault(422)).toBe(false);
    expect(isProviderFault(null)).toBe(true);
    expect(redact("bad key sk_1234567890abcdef used")).toBe("bad key [key] used");
  });
});
