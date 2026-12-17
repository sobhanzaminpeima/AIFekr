import { describe, expect, it } from "vitest";
import { JournalSchema, trimJournal } from "./journal";

const pos = (i: number, closed: boolean) => ({ id: `p${i}`, symbol: "XAUUSD", side: "buy" as const, qty: 0.1, entry: 1, stop: 0.9, target: 1.2, openedAt: i, ...(closed ? { closedAt: 1000 + i, exit: 1.1, r: 1 } : {}) });

describe("journal", () => {
  it("rejects bad input", () => {
    expect(JournalSchema.safeParse({ positions: [{ ...pos(1, false), side: "long" }] }).success).toBe(false);
    expect(JournalSchema.safeParse({ positions: [{ ...pos(1, false), entry: Infinity }] }).success).toBe(false);
    expect(JournalSchema.safeParse({ positions: [], settings: { equity: 1e4, riskPct: 50, dailyLossLimitPct: 3, maxTradesPerDay: 3, minRewardRisk: 1.5 } }).success).toBe(false);
  });
  it("keeps open positions and the newest closed ones", () => {
    const j = trimJournal({ positions: [pos(1, false), ...Array.from({ length: 10 }, (_, i) => pos(i + 2, true))] }, 3);
    expect(j.positions.map((p) => p.id)).toEqual(["p1", "p9", "p10", "p11"]);
  });
});
