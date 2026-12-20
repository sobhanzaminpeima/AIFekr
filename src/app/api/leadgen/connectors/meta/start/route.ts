export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { metaConfigured, metaOAuthUrl } from "@/lib/leadgen/meta";
import { signState } from "@/lib/leadgen/connectorState";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  if (user.plan === "FREE") return forbiddenResponse(req);

  if (!metaConfigured()) {
    return NextResponse.json({ error: "META_APP_ID / META_APP_SECRET روی سرور تنظیم نشده" }, { status: 500 });
  }

  const appUrl = publicAppUrl();
  const redirectUri = `${appUrl}/api/leadgen/connectors/meta/callback`;
  return NextResponse.redirect(metaOAuthUrl(redirectUri, signState(user.id)));
}
