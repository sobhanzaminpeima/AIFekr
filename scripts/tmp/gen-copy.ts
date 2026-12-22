// Writes a copy table (keyed by English) from classic pages: gen-copy.ts <out.ts> <CONST> <fn> <calls regex source> <doc> <files...>
import { readFileSync, writeFileSync } from "node:fs";
import { extractKeyedStrings } from "../../src/lib/crm/crmCopy.extract";
const [out, name, fn, calls, doc, ...files] = process.argv.slice(2);
const rows = extractKeyedStrings(files.map((f) => readFileSync(f, "utf8")), calls ? new RegExp(calls, "g") : undefined);
const q = (s: string) => JSON.stringify(s);
writeFileSync(out, `import type { Lang } from "@/lib/i18n/server";
import type { Four } from "@/lib/crm/crmCopy.extract";

/**
 * ${doc}
 * Verbatim, keyed by English ({name} is filled in by the page). The test fails if this drifts.
 */
export const ${name}: [string, Four][] = [
${rows.map(([k, r]) => `  [${q(k)}, [${r.map(q).join(", ")}]],`).join("\n")}
];

const COLUMN: Record<Lang, number> = { fa: 0, en: 1, de: 2, tr: 3 };
export function ${fn}(lang: Lang): Record<string, string> {
  const column = COLUMN[lang] ?? 1;
  return Object.fromEntries(${name}.map(([key, r]) => [key, r[column]]));
}
`);
console.log(rows.length, "rows →", out);
