import { describe, expect, it } from "vitest";
import { tradeTier } from "./plan";

describe("trade tier", () => {
  const now = Date.parse("2026-12-15T00:00:00Z");
  it("PRO only while unexpired; admins always PRO", () => {
    expect(tradeTier({ tradePlan: "PRO", tradePlanExpiry: new Date(now + 1000) }, now)).toBe("PRO");
    expect(tradeTier({ tradePlan: "PRO", tradePlanExpiry: new Date(now - 1000) }, now)).toBe("FREE");
    expect(tradeTier({ tradePlan: "PRO", tradePlanExpiry: null }, now)).toBe("FREE");
    expect(tradeTier({ tradePlan: "NONE" }, now)).toBe("FREE");
    expect(tradeTier({ role: "SUPER_ADMIN" }, now)).toBe("PRO");
  });
  it("the platform Professional plan includes Trade Pro while it is active", () => {
    expect(tradeTier({ plan: "PRO", planExpiry: new Date(now + 1000), tradePlan: "NONE" }, now)).toBe("PRO");
    expect(tradeTier({ plan: "PRO", planExpiry: null }, now)).toBe("PRO");
    expect(tradeTier({ plan: "PRO", planExpiry: new Date(now - 1000) }, now)).toBe("FREE");
    expect(tradeTier({ plan: "ALPHA", planExpiry: new Date(now + 1000) }, now)).toBe("FREE");
    expect(tradeTier({ plan: "FREE" }, now)).toBe("FREE");
  });
});
