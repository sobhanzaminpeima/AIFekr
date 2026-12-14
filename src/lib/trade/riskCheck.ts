import type { Side } from "./types";

export type RiskRules = {
  maxRiskPct: number;
  dailyLossLimitPct: number;
  maxTradesPerDay: number;
  minRewardRisk: number;
  /** Minutes after a losing trade before a new one is allowed without a warning. */
  cooldownAfterLossMin?: number;
  /** Minutes around a high-impact event in which entries are blocked. */
  newsBlackoutMin?: number;
};

export type TraderState = {
  equity: number;
  /** Today's realized result in percent of equity; a loss is negative. */
  realizedTodayPct: number;
  tradesToday: number;
  minutesSinceLastLoss?: number;
  minutesToHighImpactEvent?: number;
};

export type OrderPlan = { side: Side; entry: number; stop: number; target?: number; riskAmount: number };

export type RiskVerdict = { verdict: "PASS" | "BLOCK"; reasons: string[]; warnings: string[]; rewardRisk: number | null };

/** Every trade is checked against the trader's own limits. Any reason blocks; warnings do not. */
export function checkOrder(order: OrderPlan, state: TraderState, rules: RiskRules): RiskVerdict {
  const reasons: string[] = [];
  const warnings: string[] = [];
  const { side, entry, stop, target } = order;
  const stopOk = side === "buy" ? stop < entry : stop > entry;
  if (!stopOk) reasons.push("حد ضرر سمت اشتباه ورود است یا تعیین نشده");
  let rewardRisk: number | null = null;
  if (target !== undefined) {
    const targetOk = side === "buy" ? target > entry : target < entry;
    if (!targetOk) reasons.push("هدف سمت اشتباه ورود است");
    else if (stopOk) {
      rewardRisk = Math.abs(target - entry) / Math.abs(entry - stop);
      if (rewardRisk < rules.minRewardRisk) reasons.push(`نسبت ریوارد به ریسک ${rewardRisk.toFixed(2)} کمتر از حداقل ${rules.minRewardRisk} است`);
    }
  } else warnings.push("هدف تعیین نشده است");
  const riskPct = (order.riskAmount / state.equity) * 100;
  if (riskPct > rules.maxRiskPct + 1e-9) reasons.push(`ریسک این معامله ${riskPct.toFixed(2)}٪ است؛ سقف تو ${rules.maxRiskPct}٪`);
  if (state.realizedTodayPct <= -rules.dailyLossLimitPct) reasons.push("به حد زیان روزانه رسیده‌ای؛ تا فردا معامله‌ای ثبت نمی‌شود");
  else if (state.realizedTodayPct - riskPct < -rules.dailyLossLimitPct) reasons.push("اگر این معامله به حد ضرر بخورد از حد زیان روزانه رد می‌شوی");
  if (state.tradesToday >= rules.maxTradesPerDay) reasons.push(`امروز ${state.tradesToday} معامله کرده‌ای؛ سقف تو ${rules.maxTradesPerDay} است`);
  const blackout = rules.newsBlackoutMin ?? 30;
  if (state.minutesToHighImpactEvent !== undefined && Math.abs(state.minutesToHighImpactEvent) <= blackout) reasons.push("داخل پنجرهٔ بدون معاملهٔ خبر مهم هستی");
  const cooldown = rules.cooldownAfterLossMin ?? 15;
  if (state.minutesSinceLastLoss !== undefined && state.minutesSinceLastLoss < cooldown) warnings.push(`${Math.round(state.minutesSinceLastLoss)} دقیقه از باخت قبلی گذشته؛ خطر معاملهٔ انتقامی`);
  return { verdict: reasons.length ? "BLOCK" : "PASS", reasons, warnings, rewardRisk };
}
