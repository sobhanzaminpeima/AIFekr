import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { netUsageByType, recentNetUsage } from "./netUsage";

const userId = "net-usage-test";
const T0 = Date.now() - 3600_000;
let step = 0;
const at = () => new Date(T0 + 1000 * step++);
async function row(type: "SPEND" | "REFUND", delta: number, module: string, usageLogId?: string) { await prisma.creditLedgerEntry.create({ data: { userId, type, delta, module, usageLogId, createdAt: at() } }); }
async function log(id: string, type: string) { await prisma.usageLog.create({ data: { id, userId, type, credits: 0, createdAt: at() } }); }
afterEach(async () => { await prisma.creditLedgerEntry.deleteMany({ where: { userId } }); await prisma.usageLog.deleteMany({ where: { userId } }); await prisma.user.deleteMany({ where: { id: userId } }); step = 0; });

describe("net usage", () => {
  it("shows one line per job with what it really cost", async () => {
    await prisma.user.create({ data: { id: userId } });
    await log("nu-v1", "voice_studio"); await row("SPEND", -50, "voice_studio", "nu-v1"); await row("REFUND", 38, "voice_studio", "nu-v1");
    await log("nu-v2", "voice_studio"); await row("SPEND", -50, "voice_studio", "nu-v2"); await row("REFUND", 50, "voice_studio", "nu-v2");
    await row("REFUND", 1201, "video_factory");
    const list = await recentNetUsage(userId, 50);
    expect(list.map((e) => [e.type, e.credits])).toEqual([["video_factory", -1201], ["voice_studio", 0], ["voice_studio", 12]]);
    const byType = await netUsageByType(userId, new Date(T0 - 1000));
    expect(byType).toEqual([{ type: "voice_studio", count: 2, creditsSpent: 12 }, { type: "video_factory", count: 0, creditsSpent: -1201 }]);
  });
  it("finds the charge of a refund at the edge of the page", async () => {
    await prisma.user.create({ data: { id: userId } });
    await log("nu-a", "voice_studio"); await row("SPEND", -50, "voice_studio", "nu-a");
    await log("nu-b", "chat"); await row("SPEND", -4, "chat", "nu-b");
    await row("REFUND", 40, "voice_studio", "nu-a");
    const [first] = await recentNetUsage(userId, 1);
    expect(first).toMatchObject({ type: "chat", credits: 4 });
    expect((await recentNetUsage(userId, 2))[1]).toMatchObject({ type: "voice_studio", credits: 10 });
  });
});
