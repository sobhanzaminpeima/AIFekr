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
});
