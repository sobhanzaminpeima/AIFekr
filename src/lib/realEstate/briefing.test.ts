import { expect, it } from "vitest";
import { rankInsights, type Insight } from "./briefing";

const mk = (code: string, priority: Insight["priority"], count: number): Insight => ({ code, priority, count, range: { from: null, to: "x" }, source: "s", href: "/", action: "a" });

it("drops empty and uncomputable insights and orders by priority then count", () => {
  const out = rankInsights([mk("low_big", "low", 50), null, mk("zero", "high", 0), mk("high_small", "high", 1), mk("med", "medium", 3), mk("high_big", "high", 9)]);
  expect(out.map((i) => i.code)).toEqual(["high_big", "high_small", "med", "low_big"]);
});
