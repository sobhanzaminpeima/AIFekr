import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ admin: null as null | { id: string }, user: null as null | { id: string; tradePlan: string; tradePlanExpiry: Date | null }, saved: null as null | Record<string, unknown>, audits: [] as unknown[] }));
vi.mock("@/lib/auth/middleware", () => ({ requireAdmin: async () => h.admin, unauthorizedResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  user: { findUnique: async () => h.user, update: async ({ data }: { data: Record<string, unknown> }) => { h.saved = data; return data; } },
  auditLog: { create: async ({ data }: { data: unknown }) => { h.audits.push(data); return {}; } },
} }));
import { PATCH } from "./route";

const DAY = 86_400_000;
const call = (body: unknown) => PATCH(new NextRequest("http://localhost/api/admin/trade/u1", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ userId: "u1" }) });

describe("admin Trade Pro grant", () => {
  beforeEach(() => { h.admin = { id: "a" }; h.user = { id: "u1", tradePlan: "NONE", tradePlanExpiry: null }; h.saved = null; h.audits = []; });
  it("is admin only", async () => { h.admin = null; expect((await call({ action: "grant", days: 30 })).status).toBe(401); expect(h.saved).toBeNull(); });
  it("rejects bad input", async () => {
    expect((await call({ action: "x" })).status).toBe(400);
    expect((await call({ action: "grant", days: 0 })).status).toBe(400);
    expect((await call({ action: "grant", days: 1.5 })).status).toBe(400);
    expect(h.saved).toBeNull();
  });
  it("grants from now for a free user and audits", async () => {
    const t = Date.now();
    expect((await call({ action: "grant", days: 30, note: "comp" })).status).toBe(200);
    expect(h.saved!.tradePlan).toBe("PRO");
    expect(Math.abs((h.saved!.tradePlanExpiry as Date).getTime() - (t + 30 * DAY))).toBeLessThan(5000);
    expect(h.audits).toHaveLength(1);
  });
  it("extends from the current expiry, never shortening paid time", async () => {
    const end = new Date(Date.now() + 10 * DAY);
    h.user = { id: "u1", tradePlan: "PRO", tradePlanExpiry: end };
    await call({ action: "grant", days: 30 });
    expect((h.saved!.tradePlanExpiry as Date).getTime()).toBe(end.getTime() + 30 * DAY);
  });
  it("revokes", async () => {
    h.user = { id: "u1", tradePlan: "PRO", tradePlanExpiry: new Date(Date.now() + DAY) };
    await call({ action: "revoke" });
    expect(h.saved).toEqual({ tradePlan: "NONE", tradePlanExpiry: null });
    expect(h.audits).toHaveLength(1);
  });
});
