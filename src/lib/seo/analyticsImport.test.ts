import { describe, expect, it } from "vitest";
import { findOpportunities, parseAnalyticsCsv, parseCsvLine } from "./analyticsImport";

const head = "# ----\n# Queries: x\n# Property: Demo\n# ----\n#\n# Start date: 20260101\n# End date: 20260131\n";

describe("analyticsImport", () => {
  it("parses quoted CSV cells", () => { expect(parseCsvLine('a,"b,c","d""e"')).toEqual(["a", "b,c", 'd"e']); });

  it("reads a GA4 query export with provenance and a brand split", () => {
    const csv = head + "Organic Google Search query,Organic Google Search clicks,Organic Google Search impressions,Organic Google Search click through rate,Organic Google Search average position\nai fekr,8,10,0.8,1\nai voice generator,0,40,0,9\n\n# second block\nx,y\n1,2\n";
    const r = parseAnalyticsCsv("q.csv", csv);
    expect(r.kind).toBe("gsc_queries");
    expect(r.provenance).toMatchObject({ property: "Demo", start: "2026-01-01", end: "2026-01-31", rows: 2 });
    expect(r.provenance.sha256).toHaveLength(64);
    expect(r.totals).toMatchObject({ clicks: 8, impressions: 50, position: 7.4 });
    expect(r.brand).toEqual({ clicks: 8, impressions: 10, nonBrandClicks: 0, nonBrandImpressions: 40 });
    expect(r.opportunities?.[0]).toMatchObject({ key: "ai voice generator", reason: "striking_distance" });
  });

  it("reads a native Search Console pages export with percent CTR", () => {
    const r = parseAnalyticsCsv("Pages.csv", "Top pages,Clicks,Impressions,CTR,Position\nhttps://x.test/,\"1,200\",\"4,000\",30%,2.5\n");
    expect(r.kind).toBe("gsc_landing");
    expect(r.rows[0]).toMatchObject({ clicks: 1200, impressions: 4000, ctr: 0.3, position: 2.5 });
  });

  it("reads GA4 events and pages", () => {
    const ev = parseAnalyticsCsv("e.csv", head + "Event name,Event count,Total users,Event count per active user,Total revenue\nsign_up,3,3,1,0\npurchase,1,1,1,0\n");
    expect(ev.totals).toMatchObject({ signUps: 3, purchases: 1, purchaseRevenue: 0 });
    const pg = parseAnalyticsCsv("p.csv", head + "Page path and screen class,Views,Active users,Key events\n/a,10,2,0\n/b,5,1,1\n");
    expect(pg.kind).toBe("ga_pages"); expect(pg.totals).toMatchObject({ views: 15, pages: 2 });
  });

  it("rejects unknown files", () => {
    expect(() => parseAnalyticsCsv("x.csv", "name,email\na,b\n")).toThrow("UNKNOWN_FORMAT");
  });

  it("classifies opportunities", () => {
    const o = findOpportunities([
      { key: "top", clicks: 1, impressions: 50, ctr: 0.02, position: 2 },
      { key: "never", clicks: 0, impressions: 30, ctr: 0, position: 35 },
      { key: "tiny", clicks: 0, impressions: 2, ctr: 0, position: 8 },
    ]);
    expect(o.map(x => [x.key, x.reason])).toEqual([["top", "low_ctr"], ["never", "zero_click"]]);
  });
});

describe("analyticsImport landing detection", () => {
  it("treats 'Landing page + query string' as pages, not queries", () => {
    const r = parseAnalyticsCsv("l.csv", "Landing page + query string,Organic Google Search clicks,Organic Google Search impressions,Organic Google Search click through rate,Organic Google Search average position\n/,2,4,0.5,1\n");
    expect(r.kind).toBe("gsc_landing"); expect(r.brand).toBeUndefined();
  });
});

describe("analyticsImport customer brand", () => {
  const csv = "Top queries,Clicks,Impressions,CTR,Position\nacme shoes,5,10,50%,1\nrunning shoes,0,40,0%,12\nآکمه,1,2,50%,1\n";
  it("splits on the customer's own brand terms", async () => {
    const { brandPattern } = await import("./analyticsImport");
    const r = parseAnalyticsCsv("q.csv", csv, brandPattern("Acme, آکمه"));
    expect(r.brand).toEqual({ clicks: 6, impressions: 12, nonBrandClicks: 0, nonBrandImpressions: 40 });
  });
  it("skips the brand split without terms and escapes regex characters", async () => {
    const { brandPattern } = await import("./analyticsImport");
    expect(parseAnalyticsCsv("q.csv", csv, brandPattern("")).brand).toBeUndefined();
    expect(brandPattern("a.b (x)")!.test("axb (x)")).toBe(false);
  });
});
