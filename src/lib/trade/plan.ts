/**
 * AIFekr Trade plans. FREE is the habit loop (chart, watchlist, risk checklist, paper account in this
 * browser, calendar and news); PRO (add-on bought as TRADE_* package, stored in User.tradePlan) adds the
 * paid-cost features. Limits are per user per day.
 */
export type TradeTier = "FREE" | "PRO";
export type TradeLimits = { researchPerDay: number; simulatePerDay: number; forecast: boolean; cloudJournal: boolean };

export const TRADE_LIMITS: Record<TradeTier, TradeLimits> = {
  FREE: { researchPerDay: 1, simulatePerDay: 5, forecast: false, cloudJournal: false },
  PRO: { researchPerDay: 20, simulatePerDay: 200, forecast: true, cloudJournal: true },
};

/** Platform plans whose subscribers get Trade Pro included (decided 2026-12-16: the "Professional" plan). */
export const PLANS_INCLUDING_TRADE_PRO = ["PRO"] as const;

/** Trade Pro through the platform plan: same rule as the platform itself (paid plan, no expiry = active). */
export function tradeProViaPlatform(u: { plan?: string | null; planExpiry?: Date | string | null }, now = Date.now()): boolean {
  if (!u.plan || !(PLANS_INCLUDING_TRADE_PRO as readonly string[]).includes(u.plan)) return false;
  return !u.planExpiry || new Date(u.planExpiry).getTime() > now;
}

export function tradeTier(u: { tradePlan?: string | null; tradePlanExpiry?: Date | string | null; role?: string | null; plan?: string | null; planExpiry?: Date | string | null }, now = Date.now()): TradeTier {
  if (u.role && /ADMIN/i.test(u.role)) return "PRO";
  if (tradeProViaPlatform(u, now)) return "PRO";
  if (u.tradePlan !== "PRO") return "FREE";
  if (!u.tradePlanExpiry) return "FREE";
  return new Date(u.tradePlanExpiry).getTime() > now ? "PRO" : "FREE";
}

/** What each plan includes, for the plans page and the in-module upgrade card. */
export const TRADE_FEATURES: { fa: string; en: string; tier: TradeTier }[] = [
  { fa: "چارت زنده و تعاملی، دیده‌بان ۱۱ بازار", en: "Live interactive chart, 11-market watchlist", tier: "FREE" },
  { fa: "چک‌لیست ریسک و محاسبهٔ حجم پیش از هر سفارش", en: "Risk checklist and position sizing before every order", tier: "FREE" },
  { fa: "حساب آزمایشی و ژورنال", en: "Paper account and journal", tier: "FREE" },
  { fa: "تقویم اقتصادی، تیترها و قانون پنجرهٔ خبر", en: "Economic calendar, headlines and news window rule", tier: "FREE" },
  { fa: "۲۰ گزارش چندعاملی AI در روز (رایگان: ۱)", en: "20 multi-agent AI reports a day (free: 1)", tier: "PRO" },
  { fa: "ماشین زمان بدون محدودیت عملی (رایگان: ۵ بار در روز)", en: "Time machine without practical limit (free: 5 a day)", tier: "PRO" },
  { fa: "پیش‌بینی احتمالاتی Kronos روی چارت", en: "Kronos probabilistic forecast on the chart", tier: "PRO" },
  { fa: "ذخیرهٔ حساب آزمایشی روی همهٔ دستگاه‌ها", en: "Paper account saved across devices", tier: "PRO" },
];
