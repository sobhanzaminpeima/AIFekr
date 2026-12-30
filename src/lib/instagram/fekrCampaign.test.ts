import { describe, expect, it } from "vitest";
import { matchesAnyKeyword } from "./keywords";
import { isOwnComment, isWithinCommentWindow, matchCampaign, pickPublicReply } from "./inboundHandlers";

const FEKR_KEYWORDS = "فکر, فكر, فِکر, ای آی فکر, ای‌آی‌فکر, آی فکر, AIFekr, ai fekr, فکر لطفا, فکر لطفاً";
const PUBLIC_REPLIES = [
  "ممنون از همراهیت 🧡 لینک و اطلاعات کامل رو برات دایرکت کردیم 🚀",
  "به دنیای هوش مصنوعی AIFekr خوش اومدی! 🧡 دایرکتت رو چک کن.",
  "همه ابزارهای هوش مصنوعی در یک پلتفرم! 🔥 لینک رو برات دایرکت کردیم.",
  "یک فکر، هزار امکان! 🚀 اطلاعات بیشتر رو برات دایرکت کردیم.",
  "عالیه! 🧡 دایرکت و بخش درخواست پیام‌هات رو بررسی کن.",
].join(" || ");

describe("کمپین کامنت فکر — campaign logic QA", () => {
  const baseDate = new Date("2026-12-30T03:00:00Z");
  const specificCampaign = {
    id: "cmp_fekr_launch",
    userId: "u1",
    name: "کمپین کامنت فکر",
    businessId: "b1",
    keyword: FEKR_KEYWORDS,
    postId: "18101128241679295",
    dmMessage: "سلام!",
    publicReplyMessage: PUBLIC_REPLIES,
    links: null,
    followGateEnabled: false,
    followGatePrompt: null,
    isActive: true,
    triggerCount: 0,
    createdAt: baseDate,
    updatedAt: baseDate,
  };
  const legacyGlobal = {
    ...specificCampaign,
    id: "cmp_legacy_global",
    postId: null,
    keyword: "فکر",
    createdAt: new Date("2026-11-28T00:00:00Z"),
  };

  it("matches exact Persian/Arabic/diacritic/emoji/English variations", () => {
    for (const c of ["فکر", "فكر", "فِکر", "ای آی فکر", "ای‌آی‌فکر", "آی فکر", "AIFekr", "ai fekr", "فکر🧡", "فکر لطفاً", "فکر لطفا"]) {
      expect(matchesAnyKeyword(c, FEKR_KEYWORDS), c).toBe(true);
    }
  });

  it("rejects non-intent and unrelated comments", () => {
    for (const c of ["به نظرم فکر خوبی نیست", "فکر نکنم", "فکر می‌کنم", "تفکر", "کف کرد", "عالی بود"]) {
      expect(matchesAnyKeyword(c, FEKR_KEYWORDS), c).toBe(false);
    }
  });

  it("prefers Reel-specific campaign over legacy global postId=null campaign", () => {
    const matched = matchCampaign([legacyGlobal, specificCampaign], "فکر", "18101128241679295", new Date("2026-12-30T05:00:00Z"));
    expect(matched?.id).toBe("cmp_fekr_launch");
  });

  it("does not match unrelated Reel when bound to postId", () => {
    const matched = matchCampaign([specificCampaign], "فکر", "99999999999999999", new Date("2026-12-30T05:00:00Z"));
    expect(matched).toBeUndefined();
  });

  it("ignores own business account comments by ID or handle", () => {
    expect(isOwnComment({ igUserId: "17841408031394212", igUsername: "aifekrofficial" }, { id: "17841408031394212" })).toBe(true);
    expect(isOwnComment({ igUserId: "17841408031394212", igUsername: "aifekrofficial" }, { username: "AIFekrOfficial" })).toBe(true);
    expect(isOwnComment({ igUserId: "17841408031394212", igUsername: "aifekrofficial" }, { id: "123", username: "customer" })).toBe(false);
  });

  it("rotates across all 5 Persian public reply variations", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const r = pickPublicReply(PUBLIC_REPLIES, i, "ali");
      expect(r).toBeTruthy();
      seen.add(r!);
    }
    expect(seen.size).toBe(5);
  });

  it("enforces Meta 7-day private reply eligibility window", () => {
    const now = new Date("2026-12-30T12:00:00Z");
    expect(isWithinCommentWindow(new Date("2026-12-28T12:00:00Z"), now)).toBe(true);
    expect(isWithinCommentWindow(new Date("2026-12-23T12:00:00Z"), now)).toBe(true);
    expect(isWithinCommentWindow(new Date("2026-12-20T12:00:00Z"), now)).toBe(false);
    expect(isWithinCommentWindow(undefined, now)).toBe(true);
  });
});
