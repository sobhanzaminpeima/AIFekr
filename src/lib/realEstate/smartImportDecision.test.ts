import { describe, expect, it } from "vitest";
import { MAX_REASON_CHARS, validateRowDecision } from "./smartImportService";

describe("Smart Import row decision validation", () => {
  it("accepts approve with or without a note and trims it", () => {
    expect(validateRowDecision({ decision: "approve" })).toEqual({ ok: true, decision: "approve", reason: null });
    expect(validateRowDecision({ decision: "approve", reason: "  checked with price list  " })).toEqual({ ok: true, decision: "approve", reason: "checked with price list" });
  });

  it("requires a non-empty reason to reject", () => {
    expect(validateRowDecision({ decision: "reject" })).toEqual({ ok: false, code: "RE_REASON_REQUIRED" });
    expect(validateRowDecision({ decision: "reject", reason: "   " })).toEqual({ ok: false, code: "RE_REASON_REQUIRED" });
    expect(validateRowDecision({ decision: "reject", reason: "قیمت قدیمی است" })).toEqual({ ok: true, decision: "reject", reason: "قیمت قدیمی است" });
  });

  it("refuses unknown decisions, non-string reasons and oversized reasons", () => {
    expect(validateRowDecision({ decision: "approved" })).toEqual({ ok: false, code: "RE_BAD_DECISION" });
    expect(validateRowDecision({})).toEqual({ ok: false, code: "RE_BAD_DECISION" });
    expect(validateRowDecision({ decision: "reject", reason: 42 })).toEqual({ ok: false, code: "RE_BAD_DECISION" });
    expect(validateRowDecision({ decision: "reject", reason: "x".repeat(MAX_REASON_CHARS + 1) })).toEqual({ ok: false, code: "RE_REASON_TOO_LONG" });
  });
});
