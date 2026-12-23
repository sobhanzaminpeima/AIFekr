import { describe, expect, it } from "vitest";
import { inviteOffer } from "./inviteOffer";
const now = Date.parse("2026-12-23T12:00:00Z"), later = "2027-01-20T12:00:00Z";
describe("invitation offer", () => {
  it("never promises Pro or free days to a free account", () => {
    const o = inviteOffer({ plan: "FREE", crmPlan: "NONE" }, "fa", [], now);
    expect(JSON.stringify(o)).not.toMatch(/Pro|۷|روز/);
    expect(o).toMatchObject({ badges: ["حساب رایگان"], footer: "" });
  });
  it("names the real plan with its real end date", () => {
    const o = inviteOffer({ plan: "STUDENT_QUARTERLY", planExpiry: later, realEstatePackage: false }, "en", [{ planCode: "STUDENT_QUARTERLY", name: "دانشجویی", nameEn: "Student" }], now);
    expect(o.badges).toEqual(["Student (until 20 January 2027)"]);
    expect(o.footer).toBe("until 20 January 2027");
  });
  it("lists CRM and real estate only while they run", () => {
    const account = { plan: "PRO", planExpiry: "2026-12-01T00:00:00Z", crmPlan: "SOLO", crmPlanExpiry: later, realEstatePackage: true, trialEndsAt: "2026-12-02T00:00:00Z" };
    expect(inviteOffer(account, "de", [], now).badges).toEqual(["CRM Solo (bis 20. Januar 2027)"]);
  });
});
