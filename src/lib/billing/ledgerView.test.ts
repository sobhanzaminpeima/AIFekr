import { describe, expect, it } from "vitest";
import { netSettledCharges } from "./ledgerView";

const row = (id: string, type: string, delta: number, balanceAfter: number, usageLogId: string | null, module = "voice_studio", t = 0) =>
  ({ id, type, delta, balanceAfter, module, usageLogId, createdAt: new Date(1_700_000_000_000 + t * 1000) });

describe("netSettledCharges", () => {
  it("shows one net line per voice generation", () => {
    // newest first, as the API returns them
    const out = netSettledCharges([
      row("r2", "REFUND", 25, 875, "u2", "voice_studio", 4),
      row("s2", "SPEND", -50, 850, "u2", "voice_studio", 3),
      row("r1", "REFUND", 50, 900, "u1", "voice_studio", 2),
      row("s1", "SPEND", -100, 850, "u1", "voice_studio", 1),
    ]);
    expect(out.map((r) => [r.id, r.delta, r.balanceAfter])).toEqual([["s2", -25, 875], ["s1", -50, 900]]);
    expect(out.every((r) => r.settled)).toBe(true);
    expect(out.some((r) => "usageLogId" in r)).toBe(false);
  });

  it("leaves other refunds and charges as they are", () => {
    const out = netSettledCharges([
      row("r", "REFUND", 10, 100, "u9", "chat"),
      row("s", "SPEND", -10, 90, "u9", "chat"),
      row("v", "SPEND", -40, 100, "u8"),
    ]);
    expect(out.map((r) => r.id)).toEqual(["r", "s", "v"]);
  });

  it("keeps a voice refund whose charge is on another page", () => {
    expect(netSettledCharges([row("r", "REFUND", 50, 900, "u1")]).map((r) => r.id)).toEqual(["r"]);
  });
});
