import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tradeUser } from "@/lib/trade/http/guard";
import { JournalSchema, trimJournal } from "@/lib/trade/journal";
import { TRADE_LIMITS, tradeTier } from "@/lib/trade/plan";

export const dynamic = "force-dynamic";

/** The signed-in user's paper account (positions, rules, journal), so it follows them across devices. */
export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const row = await prisma.tradeJournal.findUnique({ where: { userId: g.user.id } });
  let journal = null;
  try { journal = row ? JournalSchema.parse(JSON.parse(row.data)) : null; } catch { journal = null; }
  return NextResponse.json({ journal, updatedAt: row?.updatedAt ?? null });
}

export async function PUT(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  if (!TRADE_LIMITS[tradeTier(g.user)].cloudJournal) return NextResponse.json({ error: "cloud journal is a Trade Pro feature", code: "TRADE_UPGRADE" }, { status: 402 });
  const raw = await req.text();
  if (raw.length > 400_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let parsed;
  try { parsed = JournalSchema.safeParse(JSON.parse(raw)); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  if (!parsed.success) return NextResponse.json({ error: "invalid journal" }, { status: 400 });
  const data = JSON.stringify(trimJournal(parsed.data));
  const row = await prisma.tradeJournal.upsert({ where: { userId: g.user.id }, create: { userId: g.user.id, data }, update: { data } });
  return NextResponse.json({ ok: true, updatedAt: row.updatedAt });
}
