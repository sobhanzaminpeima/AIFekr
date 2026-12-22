import { readFileSync } from "node:fs";
import { extractKeyedStrings } from "../../src/lib/crm/crmCopy.extract";
const rows = extractKeyedStrings(process.argv.slice(2).map((f) => readFileSync(f, "utf8")), /\bt\(/g);
console.log(rows.length); for (const [k] of rows) console.log(k);
