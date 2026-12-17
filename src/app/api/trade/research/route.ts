import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { loadCandles, trailingContiguous } from "@/lib/trade/data/store";
import { INTERVALS, UNIVERSE, type Interval } from "@/lib/trade/data/twelveData";
import { requestForecast } from "@/lib/trade/forecast/client";
import { tradeUser } from "@/lib/trade/http/guard";
import { eventsFor, weekEvents } from "@/lib/trade/news/calendar";
import { headlinesFor } from "@/lib/trade/news/headlines";
import { buildEvidence } from "@/lib/trade/research/evidence";
import { defaultTradeLlm } from "@/lib/trade/research/llm";
import { runResearch } from "@/lib/trade/research/run";
import { rateLimit } from "@/lib/utils/rateLimit";
import { TRADE_LIMITS, tradeTier } from "@/lib/trade/plan";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const Body = z.object({ symbol: z.string(), interval: z.string().default("1h"), question: z.string().min(2).max(300) }).strict();

/**
 * Multi-agent research report. Capped per user per day; whether and how it is charged in credits is
 * the owner's decision and is not wired here (billing rules unchanged).
 */
export async function POST(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  const meta = parsed.success ? UNIVERSE.find((u) => u.symbol === parsed.data.symbol) : undefined;
  if (!parsed.success || !meta || !(parsed.data.interval in INTERVALS)) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  const llm = defaultTradeLlm();
  if (!llm) return NextResponse.json({ error: "مدل تحلیل در دسترس نیست" }, { status: 503 });
  const interval = parsed.data.interval as Interval;
  const candles = trailingContiguous(await loadCandles(meta.symbol, interval, 300), interval);
  if (candles.length < 60) return NextResponse.json({ error: "دادهٔ کافی برای این نماد نیست" }, { status: 409 });
  // Only requests that can produce a report count toward the daily cap.
  const tier = tradeTier(g.user);
  if (!rateLimit(`trade-research:${tier}:${g.user.id}`, TRADE_LIMITS[tier].researchPerDay, 24 * 3_600_000).allowed) return NextResponse.json({ error: tier === "FREE" ? "گزارش رایگان امروز را گرفته‌ای؛ با پلن Trade Pro روزی ۲۰ گزارش داری." : "سقف گزارش امروز پر شده است", code: tier === "FREE" ? "TRADE_UPGRADE" : "LIMIT" }, { status: 429 });
  const [forecast, news] = await Promise.all([
    // Short budget so forecast + agents stay inside maxDuration.
    TRADE_LIMITS[tier].forecast ? requestForecast(candles, INTERVALS[interval], { timeoutMs: 20_000 }).catch(() => null) : Promise.resolve(null),
    headlinesFor(meta.symbol).catch(() => []),
  ]);
  const now = Date.now();
  // High-impact events in the next 48 h become evidence too, so the news agent can name them.
  const events = eventsFor((await weekEvents()).events, meta.symbol, "high").filter((e) => e.at > now - 3_600_000 && e.at < now + 48 * 3_600_000).slice(0, 6);
  const evidence = buildEvidence({
    symbol: meta.symbol, label: meta.label, interval, candles, source: "Twelve Data", forecast,
    headlines: [
      ...events.map((e) => ({ title: `رویداد پرتأثیر: ${e.title} (${e.currency}) در ${new Date(e.at).toISOString().slice(0, 16).replace("T", " ")} UTC${e.forecast ? `، پیش‌بینی ${e.forecast}` : ""}${e.previous ? `، قبلی ${e.previous}` : ""}`, url: "ForexFactory" })),
      ...news.slice(0, 5).map((h) => ({ title: h.title, url: h.url })),
    ],
  });
  return NextResponse.json(await runResearch({ symbol: meta.symbol, question: parsed.data.question, evidence, llm }));
}
