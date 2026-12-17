import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";

/**
 * Who may use the trade module, from TRADE_ACCESS:
 *  - "admin" (default): admins only, for the internal test;
 *  - "beta": admins plus the e-mails in TRADE_BETA_EMAILS (comma-separated);
 *  - "all": every signed-in user.
 * Users outside the group get 404, as if the module did not exist.
 */
export function tradeAccessMode(env: NodeJS.ProcessEnv = process.env): "admin" | "beta" | "all" {
  const m = (env.TRADE_ACCESS || "admin").trim().toLowerCase();
  return m === "all" || m === "beta" ? m : "admin";
}

export function betaEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set((env.TRADE_BETA_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
}

export async function canUseTrade(user: { userId: string; role: string }, env: NodeJS.ProcessEnv = process.env, lookupEmail = async (id: string) => (await prisma.user.findUnique({ where: { id }, select: { email: true } }))?.email ?? null): Promise<boolean> {
  const mode = tradeAccessMode(env);
  if (mode === "all" || /ADMIN/i.test(user.role)) return true;
  if (mode === "admin") return false;
  const email = (await lookupEmail(user.userId))?.toLowerCase();
  return !!email && betaEmails(env).has(email);
}

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

/** Every trade API is off (404) until TRADE_MODULE_ENABLED=1, needs a signed-in user, and follows TRADE_ACCESS. */
export async function tradeUser(req: NextRequest) {
  if (process.env.TRADE_MODULE_ENABLED !== "1") return { error: notFound() } as const;
  const user = await requireAuth(req);
  if (!user) return { error: unauthorizedResponse(req) } as const;
  if (!(await canUseTrade({ userId: user.id, role: user.role }))) return { error: notFound() } as const;
  return { user } as const;
}
