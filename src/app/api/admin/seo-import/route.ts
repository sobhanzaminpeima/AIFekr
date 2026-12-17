export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { forbiddenResponse, requireAdmin, requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { rateLimit } from "@/lib/utils/rateLimit";
import { MAX_IMPORT_BYTES, parseAnalyticsCsv } from "@/lib/seo/analyticsImport";

const Body = z.object({ fileName: z.string().min(1).max(200), text: z.string().min(1).max(MAX_IMPORT_BYTES) });

/** Parses an uploaded GA4 / Search Console CSV and returns the report. Nothing is stored. */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return (await requireAuth(req)) ? forbiddenResponse(req) : unauthorizedResponse(req);
  if (!rateLimit(`seo-import:${admin.id}`, 30, 60000).allowed) return NextResponse.json({ code: "RATE_LIMIT" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: "INVALID_INPUT" }, { status: 400 });
  try { return NextResponse.json(parseAnalyticsCsv(parsed.data.fileName, parsed.data.text)); }
  catch (e) {
    const code = e instanceof Error && (e.message === "UNKNOWN_FORMAT" || e.message === "TOO_LARGE") ? e.message : "PARSE_FAILED";
    return NextResponse.json({ code }, { status: 422 });
  }
}
