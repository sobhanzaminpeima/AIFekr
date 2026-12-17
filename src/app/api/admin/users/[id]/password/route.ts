export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/auth/password";
import { rateLimit } from "@/lib/utils/rateLimit";
import { assertAdminMayManage, AdminPermissionError, AdminValidationError } from "@/lib/repositories/adminRepository";

/**
 * Admin sets a new password for a user from the users page. Same privilege rules as other
 * account edits: only a super admin can change a super admin's password. The password is
 * never logged or returned; the audit log records only that it changed.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const admin = await requireAdmin(req);
  if (!admin) {
    const user = await requireAuth(req);
    return user ? forbiddenResponse(req) : unauthorizedResponse(req);
  }
  const rl = rateLimit(`admin-set-password:${admin.id}`, 30, 60 * 60 * 1000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many requests", retryAfterSec: rl.retryAfterSec }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as { password?: unknown; mustChange?: unknown };
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8 || password.length > 128) return NextResponse.json({ error: "Password must be 8-128 characters", code: "INVALID_PASSWORD" }, { status: 400 });
  const mustChange = body.mustChange === true;

  try {
    await assertAdminMayManage(admin, id, {});
  } catch (err) {
    if (err instanceof AdminPermissionError) return NextResponse.json({ error: "Only a super admin can do this", code: err.message }, { status: 403 });
    if (err instanceof AdminValidationError) return NextResponse.json({ error: "User not found", code: err.message }, { status: 404 });
    throw err;
  }
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(password), mustChangePassword: mustChange } });
  await prisma.auditLog.create({ data: { actorId: admin.id, action: "admin_password_set", targetId: id, metadata: JSON.stringify({ mustChange }) } });
  return NextResponse.json({ ok: true });
}
