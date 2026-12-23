import { beforeEach, describe, expect, it } from "vitest";
import { clearLiveCache, liveSnapshot } from "./live";

const body = {
  status: "ok",
  values: [
    { datetime: "2026-12-15 10:00:00", open: "1.0850", high: "1.0855", low: "1.0846", close: "1.0852" },
    { datetime: "2026-12-15 09:00:00", open: "1.0845", high: "1.0852", low: "1.0840", close: "1.0850" },
  ],
};

const latest = async () => Date.parse("2026-12-15T09:00:00Z");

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
    const [a, b] = await Promise.all([liveSnapshot("EURUSD", "1h", { fetch: fake, now, save, latest }), liveSnapshot("EURUSD", "1h", { fetch: fake, now, save, latest })]);
    await liveSnapshot("EURUSD", "1h", { fetch: fake, now, save, latest });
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
    for (let i = 0; i < 5; i++) await liveSnapshot("GBPUSD", "1h", { fetch: down, now, latest }).catch(() => null);
    expect(calls).toBe(1);
  });
  it.each([
    ["fills the hole since the newest stored bar", Date.parse("2026-12-14T10:30:00Z"), 99, 96],
    ["loads a first chart when nothing is stored", null, 400, 399],
    ["asks for a few bars when the store is current", Date.parse("2026-12-15T10:15:00Z"), 4, 2],
  ])("%s, in one call", async (_name, newest, size, stored) => {
    const urls: string[] = [];
    const nowMs = Date.parse("2026-12-15T10:40:00Z");
    const vendor = (async (u: string) => {
      urls.push(u);
      const n = Number(new URL(u).searchParams.get("outputsize"));
      const last = Date.parse("2026-12-15T10:30:00Z");
      return new Response(JSON.stringify({ status: "ok", values: Array.from({ length: n }, (_, i) => ({ datetime: new Date(last - i * 900_000).toISOString().slice(0, 19).replace("T", " "), open: "1.08", high: "1.09", low: "1.07", close: "1.08" })) }));
    }) as unknown as typeof fetch;
    const saved: number[] = [];
    const save = (async (_s: string, _i: string, c: { t: number }[]) => (saved.push(...c.map((x) => x.t)), c.length)) as never;
    const snap = await liveSnapshot("BTCUSD", "15min", { fetch: vendor, now: () => nowMs, save, latest: async () => newest });
    expect(urls).toHaveLength(1);
    expect(new URL(urls[0]).searchParams.get("outputsize")).toBe(String(size));
    expect(saved).toHaveLength(stored);
    for (let i = 1; i < saved.length; i++) expect(saved[i] - saved[i - 1]).toBe(900_000);
    if (newest !== null) expect(saved[0]).toBeLessThanOrEqual(newest);
    expect(snap.bars.length).toBeLessThanOrEqual(300);
    expect(snap.forming?.t).toBe(Date.parse("2026-12-15T10:30:00Z"));
  });
});
