import crypto from "crypto";
import { prisma } from "@/lib/db/prisma";
import { eventError, recordInbound } from "@/lib/events/inbound";
import {
  DIRECT_FOLLOW_GATE_PREFIX, FOLLOW_GATE_PREFIX, handleComment, handleDirectFollowConfirmation, handleEcho, handleFollowConfirmation, handleInboundDirect,
  type CommentChangeValue, type MessagingEvent,
} from "@/lib/instagram/inboundHandlers";

/**
 * Durable queue between Meta's webhook and the handlers. Running a job twice is
 * safe: each handler reserves its own row (comment id, message id) before it sends.
 */
export interface InstagramWebhookEntry {
  id: string;
  time?: number;
  changes?: Array<{ field: string; value: CommentChangeValue }>;
  messaging?: MessagingEvent[];
}
type Job = { dedupeKey: string; kind: "comment" | "message" | "echo" | "postback"; igUserId: string; payload: string };

const MAX_ATTEMPTS = 5;
const KEEP_DONE_MS = 14 * 86_400_000;
/** A job or a reserved comment untouched for this long was interrupted. */
export const STALE_MS = 10 * 60_000;

/** Stores every actionable event and returns how many are new. Throws when the database does, so the webhook answers 500. */
export async function enqueueInstagramEvents(entries: InstagramWebhookEntry[]): Promise<number> {
  const jobs: Job[] = [];
  const ignored: { type: string; accountRef: string }[] = [];
  const add = (igUserId: string, kind: Job["kind"], key: string | undefined, event: unknown) => {
    const payload = JSON.stringify(event);
    jobs.push({ igUserId, kind, payload, dedupeKey: `${kind}:${key || crypto.createHash("sha256").update(igUserId + payload).digest("hex")}` });
  };
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      const c = change.value;
      if (change.field !== "comments") ignored.push({ type: change.field || "change", accountRef: entry.id });
      else if (!c?.id || !c.text || !c.from?.id) ignored.push({ type: "comment", accountRef: entry.id });
      else add(entry.id, "comment", c.id, { comment: c, time: entry.time });
    }
    for (const msg of entry.messaging || []) {
      if (msg.message?.is_echo) add(entry.id, "echo", msg.message.mid, msg);
      else if (msg.sender?.id && msg.postback?.payload) add(entry.id, "postback", msg.postback.mid, msg);
      else if (msg.sender?.id && msg.message?.text?.trim()) add(entry.id, "message", msg.message.mid, msg);
      else ignored.push({ type: "message", accountRef: entry.id });
    }
  }
  let queued = 0;
  for (const job of jobs) {
    try {
      await prisma.instagramWebhookJob.create({ data: job });
      queued++;
    } catch (e) {
      if (!(typeof e === "object" && e && "code" in e && (e as { code?: string }).code === "P2002")) throw e;
    }
  }
  for (const e of ignored) await recordInbound({ source: "instagram", ...e, status: "ignored" });
  return queued;
}

/** Meta sends seconds in some payloads and milliseconds in others. */
const eventTime = (t: number | undefined) => (t ? new Date(t < 1e12 ? t * 1000 : t) : undefined);

async function runJob(job: { kind: string; igUserId: string; payload: string | null; attempts: number }) {
  const data = JSON.parse(job.payload || "{}");
  if (job.kind === "comment") return handleComment(job.igUserId, data.comment, { source: "webhook", commentedAt: eventTime(data.time) });
  const msg = data as MessagingEvent;
  if (job.kind === "echo") return handleEcho(job.igUserId, msg);
  const senderId = msg.sender!.id;
  if (job.kind === "message") return handleInboundDirect(job.igUserId, senderId, msg.message!.text!.trim(), msg.message!.mid, job.attempts > 1);
  const payload = msg.postback!.payload;
  if (payload.startsWith(DIRECT_FOLLOW_GATE_PREFIX)) return handleDirectFollowConfirmation(job.igUserId, senderId, payload);
  if (payload.startsWith(FOLLOW_GATE_PREFIX)) return handleFollowConfirmation(job.igUserId, senderId, payload, msg.postback);
}

/** Works through waiting jobs, of these accounts or of all, until none is left or the time is up. Several drains may run at once; each job is claimed by one. */
export async function drainInstagramJobs({ budgetMs = 90_000, accounts }: { budgetMs?: number; accounts?: string[] } = {}): Promise<number> {
  const until = Date.now() + budgetMs;
  let done = 0;
  while (Date.now() < until) {
    const next = await prisma.instagramWebhookJob.findFirst({ where: { status: "pending", ...(accounts ? { igUserId: { in: accounts } } : {}) }, orderBy: { createdAt: "asc" } });
    if (!next) break;
    const claim = await prisma.instagramWebhookJob.updateMany({ where: { id: next.id, status: "pending" }, data: { status: "processing", lockedAt: new Date(), attempts: { increment: 1 } } });
    if (claim.count !== 1) continue;
    const attempts = next.attempts + 1, started = Date.now();
    try {
      await runJob({ ...next, attempts });
      // The message itself lives in the inbox tables; the raw event is not kept.
      await prisma.instagramWebhookJob.update({ where: { id: next.id }, data: { status: "done", doneAt: new Date(), payload: null, error: null } });
      await recordInbound({ source: "instagram", type: next.kind, accountRef: next.igUserId, status: "processed", latencyMs: Date.now() - started });
      done++;
    } catch (error) {
      console.error(`instagram ${next.kind} job failed:`, error instanceof Error ? error.message : "unknown error");
      // Left "processing": the cron puts it back after STALE_MS, which also spaces out the retries.
      await prisma.instagramWebhookJob.update({ where: { id: next.id }, data: { error: eventError(error), ...(attempts >= MAX_ATTEMPTS ? { status: "failed" } : {}) } }).catch(() => {});
      await recordInbound({ source: "instagram", type: next.kind, accountRef: next.igUserId, status: "failed", error, latencyMs: Date.now() - started });
    }
  }
  return done;
}

/** Puts interrupted jobs back in line and forgets old finished ones. */
export async function requeueInterruptedJobs(accounts?: string[], now = new Date()): Promise<number> {
  await prisma.instagramWebhookJob.deleteMany({ where: { status: "done", doneAt: { lt: new Date(now.getTime() - KEEP_DONE_MS) } } });
  const r = await prisma.instagramWebhookJob.updateMany({ where: { ...(accounts ? { igUserId: { in: accounts } } : {}), status: "processing", lockedAt: { lt: new Date(now.getTime() - STALE_MS) } }, data: { status: "pending" } });
  return r.count;
}
