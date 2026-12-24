import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db/prisma";

// Acceptance tests for the comment-to-DM fix, against a fake Instagram.
const held = vi.hoisted(() => ({ tasks: [] as (() => Promise<unknown>)[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (t: () => Promise<unknown>) => { held.tasks.push(t); } }));
import { POST } from "@/app/api/webhooks/instagram/route";
import { GET as cron } from "@/app/api/cron/instagram-comments/route";
import { catchUpComments } from "./commentCatchUp";
import { drainInstagramJobs, requeueInterruptedJobs, STALE_MS } from "./webhookQueue";
import { recoverInterruptedComments } from "./inboundHandlers";
import { attachMessageId } from "./outbound";

const p = `ig-rel-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const userId = `${p}-user`, businessId = `${p}-biz`, ig = `${p}-account`, media = `${p}-media`;
const MIN = 60_000, DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms);
interface C { id: string; text: string; username: string; timestamp: Date; replies?: { id: string; timestamp: Date }[] }
let comments: C[] = [];
let sends: { url: string; body: Record<string, unknown> }[] = [];
let sendDelay = 0, publicFails = false, dmFails = false;
const dms = () => sends.filter((s) => s.url.endsWith("/messages"));
const publics = () => sends.filter((s) => s.url.endsWith("/replies"));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

async function fakeInstagram(input: string | URL | Request, init?: RequestInit) {
  const url = String(input);
  if (init?.method === "POST") {
    if (sendDelay) await new Promise((r) => setTimeout(r, sendDelay));
    const body = JSON.parse(String(init.body));
    sends.push({ url, body });
    if (url.endsWith("/replies")) return publicFails ? json({ error: { message: "comment replies are off", code: 100 } }, 400) : json({ id: "reply-1" });
    if (dmFails) return json({ error: { message: "not allowed", code: 10 } }, 403);
    const to = body.recipient.id ?? `igsid-${body.recipient.comment_id}`;
    return json({ recipient_id: to, message_id: `mid-${to}-${dms().length}` });
  }
  const path = new URL(url).pathname;
  if (path.endsWith("/me/media")) return json({ data: [{ id: media, timestamp: ago(DAY).toISOString() }] });
  if (path.endsWith("/comments")) return json({ data: comments.map((c) => ({ ...c, timestamp: c.timestamp.toISOString(), replies: c.replies && { data: c.replies.map((r) => ({ ...r, timestamp: r.timestamp.toISOString() })) } })) });
  return json({ username: "looked_up" });
}
function webhook(entry: Record<string, unknown>) {
  const raw = JSON.stringify({ object: "instagram", entry: [{ id: ig, ...entry }] });
  return new NextRequest("https://aifekr.test/api/webhooks/instagram", { method: "POST", body: raw, headers: { "x-hub-signature-256": "sha256=" + crypto.createHmac("sha256", "rel-secret").update(raw).digest("hex") } });
}
const commentHook = (id: string, text = "CRM") => webhook({ changes: [{ field: "comments", value: { id, text, from: { id: `igsid-${id}`, username: "sara" }, media: { id: media } } }] });
const echoHook = (to: string, mid: string, text: string) => webhook({ messaging: [{ sender: { id: ig }, recipient: { id: to }, timestamp: Date.now(), message: { mid, text, is_echo: true } }] });
// The cron's own steps, kept to this file's account: test files share one database and run side by side.
async function runCron(send = true) {
  if (!send) return catchUpComments({ dryRun: true, accounts: [ig] });
  await recoverInterruptedComments(ago(STALE_MS), userId);
  await requeueInterruptedJobs([ig]);
  await drainInstagramJobs({ accounts: [ig] });
  return catchUpComments({ dryRun: false, accounts: [ig] });
}
const afterResponse = () => Promise.all(held.tasks.splice(0).map((t) => t()));
const log = (id: string) => prisma.instagramCommentReplyLog.findUnique({ where: { commentId: id } });
const missed = (id: string, more: Partial<C> = {}): C => ({ id: `${p}-${id}`, text: "crm", username: "sara", timestamp: ago(5 * MIN), ...more });

beforeEach(async () => {
  vi.stubEnv("INSTAGRAM_APP_SECRET", "rel-secret"); vi.stubEnv("CRON_SECRET", "rel-cron");
  comments = []; sends = []; sendDelay = 0; publicFails = false; dmFails = false; held.tasks.length = 0;
  vi.stubGlobal("fetch", vi.fn(fakeInstagram));
  await prisma.user.create({ data: { id: userId, email: `${p}@example.test`, plan: "PRO" } });
  await prisma.instagramConnection.create({ data: { userId, businessId, igUserId: ig, igUsername: "aifekr_test", pageId: "x", accessToken: "tok" } });
  await prisma.instagramCommentCampaign.create({ data: { id: `${p}-camp`, userId, businessId, name: "CRM", keyword: "CRM, سی آر ام", dmMessage: "link here", publicReplyMessage: "sent you a DM", createdAt: ago(2 * DAY) } });
});
afterEach(async () => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
  await prisma.instagramWebhookJob.deleteMany({ where: { igUserId: ig } });
  for (const t of [prisma.instagramDirectMessageLog, prisma.instagramCommentReplyLog, prisma.instagramCommentCampaign, prisma.instagramConnection, prisma.errorLog]) await (t as typeof prisma.errorLog).deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
});
afterAll(() => prisma.$disconnect());

describe("comments whose webhook never came", { timeout: 30_000 }, () => {
  it("get exactly one DM and one public reply, however often the cron runs", async () => {
    comments = [missed("m1")];
    await runCron(); await runCron();
    expect(dms()).toHaveLength(1);
    expect(dms()[0].body.recipient).toEqual({ comment_id: `${p}-m1` });
    expect(publics()).toHaveLength(1);
    expect(await log(`${p}-m1`)).toMatchObject({ status: "sent", source: "catchup", publicReplyStatus: "accepted", commenterId: `igsid-${p}-m1` });
  });
  it("list what would happen on a dry run and change nothing", async () => {
    comments = [missed("d1"), missed("d2", { text: "👏" })];
    const r = await runCron(false);
    expect(r.items.map((i) => i.action).sort()).toEqual(["no_match", "send"]);
    expect(sends).toHaveLength(0);
    expect(await prisma.instagramCommentReplyLog.count({ where: { userId } })).toBe(0);
  });
  it("get no DM when the owner already answered under them, even with Meta hiding the nested name", async () => {
    const reply = { id: `${p}-own`, timestamp: ago(MIN) };
    comments = [{ id: reply.id, text: "ارسال شد crm", username: "aifekr_test", timestamp: reply.timestamp }, missed("a1", { replies: [reply] }), missed("a2", { replies: [{ id: "somebody", timestamp: ago(MIN) }] })];
    await runCron();
    expect(sends).toHaveLength(0);
    expect(await log(`${p}-a1`)).toMatchObject({ status: "skipped", error: "answered_by_owner" });
    expect(await log(`${p}-a2`)).toMatchObject({ status: "skipped", error: "reply_author_unknown" });
    expect(await log(reply.id)).toBeNull();
  });
  it("are left alone when older than the campaign, older than 7 days, or seconds old", async () => {
    comments = [missed("n1", { timestamp: ago(5_000) }), missed("o1", { timestamp: ago(3 * DAY) }), missed("o2", { timestamp: ago(8 * DAY) })];
    await runCron();
    expect(sends).toHaveLength(0);
    await prisma.instagramCommentCampaign.updateMany({ where: { userId }, data: { createdAt: ago(30 * DAY) } });
    await runCron();
    expect(dms().map((d) => (d.body.recipient as { comment_id: string }).comment_id)).toEqual([`${p}-o1`]);
  });
  it("send at most ten in one run", async () => {
    comments = Array.from({ length: 13 }, (_, i) => missed(`many${i}`));
    expect((await runCron()).postponed).toBe(3);
    expect(dms()).toHaveLength(10);
    await runCron();
    expect(dms()).toHaveLength(13);
  });
});

it("the cron address needs the shared secret", async () => {
  expect((await cron(new NextRequest("https://aifekr.test/api/cron/instagram-comments?send=1"))).status).toBe(401);
});

describe("webhook", () => {
  it("answers before anything is sent, in under a second", async () => {
    sendDelay = 1500;
    const t = Date.now();
    expect((await POST(commentHook(`${p}-w1`))).status).toBe(200);
    expect(Date.now() - t).toBeLessThan(1000);
    expect(sends).toHaveLength(0);
    await afterResponse();
    expect(dms()).toHaveLength(1);
  });
  it("and the cron handling one comment at the same moment send once", async () => {
    sendDelay = 50;
    comments = [missed("race")];
    await POST(commentHook(`${p}-race`)); await POST(commentHook(`${p}-race`));
    await Promise.all([afterResponse(), runCron(), runCron(), drainInstagramJobs({ accounts: [ig] })]);
    expect(dms()).toHaveLength(1);
    expect(publics()).toHaveLength(1);
  });
  it("loses nothing when the server stops before the work, or between reserving and sending", async () => {
    await POST(commentHook(`${p}-r1`));
    held.tasks.length = 0; // stopped before the work began
    await runCron();
    expect(dms()).toHaveLength(1);

    await POST(commentHook(`${p}-r2`)); held.tasks.length = 0;
    await prisma.instagramWebhookJob.updateMany({ where: { dedupeKey: `comment:${p}-r2` }, data: { status: "processing", attempts: 1, lockedAt: ago(20 * MIN) } });
    await prisma.instagramCommentReplyLog.create({ data: { commentId: `${p}-r2`, commenterId: "x", commentText: "crm", userId, businessId, status: "processing", createdAt: ago(20 * MIN) } });
    await runCron();
    expect(dms()).toHaveLength(2);
    expect(await log(`${p}-r2`)).toMatchObject({ status: "sent" });
  });
  it("never resends what may have gone out; the echo settles it", async () => {
    const half = (id: string, commenterId: string) => prisma.instagramCommentReplyLog.create({ data: { campaignId: `${p}-camp`, commentId: `${p}-${id}`, commenterId, commentText: "crm", dmText: `text ${id}`, publicReplyText: "sent you a DM", userId, businessId, status: "processing", dmStartedAt: ago(20 * MIN), createdAt: ago(20 * MIN) } });
    await half("u1", "c-u1"); await half("u2", "c-u2");
    await POST(echoHook("c-u2", "mid-echo", "text u2")); await afterResponse();
    expect(await recoverInterruptedComments(ago(10 * MIN), userId)).toMatchObject({ unknown: 1, confirmed: 1, publicReplies: 1 });
    expect(await log(`${p}-u1`)).toMatchObject({ status: "unknown" });
    expect(await log(`${p}-u2`)).toMatchObject({ status: "sent", dmMessageId: "mid-echo", publicReplyStatus: "accepted" });
    expect(dms()).toHaveLength(0);
  });
  it("carries on with an interrupted message, and gives up a job after five tries", async () => {
    await prisma.instagramDirectRule.create({ data: { userId, businessId, name: "r", keywords: "hi", response: "yo" } });
    await prisma.instagramDirectMessageLog.create({ data: { userId, businessId, eventId: `${p}-msg`, senderId: "c9", direction: "inbound", text: "hi", status: "received" } });
    await prisma.instagramWebhookJob.create({ data: { dedupeKey: `message:${p}-msg`, kind: "message", igUserId: ig, status: "processing", attempts: 1, lockedAt: ago(20 * MIN), payload: JSON.stringify({ sender: { id: "c9" }, message: { mid: `${p}-msg`, text: "hi" } }) } });
    await prisma.instagramWebhookJob.create({ data: { dedupeKey: `bad:${p}`, kind: "message", igUserId: ig, status: "pending", attempts: 4, payload: "{}" } });
    await requeueInterruptedJobs([ig]); await drainInstagramJobs({ accounts: [ig] });
    expect(dms()).toHaveLength(1);
    await prisma.instagramDirectRule.deleteMany({ where: { userId } });
    expect((await prisma.instagramWebhookJob.findUniqueOrThrow({ where: { dedupeKey: `bad:${p}` } })).status).toBe("failed");
  });
});

describe("results and inbox copies", () => {
  const outbound = () => prisma.instagramDirectMessageLog.findMany({ where: { userId, direction: "outbound" } });
  it("keeps a failed public reply apart from the accepted DM", async () => {
    publicFails = true;
    await POST(commentHook(`${p}-p1`)); await afterResponse();
    const row = await log(`${p}-p1`);
    expect(row).toMatchObject({ status: "sent", error: null, publicReplyStatus: "failed" });
    expect(row!.publicReplyError).toContain("comment replies are off");
    expect(row!.publicReplyError).not.toContain("tok");
  });
  it("stores a campaign DM once whether its echo comes after or before", async () => {
    await POST(commentHook(`${p}-e1`)); await afterResponse();
    await POST(echoHook(`igsid-${p}-e1`, `mid-igsid-${p}-e1-1`, "link here")); await afterResponse();
    await POST(echoHook(`igsid-${p}-e2`, `mid-igsid-${p}-e2-2`, "link here")); await afterResponse();
    await POST(commentHook(`${p}-e2`)); await afterResponse();
    const rows = await outbound();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.origin === "campaign" && r.campaignId === `${p}-camp`)).toBe(true);
  });
  it("stores a hand-typed message once under the recipient, and never answers it", async () => {
    await prisma.instagramDirectRule.create({ data: { userId, businessId, name: "all", triggerType: "all_messages", keywords: "", response: "auto" } });
    await POST(echoHook("c5", "mid-hand", "CRM link for you")); await POST(echoHook("c5", "mid-hand", "CRM link for you")); await afterResponse();
    expect(await outbound()).toMatchObject([{ senderId: "c5", origin: "manual", contactUsername: "looked_up", text: "CRM link for you" }]);
    expect(sends).toHaveLength(0);
    // A reply typed in our own inbox replaces its echo.
    const own = await prisma.instagramDirectMessageLog.create({ data: { userId, businessId, eventId: `manual:${p}`, senderId: "c5", direction: "outbound", text: "x", status: "sent", origin: "manual" } });
    await POST(echoHook("c5", "mid-own", "x")); await afterResponse();
    await attachMessageId(own.id, "mid-own");
    expect(await outbound()).toHaveLength(2);
    await prisma.instagramDirectRule.deleteMany({ where: { userId } });
  });
});
