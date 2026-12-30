import { describe, expect, it } from "vitest";
import { matchesAnyKeyword, matchesKeyword } from "./keywords";

const FEKR_KEYWORDS = "فکر, فكر, فِکر, ای آی فکر, ای‌آی‌فکر, آی فکر, AIFekr, ai fekr, فکر لطفا, فکر لطفاً";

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

  it("matches all required کمپین کامنت فکر variations", () => {
    const positives = [
      "فکر",
      "فكر",
      "فِکر",
      "ای آی فکر",
      "ای‌آی‌فکر",
      "آی فکر",
      "AIFekr",
      "ai fekr",
      "فکر🧡",
      "فکر لطفاً",
      "فکر لطفا",
      "فکر 🚀🔥",
      "سلام فکر!",
    ];
    for (const p of positives) {
      expect(matchesAnyKeyword(p, FEKR_KEYWORDS), `should match: ${p}`).toBe(true);
    }
  });

  it("rejects negative/non-intent sentences, neighbouring words, and empty keywords", () => {
    const negatives = [
      "به نظرم فکر خوبی نیست",
      "فکر نکنم این جواب بده",
      "فکر می‌کنم گرونه",
      "یه فکر بد",
      "کف کرد",
      "تفکر عمیق",
      "👏👏",
    ];
    for (const n of negatives) {
      expect(matchesAnyKeyword(n, FEKR_KEYWORDS), `should NOT match: ${n}`).toBe(false);
    }
    expect(matchesKeyword("کف کرد", "فکر")).toBe(false);
    expect(matchesAnyKeyword("👏👏", "crm, ،,")).toBe(false);
    expect(matchesKeyword("a+b", "a+b")).toBe(true);
  });
});
