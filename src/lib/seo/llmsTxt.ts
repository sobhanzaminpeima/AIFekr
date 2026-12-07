import { features, solutionCatalog } from "@/lib/marketing/catalog";
import { guides } from "@/lib/marketing/guides";
import { SITE_URL } from "./site";

/**
 * /llms.txt: an optional, experimental plain-text index of AIFekr's public pages
 * (https://llmstxt.org). It is not a ranking factor and grants no access; the HTML pages
 * remain the source of truth. Built only from the public marketing catalog, never user data.
 */
export function buildLlmsTxt(): string {
  const u = (p: string) => SITE_URL + p;
  const lines = [
    "# AIFekr (ای آی فکر)",
    "",
    "> AIFekr is a Persian-first AI platform: AI chat with several models, image, voice and video creation, a CRM with lead forms and accounting for businesses, real-estate tools, and study tools for students. Interfaces: Persian, English, German, Turkish. AI features use prepaid credits; some modules need a business plan or add-on.",
    "",
    "Facts on this list come from the public pages linked below. Prices change; read the pricing page rather than quoting numbers from memory.",
    "",
    "## Main pages",
    `- [Home](${u("/")}): what AIFekr is and who it is for`,
    `- [Pricing](${u("/pricing")}): plans, credits and what each plan includes`,
    `- [AI chat](${u("/ai-chat")}): Persian AI chat with model choice`,
    `- [About](${u("/about")}): the product and how to reach the team`,
    `- [Security](${u("/security")}): how accounts and data are protected`,
    `- [Contact](${u("/contact")})`,
    `- [Privacy](${u("/privacy")}) and [Terms](${u("/terms")})`,
    "",
    "## Features",
    ...features.map(f => `- [${f.title[1]}](${u(`/features/${f.slug}`)}): ${f.desc[1]}${f.requirement ? ` Limits: ${f.requirement[1]}` : ""}`),
    "",
    "## Solutions",
    ...solutionCatalog.map(s => `- [${s.title[1]}](${u(`/solutions/${s.slug}`)})`),
    "",
    "## Guides",
    ...guides.map(g => `- [${g.title[1]}](${u(`/guides/${g.slug}`)}): ${g.description[1]}`),
    "",
    "## Languages",
    `- Persian: ${u("/")} · English: ${u("/en")} · German: ${u("/de")} · Turkish: ${u("/tr")}`,
    "",
  ];
  return lines.join("\n");
}
