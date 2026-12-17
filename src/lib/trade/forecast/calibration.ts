/** One past forecast checked against what happened. */
export type Outcome = { pUp: number; wentUp: boolean; q10: number; q90: number; actual: number };

export type Calibration = {
  n: number;
  /** Mean squared error of pUp; 0.25 is what always saying 50% scores. Lower is better. */
  brier: number;
  /** Brier skill vs. always predicting the observed base rate; above 0 means some skill. */
  brierSkill: number;
  /** Share of outcomes inside the 10–90% band; should be near 0.8. */
  bandCoverage: number;
  reliability: { from: number; to: number; n: number; meanPredicted: number; observed: number }[];
  /** "good" | "fair" | "poor" | "insufficient" — what the UI shows beside every forecast. */
  grade: "good" | "fair" | "poor" | "insufficient";
};

export function calibrate(outcomes: readonly Outcome[], bins = 5, minN = 100): Calibration {
  const n = outcomes.length;
  const empty = { n, brier: 0, brierSkill: 0, bandCoverage: 0, reliability: [], grade: "insufficient" as const };
  if (n === 0) return empty;
  const y = outcomes.map((o) => (o.wentUp ? 1 : 0));
  const base = y.reduce<number>((a, b) => a + b, 0) / n;
  const brier = outcomes.reduce((a, o, i) => a + (o.pUp - y[i]) ** 2, 0) / n;
  const ref = base * (1 - base);
  const brierSkill = ref > 0 ? 1 - brier / ref : 0;
  const bandCoverage = outcomes.filter((o) => o.actual >= o.q10 && o.actual <= o.q90).length / n;
  const reliability = Array.from({ length: bins }, (_, b) => {
    const from = b / bins;
    const to = (b + 1) / bins;
    const inBin = outcomes.map((o, i) => ({ o, i })).filter(({ o }) => o.pUp >= from && (b === bins - 1 ? o.pUp <= to : o.pUp < to));
    const m = inBin.length;
    return { from, to, n: m, meanPredicted: m ? inBin.reduce((a, x) => a + x.o.pUp, 0) / m : 0, observed: m ? inBin.reduce((a, x) => a + y[x.i], 0) / m : 0 };
  });
  if (n < minN) return { ...empty, brier, brierSkill, bandCoverage, reliability };
  const coverageOk = Math.abs(bandCoverage - 0.8) <= 0.07;
  const grade = brierSkill > 0.02 && coverageOk ? "good" : brierSkill > 0 || coverageOk ? "fair" : "poor";
  return { n, brier, brierSkill, bandCoverage, reliability, grade };
}

/** Persian label shown next to the band, e.g. on the daily briefing. */
export const GRADE_LABEL_FA: Record<Calibration["grade"], string> = {
  good: "کالیبراسیون: خوب",
  fair: "کالیبراسیون: متوسط",
  poor: "کالیبراسیون: ضعیف — فقط برای دامنهٔ نوسان",
  insufficient: "سابقهٔ کافی برای سنجش نیست",
};
