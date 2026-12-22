const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
(async () => {
  await p.siteSetting.upsert({ where: { key: "ui_theme" }, update: { value: "v2" }, create: { key: "ui_theme", value: "v2" } });
  const u = await p.user.upsert({ where: { id: "browser-qa-admin" }, update: {}, create: { id: "browser-qa-admin", email: "qa-admin@example.test", name: "QA Admin", role: "SUPER_ADMIN", plan: "FREE", credits: 500, phone: "+989000000001" } });
  console.log("user", u.id, "packages", await p.package.count(), "tiers", await p.creditTier?.count?.().catch(()=>"?"));
  console.log(Object.keys(u).join(","));
  await p.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
