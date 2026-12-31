import { createHash } from "node:crypto";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { rateLimit, getClientIp } from "@/lib/utils/rateLimit";
import { looksLikeInjectionAttempt } from "@/lib/ai/promptSafety";
import { parseFields, LEAD_FIELD_KEYS, FIELD_LABELS } from "@/lib/leadgen/fields";
import { submitLeadForm, hashIp } from "@/lib/leadgen/repository";

// Public, unauthenticated. GET returns the form's render config; POST accepts
// one submission. Both are per-IP rate-limited; POST also has a honeypot.

export async function GET(_req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const form = await prisma.leadForm.findUnique({ where: { slug: params.slug } });
  if (!form || !form.isActive) return NextResponse.json({ error: "not_found" }, { status: 404 });

  return NextResponse.json({
    slug: form.slug,
    title: form.title,
    titleEn: form.titleEn,
    titleDe: form.titleDe,
    description: form.description,
    descriptionEn: form.descriptionEn,
    descriptionDe: form.descriptionDe,
    fields: parseFields(form.fields),
    fieldLabels: FIELD_LABELS,
    accentColor: form.accentColor,
    logoUrl: form.logoUrl,
    submitLabel: form.submitLabel,
  });
}

export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const ip = getClientIp(req.headers);
  const rl = rateLimit(`leadform:${params.slug}:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "too_many" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  }

  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return NextResponse.json({ error: "json_required" }, { status: 415 });
  }
  const key = req.headers.get("idempotency-key") ?? undefined;
  if (key !== undefined && !/^[a-zA-Z0-9._:-]{8,128}$/.test(key)) {
    return NextResponse.json({ error: "invalid_key" }, { status: 400 });
  }
  let webhookHash: string | undefined;
  if (req.headers.has("authorization")) {
    const credential = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("authorization") ?? "");
    if (!credential) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    webhookHash = createHash("sha256").update(credential[1]).digest("hex");
    const form = await prisma.leadForm.findUnique({
      where: { webhookHash }, select: { slug: true, isActive: true, user: { select: { plan: true, planExpiry: true, isBlocked: true } } },
    });
    if (!form?.isActive || form.slug !== params.slug || form.user.isBlocked || form.user.plan === "FREE" || (form.user.planExpiry && form.user.planExpiry < new Date())) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    if (!key) return NextResponse.json({ error: "key_required" }, { status: 400 });
  }
  const reader = req.body?.getReader();
  if (!reader) return NextResponse.json({ error: "missing_body" }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      return NextResponse.json({ error: "too_large" }, { status: 413 });
    }
    chunks.push(value);
  }
  const body = await new Response(Buffer.concat(chunks)).json().catch(() => null);
  if (webhookHash && body?.version !== 1) return NextResponse.json({ error: "invalid_version" }, { status: 400 });
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  // Honeypot: a hidden field real users never fill.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ ok: true }); // silently accept-and-drop
  }

  const values: Partial<Record<(typeof LEAD_FIELD_KEYS)[number], string>> = {};
  for (const key of LEAD_FIELD_KEYS) {
    const raw = body[key];
    if (raw !== undefined && (typeof raw !== "string" || raw.length > 2000)) {
      return NextResponse.json({ error: "invalid_field" }, { status: 400 });
    }
    if (typeof raw === "string") values[key] = raw;
  }
  if ((values.name && looksLikeInjectionAttempt(values.name)) || (values.message && looksLikeInjectionAttempt(values.message))) {
    return NextResponse.json({ error: "invalid_content" }, { status: 400 });
  }

  const result = await submitLeadForm(params.slug, {
    values, webhookHash, idempotencyKey: key,
    term: typeof body.utm_term === "string" ? body.utm_term.slice(0, 120) : undefined,
    content: typeof body.utm_content === "string" ? body.utm_content.slice(0, 120) : undefined,
    utm: {
      source: typeof body.utm_source === "string" ? body.utm_source.slice(0, 120) : undefined,
      medium: typeof body.utm_medium === "string" ? body.utm_medium.slice(0, 120) : undefined,
      campaign: typeof body.utm_campaign === "string" ? body.utm_campaign.slice(0, 120) : undefined,
    },
    ipHash: ip && ip !== "unknown" ? hashIp(ip) : null,
  });

  if (!result.ok) {
    const status = result.error === "form_not_found" ? 404 : result.error === "server_error" ? 500 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ ok: true, redirectUrl: result.redirectUrl, successMessage: result.successMessage });
}
