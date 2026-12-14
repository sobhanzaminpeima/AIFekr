import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchWeb } from "@/lib/search/tavily";
import { loadCandles, trailingContiguous } from "@/lib/trade/data/store";
import { INTERVALS, UNIVERSE, type Interval } from "@/lib/trade/data/twelveData";
import { requestForecast } from "@/lib/trade/forecast/client";
import { tradeUser } from "@/lib/trade/http/guard";
import { buildEvidence } from "@/lib/trade/research/evidence";
import { defaultTradeLlm } from "@/lib/trade/research/llm";
import { runResearch } from "@/lib/trade/research/run";
import { rateLimit } from "@/lib/utils/rateLimit";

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
  if (!rateLimit(`trade-research:${g.user.id}`, 10, 24 * 3_600_000).allowed) return NextResponse.json({ error: "سقف گزارش امروز پر شده است" }, { status: 429 });
  const [forecast, news] = await Promise.all([
    // Short budget so forecast + agents stay inside maxDuration.
    requestForecast(candles, INTERVALS[interval], { timeoutMs: 20_000 }).catch(() => null),
    searchWeb(`${meta.vendor} market news today`, 5).catch(() => null),
  ]);
  const evidence = buildEvidence({
    symbol: meta.symbol, label: meta.label, interval, candles, source: "Twelve Data", forecast,
    headlines: (news?.results ?? []).map((r) => ({ title: r.title.slice(0, 200), url: r.url })),
  });
  return NextResponse.json(await runResearch({ symbol: meta.symbol, question: parsed.data.question, evidence, llm }));
}
