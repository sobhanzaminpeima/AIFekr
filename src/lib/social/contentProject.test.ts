import { describe, expect, it } from "vitest";
import { cleanPatch, htmlToText, toDto } from "./contentProject";

describe("content project patch", () => {
  it("keeps only known fields and valid enums", () => {
    const d = cleanPatch({ title: "  Hello ", mode: "campaign", stage: "nope", status: "queued", userId: "other", id: "x", evil: 1 });
    expect(d).toEqual({ title: "Hello", mode: "campaign", status: "queued" });
  });
  it("derives a title on create from the topic", () => {
    expect(cleanPatch({ topic: "سه اشتباه رایج. بقیه" }, true).title).toBe("سه اشتباه رایج");
    expect(cleanPatch({}, true).title).toBe("Untitled");
  });
  it("validates angles, versions and reviews", () => {
    const d = cleanPatch({
      angles: [{ title: "A", body: "a" }, { title: 1 }, "x"],
      versions: { instagram: "ig", telegram: "tg", myspace: "no" },
      reviews: { instagram: { score: 140, band: "good", findings: [{ code: "cta", message: "m" }, 3] }, telegram: { score: "x" } },
      pickedAngle: 9,
    });
    expect(JSON.parse(d.angles as string)).toEqual([{ title: "A", body: "a" }]);
    expect(JSON.parse(d.versions as string)).toEqual({ instagram: "ig", telegram: "tg" });
    expect(JSON.parse(d.reviews as string)).toEqual({ instagram: { score: 100, band: "good", findings: [{ code: "cta", message: "m" }] } });
    expect(d.pickedAngle).toBeUndefined();
  });
  it("accepts only http(s) source links and caps long text", () => {
    expect(cleanPatch({ sourceUrl: "javascript:alert(1)" }).sourceUrl).toBeUndefined();
    expect(cleanPatch({ sourceUrl: "https://example.com/a" }).sourceUrl).toBe("https://example.com/a");
    expect((cleanPatch({ script: "x".repeat(20000) }).script as string).length).toBe(8000);
  });
  it("reads broken JSON as empty values", () => {
    const now = new Date();
    const dto = toDto({ id: "1", mode: "idea", title: "t", topic: "", sourceUrl: null, sourceText: null, tone: "", stage: "idea", status: "draft",
      angles: "{bad", pickedAngle: null, script: "", hashtags: "", versions: "[]x", reviews: "", campaign: null, createdAt: now, updatedAt: now });
    expect(dto.angles).toEqual([]);
    expect(dto.versions).toEqual({});
  });
});

describe("htmlToText", () => {
  it("keeps the article text and drops scripts and chrome", () => {
    const html = "<html><head><title>My &amp; post</title><script>evil()</script></head><body><nav>menu</nav><article><h1>Head</h1><p>First para.</p><p>Second &quot;one&quot;.</p></article><footer>f</footer></body></html>";
    const r = htmlToText(html);
    expect(r.title).toBe("My & post");
    expect(r.text).toBe("Head\nFirst para.\nSecond \"one\".");
    expect(r.text).not.toContain("evil");
  });
});

describe("project images", () => {
  it("keeps only http(s) or site paths per known channel", () => {
    const d = cleanPatch({ images: { instagram: "https://cdn.example.com/a.png", story: "/uploads/b.png", telegram: "javascript:x", reels: "//evil.com/x", myspace: "https://x" } });
    expect(JSON.parse(d.images as string)).toEqual({ instagram: "https://cdn.example.com/a.png", story: "/uploads/b.png" });
  });
});
