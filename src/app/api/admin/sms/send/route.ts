export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { MAX_RECIPIENTS, maskMobile, resolveAudience, smsQuota, type Audience } from "@/lib/sms/audience";
import { sendTextSms } from "@/lib/sms/send";
import { SmsError } from "@/lib/sms/smsirApi";
import { rateLimit } from "@/lib/utils/rateLimit";

/**
 * Admin SMS to one person, picked users, typed numbers or a customer segment.
 * Only Iranian mobile numbers are used; everyone left out is counted by reason.
 * `preview: true` only counts and shows a few masked numbers, the estimated
 * message count and today's quota. A real send must repeat the previewed count
 * (`confirmCount`), so the list cannot grow between the preview and the click.
 * One day's sends are capped, and the same text to several people twice in a
 * day is refused unless the admin confirms it (`allowDuplicate`). Numbers are
 * never stored; the send is recorded with its counts and audited.
 */
const audience = z.discriminatedUnion("type", [
  z.object({ type: z.literal("users"), userIds: z.array(z.string().min(1).max(40)).min(1).max(MAX_RECIPIENTS) }),
  z.object({ type: z.literal("phones"), phones: z.array(z.string().max(20)).min(1).max(MAX_RECIPIENTS) }),
  z.object({
    type: z.literal("segment"),
    segment: z.object({
      plans: z.array(z.string().max(40)).max(30).optional(),
      paid: z.enum(["paid", "unpaid"]).optional(),
      signedUpWithinDays: z.number().int().min(1).max(3650).optional(),
      languages: z.array(z.enum(["fa", "en", "de", "tr"])).optional(),
      consentedOnly: z.boolean().optional(),
      zeroCredits: z.boolean().optional(),
      crm: z.enum(["trial", "ending", "ended", "bought"]).optional(),
    }).strict(),
  }),
]);
const schema = z.object({
  audience,
  text: z.string().trim().min(2).max(600),
  preview: z.boolean().optional(),
  confirmCount: z.number().int().min(1).optional(),
  allowDuplicate: z.boolean().optional(),
}).strict();

const describe = (a: Audience, n: number) => a.type === "users" ? { type: "users", count: a.userIds.length } : a.type === "phones" ? { type: n === 1 ? "single" : "phones", count: a.phones.length } : { type: "segment", segment: a.segment };

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return unauthorizedResponse(req);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request", code: "INVALID_REQUEST" }, { status: 400 });
  const { audience: a, text, preview, confirmCount, allowDuplicate } = parsed.data;

  const { mobiles, skipped, reasons } = await resolveAudience(a as Audience);
  if (mobiles.length > MAX_RECIPIENTS) return NextResponse.json({ error: `More than ${MAX_RECIPIENTS} recipients; narrow the audience`, code: "TOO_MANY_RECIPIENTS" }, { status: 400 });

  const segments = Math.ceil(text.length / 70);
  const quota = await smsQuota();
  // The same text to several people already went out today: usually a double click or a forgotten send.
  const duplicateRecent = mobiles.length > 1 && !!(await prisma.smsBroadcast.findFirst({
    where: { text, status: "done", recipients: { gt: 1 }, createdAt: { gte: new Date(Date.now() - 864e5) } },
    select: { id: true },
  }));

  if (preview) return NextResponse.json({ recipients: mobiles.length, skipped, reasons, sample: mobiles.slice(0, 5).map(maskMobile), segments, estimatedMessages: mobiles.length * segments, quota, duplicateRecent });

  if (!mobiles.length) return NextResponse.json({ error: "No recipient has a valid Iranian mobile number", code: "NO_RECIPIENTS" }, { status: 400 });
  if (confirmCount !== mobiles.length) return NextResponse.json({ error: "The audience changed since the preview; preview again", code: "COUNT_CHANGED", recipients: mobiles.length }, { status: 409 });
  if (mobiles.length > quota.remaining) return NextResponse.json({ error: `Daily limit: ${quota.cap} recipients per 24 hours, ${quota.remaining} left`, code: "DAILY_CAP", quota }, { status: 429 });
  if (duplicateRecent && !allowDuplicate) return NextResponse.json({ error: "This exact text was already sent to several people in the last 24 hours", code: "DUPLICATE_RECENT" }, { status: 409 });
  if (!rateLimit(`admin-sms-send:${admin.id}`, 10, 60 * 60_000).allowed) return NextResponse.json({ code: "RATE_LIMIT" }, { status: 429 });

  const record = await prisma.smsBroadcast.create({ data: { actorId: admin.id, text, audience: JSON.stringify(describe(a as Audience, mobiles.length)), recipients: mobiles.length } });
  try {
    const r = await sendTextSms(mobiles, text);
    const status = r.sent > 0 ? "done" : "failed";
    await prisma.smsBroadcast.update({ where: { id: record.id }, data: { sent: r.sent, failed: r.failed, cost: r.cost, status, error: r.errors.join(" | ") || null, finishedAt: new Date() } });
    await prisma.auditLog.create({ data: { actorId: admin.id, action: "sms_broadcast_sent", metadata: JSON.stringify({ broadcastId: record.id, recipients: mobiles.length, sent: r.sent, failed: r.failed, duplicateConfirmed: duplicateRecent && !!allowDuplicate }) } });
    return NextResponse.json({ id: record.id, recipients: mobiles.length, ...r }, { status: status === "done" ? 200 : 502 });
  } catch (e) {
    const error = e instanceof SmsError ? `${e.code}: ${e.message}` : "send failed";
    await prisma.smsBroadcast.update({ where: { id: record.id }, data: { status: "failed", error, failed: mobiles.length, finishedAt: new Date() } });
    return NextResponse.json({ error, code: "SMS_FAILED" }, { status: 502 });
  }
}
