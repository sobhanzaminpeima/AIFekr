import { readFileSync, writeFileSync } from "node:fs";
import { extractCrmLabels, extractKeyedStrings } from "../../src/lib/crm/crmCopy.extract";
const src = readFileSync("src/components/billing/CreditsWorkspace.tsx", "utf8");
const rows = extractKeyedStrings([src]);
const labels = extractCrmLabels(src);
const q = (s: string) => JSON.stringify(s);
writeFileSync("src/lib/billing/creditsCopy.ts", `import type { Lang } from "@/lib/i18n/server";
import type { Four } from "@/lib/crm/crmCopy.extract";
import { TOOL_FEATURES, toolFeatureLabel } from "@/lib/utils/credits";

/**
 * The credit wallet page for the new design: the classic page's wording and
 * label tables (components/billing/CreditsWorkspace.tsx), verbatim, keyed by
 * English ({name} is filled in by the page). creditsCopy.test.ts fails if this drifts.
 */
export const CREDITS_STRINGS: [string, Four][] = [
${rows.map(([k, r]) => `  [${q(k)}, [${r.map(q).join(", ")}]],`).join("\n")}
];
export const CREDITS_LABELS: Record<string, Record<string, Four>> = {
${Object.entries(labels).map(([t, e]) => `  ${t}: {\n${Object.entries(e).map(([k, r]) => `    ${q(k)}: [${r.map(q).join(", ")}],`).join("\n")}\n  },`).join("\n")}
};

const COLUMN: Record<Lang, number> = { fa: 0, en: 1, de: 2, tr: 3 };
export function creditsCopy(lang: Lang) {
  const column = COLUMN[lang] ?? 1;
  return {
    strings: Object.fromEntries(CREDITS_STRINGS.map(([key, r]) => [key, r[column]])) as Record<string, string>,
    labels: Object.fromEntries(Object.entries(CREDITS_LABELS).map(([t, e]) => [t, Object.fromEntries(Object.entries(e).map(([k, r]) => [k, r[column]]))])) as Record<string, Record<string, string>>,
    /** The AI tools' names in the usage history (UsageLog.feature), as the classic page shows them. */
    tools: Object.fromEntries(Object.keys(TOOL_FEATURES).map((f) => [f, toolFeatureLabel(f, lang)])) as Record<string, string>,
  };
}
`);
console.log(rows.length, Object.keys(labels));
