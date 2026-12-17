import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/ai/router", () => ({ routedStreamChat: vi.fn() }));
import { normalizeDigits, currencyFromText, sentenceHasAmount, amountAmbiguity, missingFor } from "./voiceCommand";

describe("voice accounting guards", () => {
  it("normalizes Persian and Arabic digits", () => {
    expect(normalizeDigits("۱۲۳٬۴۵۶")).toBe("123,456");
    expect(normalizeDigits("٣٤")).toBe("34");
  });
  it("takes the currency only from the words said", () => {
    expect(currencyFromText("۲ میلیون تومن بنزین")).toBe("IRT");
    expect(currencyFromText("500 ریال")).toBe("IRR");
    expect(currencyFromText("paid 20 dollars")).toBe("USD");
    expect(currencyFromText("300 lira for taxi")).toBe("TRY");
    expect(currencyFromText("journal entry for country office")).toBeNull();
    expect(currencyFromText("خرید کاغذ")).toBeNull();
  });
  it("needs a number in the sentence before an amount is accepted", () => {
    expect(sentenceHasAmount("۵۰۰ هزار دادم")).toBe(true);
    expect(sentenceHasAmount("paid twenty")).toBe(false);
    expect(sentenceHasAmount("paid two hundred")).toBe(true);
  });
  it("flags small Toman amounts as ambiguous", () => {
    expect(amountAmbiguity(500, "IRT")?.options).toEqual([500, 500000]);
    expect(amountAmbiguity(500000, "IRT")).toBeNull();
    expect(amountAmbiguity(50, "USD")).toBeNull();
  });
  it("lists what is still missing before a write", () => {
    expect(missingFor({ intent: "expense", fields: { amount: 10, currency: "USD", date: "2026-12-07" } as never })).toEqual(["accountCode"]);
    expect(missingFor({ intent: "customer_payment", fields: { amount: null } as never })).toEqual(expect.arrayContaining(["amount", "currency", "date", "invoiceId"]));
    expect(missingFor({ intent: "stock_inquiry", fields: {} as never })).toEqual([]);
    expect(missingFor({ intent: "cheque_received", fields: { amount: 5, currency: "IRT", date: "2026-12-07" } as never })).toEqual(["partyName", "chequeNumber", "dueDate"]);
  });
});
