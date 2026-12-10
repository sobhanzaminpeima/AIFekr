import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
import { isTransient, withRetry } from "./worker";

const noSleep = async () => {};
describe("voice worker retry", () => {
  it("recognises transient database and network failures only", () => {
    expect(isTransient({ code: "P1008" })).toBe(true);
    expect(isTransient({ code: "P2028" })).toBe(true);
    expect(isTransient({ code: "ECONNRESET" })).toBe(true);
    expect(isTransient(new Error("socket hang up"))).toBe(true);
    expect(isTransient(new Error("Transaction already closed: expired"))).toBe(true);
    expect(isTransient({ name: "VoiceError", code: "RESERVATION_EXCEEDED" })).toBe(false);
    expect(isTransient(new Error("INVALID_FINAL_AUDIO"))).toBe(false);
    expect(isTransient(null)).toBe(false);
  });
  it("retries a transient failure and returns the eventual result", async () => {
    let n = 0;
    const r = await withRetry(async () => { if (++n < 3) throw Object.assign(new Error("busy"), { code: "P1008" }); return "ok"; }, 3, 1, noSleep);
    expect(r).toBe("ok"); expect(n).toBe(3);
  });
  it("gives up after the last attempt and does not retry permanent errors", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw Object.assign(new Error("busy"), { code: "P2028" }); }, 3, 1, noSleep)).rejects.toThrow("busy");
    expect(n).toBe(3);
    n = 0;
    await expect(withRetry(async () => { n++; throw new Error("INVALID_FINAL_AUDIO"); }, 3, 1, noSleep)).rejects.toThrow();
    expect(n).toBe(1);
  });
});
