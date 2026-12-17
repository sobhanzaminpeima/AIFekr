import { describe, expect, it } from "vitest";
import { growthToGa, paymentToGa } from "./gaEvents";

describe("growthToGa", () => {
  it("maps sign-up with a safe method and module", () => {
    expect(growthToGa({ id: "e1", name: "user_signed_up", moduleId: "student", metadata: "{}", authProvider: "google" }))
      .toEqual({ key: "evt:e1", name: "sign_up", params: { module: "student", method: "google" } });
  });
  it("maps first value and drops unlisted events", () => {
    expect(growthToGa({ id: "e2", name: "first_value_achieved", moduleId: "voice-studio", metadata: "{}" })?.name).toBe("first_value_achieved");
    expect(growthToGa({ id: "e3", name: "module_viewed", moduleId: "chat", metadata: "{}" })).toBeNull();
  });
});

describe("paymentToGa", () => {
  const base = { id: "p1", plan: "CHAT_ECO_30", gateway: "zarinpal", status: "SUCCESS", amount: 199000, transferMinor: 0, transferCurrency: "IRR" };
  it("reports toman payments as IRR (x10) with one item", () => {
    const e = paymentToGa(base)!;
    expect(e).toMatchObject({ key: "pay:p1", name: "purchase", params: { transaction_id: "p1", value: 1990000, currency: "IRR" } });
    expect(e.params.items).toEqual([{ item_id: "CHAT_ECO_30", item_name: "CHAT_ECO_30", item_category: "CHAT", price: 1990000, quantity: 1 }]);
  });
  it("uses the transferred currency for lira payments", () => {
    expect(paymentToGa({ ...base, gateway: "bank_transfer", plan: "STUDENT_MONTHLY", transferMinor: 98286, transferCurrency: "TRY" })?.params).toMatchObject({ value: 982.86, currency: "TRY" });
  });
  it("never reports free grants, failures or zero amounts as revenue", () => {
    expect(paymentToGa({ ...base, gateway: "qa_grant" })).toBeNull();
    expect(paymentToGa({ ...base, status: "PENDING" })).toBeNull();
    expect(paymentToGa({ ...base, status: "CANCELLED" })).toBeNull();
    expect(paymentToGa({ ...base, amount: 0 })).toBeNull();
  });
});
