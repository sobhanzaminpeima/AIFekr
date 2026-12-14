export type ChallengeRules = { startBalance: number; profitTargetPct: number; maxDailyLossPct: number; maxTotalLossPct: number; minTradingDays?: number };

export type ChallengeDay = { date: string; /** Lowest equity during the day. */ lowEquity: number; closeEquity: number; traded: boolean };

export type ChallengeStatus = { state: "passed" | "failed" | "running"; reason?: string; progressPct: number; dailyRoomPct: number; totalRoomPct: number; tradingDays: number };

/** A paper prop-firm style evaluation: daily loss measured from each day's starting equity, total loss from the start balance. */
export function evaluateChallenge(rules: ChallengeRules, days: readonly ChallengeDay[]): ChallengeStatus {
  const { startBalance: start } = rules;
  let dayStart = start;
  let tradingDays = 0;
  let last = start;
  // A new day starts with its full daily room.
  const dailyRoomPct = rules.maxDailyLossPct;
  for (const d of days) {
    if (d.traded) tradingDays++;
    const dailyLossPct = ((dayStart - d.lowEquity) / dayStart) * 100;
    const totalLossPct = ((start - d.lowEquity) / start) * 100;
    if (dailyLossPct >= rules.maxDailyLossPct) return { state: "failed", reason: `حد زیان روزانه در ${d.date}`, progressPct: ((d.closeEquity - start) / start) * 100, dailyRoomPct: 0, totalRoomPct: rules.maxTotalLossPct - totalLossPct, tradingDays };
    if (totalLossPct >= rules.maxTotalLossPct) return { state: "failed", reason: `حد زیان کل در ${d.date}`, progressPct: ((d.closeEquity - start) / start) * 100, dailyRoomPct: 0, totalRoomPct: 0, tradingDays };
    last = d.closeEquity;
    dayStart = d.closeEquity;
  }
  const progressPct = ((last - start) / start) * 100;
  const totalRoomPct = rules.maxTotalLossPct - Math.max(0, ((start - last) / start) * 100);
  if (progressPct >= rules.profitTargetPct && tradingDays >= (rules.minTradingDays ?? 0)) return { state: "passed", progressPct, dailyRoomPct, totalRoomPct, tradingDays };
  return { state: "running", progressPct, dailyRoomPct, totalRoomPct, tradingDays };
}
