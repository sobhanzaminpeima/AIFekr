import { describe, expect, it } from "vitest";
import { aiSourceForHost, classifyUserAgent, parseLogLine, routeTemplate, summarizeHits } from "./aiBots";
import { robotsPolicy, ROBOTS_PRIVATE_DISALLOW } from "./robotsPolicy";
import { indexNowUrls, indexNowPayload, submitIndexNow, INDEXNOW_KEY } from "./indexNow";
import { buildLlmsTxt } from "./llmsTxt";
import { readFileSync } from "fs";

describe("bot classification", () => {
  it("separates search, training and user-initiated bots", () => {
    expect(classifyUserAgent("Mozilla/5.0 AppleWebKit/537.36; compatible; OAI-SearchBot/1.3")?.purpose).toBe("search");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)")?.purpose).toBe("training");
    expect(classifyUserAgent("Mozilla/5.0 ... ChatGPT-User/1.0")?.purpose).toBe("user_fetch");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; Claude-SearchBot/1.0)")?.token).toBe("Claude-SearchBot");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; ClaudeBot/1.0)")?.purpose).toBe("training");
    expect(classifyUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537.36")).toBeNull();
    expect(classifyUserAgent("python-requests/2.31")?.purpose).toBe("other");
  });
  it("matches AI referrers by hostname only, never a missing referrer", () => {
    expect(aiSourceForHost("chatgpt.com")).toBe("chatgpt");
    expect(aiSourceForHost("www.perplexity.ai")).toBe("perplexity");
    expect(aiSourceForHost("chatgpt.com.evil.example")).toBeNull();
    expect(aiSourceForHost("notclaude.ai")).toBeNull();
    expect(aiSourceForHost(null)).toBeNull();
  });
});

describe("access-log counting", () => {
  const pub = ["/", "/pricing", "/about"];
  it("keeps no IP or query and buckets routes", () => {
    const line = '203.0.113.9 - - [07/Dec/2026:10:00:00 +0000] "GET /pricing?utm_source=x&email=a@b.c HTTP/1.1" 200 512 "-" "Mozilla/5.0 (compatible; GPTBot/1.2)"';
    const hit = parseLogLine(line, pub)!;
    expect(hit).toEqual({ day: "2026-12-07", bot: "GPTBot", purpose: "training", operator: "OpenAI", route: "/pricing", status: 200 });
    expect(JSON.stringify(hit)).not.toContain("203.0.113.9");
    expect(JSON.stringify(hit)).not.toContain("email");
    expect(parseLogLine(line.replace("GPTBot/1.2", "Chrome/130"), pub)).toBeNull();
  });
  it("route labels stay bounded", () => {
    expect(routeTemplate("/en/pricing", ["/pricing"])).toBe("/pricing");
    expect(routeTemplate("/features/crm", [])).toBe("/features/*");
    expect(routeTemplate("/chat/abc123", [])).toBe("other");
    expect(routeTemplate("/api/auth/login", [])).toBe("api");
    expect(routeTemplate("/_v2/x.js", [])).toBe("asset");
  });
  it("summarizes per bot with status classes and last seen", () => {
    const s = summarizeHits([
      { day: "2026-12-06", bot: "Googlebot", purpose: "search", operator: "Google", route: "/", status: 200 },
      { day: "2026-12-07", bot: "Googlebot", purpose: "search", operator: "Google", route: "/", status: 404 },
    ]);
    expect(s[0]).toMatchObject({ bot: "Googlebot", hits: 2, lastSeen: "2026-12-07", status: { "2xx": 1, "4xx": 1 }, routes: { "/": 2 } });
  });
});

describe("robots policy", () => {
  const rules = robotsPolicy().rules as { userAgent: string | string[]; allow?: string; disallow?: string | string[] }[];
  const groupOf = (ua: string) => rules.find(r => (Array.isArray(r.userAgent) ? r.userAgent : [r.userAgent]).includes(ua))!;
  it("lets AI search bots read public pages but not private areas", () => {
    for (const ua of ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "Googlebot", "bingbot", "ChatGPT-User"]) {
      const g = groupOf(ua);
      expect(g.allow).toBe("/");
      expect(g.disallow).toEqual(ROBOTS_PRIVATE_DISALLOW);
      expect(g.disallow).toContain("/admin");
      expect(g.disallow).toContain("/api/");
    }
  });
  it("keeps AI training bots out entirely without touching Googlebot", () => {
    for (const ua of ["GPTBot", "ClaudeBot", "CCBot", "Google-Extended", "Applebot-Extended"]) expect(groupOf(ua).disallow).toBe("/");
    expect(groupOf("Googlebot").allow).toBe("/");
  });
});

describe("IndexNow", () => {
  it("only sends clean https URLs on aifekr.com, deduplicated", () => {
    const r = indexNowUrls(["https://aifekr.com/pricing", "https://aifekr.com/pricing", "http://aifekr.com/x", "https://evil.example/a", "https://aifekr.com/a?token=1", "nonsense"]);
    expect(r.accepted).toEqual(["https://aifekr.com/pricing"]);
    expect(r.rejected).toHaveLength(4);
  });
  it("serves the key file at the site root with the key as its only content", () => {
    expect(indexNowPayload([]).keyLocation).toBe(`https://aifekr.com/${INDEXNOW_KEY}.txt`);
    expect(readFileSync(`public/${INDEXNOW_KEY}.txt`, "utf8")).toBe(INDEXNOW_KEY);
  });
  it("retries 429 with backoff and stops on a final answer", async () => {
    const statuses = [429, 200];
    const calls: number[] = [];
    const r = await submitIndexNow(["https://aifekr.com/"], (async () => { calls.push(1); return new Response(null, { status: statuses.shift() }); }) as typeof fetch, async () => {});
    expect(r).toMatchObject({ ok: true, status: 200, attempts: 2 });
    const r2 = await submitIndexNow(["https://aifekr.com/"], (async () => new Response(null, { status: 422 })) as typeof fetch, async () => {});
    expect(r2).toMatchObject({ ok: false, attempts: 1, meaning: "urls do not match host or key" });
  });
});

describe("llms.txt", () => {
  it("lists only public pages and no private areas", () => {
    const t = buildLlmsTxt();
    expect(t).toMatch(/^# AIFekr/);
    expect(t).toContain("https://aifekr.com/pricing");
    for (const p of ["/admin", "/api/", "/chat", "/crm", "/owner", "/share/"]) expect(t).not.toContain("https://aifekr.com" + p);
  });
});
