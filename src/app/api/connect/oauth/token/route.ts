export const dynamic = "force-dynamic";
import { NextRequest } from "next/server";
import { connectEnabled } from "@/lib/connect/config";
import { notFound, oauthJson } from "@/lib/connect/http";
import { OAuthError, exchangeToken } from "@/lib/connect/oauth";

export async function POST(req: NextRequest) {
  if (!connectEnabled()) return notFound();
  const form = new URLSearchParams(await req.text().catch(() => ""));
  try {
    return oauthJson(await exchangeToken(form));
  } catch (e) {
    if (e instanceof OAuthError) return oauthJson({ error: e.code, error_description: e.description }, e.status);
    throw e;
  }
}
