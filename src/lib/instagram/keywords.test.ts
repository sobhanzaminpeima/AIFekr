import { describe, expect, it } from "vitest";
import { matchesAnyKeyword, matchesKeyword } from "./keywords";

describe("comment keyword matching", () => {
  it("treats half-spaces, spaces and no space as the same word", () => {
    for (const text of ["سی‌آر‌ام", "سی آر ام", "سیآرام", "سلام سی  آر‌ام لطفا"])
      for (const keyword of ["سی آر ام", "سی‌آر‌ام", "سیآرام"]) expect(matchesKeyword(text, keyword), `${text} / ${keyword}`).toBe(true);
  });
  it("accepts Arabic letters, case and surrounding text", () => {
    expect(matchesKeyword("فكر", "فکر")).toBe(true);
    expect(matchesKeyword("سي آر ام", "سی‌آر‌ام")).toBe(true);
    expect(matchesAnyKeyword("Crm!", "CRM, سی آر ام")).toBe(true);
    expect(matchesAnyKeyword("aifekrofficial", "aifekr")).toBe(true);
  });
  it("does not join letters of neighbouring words, and ignores empty keywords", () => {
    expect(matchesKeyword("کف کرد", "فکر")).toBe(false);
    expect(matchesAnyKeyword("👏👏", "crm, ،,")).toBe(false);
    expect(matchesKeyword("a+b", "a+b")).toBe(true);
  });
});
