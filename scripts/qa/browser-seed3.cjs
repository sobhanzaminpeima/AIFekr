// Synthetic packages for local browser QA only (prisma/browser.db). Never run against production.
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
const base = { publicationStatus: "PUBLISHED", publicVisible: true, description: "", baseCurrency: "IRT", entitlements: "{}", badge: "", market: "BOTH", duration: 30, isActive: true, features: "نمونه", featuresEn: "Sample" };
const rows = [
  ["qa-plus", "PLUS", "پلاس (نمونه)", "CHAT_STARTER", 290000, 800],
  ["qa-team", "TEAM", "تیم (نمونه)", "BUSINESS", 1900000, 5000],
  ["qa-student", "STUDENT_MONTHLY", "دانشجویی (نمونه)", "STUDENT", 150000, 400],
  ["qa-video", "VIDEO_MAIN_QA", "ویدیو (نمونه)", "VIDEO_FACTORY", 9900000, 0],
];
(async () => {
  for (const [id, planCode, name, category, price, credits] of rows)
    await p.package.upsert({ where: { id }, update: {}, create: { ...base, id, planCode, name, nameEn: name, category, price, credits, termPrices: JSON.stringify({ monthly: price }) } });
  console.log("packages", await p.package.count());
  await p.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
