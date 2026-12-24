import { describe, expect, it } from "vitest";
import { buildThreads, type DirectRow } from "./inbox";

const row = (r: Partial<DirectRow>): DirectRow => ({ id: "r", senderId: "c1", direction: "inbound", text: "hi", replyText: null, replyMessageId: null, status: "received", error: null, origin: null, campaignId: null, contactUsername: null, createdAt: new Date(1000), ...r });

describe("inbox conversations", () => {
  it("shows both directions once, labelled, under the @name", () => {
    const threads = buildThreads([
      row({ id: "a", contactUsername: "sara", createdAt: new Date(3000) }),
      row({ id: "b", direction: "outbound", origin: "campaign", campaignId: "k", status: "sent", text: "link", createdAt: new Date(1000) }),
      row({ id: "c", direction: "outbound", origin: "manual", status: "sent", text: "hello", createdAt: new Date(4000) }),
      row({ id: "d", senderId: "c2", createdAt: new Date(9000) }),
    ], [], new Map([["k", "CRM"]]));
    expect(threads.map((t) => t.contactId)).toEqual(["c2", "c1"]);
    expect(threads[1]).toMatchObject({ username: "sara", canReply: true });
    expect(threads[1].messages.map((m) => [m.id, m.origin, m.campaign])).toEqual([["b", "campaign", "CRM"], ["a", null, null], ["c", "manual", null]]);
  });
  it("keeps campaign sends from before texts were stored, joined by @name", () => {
    const threads = buildThreads([row({ contactUsername: "Sara" })], [{ id: "x", campaignId: "k", commenterId: "other-id", commenterUsername: "sara", dmText: null, createdAt: new Date(500) }], new Map([["k", "CRM"]]));
    expect(threads).toHaveLength(1);
    expect(threads[0].contactId).toBe("c1");
    expect(threads[0].messages[0]).toMatchObject({ origin: "campaign", campaign: "CRM", textNotStored: true });
  });
  it("shows an old rule reply from the inbound row, but not when it has its own row", () => {
    const old = row({ status: "sent", replyText: "auto" });
    expect(buildThreads([old], [], new Map())[0].messages.map((m) => m.direction)).toEqual(["inbound", "outbound"]);
    expect(buildThreads([{ ...old, replyMessageId: "m1" }], [], new Map())[0].messages).toHaveLength(1);
  });
  it("does not offer a reply to someone who never wrote", () => {
    expect(buildThreads([row({ direction: "outbound", origin: "campaign" })], [], new Map())[0].canReply).toBe(false);
  });
});
