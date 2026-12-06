import { describe, expect, it } from "vitest";
import { chequeLines, daysUntil, CHEQUE_TRANSITIONS } from "./cheques";
import { depreciationSchedule, dueMonths } from "./fixedAssets";
import { TAX_PACKS, packFor, missingRates } from "./taxPacks";
import { detectColumns, parseAmount, parseTable, previewAccounts, openingLines, guessAccountType } from "./importer";

describe("cheques", () => {
  it("posts balanced pairs for every event", () => {
    expect(chequeLines("received", "registered", "pending")).toEqual(["1150", "1200"]);
    expect(chequeLines("received", "cleared", "bounced")).toEqual(["1000", "1200"]);
    expect(chequeLines("issued", "cleared", "pending")).toEqual(["2050", "1000"]);
    expect(chequeLines("issued", "bounced", "pending")).toEqual(["2050", "2000"]);
  });
  it("only allows forward transitions", () => {
    expect(CHEQUE_TRANSITIONS.cleared).toEqual([]);
    expect(CHEQUE_TRANSITIONS.bounced).toEqual(["cleared"]);
  });
  it("counts whole days", () => {
    expect(daysUntil(new Date("2026-12-10T01:00Z"), new Date("2026-12-06T23:00Z"))).toBe(4);
    expect(daysUntil(new Date("2026-12-01"), new Date("2026-12-06"))).toBe(-5);
  });
});

describe("fixed assets", () => {
  it("schedule sums exactly to cost - salvage", () => {
    const s = depreciationSchedule({ cost: 1000, salvageValue: 0, usefulLifeMonths: 3, purchaseDate: new Date("2026-01-15") });
    expect(s.map((x) => x.month)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(s.reduce((a, x) => a + x.amount, 0)).toBeCloseTo(1000, 2);
    expect(s[2].amount).toBeCloseTo(333.34, 2);
  });
  it("due months skip posted and current month", () => {
    const s = depreciationSchedule({ cost: 120, salvageValue: 0, usefulLifeMonths: 12, purchaseDate: new Date("2026-08-10") });
    const due = dueMonths(s, new Set(["2026-09"]), new Date("2026-12-06"));
    expect(due.map((d) => d.month)).toEqual(["2026-10", "2026-11"]);
  });
});

describe("tax packs", () => {
  it("each pack has one default", () => {
    for (const p of TAX_PACKS) expect(p.rates.filter((r) => r.isDefault).length).toBeLessThanOrEqual(1);
    expect(packFor("gb")?.country).toBe("GB");
  });
  it("missing rates skip existing", () => {
    const gb = packFor("GB")!;
    const m = missingRates(gb, gb.rates.map((r) => ({ name: r.name, ratePercent: r.ratePercent })), "en");
    expect(m.length).toBe(0);
  });
});

describe("importer", () => {
  it("parses Persian and EU amounts", () => {
    expect(parseAmount("۱۲٬۵۰۰")).toBe(12500);
    expect(parseAmount("(300)")).toBe(-300);
    expect(parseAmount("1.234,50")).toBeCloseTo(1234.5);
  });
  it("detects headers and builds a balanced opening", () => {
    const t = parseTable("کد\tنام حساب\tبدهکار\tبستانکار\n1000\tصندوق\t500\t0\n2000\tبدهی\t0\t200");
    expect(detectColumns(t[0]).name).toBe(1);
    const p = previewAccounts(t);
    expect(p.rows.length).toBe(2);
    const { lines, difference } = openingLines(p.rows.map((r) => ({ code: r.code, debit: r.debit, credit: r.credit })));
    const d = lines.reduce((s: number, l) => s + ("debit" in l ? l.debit : 0), 0);
    const c = lines.reduce((s: number, l) => s + ("credit" in l ? l.credit : 0), 0);
    expect(d).toBeCloseTo(c);
    expect(Math.abs(difference)).toBeCloseTo(300);
    expect(guessAccountType("Bank account")).toBe("asset");
  });
});
