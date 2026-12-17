import { buildLlmsTxt } from "@/lib/seo/llmsTxt";

export const dynamic = "force-static";

export function GET() {
  return new Response(buildLlmsTxt(), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
