export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { pendingGaEvents } from "@/lib/analytics/gaOutbox";

/** Marks GA outbox events as sent. Only keys that are pending for this user are accepted. */
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  let keys: unknown;
  try { keys = (await req.json())?.keys; } catch { return NextResponse.json({ error: "Invalid body" }, { status: 400 }); }
  if (!Array.isArray(keys) || keys.length > 40 || !keys.every((k) => typeof k === "string" && k.length <= 80)) return NextResponse.json({ error: "Invalid keys" }, { status: 400 });
  const pending = new Set((await pendingGaEvents(user.id)).map((e) => e.key));
  const accepted = (keys as string[]).filter((k) => pending.has(k));
  for (const key of accepted) {
    try { await prisma.analyticsDelivery.create({ data: { key, userId: user.id } }); }
    catch (e) { if ((e as { code?: string })?.code !== "P2002") throw e; }
  }
  return NextResponse.json({ acknowledged: accepted.length });
}
