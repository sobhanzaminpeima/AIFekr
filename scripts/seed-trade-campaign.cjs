#!/usr/bin/env node
/**
 * Tracking record for the Instagram «ترید» campaign: a comment «ترید» gets a DM (sent by the Social Studio
 * comment automation the owner switches on) with the tracked link printed below. Writes only the
 * GrowthCampaign row (status draft unless --activate). Dry run by default; --apply writes.
 */
const { PrismaClient } = require("@prisma/client");
const C = { name: "AIFekr Trade — Instagram «ترید»", utmCampaign: "instagram_aifekr_trade_launch", utmSource: "instagram", utmMedium: "comment_dm", targetModule: "trade", landingPath: "/features/trade" };
const origin = (process.env.NEXT_PUBLIC_APP_URL || "https://aifekr.com").replace(/\/+$/, "");
const url = `${origin}${C.landingPath}?${new URLSearchParams({ utm_source: C.utmSource, utm_medium: C.utmMedium, utm_campaign: C.utmCampaign })}`;
(async () => {
  const p = new PrismaClient();
  const status = process.argv.includes("--activate") ? "active" : "draft";
  const existing = await p.growthCampaign.findUnique({ where: { utmCampaign: C.utmCampaign } });
  console.log(existing ? "exists" : "create", C.utmCampaign, status);
  const admin = await p.user.findFirst({ where: { role: "SUPER_ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin) throw new Error("no SUPER_ADMIN to own the record");
  if (process.argv.includes("--apply")) {
    const row = existing ? await p.growthCampaign.update({ where: { id: existing.id }, data: { status } }) : await p.growthCampaign.create({ data: { ...C, status, createdById: admin.id, notes: "Instagram comment «ترید» → DM → /features/trade" } });
    await p.growthTouch.updateMany({ where: { utmCampaign: C.utmCampaign, campaignId: null }, data: { campaignId: row.id } });
  }
  console.log("LINK", url);
  await p.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
