export type JournalTrade = {
  openedAt: number;
  closedAt?: number;
  riskPct: number;
  hadStop: boolean;
  /** Result in R once closed. */
  r?: number;
  plannedSetup: boolean;
  minutesToHighImpactEvent?: number;
};

export type Mistake = { kind: "no_stop" | "over_risk" | "revenge" | "news" | "overtrading" | "off_plan"; tradeIndex: number; message: string };

/** Patterns that cost traders money, found in their own journal. */
export function detectMistakes(trades: readonly JournalTrade[], rules: { maxRiskPct: number; maxTradesPerDay: number; newsBlackoutMin?: number; revengeWindowMin?: number }): Mistake[] {
  const out: Mistake[] = [];
  const revengeMs = (rules.revengeWindowMin ?? 15) * 60_000;
  const blackout = rules.newsBlackoutMin ?? 30;
  const sorted = trades.map((t, i) => ({ t, i })).sort((a, b) => a.t.openedAt - b.t.openedAt);
  const perDay = new Map<string, number>();
  sorted.forEach(({ t, i }, k) => {
    if (!t.hadStop) out.push({ kind: "no_stop", tradeIndex: i, message: "معامله بدون حد ضرر" });
    if (t.riskPct > rules.maxRiskPct + 1e-9) out.push({ kind: "over_risk", tradeIndex: i, message: `ریسک ${t.riskPct}٪ بیشتر از سقف ${rules.maxRiskPct}٪` });
    if (!t.plannedSetup) out.push({ kind: "off_plan", tradeIndex: i, message: "خارج از ستاپ‌های برنامه" });
    if (t.minutesToHighImpactEvent !== undefined && Math.abs(t.minutesToHighImpactEvent) <= blackout) out.push({ kind: "news", tradeIndex: i, message: "ورود در پنجرهٔ خبر مهم" });
    const prev = k > 0 ? sorted[k - 1].t : undefined;
    if (prev && prev.r !== undefined && prev.r < 0 && prev.closedAt !== undefined && t.openedAt - prev.closedAt <= revengeMs && t.riskPct > prev.riskPct * 1.2) {
      out.push({ kind: "revenge", tradeIndex: i, message: "ورود سریع بعد از باخت با حجم بزرگ‌تر" });
    }
    const day = new Date(t.openedAt).toISOString().slice(0, 10);
    const count = (perDay.get(day) ?? 0) + 1;
    perDay.set(day, count);
    if (count > rules.maxTradesPerDay) out.push({ kind: "overtrading", tradeIndex: i, message: "بیش از سقف معاملات روزانه" });
  });
  return out;
}

/**
 * 0–100 for one day. Rewards keeping the plan, not trading: a day with no trades and the routine
 * done scores well; profit is not an input.
 */
export function disciplineScore(day: { trades: number; mistakes: number; briefingRead: boolean; reviewDone: boolean; pausedAfterWarning: number }): number {
  let s = 60;
  if (day.briefingRead) s += 10;
  if (day.reviewDone) s += 15;
  s += Math.min(day.pausedAfterWarning, 2) * 5;
  s -= day.mistakes * 15;
  if (day.trades === 0 && day.mistakes === 0) s += 5;
  return Math.max(0, Math.min(100, s));
}

/** Consecutive disciplined days (score at or above the bar), counting back from the latest. */
export function disciplineStreak(scores: readonly number[], bar = 70): number {
  let n = 0;
  for (let i = scores.length - 1; i >= 0 && scores[i] >= bar; i--) n++;
  return n;
}
