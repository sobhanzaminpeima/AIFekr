import { describe, it, expect } from "vitest";
import { checkPayment, liveStatus, contactBalance, remaining } from "./invoiceMoney";

const inv = (o: Partial<{ kind: string; status: string; total: number; amountPaid: number }> = {}) => ({ kind: "invoice", status: "sent", total: 100, amountPaid: 0, ...o });

describe("checkPayment", () => {
  it("partial then full", () => {
    expect(checkPayment(inv(), 40)).toEqual({ ok: true, newPaid: 40, status: "partial" });
    expect(checkPayment(inv({ amountPaid: 40, status: "partial" }), 60)).toEqual({ ok: true, newPaid: 100, status: "paid" });
  });
  it("handles float drift", () => {
    expect(checkPayment(inv({ total: 0.3, amountPaid: 0.1 }), 0.2)).toMatchObject({ ok: true, status: "paid" });
    expect(remaining(0.3, 0.1 + 0.2)).toBe(0);
  });
  it("refuses bad payments", () => {
    expect(checkPayment(inv({ kind: "quote" }), 10)).toEqual({ ok: false, reason: "quote" });
    expect(checkPayment(inv({ status: "cancelled" }), 10)).toEqual({ ok: false, reason: "cancelled" });
    expect(checkPayment(inv(), 0)).toEqual({ ok: false, reason: "amount" });
    expect(checkPayment(inv(), NaN)).toEqual({ ok: false, reason: "amount" });
    expect(checkPayment(inv(), 100.01)).toEqual({ ok: false, reason: "too_much" });
    expect(checkPayment(inv({ amountPaid: 100, status: "paid" }), 1)).toEqual({ ok: false, reason: "settled" });
  });
});

describe("liveStatus / contactBalance", () => {
  const now = new Date("2026-12-06");
  it("marks overdue", () => {
    expect(liveStatus({ kind: "invoice", status: "sent", dueDate: new Date("2026-12-01") }, now)).toBe("overdue");
    expect(liveStatus({ kind: "invoice", status: "paid", dueDate: new Date("2026-12-01") }, now)).toBe("paid");
    expect(liveStatus({ kind: "quote", status: "sent", dueDate: new Date("2026-12-01") }, now)).toBe("sent");
  });
  it("sums a customer", () => {
    const b = contactBalance([
      { kind: "invoice", status: "partial", total: 100, amountPaid: 30, dueDate: new Date("2026-12-01") },
      { kind: "invoice", status: "paid", total: 50, amountPaid: 50, dueDate: null },
      { kind: "quote", status: "sent", total: 999, amountPaid: 0, dueDate: null },
      { kind: "invoice", status: "draft", total: 70, amountPaid: 0, dueDate: null },
    ], now);
    expect(b).toEqual({ invoiced: 150, paid: 80, outstanding: 70, overdue: 70, overdueCount: 1, openCount: 1 });
  });
});
