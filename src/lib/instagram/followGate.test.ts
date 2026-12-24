import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db/prisma";

// «اول فالو، بعد لینک» from comment to link, against a fake Instagram that enforces Meta's rules.
const held = vi.hoisted(() => ({ tasks: [] as (() => Promise<unknown>)[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (t: () => Promise<unknown>) => { held.tasks.push(t); } }));
import { POST } from "@/app/api/webhooks/instagram/route";
import { recoverInterruptedComments } from "./inboundHandlers";

const p = `ig-gate-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const userId = `${p}-user`, businessId = `${p}-biz`, ig = `${p}-account`, camp = `${p}-camp`, who = `${p}-contact`, comment = `${p}-comment`;
let sends: { to: Record<string, string>; text: string; button: string | null }[] = [];
let publics: string[] = [];
let wrote = false, follows: boolean | "error" = false, refuse: "button" | "all" | "network" | null = null, n = 0;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

async function fakeInstagram(input: string | URL | Request, init?: RequestInit) {
  const url = String(input);
  if (init?.method !== "POST") {
    if (!wrote || follows === "error") return json({ error: { message: "User consent is required to access user profile", code: 230 } }, 500);
    return json({ is_user_follow_business: follows });
  }
  const body = JSON.parse(String(init.body));
  if (url.endsWith("/replies")) { publics.push(body.message); return json({ id: "r" }); }
  if (refuse === "network") throw new TypeError("fetch failed");
  const button = body.message.attachment?.payload.buttons[0].payload ?? null;
  // Someone who never wrote can only be reached through the comment.
  if (refuse === "all" || (refuse === "button" && button && body.recipient.comment_id) || (body.recipient.id && !wrote)) return json({ error: { message: "refused", code: 100 } }, 400);
  sends.push({ to: body.recipient, text: body.message.text ?? body.message.attachment.payload.text, button });
  return json({ recipient_id: who, message_id: `${p}-out-${++n}` });
}
async function hook(entry: Record<string, unknown>, run = true) {
  const raw = JSON.stringify({ object: "instagram", entry: [{ id: ig, ...entry }] });
  const res = await POST(new NextRequest("https://aifekr.test/api/webhooks/instagram", { method: "POST", body: raw, headers: { "x-hub-signature-256": "sha256=" + crypto.createHmac("sha256", "gate-secret").update(raw).digest("hex") } }));
  expect(res.status).toBe(200);
  if (run) await work();
}
const work = () => Promise.all(held.tasks.splice(0).map((t) => t()));
const writeComment = () => hook({ changes: [{ field: "comments", value: { id: comment, text: "CRM", from: { id: who, username: "sara" }, media: { id: "m" } } }] });
const tap = (run = true) => { wrote = true; return hook({ messaging: [{ sender: { id: who }, postback: { mid: `${p}-tap-${++n}`, title: "فالو کردم ✅", payload: `FOLLOW_CONFIRM:${camp}:${comment}` } }] }, run); };
const write = (text: string) => { wrote = true; return hook({ messaging: [{ sender: { id: who }, message: { mid: `${p}-in-${++n}`, text } }] }); };
const row = () => prisma.instagramCommentReplyLog.findUniqueOrThrow({ where: { commentId: comment } });
const links = () => sends.filter((s) => s.text.includes("the link"));

beforeEach(async () => {
  vi.stubEnv("INSTAGRAM_APP_SECRET", "gate-secret");
  sends = []; publics = []; wrote = false; follows = false; refuse = null; held.tasks.length = 0;
  vi.stubGlobal("fetch", vi.fn(fakeInstagram));
  await prisma.user.create({ data: { id: userId, email: `${p}@example.test`, plan: "PRO" } });
  await prisma.instagramConnection.create({ data: { userId, businessId, igUserId: ig, igUsername: "aifekr_test", pageId: "x", accessToken: "tok" } });
  await prisma.instagramCommentCampaign.create({ data: { id: camp, userId, businessId, name: "CRM", keyword: "CRM", dmMessage: "the link", followGateEnabled: true } });
});
afterEach(async () => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
  await prisma.instagramWebhookJob.deleteMany({ where: { igUserId: ig } });
  for (const t of [prisma.instagramDirectMessageLog, prisma.instagramDirectRule, prisma.instagramCommentReplyLog, prisma.instagramCommentCampaign, prisma.instagramConnection, prisma.errorLog]) await (t as typeof prisma.errorLog).deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
});
afterAll(() => prisma.$disconnect());

describe("follow first, then the link", () => {
  it("reaches a new contact through the comment, and sends the link once they follow", async () => {
    await writeComment();
    expect(sends).toMatchObject([{ to: { comment_id: comment }, button: `FOLLOW_CONFIRM:${camp}:${comment}` }]);
    expect(sends[0].text).toContain("@aifekr_test");
    expect(sends[0].text).not.toContain("the link");
    expect(publics[0]).toContain("Requests");
    expect(await row()).toMatchObject({ status: "awaiting_follow", publicReplyStatus: "accepted" });
    follows = true;
    await tap();
    expect(links()).toEqual([{ to: { id: who }, text: "the link", button: null }]);
    expect(await row()).toMatchObject({ status: "sent", followCheck: "following" });
    expect(await prisma.instagramDirectMessageLog.count({ where: { userId, direction: "inbound" } })).toBe(1);
    expect(await prisma.instagramDirectMessageLog.count({ where: { userId, direction: "outbound", origin: "campaign" } })).toBe(2);
  });
  it("reminds twice, then gives the link anyway", async () => {
    await writeComment();
    await tap();
    expect(links()).toHaveLength(0);
    expect(sends.at(-1)!.text).toContain("هنوز فالوت رو نمی‌بینم");
    await tap();
    expect(await row()).toMatchObject({ status: "awaiting_follow", followReminders: 2, followCheck: "not_following" });
    await tap();
    expect(links()).toHaveLength(1);
  });
  it("gives the link when Meta does not say whether they follow", async () => {
    await writeComment(); follows = "error"; await tap();
    expect(links()).toHaveLength(1);
    expect(await row()).toMatchObject({ followCheck: "unknown" });
  });
  it("sends one link for a double tap", async () => {
    await writeComment(); follows = true;
    await tap(false); await tap(false); await work(); await tap();
    expect(links()).toHaveLength(1);
  });
  it("continues on any written answer instead of the general rules, then leaves later messages to them", async () => {
    await prisma.instagramDirectRule.create({ data: { userId, businessId, name: "all", triggerType: "all_messages", keywords: "", response: "general" } });
    await writeComment(); follows = true;
    await write("فالو کردم");
    expect(links()).toHaveLength(1);
    expect(sends.some((s) => s.text === "general")).toBe(false);
    await write("ممنون");
    expect(sends.at(-1)!.text).toBe("general");
  });
  it("falls back to plain text when Meta refuses the button, and not when the outcome is unclear", async () => {
    refuse = "button";
    await writeComment();
    expect(sends).toMatchObject([{ to: { comment_id: comment }, button: null }]);
    expect(sends[0].text).toContain("بنویس «فالو کردم»");
    expect(await row()).toMatchObject({ status: "awaiting_follow" });
    await prisma.instagramCommentReplyLog.deleteMany({ where: { userId } }); await prisma.instagramWebhookJob.deleteMany({ where: { igUserId: ig } });
    refuse = "network"; const calls = vi.mocked(fetch).mock.calls.length;
    await writeComment();
    expect(vi.mocked(fetch).mock.calls.length - calls).toBe(1);
    expect(await row()).toMatchObject({ status: "failed", publicReplyStatus: null });
  });
  it("reopens a check the server stopped in, without repeating the first message", async () => {
    await writeComment();
    const old = new Date(Date.now() - 20 * 60_000);
    await prisma.instagramCommentReplyLog.update({ where: { commentId: comment }, data: { status: "processing", lockedAt: old } });
    await recoverInterruptedComments(new Date(Date.now() - 10 * 60_000), userId);
    expect(await row()).toMatchObject({ status: "awaiting_follow" });
    expect(sends).toHaveLength(1);
  });
});
