import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ admin: null as null | { id: string; role: string }, user: null as null | { id: string } }));
vi.mock("@/lib/auth/middleware", () => ({
  requireAdmin: async () => h.admin, requireAuth: async () => h.user,
  unauthorizedResponse: () => new Response(null, { status: 401 }), forbiddenResponse: () => new Response(null, { status: 403 }),
}));
vi.mock("@/lib/seo/aiVisibility", () => ({ crawlerSummary: async () => ({ available: false }), aiReferralReport: async (d: number) => ({ days: d }), indexNowHistory: async () => [], robotsSummary: () => ({}), searchConsoleReport: async (id: string) => ({ status: "not_connected", id }) }));
const submit = vi.fn();
vi.mock("@/lib/seo/indexNow", () => ({ indexNowUrls: (u: string[]) => ({ accepted: u, rejected: [] }), submitIndexNow: (...a: unknown[]) => submit(...a) }));
vi.mock("@/app/sitemap", () => ({ default: async () => [{ url: "https://aifekr.com/" }] }));
const audit = vi.hoisted(() => ({ last: null as null | { createdAt: Date }, created: 0 }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { auditLog: { findFirst: async () => audit.last, create: async () => { audit.created++; return {}; } } } }));
import { GET } from "./route";
import { POST } from "./indexnow/route";

const req = (m = "GET") => new NextRequest("http://localhost/api/admin/ai-visibility?days=7", { method: m });

describe("AI visibility admin API", () => {
  beforeEach(() => { h.admin = null; h.user = null; audit.last = null; audit.created = 0; submit.mockReset(); submit.mockResolvedValue({ ok: true, status: 200, attempts: 1 }); });
  it("is closed to visitors and non-admins", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await POST(req("POST"))).status).toBe(401);
    h.user = { id: "u" };
    expect((await GET(req())).status).toBe(403);
    expect((await POST(req("POST"))).status).toBe(403);
    expect(submit).not.toHaveBeenCalled();
  });
  it("returns the report to admins", async () => {
    h.admin = { id: "a", role: "ADMIN" };
    const r = await GET(req());
    expect(r.status).toBe(200);
    expect((await r.json()).referrals.days).toBe(7);
  });
  it("submits to IndexNow at most once per 30 minutes and audits it", async () => {
    h.admin = { id: "a", role: "ADMIN" };
    expect((await POST(req("POST"))).status).toBe(200);
    expect(audit.created).toBe(1);
    audit.last = { createdAt: new Date() };
    expect((await POST(req("POST"))).status).toBe(429);
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
