export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { loadPublicSite, loadSharedProperty, recordPublicLead } from "@/lib/realEstate/siteService";
import { validateLeadForm } from "@/lib/realEstate/publicSite";
import { looksLikeInjectionAttempt } from "@/lib/ai/promptSafety";
import { rateLimit, getClientIp } from "@/lib/utils/rateLimit";

/**
 * Public enquiry from an agent site (`slug`) or a share link (`token`). Explicit inquiry consent is required;
 * marketing consent is separate. Stores ConsentRecord evidence (hashed IP, never the raw IP) and queues an
 * outbox event. Sends nothing to anyone.
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  if (!rateLimit(`re-lead:${ip}`, 5, 10 * 60_000).allowed) return NextResponse.json({ error: "Too many requests", code: "rate_limited" }, { status: 429 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const shared = typeof body.token === "string" ? await loadSharedProperty(body.token, false) : null;
  const siteData = !shared && typeof body.slug === "string" ? await loadPublicSite(body.slug.toLowerCase()) : null;
  const site = shared?.site ?? siteData?.site;
  if (!site) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const v = validateLeadForm(body, site.policyVersion);
  if (!v.ok) {
    // Honeypot hits get a normal-looking success so bots learn nothing.
    if (v.code === "spam") return NextResponse.json({ ok: true });
    return NextResponse.json({ error: v.code, code: v.code }, { status: 400 });
  }
  if (looksLikeInjectionAttempt(v.form.name) || (v.form.message && looksLikeInjectionAttempt(v.form.message))) {
    return NextResponse.json({ error: "invalid_content", code: "invalid_content" }, { status: 400 });
  }
  const propertyId = shared?.property.id ?? (typeof body.propertyId === "string" && siteData?.properties.some((p) => p.id === body.propertyId) ? body.propertyId : undefined);
  await recordPublicLead(site, v.form, {
    kind: shared ? "share" : "site", propertyId, shareLinkId: shared?.link.id,
    ipHash: createHash("sha256").update(`${site.businessId}:${ip}`).digest("hex").slice(0, 32), userAgent: req.headers.get("user-agent") ?? "",
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
