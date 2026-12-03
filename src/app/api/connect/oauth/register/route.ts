export const dynamic = "force-dynamic";
import { NextRequest } from "next/server";
import { connectEnabled } from "@/lib/connect/config";
import { notFound, oauthJson } from "@/lib/connect/http";
import { OAuthError, registerClient } from "@/lib/connect/oauth";
import { getClientIp, rateLimit } from "@/lib/utils/rateLimit";

/** RFC 7591 dynamic client registration for public PKCE clients with allowlisted redirect URIs only. */
export async function POST(req: NextRequest) {
  if (!connectEnabled()) return notFound();
  if (!rateLimit(`connect-dcr:${getClientIp(req.headers)}`, 20, 3600_000).allowed) return oauthJson({ error: "slow_down" }, 429);
  try {
    return oauthJson(await registerClient(await req.json().catch(() => null)), 201);
  } catch (e) {
    if (e instanceof OAuthError) return oauthJson({ error: e.code, error_description: e.description }, e.status);
    throw e;
  }
}
