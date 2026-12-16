export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { normalizeMobile } from "@/lib/sms/audience";
import { rateLimit } from "@/lib/utils/rateLimit";

/**
 * Picker for the admin SMS: customers who have an Iranian mobile number,
 * searched by name, email or number. Each row says whether the customer can
 * be reached (not opted out) and whether they agreed to marketing messages.
 * Admins, blocked accounts and numbers that are not Iranian mobiles never show.
 */
const PAGE = 20;
const faDigits = (s: string) => s.replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return unauthorizedResponse(req);
  if (!rateLimit(`admin-sms-recipients:${admin.id}`, 60, 60_000).allowed) return NextResponse.json({ code: "RATE_LIMIT" }, { status: 429 });

  const q = faDigits((req.nextUrl.searchParams.get("search") ?? "").trim()).slice(0, 60);
  if (q.length < 2) return NextResponse.json({ users: [] });
  const digits = q.replace(/\D/g, "").replace(/^(?:98|0)+/, "");
  const or: Record<string, unknown>[] = [{ name: { contains: q } }, { email: { contains: q } }];
  if (digits.length >= 3) or.push({ phone: { contains: digits } });

  const rows = await prisma.user.findMany({
    where: { role: "USER", isBlocked: false, phone: { not: null }, OR: or },
    orderBy: { createdAt: "desc" },
    take: 120,
    select: { id: true, name: true, email: true, phone: true, growthProfile: { select: { marketingConsent: true, unsubscribedAt: true } }, _count: { select: { followupSuppressions: true } } },
  });
  const users = rows.flatMap((u) => {
    const mobile = u.phone ? normalizeMobile(u.phone) : null;
    if (!mobile) return [];
    return [{ id: u.id, name: u.name, email: u.email, mobile, consented: !!u.growthProfile?.marketingConsent, optedOut: !!u.growthProfile?.unsubscribedAt || u._count.followupSuppressions > 0 }];
  }).slice(0, PAGE);
  return NextResponse.json({ users });
}
