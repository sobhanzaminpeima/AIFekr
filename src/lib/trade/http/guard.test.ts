import { describe, expect, it } from "vitest";
import { canUseTrade, tradeAccessMode } from "./guard";

const look = async (id: string) => ({ u1: "Beta@Example.com", u2: "other@example.com" } as Record<string, string>)[id] ?? null;

describe("trade access", () => {
  it("defaults to admin-only", async () => {
    expect(tradeAccessMode({} as unknown as NodeJS.ProcessEnv)).toBe("admin");
    expect(await canUseTrade({ userId: "u1", role: "USER" }, {} as unknown as NodeJS.ProcessEnv, look)).toBe(false);
    expect(await canUseTrade({ userId: "a", role: "ADMIN" }, {} as unknown as NodeJS.ProcessEnv, look)).toBe(true);
    expect(await canUseTrade({ userId: "a", role: "SUPER_ADMIN" }, {} as unknown as NodeJS.ProcessEnv, look)).toBe(true);
  });
  it("beta lets listed e-mails in, case-insensitively", async () => {
    const env = { TRADE_ACCESS: "beta", TRADE_BETA_EMAILS: " beta@example.com ,x@y.z" } as unknown as NodeJS.ProcessEnv;
    expect(await canUseTrade({ userId: "u1", role: "USER" }, env, look)).toBe(true);
    expect(await canUseTrade({ userId: "u2", role: "USER" }, env, look)).toBe(false);
    expect(await canUseTrade({ userId: "nobody", role: "USER" }, env, look)).toBe(false);
  });
  it("all lets everyone in; unknown values fall back to admin", async () => {
    expect(await canUseTrade({ userId: "u2", role: "USER" }, { TRADE_ACCESS: "all" } as unknown as NodeJS.ProcessEnv, look)).toBe(true);
    expect(tradeAccessMode({ TRADE_ACCESS: "everyone" } as unknown as NodeJS.ProcessEnv)).toBe("admin");
  });
});
