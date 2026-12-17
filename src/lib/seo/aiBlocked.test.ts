import { describe, it, expect } from "vitest";
import { aiSearchBlockedBots } from "./urlAudit";

describe("aiSearchBlockedBots", () => {
  it("flags search bots shut out of the whole site", () => {
    expect(aiSearchBlockedBots("User-agent: PerplexityBot\nUser-agent: Googlebot\nDisallow: /\n")).toEqual(["perplexitybot", "googlebot"]);
  });
  it("ignores training bots, partial blocks and open sites", () => {
    expect(aiSearchBlockedBots("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\n")).toEqual([]);
  });
});
