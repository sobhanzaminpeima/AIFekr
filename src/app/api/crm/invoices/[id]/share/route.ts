export const dynamic = "force-dynamic";

import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { loadInvoiceForUser } from "@/lib/crm/invoiceAccess";

/** Creates (or returns) the customer's view link /i/<token>. Drafts are not shared: send the invoice first. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const lang = await getServerLang();
  const ctx = await loadInvoiceForUser(user.id, id, lang);
  if ("error" in ctx) return ctx.error as Response;
  const inv = ctx.invoice;
  if (inv.status === "draft") return NextResponse.json({ error: tri(lang, "پیش‌نویس قابل اشتراک نیست؛ ابتدا آن را «ارسال‌شده» کنید", "Drafts cannot be shared; mark it sent first", "Entwürfe können nicht geteilt werden") }, { status: 409 });
  const token = inv.shareToken ?? randomBytes(18).toString("base64url");
  if (!inv.shareToken) await prisma.crmInvoice.updateMany({ where: { id, shareToken: null }, data: { shareToken: token } });
  const fresh = await prisma.crmInvoice.findUniqueOrThrow({ where: { id }, select: { shareToken: true } });
  return NextResponse.json({ token: fresh.shareToken, path: `/i/${fresh.shareToken}` });
}

/** Revokes the link: the old URL stops working at once. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const lang = await getServerLang();
  const ctx = await loadInvoiceForUser(user.id, id, lang);
  if ("error" in ctx) return ctx.error as Response;
  await prisma.crmInvoice.update({ where: { id }, data: { shareToken: null } });
  return NextResponse.json({ ok: true });
}
