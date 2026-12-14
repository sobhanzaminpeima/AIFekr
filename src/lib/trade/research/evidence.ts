import { calibrate, GRADE_LABEL_FA, type Calibration } from "../forecast/calibration";
import type { Forecast } from "../forecast/client";
import { atr, rsi, sma } from "../indicators";
import type { Candle } from "../types";

/** One fact an agent may cite as [E#]. Every number in a report must come from one of these. */
export type Evidence = { id: string; label: string; value: number | string; unit?: string; source: string; asOf: string };

export type Headline = { title: string; url: string; publishedAt?: string };

export type EvidenceInput = {
  symbol: string;
  label: string;
  interval: string;
  candles: readonly Candle[];
  source: string;
  forecast?: Forecast | null;
  calibration?: Calibration | null;
  headlines?: readonly Headline[];
};

const r = (x: number, d: number) => Number(x.toFixed(d));

export function buildEvidence(input: EvidenceInput): Evidence[] {
  const { candles, source } = input;
  if (candles.length < 60) throw new Error("need at least 60 closed bars for a report");
  const closes = candles.map((c) => c.c);
  const last = candles[candles.length - 1];
  const asOf = new Date(last.t).toISOString();
  const dp = last.c >= 1000 ? 2 : last.c >= 10 ? 3 : 5;
  const out: Evidence[] = [];
  const add = (label: string, value: number | string, unit?: string, src = source) => out.push({ id: `E${out.length + 1}`, label, value, ...(unit ? { unit } : {}), source: src, asOf });
  const n = closes.length;
  const chg = (k: number) => r((last.c / closes[n - 1 - k] - 1) * 100, 2);
  add("آخرین قیمت بسته‌شده", r(last.c, dp));
  add("تغییر ۱ کندل", chg(1), "%");
  add("تغییر ۵ کندل", chg(5), "%");
  add("تغییر ۲۰ کندل", chg(20), "%");
  const s20 = sma(closes, 20)[n - 1] as number;
  const s50 = sma(closes, 50)[n - 1] as number;
  add("میانگین متحرک ۲۰", r(s20, dp));
  add("میانگین متحرک ۵۰", r(s50, dp));
  add("روند میانگین‌ها", s20 > s50 ? "MA20 بالای MA50" : "MA20 زیر MA50");
  add("RSI(14)", r(rsi(closes, 14)[n - 1] as number, 1));
  const a = atr(candles, 14)[n - 1] as number;
  add("ATR(14)", r(a, dp));
  add("ATR به درصد قیمت", r((a / last.c) * 100, 2), "%");
  const win = candles.slice(-20);
  add("بالاترین ۲۰ کندل (مقاومت نزدیک)", r(Math.max(...win.map((c) => c.h)), dp));
  add("پایین‌ترین ۲۰ کندل (حمایت نزدیک)", r(Math.min(...win.map((c) => c.l)), dp));
  let peak = closes[0];
  let dd = 0;
  for (const c of closes) {
    peak = Math.max(peak, c);
    dd = Math.min(dd, c / peak - 1);
  }
  add(`بیشترین افت در ${n} کندل`, r(dd * 100, 2), "%");
  const f = input.forecast;
  if (f) {
    add("Kronos: احتمال بالاتر بستن در پایان بازه", r(f.pUp * 100, 0), "%", `Kronos ${f.model}`);
    add("Kronos: صدک ۱۰ تغییر تا پایان بازه", r(f.q10EndPct, 2), "%", `Kronos ${f.model}`);
    add("Kronos: صدک ۹۰ تغییر تا پایان بازه", r(f.q90EndPct, 2), "%", `Kronos ${f.model}`);
    add("Kronos: دامنهٔ مورد انتظار", r(f.expectedRangePct, 2), "%", `Kronos ${f.model}`);
    add("کیفیت کالیبراسیون Kronos روی این نماد", GRADE_LABEL_FA[(input.calibration ?? calibrate([])).grade], undefined, "AIFekr calibration");
  }
  for (const h of input.headlines ?? []) add("تیتر خبر", h.title, undefined, h.url);
  return out;
}

export function evidenceTable(ev: readonly Evidence[]): string {
  return ev.map((e) => `[${e.id}] ${e.label}: ${e.value}${e.unit ?? ""} (منبع: ${e.source}، زمان: ${e.asOf})`).join("\n");
}
