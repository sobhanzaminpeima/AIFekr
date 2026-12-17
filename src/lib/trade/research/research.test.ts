import { describe, expect, it } from "vitest";
import { seededRandom } from "../random";
import type { Candle } from "../types";
import { buildEvidence } from "./evidence";
import { guard, numbersIn, toLatinDigits } from "./guard";
import { runResearch, type Llm } from "./run";

function bars(n = 120): Candle[] {
  const rnd = seededRandom(9);
  let p = 2630;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    const c = o * (1 + (rnd() - 0.5) * 0.01);
    p = c;
    return { t: Date.UTC(2026, 11, 1) + i * 3_600_000, o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c };
  });
}

const ev = buildEvidence({
  symbol: "XAUUSD", label: "طلا", interval: "1h", candles: bars(), source: "Twelve Data",
  forecast: { model: "Kronos-small", seed: 19, samples: 32, lastClose: 1, bands: [], pUp: 0.53, expectedRangePct: 1.1, q10EndPct: -0.9, q90EndPct: 1.0 },
  headlines: [{ title: "Fed holds rates", url: "https://example.com/a" }],
});
const atrId = ev.find((e) => e.label === "ATR(14)")!;

describe("evidence", () => {
  it("numbers every fact and keeps sources", () => {
    expect(ev[0].id).toBe("E1");
    expect(ev.every((e) => e.source && e.asOf)).toBe(true);
    expect(ev.some((e) => e.label.includes("کالیبراسیون") && e.value === "سابقهٔ کافی برای سنجش نیست")).toBe(true);
  });
});

describe("guard", () => {
  it("reads Persian digits and rejects invented numbers", () => {
    expect(toLatinDigits("۲٬۶۴۸٫۵")).toBe("2,648.5");
    expect(numbersIn("[E3] قیمت ۲٬۶۴۸ و ۳ روز")).toEqual([2648]);
    expect(guard(`ATR برابر ${atrId.value} است [${atrId.id}]`, ev).ok).toBe(true);
    expect(guard("هدف ۲۷۰۰ دلار", ev).unsupported).toEqual([2700]);
    expect(guard("سود تضمینی", ev).banned).toBe("سود تضمینی");
    expect(guard("MA20 بالای MA50 است [E7] و RSI(14) را ببین", ev).ok).toBe(true);
  });
});

describe("runResearch", () => {
  const judge = JSON.stringify({ summary: "خنثی تا خبر [E1]", stance: "صبر", scenarios: ["صعودی", "نزولی", "خنثی"].map((name) => ({ name, likelihood: "برابر", why: "[E7]", invalidation: "[E11]" })) });
  it("retries a lying agent once, then withholds it", async () => {
    let calls = 0;
    const llm: Llm = async (system, user) => {
      calls++;
      if (system.includes("داور")) return judge;
      if (system.includes("کوانت")) return "قیمت به ۹۹۹۹ می‌رسد";
      if (system.includes("بدبین") && !user.includes("رد شد")) return "حد ضرر ۱۲۳۴۵";
      return `ATR ${atrId.value} [${atrId.id}]`;
    };
    const r = await runResearch({ symbol: "XAUUSD", question: "طلا امروز؟", evidence: ev, llm });
    const byId = Object.fromEntries(r.sections.map((s) => [s.id, s.status]));
    expect(byId).toEqual({ technical: "ok", news: "ok", quant: "withheld", risk: "ok" });
    expect(r.scenarios).toHaveLength(3);
    expect(r.disclaimer).toContain("توصیهٔ سرمایه‌گذاری نیست");
    expect(calls).toBe(4 + 2 + 1);
  });
  it("falls back when the judge returns junk", async () => {
    const r = await runResearch({ symbol: "XAUUSD", question: "?", evidence: ev, llm: async () => "not json" });
    expect(r.scenarios).toEqual([]);
    expect(r.stance).toBe("صبر");
  });
});
