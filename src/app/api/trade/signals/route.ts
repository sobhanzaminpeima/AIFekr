import { NextRequest, NextResponse } from "next/server";
import { tradeUser } from "@/lib/trade/http/guard";
import { tradeTier } from "@/lib/trade/plan";
import { TRADE_DISCLAIMER_FA } from "@/lib/trade/disclaimer";
import { getBoard, SIGNAL_FRAMES, trackRecord } from "@/lib/trade/signalsStore";
import { SETUPS, STOP_ATR, REWARD_RISKS } from "@/lib/trade/signals";
import { dataAgeMinutes } from "@/lib/trade/data/store";
import { isStale } from "@/lib/trade/freshness";

export const dynamic = "force-dynamic";

const NOTICE = "سیگنال احتمالی است، نه تضمینی. احتمال نشان‌داده‌شده، درصد دفعاتی است که همین قاعده در گذشتهٔ همین نماد زودتر به حد سود رسیده تا حد ضرر؛ بازار آینده می‌تواند متفاوت رفتار کند.";

/**
 * Today's probable signals. Free users see the best signal's market, direction and odds; entry, stop
 * and target levels and the rest of the board are Trade Pro (never sent to free users).
 */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const pro = tradeTier(g.user) === "PRO";
  let board;
  try { board = await getBoard(); } catch { return NextResponse.json({ error: "سیگنال‌ها الان در دسترس نیست" }, { status: 503 }); }
  const frame = Object.fromEntries(SIGNAL_FRAMES.map((f) => [f.interval, f.fa]));
  const view = (s: (typeof board.signals)[number], full: boolean) => ({
    id: s.id, symbol: s.symbol, label: s.label, interval: s.interval, frame: frame[s.interval], side: s.side, grade: s.grade,
    setup: { id: s.setup, ...SETUPS[s.setup] }, barTime: s.barTime, barsAgo: s.barsAgo, rewardRisk: s.rewardRisk,
    odds: { hitRate: s.history.hitRate, hitRateLow: s.history.hitRateLow, stopRate: s.history.stopRate, timeoutRate: s.history.timeoutRate, trades: s.history.n, avgR: s.history.avgR, winRate: s.history.winRate },
    ...(full ? { entry: s.entry, stop: s.stop, target: s.target, maxBars: s.maxBars } : { locked: true }),
  });
  // Never publish a signal whose market data has gone old (feed down, market closed).
  const ages = await Promise.all(board.signals.map((s) => dataAgeMinutes(s.symbol, s.interval).catch(() => null)));
  const live = board.signals.filter((s, i) => !isStale(ages[i], s.interval));
  const withheld = board.signals.length - live.length;
  const [best, ...rest] = live;
  const history = board.history.slice(0, 40).map((h) => ({ id: h.id, symbol: h.symbol, interval: h.interval, side: h.side, setup: SETUPS[h.setup]?.fa ?? h.setup, createdAt: h.createdAt, outcome: h.outcome, r: h.r }));
  return NextResponse.json({
    day: board.day, generatedAt: board.generatedAt, tier: pro ? "PRO" : "FREE",
    best: best ? view(best, pro) : null,
    others: pro ? rest.map((s) => view(s, true)) : [],
    lockedCount: pro ? 0 : rest.length,
    withheld, ...(withheld && !live.length ? { staleNotice: "داده قدیمی است؛ تا رسیدن دادهٔ تازه سیگنالی منتشر نمی‌شود." } : {}),
    trackRecord: trackRecord(board.history), history,
    method: { stopAtr: STOP_ATR, rewardRisks: REWARD_RISKS },
    notice: NOTICE, disclaimer: TRADE_DISCLAIMER_FA,
  });
}
