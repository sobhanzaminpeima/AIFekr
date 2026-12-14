#!/usr/bin/env node
/**
 * Creates the AIFekr Trade Pro package (category TRADE, planCode TRADE_PRO), INACTIVE until the owner
 * approves prices. Dry run by default; pass --apply to write. Prices come from flags, never guessed:
 *   node scripts/seed-trade-package.cjs --irr 35000000 [--usd-cents 900] [--activate] [--apply]
 * Without --usd-cents the package is Iran-only (market IR, IRR price).
 * Re-running updates the same row. Never changes any other package.
 */
const { PrismaClient } = require("@prisma/client");
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const apply = process.argv.includes("--apply");
const usd = Number(arg("--usd-cents"));
const irr = Number(arg("--irr"));
const hasUsd = arg("--usd-cents") !== undefined;
if ((hasUsd && (!Number.isInteger(usd) || usd <= 0)) || !Number.isInteger(irr) || irr <= 0) {
  console.error("Need --irr <int> (and optionally --usd-cents <int>), owner-approved prices.");
  process.exit(1);
}
const features = [
  "۲۰ گزارش چندعاملی AI در روز", "ماشین زمان بدون محدودیت عملی", "پیش‌بینی احتمالاتی روی چارت",
  "ذخیرهٔ حساب آزمایشی روی همهٔ دستگاه‌ها", "چارت زنده، چک‌لیست ریسک، تقویم و اخبار",
];
const featuresEn = [
  "20 multi-agent AI reports a day", "Time machine without practical limit", "Probabilistic forecast on the chart",
  "Paper account saved across devices", "Live chart, risk checklist, calendar and news",
];
const row = {
  name: "AIFekr Trade Pro", nameEn: "AIFekr Trade Pro", category: "TRADE", market: hasUsd ? "BOTH" : "IR",
  price: irr, priceUsd: hasUsd ? usd : null, duration: 30, credits: 0, features: JSON.stringify(features), featuresEn: JSON.stringify(featuresEn),
  description: "ابزار تمرین و تحلیل معامله؛ فقط حساب آزمایشی، بدون سفارش واقعی و بدون توصیهٔ سرمایه‌گذاری.",
  isActive: process.argv.includes("--activate"), publicVisible: true, color: "#22c55e", sortOrder: 60,
};
(async () => {
  const p = new PrismaClient();
  const existing = await p.package.findUnique({ where: { planCode: "TRADE_PRO" } });
  console.log(existing ? "update TRADE_PRO" : "create TRADE_PRO", { price: row.price, priceUsd: row.priceUsd, isActive: row.isActive });
  if (apply) await p.package.upsert({ where: { planCode: "TRADE_PRO" }, create: { planCode: "TRADE_PRO", ...row }, update: row });
  else console.log("dry run — add --apply to write");
  await p.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
