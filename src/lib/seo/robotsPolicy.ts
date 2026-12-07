import type { MetadataRoute } from "next";
import { PRIVATE_PREFIXES, SITE_URL } from "./site";
import { KNOWN_BOTS, TRAINING_CONTROL_TOKENS } from "./aiBots";

/**
 * Bot policy (owner decision 2026-12-07): search crawlers and user-requested fetchers may read
 * public pages; AI-training crawlers may not read anything. A named group does not inherit the
 * "*" group, so every group repeats the private disallows. robots.txt is advice, not access
 * control: private areas stay behind auth regardless.
 */
// Public forms like /login carry noindex metadata; crawlers must reach them to see it.
export const ROBOTS_PRIVATE_DISALLOW = PRIVATE_PREFIXES.filter(path => !["/login", "/register"].includes(path));
export const ROBOTS_SEARCH_AGENTS = KNOWN_BOTS.filter(b => b.purpose === "search" || b.purpose === "user_fetch").map(b => b.token);
export const ROBOTS_TRAINING_AGENTS = [...KNOWN_BOTS.filter(b => b.purpose === "training").map(b => b.token), ...TRAINING_CONTROL_TOKENS];

export function robotsPolicy(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: ROBOTS_SEARCH_AGENTS, allow: "/", disallow: ROBOTS_PRIVATE_DISALLOW },
      { userAgent: ROBOTS_TRAINING_AGENTS, disallow: "/" },
      { userAgent: "*", allow: "/", disallow: ROBOTS_PRIVATE_DISALLOW },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
