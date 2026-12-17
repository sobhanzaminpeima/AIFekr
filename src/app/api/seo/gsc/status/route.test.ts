import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ user: null as null | { id: string }, rows: new Map<string, { userId: string; refreshToken: string; siteUrl: string | null }>(), revoked: [] as string[] }));
vi.mock("@/lib/auth/middleware", () => ({ requireAuth: async () => h.user, unauthorizedResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/crypto/secretBox", () => ({ decryptSecret: (v: string) => v.replace(/^enc:/, "") }));
vi.mock("@/lib/googleSearchConsole", () => ({ revokeGscToken: async (t: string) => { h.revoked.push(t); return true; } }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { gscConnection: {
  findUnique: async ({ where }: { where: { userId: string } }) => h.rows.get(where.userId) ?? null,
  delete: async ({ where }: { where: { userId: string } }) => { h.rows.delete(where.userId); return {}; },
} } }));
import { DELETE, GET } from "./route";

const req = (m: string) => new NextRequest("http://localhost/api/seo/gsc/status", { method: m });

describe("Search Console status/disconnect", () => {
  beforeEach(() => {
    h.user = null; h.revoked = [];
    h.rows = new Map([["a", { userId: "a", refreshToken: "enc:tok-a", siteUrl: "sc-domain:aifekr.com" }], ["b", { userId: "b", refreshToken: "enc:tok-b", siteUrl: null }]]);
  });
  it("requires a session", async () => {
    expect((await DELETE(req("DELETE"))).status).toBe(401);
    expect(h.rows.size).toBe(2);
  });
  it("removes only the caller's own connection and revokes its token", async () => {
    h.user = { id: "a" };
    const res = await DELETE(req("DELETE"));
    expect(await res.json()).toEqual({ disconnected: true, revoked: true });
    expect(h.rows.has("a")).toBe(false);
    expect(h.rows.has("b")).toBe(true);
    expect(h.revoked).toEqual(["tok-a"]);
    expect(await (await GET(req("GET"))).json()).toEqual({ connected: false, siteUrl: null });
  });
  it("is a no-op without a connection", async () => {
    h.user = { id: "z" };
    expect(await (await DELETE(req("DELETE"))).json()).toEqual({ disconnected: true, revoked: false });
    expect(h.rows.size).toBe(2);
  });
});
