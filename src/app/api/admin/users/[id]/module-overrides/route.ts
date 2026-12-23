export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { getAllModules } from "@/lib/industry/moduleRegistry";
import { STUDENT_WORKSPACE_MODULE_KEY, isStudentWorkspaceEnabled } from "@/lib/student/access";

async function checkAdmin(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user || !["ADMIN", "SUPER_ADMIN"].includes(user.role)) return null;
  return user;
}

// Full module catalog merged with this customer's current overrides
// (enabled/disabled/none — "none" means the pack-level default applies).
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = await checkAdmin(req);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const targetUser = await prisma.user.findUnique({ where: { id: params.id } });
  if (!targetUser) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const overrides = await prisma.userModuleOverride.findMany({ where: { userId: params.id } });
  const overrideMap = new Map(overrides.map((o) => [o.moduleKey, o.enabled]));

  const modules = [
    ...getAllModules().map((m) => ({
      ...m,
      override: overrideMap.has(m.key) ? overrideMap.get(m.key) : null,
    })),
    {
      key: STUDENT_WORKSPACE_MODULE_KEY,
      category: "student" as const,
      labelFa: "ماژول دانشجویی",
      labelEn: "Student Workspace",
      labelDe: "Lernbereich",
      industrySlug: "education",
      override: overrideMap.get(STUDENT_WORKSPACE_MODULE_KEY) ?? null,
    },
  ];

  return NextResponse.json({ user: { id: targetUser.id, name: targetUser.name, industryPackId: targetUser.industryPackId }, modules });
}

// Set or clear a per-customer override. enabled: true/false sets an override;
// enabled: null removes it so the pack-level default applies again.
// An override never changes the plan, account type or credits; the student package is
// granted on purpose through POST /api/admin/users/[id]/student.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = await checkAdmin(req);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { moduleKey, enabled } = await req.json();
  if (!moduleKey) return NextResponse.json({ error: "moduleKey is required" }, { status: 400 });
  if (moduleKey !== STUDENT_WORKSPACE_MODULE_KEY && !getAllModules().some((module) => module.key === moduleKey)) {
    return NextResponse.json({ error: "ماژول نامعتبر است" }, { status: 400 });
  }

  if (enabled === null) {
    await prisma.userModuleOverride.deleteMany({ where: { userId: params.id, moduleKey } });
    return NextResponse.json({ cleared: true });
  }

  if (typeof enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be boolean or null" }, { status: 400 });
  }

  const override = await prisma.userModuleOverride.upsert({
    where: { userId_moduleKey: { userId: params.id, moduleKey } },
    create: { userId: params.id, moduleKey, enabled },
    update: { enabled },
  });

  await prisma.auditLog.create({data:{actorId:admin.id,action:"module_override_updated",targetId:params.id,metadata:JSON.stringify({moduleKey,enabled})}});
  // The student workspace also needs an active student package: tell the admin instead of granting one silently.
  const needsPackage = moduleKey === STUDENT_WORKSPACE_MODULE_KEY && enabled && !(await isStudentWorkspaceEnabled({ id: params.id }));
  return NextResponse.json({ override, ...(needsPackage ? { needsPackage, notice: "اجازهٔ ماژول ثبت شد. پلن، نوع حساب و اعتبار کاربر تغییر نکرد؛ فضای دانشجویی وقتی باز می‌شود که پکیج دانشجویی هم فعال باشد." } : {}) });
}
