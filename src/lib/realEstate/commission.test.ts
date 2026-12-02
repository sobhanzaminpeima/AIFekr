import { describe, expect, it } from "vitest";
import { agreedCommission, canTransition, summarise, validateMilestone } from "./commission";
import { normaliseDelay, isReTemplate } from "./automation";

describe("commission ledger rules", () => {
  it("agreed amount: fixed wins, else rate × value, else unknown", () => {
    expect(agreedCommission({ commissionAmount: 5000, commissionRate: 3, value: 200000 })).toBe(5000);
    expect(agreedCommission({ commissionAmount: null, commissionRate: 2.5, value: 200000 })).toBe(5000);
    expect(agreedCommission({ commissionAmount: null, commissionRate: null, value: 200000 })).toBeNull();
  });
  it("state machine: forward only, terminal states locked", () => {
    expect(canTransition("expected", "invoiced")).toBe(true);
    expect(canTransition("invoiced", "received")).toBe(true);
    expect(canTransition("received", "expected")).toBe(false);
    expect(canTransition("cancelled", "received")).toBe(false);
    expect(canTransition("invoiced", "expected")).toBe(false);
    expect(canTransition("bogus", "received")).toBe(false);
  });
  it("summary ignores cancelled and derives payment status", () => {
    const s = summarise(6000, [{ amount: 2000, status: "received" }, { amount: 4000, status: "invoiced" }, { amount: 999, status: "cancelled" }]);
    expect(s).toMatchObject({ scheduled: 6000, received: 2000, invoiced: 4000, outstanding: 4000, unscheduled: 0, overScheduled: false, paymentStatus: "partial" });
    expect(summarise(6000, [{ amount: 6000, status: "received" }]).paymentStatus).toBe("paid");
    expect(summarise(6000, []).paymentStatus).toBe("unpaid");
    expect(summarise(1000, [{ amount: 1500, status: "expected" }]).overScheduled).toBe(true);
  });
  it("validates milestone input", () => {
    expect(validateMilestone({ label: "", amount: 1 })).toBe("label_required");
    expect(validateMilestone({ label: "Deposit", amount: -5 })).toBe("amount_invalid");
    expect(validateMilestone({ label: "Deposit", amount: 10, dueDate: "nope" })).toBe("due_date_invalid");
    expect(validateMilestone({ label: "Deposit", amount: 10.555, currency: "usd" })).toMatchObject({ amount: 10.56, currency: "EUR", dueDate: null });
  });
  it("automation delay is clamped to the template range", () => {
    expect(isReTemplate("re.stale_listing")).toBe(true);
    expect(isReTemplate("stale_deal")).toBe(false);
    expect(normaliseDelay("re.stale_listing", 1)).toBe(7);
    expect(normaliseDelay("re.viewing_followup", 99999)).toBe(720);
    expect(normaliseDelay("re.viewing_followup", "x")).toBeNull();
  });
});
