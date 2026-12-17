export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { loadPublicSite } from "@/lib/realEstate/siteService";
import { rateLimit, getClientIp } from "@/lib/utils/rateLimit";

/** Public, unauthenticated: a published agent site with its public listings. Unknown/unpublished/off → 404. */
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  if (!rateLimit(`re-site:${getClientIp(req.headers)}`, 120, 60_000).allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { slug } = await props.params;
  const data = await loadPublicSite(String(slug).toLowerCase());
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ agent: data.agent, properties: data.properties }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
