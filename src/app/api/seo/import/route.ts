export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { rateLimit } from "@/lib/utils/rateLimit";
import { MAX_IMPORT_BYTES, brandPattern, parseAnalyticsCsv } from "@/lib/seo/analyticsImport";

const Body = z.object({ fileName: z.string().min(1).max(200), text: z.string().min(1).max(MAX_IMPORT_BYTES), brand: z.string().max(300).optional() });

/**
 * A signed-in customer's own GA4 / Search Console CSV export, parsed and returned. Nothing is stored
 * and no paid provider is called, so it costs no credits. Brand terms come from the customer.
 */
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  if (!rateLimit(`seo-user-import:${user.id}`, 20, 60000).allowed) return NextResponse.json({ code: "RATE_LIMIT" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: "INVALID_INPUT" }, { status: 400 });
  try { return NextResponse.json(parseAnalyticsCsv(parsed.data.fileName, parsed.data.text, brandPattern(parsed.data.brand))); }
  catch (e) {
    const code = e instanceof Error && (e.message === "UNKNOWN_FORMAT" || e.message === "TOO_LARGE") ? e.message : "PARSE_FAILED";
    return NextResponse.json({ code }, { status: 422 });
  }
}
