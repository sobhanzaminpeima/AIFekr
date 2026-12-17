import { describe, it, expect } from "vitest";
import { matchProperty, normalizeProposal, extractJson, buildHostPrompt } from "./hostAssistant";

const P = [
  { id: "a", title: "Caesar Resort 12", address: "Iskele" },
  { id: "b", title: "Caesar Resort 15", address: "Iskele" },
  { id: "c", title: "Royal Sun Elite Studio", address: "Bogaz" },
];

describe("matchProperty", () => {
  it("matches exact, partial and numbered names", () => {
    expect(matchProperty("Caesar Resort 12", P)).toBe("a");
    expect(matchProperty("caesar 15", P)).toBe("b");
    expect(matchProperty("Royal Sun", P)).toBe("c");
  });
  it("refuses ambiguous or empty hints", () => {
    expect(matchProperty("Caesar", P)).toBeNull();
    expect(matchProperty("", P)).toBeNull();
    expect(matchProperty("Thalassa", P)).toBeNull();
  });
});

describe("normalizeProposal", () => {
  it("cleans expenses and bookings", () => {
    const r = normalizeProposal({
      expenses: [
        { propertyHint: "Caesar 12", accountCode: "5300", amount: "40", currency: "gbp", description: "برق", date: "2026-12-01" },
        { propertyHint: "x", accountCode: "9999", amount: 10, currency: "XYZ", description: "", date: "bad" },
        { propertyHint: "x", amount: 0 },
      ],
      bookings: [
        { propertyHint: "Royal Sun", guestName: "Ali", guestPhone: "+90 533", guestCount: 3, checkIn: "2026-12-12", checkOut: "2026-12-15", grossAmount: 300 },
        { propertyHint: "Royal Sun", checkIn: "2026-12-15", checkOut: "2026-12-12" },
      ],
      questions: ["مبلغ نظافت؟", 5],
    }, P, "2026-12-06", "GBP");
    expect(r.expenses).toHaveLength(2);
    expect(r.expenses[0]).toMatchObject({ propertyId: "a", accountCode: "5300", amount: 40, currency: "GBP" });
    expect(r.expenses[1]).toMatchObject({ propertyId: null, accountCode: "5900", currency: "GBP", date: "2026-12-06" });
    expect(r.bookings).toHaveLength(1);
    expect(r.bookings[0]).toMatchObject({ propertyId: "c", guestCount: 3, grossAmount: 300 });
    expect(r.questions).toEqual(["مبلغ نظافت؟"]);
  });
  it("honours a picked unit, ignores foreign ids, and handles garbage", () => {
    const r = normalizeProposal({ expenses: [
      { propertyId: "b", propertyHint: "Caesar 12", amount: 5 },
      { propertyId: "evil", propertyHint: "Caesar 12", amount: 5 },
      { propertyId: "", propertyHint: "Caesar 12", amount: 5 },
    ] }, P, "2026-12-06", "EUR");
    expect(r.expenses.map((e) => e.propertyId)).toEqual(["b", null, null]);
    expect(normalizeProposal(null, P, "2026-12-06", "GBP")).toEqual({ expenses: [], bookings: [], questions: [] });
  });
});

describe("extractJson / prompt", () => {
  it("parses fenced json", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson("nope")).toBeNull();
  });
  it("lists units and today", () => {
    const p = buildHostPrompt(P, "2026-12-06", "GBP");
    expect(p).toContain("Caesar Resort 12");
    expect(p).toContain("2026-12-06");
  });
});
