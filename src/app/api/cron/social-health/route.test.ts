import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";

vi.mock("@/lib/auth/cronAuth", () => ({ isCronAuthorized: () => true }));
import { GET } from "./route";

const DAY = 86400000;
const ok = `ig-refresh-ok-${Date.now()}`;
const bad = `ig-refresh-bad-${Date.now()}`;
const fetchMock = vi.fn();

beforeAll(async () => {
  for (const id of [ok, bad]) await prisma.user.create({ data: { id, credits: 0 } });
  const old = new Date(Date.now() - 10 * DAY);
  await prisma.instagramConnection.create({ data: { userId: ok, igUserId: "1", pageId: "1", accessToken: "token-ok", tokenExpiry: new Date(Date.now() + 5 * DAY), updatedAt: old } });
  await prisma.instagramConnection.create({ data: { userId: bad, igUserId: "2", pageId: "2", accessToken: "token-bad", tokenExpiry: new Date(Date.now() + 5 * DAY), updatedAt: old } });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (url: string) => String(url).includes("access_token=token-ok")
    ? new Response(JSON.stringify({ access_token: "token-new", expires_in: 60 * 24 * 3600 }), { status: 200 })
    : new Response(JSON.stringify({ error: { message: "invalid" } }), { status: 400 }));
});
afterEach(() => fetchMock.mockClear());
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.notification.deleteMany({ where: { userId: { in: [ok, bad] } } });
  await prisma.instagramConnection.deleteMany({ where: { userId: { in: [ok, bad] } } });
  await prisma.user.deleteMany({ where: { id: { in: [ok, bad] } } });
});

describe("Instagram token renewal", () => {
  it("renews a token close to expiry and warns only when renewal fails", async () => {
    await GET(new NextRequest("http://localhost/api/cron/social-health"));
    const renewed = await prisma.instagramConnection.findFirstOrThrow({ where: { userId: ok } });
    expect(renewed.accessToken).toBe("token-new");
    expect(renewed.tokenExpiry!.getTime()).toBeGreaterThan(Date.now() + 50 * DAY);
    expect(await prisma.notification.count({ where: { userId: ok, type: "social_token_expiring" } })).toBe(0);
    const kept = await prisma.instagramConnection.findFirstOrThrow({ where: { userId: bad } });
    expect(kept.accessToken).toBe("token-bad");
    expect(await prisma.notification.count({ where: { userId: bad, type: "social_token_expiring" } })).toBe(1);
  });
});
