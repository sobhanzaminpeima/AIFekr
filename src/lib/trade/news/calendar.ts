import type { MarketClass } from "../data/twelveData";
import { UNIVERSE } from "../data/twelveData";

export type Impact = "high" | "medium" | "low" | "holiday";
export type EconEvent = { id: string; title: string; currency: string; at: number; impact: Impact; forecast: string | null; previous: string | null; source: string };

/**
 * Economic calendar behind one interface so the free feed can be swapped for a paid one later.
 * Default: the public weekly feed ForexFactory publishes (nfs.faireconomy.media). It is unofficial and
 * rate-limited, so it is cached for 30 minutes and reached through `${AI_RELAY_BASE_URL}/ffcal`.
 */
export interface CalendarProvider {
  name: string;
  week(): Promise<EconEvent[]>;
}

export function ffBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const own = (env.TRADE_CALENDAR_BASE_URL || "").trim();
  if (own) return own === "direct" ? "https://nfs.faireconomy.media" : own.replace(/\/+$/, "");
  const relay = (env.AI_RELAY_BASE_URL || "").replace(/\/+$/, "");
  return relay ? `${relay}/ffcal` : "https://nfs.faireconomy.media";
}

type FfRow = { title?: string; country?: string; date?: string; impact?: string; forecast?: string; previous?: string };

export function parseForexFactory(rows: unknown): EconEvent[] {
  if (!Array.isArray(rows)) throw new Error("calendar feed: unexpected shape");
  const impacts: Record<string, Impact> = { High: "high", Medium: "medium", Low: "low", Holiday: "holiday" };
  return (rows as FfRow[])
    .map((r) => {
      const at = Date.parse(r.date ?? "");
      const impact = impacts[r.impact ?? ""];
      if (!r.title || !r.country || !Number.isFinite(at) || !impact) return null;
      return { id: `${r.country}-${at}-${r.title}`.slice(0, 160), title: r.title.slice(0, 160), currency: r.country.toUpperCase().slice(0, 4), at, impact, forecast: r.forecast || null, previous: r.previous || null, source: "ForexFactory" } satisfies EconEvent;
    })
    .filter((e): e is EconEvent => e !== null)
    .sort((a, b) => a.at - b.at);
}

export function forexFactoryProvider(opts: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv } = {}): CalendarProvider {
  return {
    name: "ForexFactory",
    async week() {
      const res = await (opts.fetch ?? fetch)(`${ffBaseUrl(opts.env)}/ff_calendar_thisweek.json`, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`calendar HTTP ${res.status}`);
      return parseForexFactory(await res.json());
    },
  };
}

const TTL = 30 * 60_000;
let cached: { at: number; events: EconEvent[] } | null = null;
let failedUntil = 0;

/** Cached week of events; on failure keeps serving the last copy and backs off 5 minutes. */
export async function weekEvents(provider: CalendarProvider = forexFactoryProvider(), now = Date.now()): Promise<{ events: EconEvent[]; fetchedAt: number | null; stale: boolean }> {
  if (cached && now - cached.at < TTL) return { events: cached.events, fetchedAt: cached.at, stale: false };
  if (now < failedUntil) return { events: cached?.events ?? [], fetchedAt: cached?.at ?? null, stale: true };
  try {
    cached = { at: now, events: await provider.week() };
    return { events: cached.events, fetchedAt: cached.at, stale: false };
  } catch {
    failedUntil = now + 5 * 60_000;
    return { events: cached?.events ?? [], fetchedAt: cached?.at ?? null, stale: true };
  }
}

export function resetCalendarCache() {
  cached = null;
  failedUntil = 0;
}

/** Currencies whose news moves an instrument. Gold, crypto and US stocks react to USD events. */
export function currenciesFor(symbol: string): string[] {
  const u = UNIVERSE.find((x) => x.symbol === symbol);
  const cls: MarketClass | undefined = u?.class;
  if (cls === "forex") return [symbol.slice(0, 3), symbol.slice(3, 6)];
  return ["USD"];
}

export function eventsFor(events: readonly EconEvent[], symbol: string, minImpact: Impact = "medium"): EconEvent[] {
  const rank: Record<Impact, number> = { holiday: 0, low: 1, medium: 2, high: 3 };
  const cur = new Set(currenciesFor(symbol));
  return events.filter((e) => cur.has(e.currency) && rank[e.impact] >= rank[minImpact]);
}

/**
 * Minutes from now to the nearest high-impact event for this symbol, signed: negative means it
 * happened that many minutes ago. Events further than `lookMin` either way are ignored.
 */
export function minutesToHighImpact(events: readonly EconEvent[], symbol: string, now = Date.now(), lookMin = 24 * 60): { minutes: number; event: EconEvent } | null {
  let best: { minutes: number; event: EconEvent } | null = null;
  for (const e of eventsFor(events, symbol, "high")) {
    const m = (e.at - now) / 60_000;
    if (Math.abs(m) > lookMin) continue;
    if (!best || Math.abs(m) < Math.abs(best.minutes)) best = { minutes: m, event: e };
  }
  return best;
}
