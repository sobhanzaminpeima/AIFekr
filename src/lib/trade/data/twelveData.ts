import { validateCandles, type Candle } from "../types";

/**
 * Where Twelve Data is called. TWELVE_DATA_BASE_URL wins (e.g. "direct" = https://api.twelvedata.com,
 * which the Iran server can reach as of 2026-12-15); otherwise `${AI_RELAY_BASE_URL}/twelvedata` when a
 * relay is set. The key never appears in logs or errors.
 */
export function twelveDataBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const own = (env.TWELVE_DATA_BASE_URL || "").trim();
  if (own) return own === "direct" ? "https://api.twelvedata.com" : own.replace(/\/+$/, "");
  const relay = (env.AI_RELAY_BASE_URL || "").replace(/\/+$/, "");
  return relay ? `${relay}/twelvedata` : "https://api.twelvedata.com";
}

export const INTERVALS = { "15min": 15, "1h": 60, "4h": 240, "1day": 1440 } as const;
export type Interval = keyof typeof INTERVALS;

export type MarketClass = "forex" | "crypto" | "stock" | "metal";

/** The MVP watch universe: AIFekr symbol, Twelve Data symbol, class, and value of a 1.0 price move per unit. */
export const UNIVERSE: readonly { symbol: string; vendor: string; class: MarketClass; label: string }[] = [
  { symbol: "EURUSD", vendor: "EUR/USD", class: "forex", label: "یورو / دلار" },
  { symbol: "GBPUSD", vendor: "GBP/USD", class: "forex", label: "پوند / دلار" },
  { symbol: "USDJPY", vendor: "USD/JPY", class: "forex", label: "دلار / ین" },
  { symbol: "XAUUSD", vendor: "XAU/USD", class: "metal", label: "طلا" },
  { symbol: "BTCUSD", vendor: "BTC/USD", class: "crypto", label: "بیت‌کوین" },
  { symbol: "ETHUSD", vendor: "ETH/USD", class: "crypto", label: "اتریوم" },
  { symbol: "SPY", vendor: "SPY", class: "stock", label: "S&P 500 (SPY)" },
  { symbol: "QQQ", vendor: "QQQ", class: "stock", label: "نزدک ۱۰۰ (QQQ)" },
  { symbol: "AAPL", vendor: "AAPL", class: "stock", label: "اپل" },
  { symbol: "NVDA", vendor: "NVDA", class: "stock", label: "انویدیا" },
  { symbol: "TSLA", vendor: "TSLA", class: "stock", label: "تسلا" },
];

export function vendorSymbol(symbol: string): string {
  const hit = UNIVERSE.find((u) => u.symbol === symbol);
  if (!hit) throw new Error(`symbol not in the trade universe: ${symbol}`);
  return hit.vendor;
}

export class MarketDataError extends Error {
  constructor(
    message: string,
    readonly kind: "not_configured" | "rate_limited" | "vendor" | "network" | "invalid_data",
  ) {
    super(message);
  }
}

const PRICE_PROBLEMS = new Set(["non-positive or non-finite price", "high/low do not contain open/close"]);

type RawValue = { datetime: string; open: string; high: string; low: string; close: string; volume?: string };

/**
 * Parses a /time_series body (newest first, UTC datetimes), oldest first. Only closed bars unless
 * `includeForming` (display only: a forming bar must never feed a signal or a backtest).
 */
export function parseTimeSeries(body: unknown, interval: Interval, nowMs: number, includeForming = false): Candle[] {
  const b = body as { status?: string; code?: number; message?: string; values?: RawValue[] };
  if (b?.status !== "ok" || !Array.isArray(b.values)) {
    const kind = b?.code === 429 ? "rate_limited" : "vendor";
    // Vendor messages can echo the request; keep only a short, key-free reason.
    throw new MarketDataError(`Twelve Data error ${b?.code ?? ""}`.trim(), kind);
  }
  const barMs = INTERVALS[interval] * 60_000;
  const candles = b.values
    .map((v) => {
      const iso = v.datetime.length === 10 ? `${v.datetime}T00:00:00Z` : `${v.datetime.replace(" ", "T")}Z`;
      const vol = v.volume === undefined ? undefined : Number(v.volume);
      return { t: Date.parse(iso), o: Number(v.open), h: Number(v.high), l: Number(v.low), c: Number(v.close), ...(vol !== undefined && Number.isFinite(vol) ? { v: vol } : {}) };
    })
    .filter((c) => c.t <= nowMs && (includeForming || c.t + barMs <= nowMs))
    .sort((x, y) => x.t - y.t);
  const issues = validateCandles(candles, nowMs + 1);
  // A long history can hold a stray bar with impossible prices; leave that bar out instead of losing the series.
  // Anything else (order, future bars, or more than 1% bad prices) still rejects the whole answer.
  const badPrice = new Set(issues.filter((i) => PRICE_PROBLEMS.has(i.problem)).map((i) => i.index));
  if (badPrice.size && badPrice.size * 100 <= candles.length && issues.every((i) => PRICE_PROBLEMS.has(i.problem))) return candles.filter((_, i) => !badPrice.has(i));
  if (issues.length) throw new MarketDataError(`invalid candles: ${issues.slice(0, 3).map((i) => `#${i.index} ${i.problem}`).join("; ")}`, "invalid_data");
  return candles;
}

export type FetchOptions = { outputsize?: number; endDate?: string; fetch?: typeof fetch; env?: NodeJS.ProcessEnv; now?: number; includeForming?: boolean };

export async function fetchCandles(symbol: string, interval: Interval, opts: FetchOptions = {}): Promise<Candle[]> {
  const env = opts.env ?? process.env;
  const key = env.TWELVE_DATA_API_KEY;
  if (!key) throw new MarketDataError("TWELVE_DATA_API_KEY is not set", "not_configured");
  const params = new URLSearchParams({ symbol: vendorSymbol(symbol), interval, outputsize: String(Math.min(opts.outputsize ?? 500, 5000)), timezone: "UTC", order: "desc", apikey: key });
  if (opts.endDate) params.set("end_date", opts.endDate);
  let res: Response;
  try {
    res = await (opts.fetch ?? fetch)(`${twelveDataBaseUrl(env)}/time_series?${params}`, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new MarketDataError("market data unreachable", "network");
  }
  if (res.status === 429) throw new MarketDataError("Twelve Data rate limit", "rate_limited");
  if (!res.ok) throw new MarketDataError(`Twelve Data HTTP ${res.status}`, "vendor");
  return parseTimeSeries(await res.json(), interval, opts.now ?? Date.now(), opts.includeForming);
}

export function isClosed(c: Candle, interval: Interval, nowMs: number): boolean {
  return c.t + INTERVALS[interval] * 60_000 <= nowMs;
}
