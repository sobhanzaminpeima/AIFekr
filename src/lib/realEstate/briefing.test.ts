import { expect, it } from "vitest";
import { applyDismissals, parseDismissInput, rankInsights, type Insight } from "./briefing";

const mk = (code: string, priority: Insight["priority"], count: number): Insight => ({ code, priority, count, range: { from: null, to: "x" }, source: "s", href: "/", action: "a" });

it("drops empty and uncomputable insights and orders by priority then count", () => {
  const out = rankInsights([mk("low_big", "low", 50), null, mk("zero", "high", 0), mk("high_small", "high", 1), mk("med", "medium", 3), mk("high_big", "high", 9)]);
  expect(out.map((i) => i.code)).toEqual(["high_big", "high_small", "med", "low_big"]);
});

it("validates dismiss input: known codes only, snooze 1/3/7 days, restore", () => {
  expect(parseDismissInput({ code: "stale_inventory", action: "dismiss" })).toEqual({ ok: true, value: { code: "stale_inventory", action: "dismiss" } });
  expect(parseDismissInput({ code: "overdue_followups", action: "snooze", days: "3" })).toEqual({ ok: true, value: { code: "overdue_followups", action: "snooze", days: 3 } });
  expect(parseDismissInput({ code: "overdue_followups", action: "restore" }).ok).toBe(true);
  expect(parseDismissInput({ code: "overdue_followups", action: "snooze", days: 30 })).toEqual({ ok: false, code: "invalid_snooze_days" });
  expect(parseDismissInput({ code: "anything_else", action: "dismiss" })).toEqual({ ok: false, code: "unknown_insight" });
  expect(parseDismissInput({ code: "stale_inventory", action: "delete" })).toEqual({ ok: false, code: "invalid_action" });
  expect(parseDismissInput(null)).toEqual({ ok: false, code: "unknown_insight" });
});

it("dismiss hides until the count rises or it expires; snooze hides until its date regardless of count", () => {
  const now = new Date("2026-12-03T10:00:00Z"), later = new Date("2026-12-05T10:00:00Z"), past = new Date("2026-12-02T10:00:00Z");
  const list = [mk("a", "high", 2), mk("b", "high", 5), mk("c", "medium", 1), mk("d", "low", 4)];
  const { visible, hidden } = applyDismissals(list, [
    { code: "a", mode: "dismiss", countAtAction: 2, until: later }, // same count → hidden
    { code: "b", mode: "dismiss", countAtAction: 3, until: later }, // rose 3→5 → back
    { code: "c", mode: "snooze", countAtAction: 0, until: later },  // snoozed → hidden even though count > 0
    { code: "d", mode: "snooze", countAtAction: 4, until: past },   // expired → back
  ], now);
  expect(visible.map((i) => i.code)).toEqual(["b", "d"]);
  expect(hidden).toEqual([{ code: "a", mode: "dismiss", until: later.toISOString() }, { code: "c", mode: "snooze", until: later.toISOString() }]);
});
