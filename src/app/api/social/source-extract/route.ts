export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { safeFetch, UnsafeUrlError } from "@/lib/net/safeUrl";
import { htmlToText } from "@/lib/social/contentProject";

const MAX_BYTES = 2_000_000;

/**
 * Reads the text of a public web page (article or blog post) for the content studio's repurpose
 * mode. No AI call and no credits. Goes through the SSRF guard (public addresses only, each
 * redirect re-checked). Video sites are refused: their transcripts are not on the page.
 */
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const body = await req.json().catch(() => null);
  const raw = typeof body?.url === "string" ? body.url.trim() : "";
  if (!/^https?:\/\//i.test(raw) || raw.length > 2000) return NextResponse.json({ error: "Enter a full http(s) link.", code: "BAD_URL" }, { status: 400 });
  const host = new URL(raw).hostname.replace(/^www\./, "");
  if (/(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|aparat\.com)$/i.test(host))
    return NextResponse.json({ error: "Video pages have no readable text; paste the transcript instead.", code: "VIDEO" }, { status: 422 });
  try {
    const res = await safeFetch(raw, { headers: { "User-Agent": "Mozilla/5.0 (compatible; AIFekrReader/1.0)", Accept: "text/html,text/plain" } });
    if (!res.ok) return NextResponse.json({ error: `The page answered ${res.status}.`, code: "FETCH" }, { status: 422 });
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) return NextResponse.json({ error: "This link is not a text page.", code: "TYPE" }, { status: 422 });
    const buf = await res.arrayBuffer();
    const html = new TextDecoder().decode(buf.byteLength > MAX_BYTES ? buf.slice(0, MAX_BYTES) : buf);
    const page = /text\/plain/i.test(type) ? { title: "", text: html.slice(0, 20000) } : htmlToText(html);
    if (page.text.length < 200) return NextResponse.json({ error: "Not enough readable text on this page.", code: "EMPTY" }, { status: 422 });
    return NextResponse.json({ url: raw, title: page.title, text: page.text });
  } catch (e) {
    if (e instanceof UnsafeUrlError) return NextResponse.json({ error: "This address is not allowed.", code: "UNSAFE" }, { status: 400 });
    return NextResponse.json({ error: "Could not read the page.", code: "FETCH" }, { status: 422 });
  }
}
