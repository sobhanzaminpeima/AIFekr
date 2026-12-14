import { describe, expect, it } from "vitest";
import { seededRandom } from "../random";
import { calibrate } from "./calibration";
import { requestForecast } from "./client";

describe("calibration", () => {
  it("scores a calibrated forecaster well and a coin flip as no skill", () => {
    const rnd = seededRandom(3);
    const good = Array.from({ length: 2000 }, () => {
      const p = rnd();
      return { pUp: p, wentUp: rnd() < p, q10: -1.2816, q90: 1.2816, actual: (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) * Math.SQRT2 };
    });
    const c = calibrate(good);
    expect(c.brierSkill).toBeGreaterThan(0.1);
    expect(c.reliability.every((b) => b.n === 0 || Math.abs(b.meanPredicted - b.observed) < 0.06)).toBe(true);
    const flip = calibrate(good.map((o) => ({ ...o, pUp: 0.5 })));
    expect(flip.brierSkill).toBeLessThanOrEqual(0.001);
    expect(calibrate(good.slice(0, 20)).grade).toBe("insufficient");
  });
});

describe("forecast client", () => {
  it("returns null when not configured and sends the token", async () => {
    expect(await requestForecast([], 60, { env: {} as never })).toBeNull();
    let auth = "";
    const fake = (async (_u: string, init: RequestInit) => {
      auth = (init.headers as Record<string, string>).authorization;
      return new Response(JSON.stringify({ pUp: 0.53 }), { status: 200 });
    }) as unknown as typeof fetch;
    const f = await requestForecast([], 60, { env: { TRADE_FORECAST_URL: "http://127.0.0.1:8601", TRADE_FORECAST_TOKEN: "t" } as never, fetch: fake });
    expect(f?.pUp).toBe(0.53);
    expect(auth).toBe("Bearer t");
  });
});
