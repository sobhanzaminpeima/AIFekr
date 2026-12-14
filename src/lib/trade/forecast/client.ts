import type { Candle } from "../types";

export type Band = { step: number; q10: number; q50: number; q90: number };
export type Forecast = { model: string; seed: number; samples: number; lastClose: number; bands: Band[]; pUp: number; expectedRangePct: number; q10EndPct: number; q90EndPct: number };

/** Calls the internal Kronos service (services/trade-forecast). Returns null when it is not configured, so pages show "no forecast" rather than fail. */
export async function requestForecast(
  candles: readonly Candle[],
  intervalMinutes: number,
  opts: { predLen?: number; samples?: number; seed?: number; env?: NodeJS.ProcessEnv; fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<Forecast | null> {
  const env = opts.env ?? process.env;
  const base = (env.TRADE_FORECAST_URL || "").replace(/\/+$/, "");
  const token = env.TRADE_FORECAST_TOKEN;
  if (!base || !token) return null;
  const res = await (opts.fetch ?? fetch)(`${base}/forecast`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ candles: candles.slice(-512), intervalMinutes, predLen: opts.predLen ?? 24, samples: opts.samples ?? 32, seed: opts.seed ?? 19 }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
  });
  if (!res.ok) throw new Error(`forecast service HTTP ${res.status}`);
  return (await res.json()) as Forecast;
}
