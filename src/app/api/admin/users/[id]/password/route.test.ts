import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ admin: null as null | { id: string; role: string }, target: { role: "USER", credits: 0 } as null | { role: string; credits: number }, updates: [] as unknown[], audits: [] as unknown[] }));
vi.mock("@/lib/auth/middleware", () => ({
  requireAdmin: async () => h.admin,
  requireAuth: async () => null,
  unauthorizedResponse: () => new Response(null, { status: 401 }),
  forbiddenResponse: () => new Response(null, { status: 403 }),
}));
vi.mock("@/lib/auth/password", () => ({ hashPassword: async (p: string) => "hash:" + p.length }));
vi.mock("@/lib/utils/rateLimit", () => ({ rateLimit: () => ({ allowed: true }) }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: { findUnique: async () => h.target, update: async (a: unknown) => { h.updates.push(a); return {}; } },
    auditLog: { create: async (a: unknown) => { h.audits.push(a); return {}; } },
  },
}));
import { POST } from "./route";

const call = (body: unknown) => POST(new NextRequest("http://localhost/api/admin/users/u1/password", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: "u1" }) });

describe("admin set password", () => {
  beforeEach(() => { h.admin = { id: "a1", role: "ADMIN" }; h.target = { role: "USER", credits: 0 }; h.updates = []; h.audits = []; });
  it("rejects anonymous callers", async () => { h.admin = null; expect((await call({ password: "longenough1" })).status).toBe(401); });
  it("rejects short passwords without writing", async () => { expect((await call({ password: "short" })).status).toBe(400); expect(h.updates).toHaveLength(0); });
  it("blocks a plain admin from changing a super admin's password", async () => { h.target = { role: "SUPER_ADMIN", credits: 0 }; expect((await call({ password: "longenough1" })).status).toBe(403); expect(h.updates).toHaveLength(0); });
  it("returns 404 for an unknown user", async () => { h.target = null; expect((await call({ password: "longenough1" })).status).toBe(404); });
  it("stores only a hash and audits without the password", async () => {
    const r = await call({ password: "longenough1" });
    expect(r.status).toBe(200);
    expect(JSON.stringify(h.updates)).not.toContain("longenough1");
    expect(JSON.stringify(h.audits)).not.toContain("longenough1");
    expect(h.audits).toHaveLength(1);
  });
});
