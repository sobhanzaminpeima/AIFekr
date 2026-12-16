import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ admin: vi.fn(), users: vi.fn() }));
vi.mock("@/lib/auth/middleware", () => ({ requireAdmin: m.admin, unauthorizedResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findMany: m.users } } }));
vi.mock("@/lib/utils/rateLimit", () => ({ rateLimit: () => ({ allowed: true }) }));
import { GET } from "./route";

const get = (q: string) => GET(new NextRequest(`http://localhost/api/admin/sms/recipients?search=${encodeURIComponent(q)}`));
const u = (id: string, phone: string, extra: object = {}) => ({ id, name: id, email: `${id}@x.test`, phone, growthProfile: null, _count: { followupSuppressions: 0 }, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  m.admin.mockResolvedValue({ id: "admin1", role: "ADMIN" });
});

describe("admin SMS recipient picker", () => {
  it("refuses anyone who is not an admin", async () => {
    m.admin.mockResolvedValue(null);
    expect((await get("sara")).status).toBe(401);
    expect(m.users).not.toHaveBeenCalled();
  });

  it("does not search for fewer than two characters", async () => {
    expect(await (await get("a")).json()).toEqual({ users: [] });
    expect(m.users).not.toHaveBeenCalled();
  });

  it("lists only customers with an Iranian mobile, with the number normalized and the opt-out and consent flags", async () => {
    m.users.mockResolvedValue([
      u("a", "+989121111111", { growthProfile: { marketingConsent: true, unsubscribedAt: null } }),
      u("b", "+905321234567"),
      u("c", "09123333333", { growthProfile: { marketingConsent: false, unsubscribedAt: new Date() } }),
      u("d", "09124444444", { _count: { followupSuppressions: 2 } }),
    ]);
    const { users } = await (await get("test")).json();
    expect(users.map((x: { id: string }) => x.id)).toEqual(["a", "c", "d"]);
    expect(users[0]).toMatchObject({ mobile: "09121111111", consented: true, optedOut: false });
    expect(users[1]).toMatchObject({ optedOut: true });
    expect(users[2]).toMatchObject({ optedOut: true });
  });

  it("never looks at admins or blocked accounts, and finds a number written with Persian digits or +98", async () => {
    m.users.mockResolvedValue([]);
    await get("۰۹۱۲۱۲۳");
    const where = JSON.stringify(m.users.mock.calls[0][0].where);
    expect(where).toContain('"role":"USER"');
    expect(where).toContain('"isBlocked":false');
    expect(where).toContain('"phone":{"contains":"91'); // leading 0 and 98 are stripped
  });
});
