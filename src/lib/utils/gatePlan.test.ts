import { describe, expect, it } from "vitest";
import { gatePlan } from "./gatePlan";
import { canAutoPublish, crmContactLimit } from "./planGates";
import { maxReferenceImages } from "@/lib/constants/imageUploadLimits";

describe("plan gates for SUPER_ADMIN", () => {
  it("opens every gate whatever the stored plan", () => {
    const admin = { role: "SUPER_ADMIN", plan: "FREE" };
    expect(canAutoPublish(gatePlan(admin))).toBe(true);
    expect(crmContactLimit(gatePlan(admin))).toBe(-1);
    expect(maxReferenceImages(gatePlan(admin))).toBe(7);
  });
  it("leaves everyone else on their own plan, ADMIN included", () => {
    expect(canAutoPublish(gatePlan({ role: "ADMIN", plan: "FREE" }))).toBe(false);
    expect(canAutoPublish(gatePlan({ role: "USER", plan: "PRO" }))).toBe(true);
    expect(gatePlan({ role: "USER", plan: null })).toBe("FREE");
  });
});
