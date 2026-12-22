import { readFileSync } from "node:fs";
import { extractCrmLabels, extractKeyedStrings } from "../../src/lib/crm/crmCopy.extract";
const src = readFileSync(process.argv[2], "utf8");
console.log(JSON.stringify(extractCrmLabels(src)).slice(0, 900));
console.log(extractKeyedStrings([src]).length);
