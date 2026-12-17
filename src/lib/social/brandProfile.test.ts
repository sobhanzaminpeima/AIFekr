import { describe, expect, it } from "vitest";
import { brandProfileToPrompt, type BrandProfileResult } from "./brandProfile";

const base: BrandProfileResult = { pageType: null, specialty: null, audience: null, tone: null, contentPillars: [], avoidTopics: null, positioning: null,
  offer: null, voiceDo: null, voiceDont: null, examples: [], primaryCta: null, ctaLink: null, isDraft: false, businessName: null, businessIndustry: null };

describe("brand memory prompt", () => {
  it("is empty when the owner told us nothing", () => { expect(brandProfileToPrompt(base)).toBe(""); });
  it("includes offer, voice rules, next step and sample posts", () => {
    const out = brandProfileToPrompt({ ...base, offer: "Villas in Kyrenia", voiceDo: "warm", voiceDont: "cheap", primaryCta: "Send a DM", ctaLink: "https://x.test", examples: ["Sample one"] });
    expect(out).toContain("Villas in Kyrenia");
    expect(out).toContain("never uses: cheap");
    expect(out).toContain("Send a DM (https://x.test)");
    expect(out).toContain("1) Sample one");
  });
});
