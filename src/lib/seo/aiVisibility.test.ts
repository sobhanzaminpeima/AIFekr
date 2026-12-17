import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ conn: null as null | { userId: string; siteUrl: string | null; refreshToken: string }, asked: [] as string[] }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { gscConnection: { findUnique: async ({ where }: { where: { userId: string } }) => { h.asked.push(where.userId); return h.conn; } } } }));
import { isOwnSite, searchConsoleReport } from "./aiVisibility";

const row = (k: string, clicks: number, impressions: number, position: number) => ({ keys: [k], clicks, impressions, ctr: impressions ? clicks / impressions : 0, position });

describe("Search Console in the AI visibility report", () => {
  beforeEach(() => { h.conn = null; h.asked = []; });
  it("accepts only aifekr.com properties", () => {
    expect(isOwnSite("sc-domain:aifekr.com")).toBe(true);
    expect(isOwnSite("https://aifekr.com/")).toBe(true);
    expect(isOwnSite("https://www.aifekr.com/")).toBe(true);
    expect(isOwnSite("https://aifekr.com.evil.io/")).toBe(false);
    expect(isOwnSite("sc-domain:customer-shop.com")).toBe(false);
  });
  it("uses only the requesting admin's own connection and says what is missing", async () => {
    expect(await searchConsoleReport("admin-1", 30)).toEqual({ status: "not_connected" });
    expect(h.asked).toEqual(["admin-1"]);
    h.conn = { userId: "admin-1", siteUrl: null, refreshToken: "x" };
    expect(await searchConsoleReport("admin-1", 30)).toEqual({ status: "no_site" });
    h.conn = { userId: "admin-1", siteUrl: "sc-domain:customer-shop.com", refreshToken: "x" };
    const query = vi.fn();
    expect(await searchConsoleReport("admin-1", 30, { token: async () => "t", query })).toEqual({ status: "other_site", siteUrl: "sc-domain:customer-shop.com" });
    expect(query).not.toHaveBeenCalled();
  });
  it("returns queries, pages and weighted totals for aifekr.com", async () => {
    h.conn = { userId: "admin-1", siteUrl: "sc-domain:aifekr.com", refreshToken: "x" };
    const query = vi.fn(async (_t: string, _s: string, _a: string, _b: string, dims: string[]) => ({
      rows: dims[0] === "date" ? [row("2026-12-01", 2, 100, 10), row("2026-12-02", 0, 300, 20)] : dims[0] === "query" ? [row("هوش مصنوعی فارسی", 2, 50, 8)] : [row("https://aifekr.com/en", 1, 40, 12)],
    }));
    const r = await searchConsoleReport("admin-1", 7, { token: async () => "t", query });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.totals).toMatchObject({ clicks: 2, impressions: 400, ctr: 0.5, position: 17.5 });
    expect(r.queries[0]).toMatchObject({ key: "هوش مصنوعی فارسی", clicks: 2, ctr: 4 });
    expect(r.pages[0].key).toBe("https://aifekr.com/en");
  });
});
