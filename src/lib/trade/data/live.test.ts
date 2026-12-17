import { beforeEach, describe, expect, it } from "vitest";
import { clearLiveCache, liveSnapshot } from "./live";

const body = {
  status: "ok",
  values: [
    { datetime: "2026-12-15 10:00:00", open: "1.0850", high: "1.0855", low: "1.0846", close: "1.0852" },
    { datetime: "2026-12-15 09:00:00", open: "1.0845", high: "1.0852", low: "1.0840", close: "1.0850" },
  ],
};

describe("live snapshot", () => {
  beforeEach(() => {
    clearLiveCache();
    process.env.TWELVE_DATA_API_KEY = "k";
  });
  it("splits the forming bar, stores only closed bars and shares one call", async () => {
    let calls = 0;
    const saved: number[] = [];
    const fake = (async () => {
      calls++;
      return new Response(JSON.stringify(body));
    }) as unknown as typeof fetch;
    const now = () => Date.parse("2026-12-15T10:30:00Z");
    const save = (async (_s: string, _i: string, c: { t: number }[]) => (saved.push(...c.map((x) => x.t)), c.length)) as never;
    const [a, b] = await Promise.all([liveSnapshot("EURUSD", "1h", { fetch: fake, now, save }), liveSnapshot("EURUSD", "1h", { fetch: fake, now, save })]);
    await liveSnapshot("EURUSD", "1h", { fetch: fake, now, save });
    expect(calls).toBe(1);
    expect(a).toBe(b);
    expect(a.forming?.c).toBe(1.0852);
    expect(a.price).toBe(1.0852);
    expect(saved).toEqual([Date.parse("2026-12-15T09:00:00Z")]);
  });
  it("backs off after a failure instead of calling the vendor per viewer", async () => {
    let calls = 0;
    const down = (async () => {
      calls++;
      return new Response("", { status: 503 });
    }) as unknown as typeof fetch;
    const now = () => Date.parse("2026-12-15T10:30:00Z");
    for (let i = 0; i < 5; i++) await liveSnapshot("GBPUSD", "1h", { fetch: down, now }).catch(() => null);
    expect(calls).toBe(1);
  });
});
