export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, forbiddenResponse } from "@/lib/auth/middleware";
import { isReviewState, reviewItem, type ReviewKind } from "@/lib/realEstate/catalogService";

const KINDS: ReviewKind[] = ["developer", "project", "revision"];
const STATUS: Record<string, number> = { not_found: 404, conflict: 409, invalid_transition: 409, reason_required: 400, self_approval: 403 };

/** body: { kind: "developer"|"project"|"revision", id, to: ReviewState, reason? } — reject needs a reason; no self-approval. */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return forbiddenResponse(req);
  const body = await req.json().catch(() => null);
  if (!body || !KINDS.includes(body.kind) || typeof body.id !== "string" || !isReviewState(body.to)) {
    return NextResponse.json({ error: "kind, id and to are required" }, { status: 400 });
  }
  const r = await reviewItem(body.kind, body.id, body.to, admin.id, typeof body.reason === "string" ? body.reason.slice(0, 1000) : undefined);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.code, code: r.code }, { status: STATUS[r.code] ?? 400 });
}
