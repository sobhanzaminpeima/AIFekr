import { describe, it, expect } from "vitest";
import { guides, guideUpdatedAt } from "./guides";
import { features } from "./catalog";
import { FEATURE_SEO } from "@/lib/seo/publicSeo";

describe("guides content", () => {
  it("has unique slugs, all four languages filled and snippet-length descriptions", () => {
    expect(new Set(guides.map(g => g.slug)).size).toBe(guides.length);
    for (const g of guides) {
      for (const c of [g.title, g.description, ...g.sections.flatMap(s => [s.title, s.body])]) for (const t of c) expect(t.trim().length).toBeGreaterThan(0);
      for (const d of g.description) expect(d.length).toBeLessThanOrEqual(165);
      expect(guideUpdatedAt(g)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it("links only to features that exist", () => {
    const slugs = new Set(features.map(f => f.slug));
    for (const g of guides) for (const r of g.related) expect(slugs.has(r), `${g.slug} → ${r}`).toBe(true);
  });
  it("feature search overrides target real features and fit snippets", () => {
    const slugs = new Set(features.map(f => f.slug));
    for (const [slug, o] of Object.entries(FEATURE_SEO)) {
      expect(slugs.has(slug)).toBe(true);
      for (const d of o.desc) expect(d.length).toBeLessThanOrEqual(165);
      for (const t of o.title) expect(t.length).toBeLessThanOrEqual(70);
    }
  });
});
