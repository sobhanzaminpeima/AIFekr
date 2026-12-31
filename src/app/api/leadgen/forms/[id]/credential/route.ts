import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse } from "@/lib/auth/middleware";
import { activeBusinessIdFor } from "@/lib/organization/activeBusiness";
import { prisma } from "@/lib/db/prisma";

async function changeKey(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  if (user.plan === "FREE" || req.headers.get("x-lead-action") !== "manage") return forbiddenResponse(req);
  const { id } = await props.params;
  const key = req.method === "POST" ? randomBytes(32).toString("base64url") : null;
  const result = await prisma.leadForm.updateMany({
    where: { id, userId: user.id, businessId: await activeBusinessIdFor(user.id) },
    data: { webhookHash: key ? createHash("sha256").update(key).digest("hex") : null },
  });
  if (!result.count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ key }, { headers: { "Cache-Control": "no-store" } });
}

export { changeKey as POST, changeKey as DELETE };
