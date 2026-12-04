import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ admin: { id: "a1", role: "ADMIN" }, target: { id: "u1", name: "X", role: "USER" } as null | { id: string; name: string; role: string }, updates: 0 }));
vi.mock("@/lib/auth/middleware", () => ({ requireAdmin: async () => h.admin, requireAuth: async () => null, unauthorizedResponse: () => new Response(null, { status: 401 }), forbiddenResponse: () => new Response(null, { status: 403 }) }));
vi.mock("@/lib/auth/password", () => ({ hashPassword: async () => "hash" }));
vi.mock("@/lib/admin/invitePassword", () => ({ generateTempPassword: () => "Temp-1234" }));
vi.mock("@/lib/utils/rateLimit", () => ({ rateLimit: () => ({ allowed: true }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findUnique: async () => h.target, update: async () => { h.updates++; return {}; } }, auditLog: { create: async () => ({}) } } }));
import { POST } from "./route";

const call = () => POST(new NextRequest("http://localhost/api/admin/invites/reset-password", { method: "POST", body: JSON.stringify({ userId: "u1" }), headers: { "content-type": "application/json" } }));

describe("invite reset-password privilege", () => {
  beforeEach(() => { h.admin = { id: "a1", role: "ADMIN" }; h.target = { id: "u1", name: "X", role: "USER" }; h.updates = 0; });
  it("a plain admin cannot reset a super admin", async () => { h.target!.role = "SUPER_ADMIN"; expect((await call()).status).toBe(403); expect(h.updates).toBe(0); });
  it("a super admin can reset a super admin", async () => { h.admin.role = "SUPER_ADMIN"; h.target!.role = "SUPER_ADMIN"; expect((await call()).status).toBe(200); expect(h.updates).toBe(1); });
  it("a plain admin can still reset a customer", async () => { expect((await call()).status).toBe(200); });
});
