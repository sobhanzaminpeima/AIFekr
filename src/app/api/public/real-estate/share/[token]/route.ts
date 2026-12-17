export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { loadSharedProperty } from "@/lib/realEstate/siteService";
import { rateLimit, getClientIp } from "@/lib/utils/rateLimit";

/** Public, unauthenticated: one shared listing by opaque token. Revoked/expired/unpublished/sold → 404. */
export async function GET(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  if (!rateLimit(`re-share:${getClientIp(req.headers)}`, 120, 60_000).allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { token } = await props.params;
  const data = await loadSharedProperty(token);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ agent: data.agent, property: data.property }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" } });
}
