import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { POST as receive } from "./route";

// The route answers first and works afterwards; tests wait for that work.
const afterWork = vi.hoisted(() => ({ tasks: [] as Promise<unknown>[] }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => { afterWork.tasks.push(task()); },
}));
async function POST(req: NextRequest) {
  const res = await receive(req);
  await Promise.all(afterWork.tasks.splice(0));
  return res;
}

const prefix = `ig-direct-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const secret = "test-instagram-webhook-secret";
const userId = `${prefix}-user`;
const igUserId = `${prefix}-account`;
const senderId = `${prefix}-sender`;
let previousSecret: string | undefined;
let fetchMock: ReturnType<typeof vi.fn>;
let sentPayloads: Array<Record<string, unknown>> = [];

function signedRequest(payload: unknown) {
  const rawBody = JSON.stringify(payload);
  const signature = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  return new NextRequest("https://aifekr.test/api/webhooks/instagram", {
    method: "POST",
    headers: { "x-hub-signature-256": signature },
    body: rawBody,
  });
}

async function deliverMessage(mid: string) {
  return POST(signedRequest({
    object: "instagram",
    entry: [{ id: igUserId, messaging: [{ sender: { id: senderId }, message: { mid, text: "hello" } }] }],
  }));
}

async function deliverPostback(payload: string) {
  return POST(signedRequest({
    object: "instagram",
    entry: [{ id: igUserId, messaging: [{ sender: { id: senderId }, postback: { payload } }] }],
  }));
}

async function deliverComment(commentId: string, mediaId: string, text = "aifekr") {
  return POST(signedRequest({
    object: "instagram",
    entry: [{
      id: igUserId,
      changes: [{
        field: "comments",
        value: { id: commentId, text, from: { id: senderId, username: "tester" }, media: { id: mediaId } },
      }],
    }],
  }));
}

beforeEach(async () => {
  previousSecret = process.env.INSTAGRAM_APP_SECRET;
  process.env.INSTAGRAM_APP_SECRET = secret;
  sentPayloads = [];
  fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
    if (init?.body) sentPayloads.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);

  await prisma.user.create({ data: { id: userId, email: `${prefix}@example.test`, plan: "PRO", credits: 1000 } });
  await prisma.instagramConnection.create({ data: {
    userId, businessId: `${prefix}-business`, igUserId, igUsername: "aifekr_test", pageId: `${prefix}-page`, accessToken: "test-token",
  } });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  if (previousSecret === undefined) delete process.env.INSTAGRAM_APP_SECRET;
  else process.env.INSTAGRAM_APP_SECRET = previousSecret;
  await prisma.instagramWebhookJob.deleteMany({ where: { igUserId } });
  await prisma.instagramDirectMessageLog.deleteMany({ where: { userId } });
  await prisma.instagramDirectRule.deleteMany({ where: { userId } });
  await prisma.instagramCommentReplyLog.deleteMany({ where: { userId } });
  await prisma.instagramCommentCampaign.deleteMany({ where: { userId } });
  await prisma.instagramConnection.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
});

afterAll(async () => prisma.$disconnect());

describe("Instagram Auto Direct webhook delivery", () => {
  it("sends a matching fixed reply once and records the delivered payload", async () => {
    await prisma.instagramDirectRule.create({ data: {
      userId, businessId: `${prefix}-business`, name: "Hello", triggerType: "keyword", keywords: "hello", response: "Welcome to AIFekr",
    } });

    const response = await deliverMessage(`${prefix}-message-1`);

    expect(response.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].message).toEqual({ text: "Welcome to AIFekr" });
    const log = await prisma.instagramDirectMessageLog.findUniqueOrThrow({ where: { eventId: `${prefix}-message-1` } });
    expect(log.status).toBe("sent");
    expect(log.replyText).toBe("Welcome to AIFekr");

    await deliverMessage(`${prefix}-message-1`);
    expect(sentPayloads).toHaveLength(1);
  });

  it("sends the comment-to-DM campaign for its selected post only", async () => {
    const businessId = `${prefix}-business`;
    await prisma.instagramCommentCampaign.create({ data: {
      userId,
      businessId,
      keyword: "aifekr",
      postId: "target-post",
      dmMessage: "Here is the offer for this post: https://aifekr.test/offer",
      publicReplyMessage: "Please check your DMs",
    } });

    await deliverComment(`${prefix}-wrong-post-comment`, "another-post");
    expect(sentPayloads).toHaveLength(0);
    expect((await prisma.instagramCommentReplyLog.findUniqueOrThrow({ where: { commentId: `${prefix}-wrong-post-comment` } })).status).toBe("no_match");

    await deliverComment(`${prefix}-matching-comment`, "target-post");
    expect(sentPayloads).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain(`/${igUserId}/messages`);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("private_replies");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      recipient: { comment_id: `${prefix}-matching-comment` },
      message: { text: "Here is the offer for this post: https://aifekr.test/offer" },
      access_token: "test-token",
    });
    expect(String(fetchMock.mock.calls[1][0])).toContain(`/${prefix}-matching-comment/replies`);
    expect((await prisma.instagramCommentReplyLog.findUniqueOrThrow({ where: { commentId: `${prefix}-matching-comment` } })).status).toBe("sent");

    await deliverComment(`${prefix}-matching-comment`, "target-post");
    expect(sentPayloads).toHaveLength(2);
  });

  it("never publishes private campaign content when Meta rejects the private reply", async () => {
    await prisma.instagramCommentCampaign.create({ data: {
      userId,
      businessId: `${prefix}-business`,
      keyword: "aifekr",
      postId: "target-post",
      dmMessage: "PRIVATE OFFER https://aifekr.test/secret",
      publicReplyMessage: "Please check your DMs",
    } });
    fetchMock
      .mockImplementationOnce(async (_input: string | URL | Request, init?: RequestInit) => {
        if (init?.body) sentPayloads.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ error: { message: "permission denied", type: "OAuthException", code: 10, error_subcode: 2534022, fbtrace_id: "trace-1" } }), { status: 403 });
      })
      .mockImplementationOnce(async (_input: string | URL | Request, init?: RequestInit) => {
        if (init?.body) sentPayloads.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
      });

    await deliverComment(`${prefix}-rejected-comment`, "target-post");

    expect(sentPayloads).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain(`/${igUserId}/messages`);
    expect(String(fetchMock.mock.calls[1][0])).toContain("/replies");
    expect(sentPayloads[1].message).toBe("Please check your DMs");
    expect(JSON.stringify(sentPayloads[1])).not.toContain("PRIVATE OFFER");
    expect(JSON.stringify(sentPayloads[1])).not.toContain("/secret");
    const log = await prisma.instagramCommentReplyLog.findUniqueOrThrow({ where: { commentId: `${prefix}-rejected-comment` } });
    expect(log.status).toBe("failed");
    expect(log.error).toContain("permission denied");
    expect(log.error).toContain(`POST graph.instagram.com/v21.0/${igUserId}/messages → HTTP 403`);
    expect(log.error).toContain("code=10");
    expect(log.error).toContain("subcode=2534022");
    expect(log.error).not.toContain("test-token");
    expect(log.commenterUsername).toBe("tester");
    const logged = await prisma.errorLog.findFirst({ where: { source: "webhook:instagram:comment-dm", userId }, orderBy: { createdAt: "desc" } });
    expect(logged?.message).toContain(`comment ${prefix}-rejected-comment by @tester`);
    expect(logged?.message).toContain("HTTP 403");
    await prisma.errorLog.deleteMany({ where: { userId } });
  });

  it("handles a recorded Instagram Login comment webhook (field comments) end to end", async () => {
    await prisma.instagramCommentCampaign.create({ data: {
      userId, businessId: `${prefix}-business`, keyword: "price", dmMessage: "Prices: https://aifekr.test/pricing", publicReplyMessage: "Sent you a DM",
    } });
    // Shape of a comments webhook from the Instagram API with Instagram
    // Login, with synthetic ids.
    const recorded = {
      object: "instagram",
      entry: [{
        id: igUserId,
        time: 1766252526,
        changes: [{
          field: "comments",
          value: {
            from: { id: senderId, username: "sample_tester" },
            media: { id: "18000000000000001", media_product_type: "FEED" },
            id: `${prefix}-recorded-comment`,
            text: "Price?",
          },
        }],
      }],
    };
    const response = await POST(signedRequest(recorded));
    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toContain(`/${igUserId}/messages`);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).recipient).toEqual({ comment_id: `${prefix}-recorded-comment` });
    expect(String(fetchMock.mock.calls[1][0])).toContain(`/${prefix}-recorded-comment/replies`);
    const log = await prisma.instagramCommentReplyLog.findUniqueOrThrow({ where: { commentId: `${prefix}-recorded-comment` } });
    expect(log).toMatchObject({ status: "sent", commenterUsername: "sample_tester", error: null });
  });

  it("holds a gated reply until its signed postback and prevents repeated unlocks", async () => {
    const rule = await prisma.instagramDirectRule.create({ data: {
      userId, businessId: `${prefix}-business`, name: "Gated hello", triggerType: "keyword", keywords: "hello", response: "Gated payload",
      followGateEnabled: true, typingIndicatorEnabled: true, delayMinSeconds: 0, delayMaxSeconds: 0,
    } });

    await deliverMessage(`${prefix}-message-2`);
    const log = await prisma.instagramDirectMessageLog.findUniqueOrThrow({ where: { eventId: `${prefix}-message-2` } });
    expect(log.status).toBe("awaiting_follow");
    expect(sentPayloads.some((payload) => payload.sender_action === "typing_on")).toBe(true);
    expect(sentPayloads.some((payload) => (payload.message as { attachment?: { payload?: { buttons?: Array<{ payload: string }> } } })?.attachment?.payload?.buttons?.[0]?.payload === `DIRECT_FOLLOW_CONFIRM:${log.id}`)).toBe(true);
    expect(sentPayloads.some((payload) => (payload.message as { text?: string })?.text === "Gated payload")).toBe(false);

    await deliverPostback(`DIRECT_FOLLOW_CONFIRM:${log.id}`);
    expect((await prisma.instagramDirectMessageLog.findUniqueOrThrow({ where: { id: log.id } })).status).toBe("sent");
    expect(sentPayloads.filter((payload) => (payload.message as { text?: string })?.text === "Gated payload")).toHaveLength(1);

    await deliverPostback(`DIRECT_FOLLOW_CONFIRM:${log.id}`);
    expect(sentPayloads.filter((payload) => (payload.message as { text?: string })?.text === "Gated payload")).toHaveLength(1);
    expect((await prisma.instagramDirectRule.findUniqueOrThrow({ where: { id: rule.id } })).triggerCount).toBe(1);
  });
});

describe("campaign tracked links", () => {
  it("point at https://aifekr.com in production even when the env says localhost", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3070");
    try {
      await prisma.instagramCommentCampaign.create({ data: {
        userId, businessId: `${prefix}-business`, keyword: "link", dmMessage: "Here you go",
        links: JSON.stringify([{ id: "l1", label: "Offer", url: "https://example.test/offer", clicks: 0 }]),
      } });
      await deliverComment(`${prefix}-link-comment`, "any-post", "link please");
      const text = (JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).message as { text: string }).text;
      const link = text.match(/https?:\/\/\S+/)?.[0] ?? "";
      expect(link.startsWith("https://aifekr.com/api/social/instagram/campaigns/link?")).toBe(true);
      expect(text).not.toContain("localhost");
    } finally {
      vi.unstubAllEnvs();
      await prisma.errorLog.deleteMany({ where: { source: "config:public-app-url" } });
    }
  });
});
