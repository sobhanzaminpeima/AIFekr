import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";

/** Every trade API is off (404) until TRADE_MODULE_ENABLED=1, and needs a signed-in user. */
export async function tradeUser(req: NextRequest) {
  if (process.env.TRADE_MODULE_ENABLED !== "1") return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) } as const;
  const user = await requireAuth(req);
  if (!user) return { error: unauthorizedResponse(req) } as const;
  return { user } as const;
}
