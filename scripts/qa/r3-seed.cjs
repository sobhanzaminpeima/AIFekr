// Local QA only: browser.db. Outage state, a content goal, and one refunded voice job.
process.env.DATABASE_URL = "file:./browser.db";
const { PrismaClient } = require("@prisma/client"); const p = new PrismaClient(); const jwt = require("jsonwebtoken");
(async () => {
  const u = await p.user.findUnique({ where: { id: "browser-qa-admin" } });
  const h = { id: "elevenlabs", name: "ElevenLabs", failures: 3, code: "ELEVENLABS_QUOTA_EXCEEDED", httpStatus: 401, detail: "quota_exceeded: This request exceeds your quota", lastFailureAt: new Date().toISOString(), lastSuccessAt: null, alertedAt: new Date().toISOString() };
  const key = "providerHealth:elevenlabs", value = JSON.stringify(h);
  await p.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  await p.growthProfile.upsert({ where: { userId: u.id }, create: { userId: u.id, goals: "content" }, update: { goals: "content" } });
  const vk = "voiceStudioSettings", vs = await p.siteSetting.findUnique({ where: { key: vk } });
  const vv = JSON.stringify({ ...(vs ? JSON.parse(vs.value) : {}), enabled: true });
  await p.siteSetting.upsert({ where: { key: vk }, create: { key: vk, value: vv }, update: { value: vv } });
  const H = 3600e3, top = Math.floor(Date.now() / H) * H;
  for (const [symbol, back, c] of [["BTCUSD", 1, 90000], ["XAUUSD", 24 * 7, 4200], ["EURUSD", 24 * 7, 1.1]]) for (let i = 0; i < 25; i++) {
    const t = new Date(top - (back + i) * H), row = { o: c, h: c * 1.01, l: c * 0.99, c: c * (1 + i / 1000) };
    await p.tradeCandle.upsert({ where: { symbol_interval_t: { symbol, interval: "1h", t } }, create: { symbol, interval: "1h", t, ...row }, update: row });
  }
  await p.usageLog.deleteMany({ where: { userId: u.id, id: { startsWith: "r3-qa-" } } });
  await p.creditLedgerEntry.deleteMany({ where: { userId: u.id, reason: "r3-qa" } });
  for (const [id, type, rows] of [["r3-qa-voice", "voice_studio", [-50, 50]], ["r3-qa-voice2", "voice_studio", [-50, 38]], ["r3-qa-video", "video_factory", [-1201, 1201]], ["r3-qa-image", "image", [-5]]]) {
    await p.usageLog.upsert({ where: { id }, create: { id, userId: u.id, type, credits: -rows[0], createdAt: new Date(Date.now() + 1000) }, update: {} });
    for (const [n, delta] of rows.entries()) await p.creditLedgerEntry.create({ data: { userId: u.id, delta, type: delta < 0 ? "SPEND" : "REFUND", module: type, usageLogId: id, reason: "r3-qa" } });
  }
  console.log(jwt.sign({ userId: u.id, role: u.role, plan: u.plan }, "local-browser-qa-only-secret-0123456789abcdef", { expiresIn: "2h" }));
  await p.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
