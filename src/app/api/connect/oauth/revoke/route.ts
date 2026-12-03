export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { connectEnabled } from "@/lib/connect/config";
import { notFound } from "@/lib/connect/http";
import { revokeByToken } from "@/lib/connect/oauth";

/** RFC 7009: always 200, whether or not the token existed. */
export async function POST(req: NextRequest) {
  if (!connectEnabled()) return notFound();
  const token = new URLSearchParams(await req.text().catch(() => "")).get("token");
  if (token) await revokeByToken(token);
  return new NextResponse(null, { status: 200 });
}
