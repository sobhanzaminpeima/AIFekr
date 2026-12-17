/**
 * Real Estate OS P2 — persistence for the public agent site, share links and public enquiries.
 * Every public read re-checks: site published, business flag `realestate.site` on, listing public.
 */
import { prisma } from "@/lib/db/prisma";
import { isRealEstateFlagEnabled } from "./flags";
import { hashToken, isPublicListing, isTokenShape, projectPublicProperty, publicCatalogExtras, shareLinkState, type LeadForm } from "./publicSite";
import { tenantCatalog } from "./catalogService";

const PROPERTY_SELECT = {
  id: true, title: true, listingType: true, propertyType: true, price: true, currency: true, city: true, bedrooms: true,
  bathrooms: true, areaSqm: true, description: true, images: true, status: true, lifecycle: true, updatedAt: true, userId: true, businessId: true,
  marketCategory: true, catalogProjectId: true,
} as const;

type SelectedProperty = Parameters<typeof projectPublicProperty>[0] & { marketCategory: string | null; catalogProjectId: string | null; businessId: string | null };
/** Public projection plus, for catalog copies, that project's price list while it is still approved and visible to the business. */
async function withCatalog(businessId: string, props: SelectedProperty[]) {
  const ids = new Set(props.map((p) => p.catalogProjectId).filter(Boolean));
  const catalog = ids.size ? new Map((await tenantCatalog(businessId)).filter((c) => ids.has(c.id)).map((c) => [c.id, publicCatalogExtras(c)])) : new Map();
  return props.map((p) => ({ ...projectPublicProperty(p), marketCategory: p.marketCategory, catalog: (p.catalogProjectId && catalog.get(p.catalogProjectId)) || null }));
}

async function siteFlagOn(businessId: string) {
  const biz = await prisma.businessWorkspace.findUnique({ where: { id: businessId }, select: { organizationId: true } });
  return !!biz && (await isRealEstateFlagEnabled(biz.organizationId, "realestate.site"));
}

export const publicAgentCard = (s: { slug: string; displayName: string; bio: string | null; publicPhone: string | null; publicEmail: string | null; policyVersion: string }) =>
  ({ slug: s.slug, displayName: s.displayName, bio: s.bio, phone: s.publicPhone, email: s.publicEmail, policyVersion: s.policyVersion });

/** Published site + its public listings, or null (unknown slug, unpublished, or flag off all look the same). */
export async function loadPublicSite(slug: string) {
  const site = await prisma.agentSite.findUnique({ where: { slug } });
  if (!site?.published || !(await siteFlagOn(site.businessId))) return null;
  const props = await prisma.property.findMany({
    where: { businessId: site.businessId, userId: site.ownerUserId, lifecycle: "published", status: "available" },
    select: PROPERTY_SELECT, orderBy: { updatedAt: "desc" }, take: 100,
  });
  return { site, agent: publicAgentCard(site), properties: await withCatalog(site.businessId, props) };
}

/** Resolves an opaque share token to a public listing. Counts the view only when served. */
export async function loadSharedProperty(token: string, countView = true) {
  if (!isTokenShape(token)) return null;
  const link = await prisma.propertyShareLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!link || shareLinkState(link) !== "active") return null;
  const site = await prisma.agentSite.findUnique({ where: { businessId: link.businessId } });
  if (!site || !(await siteFlagOn(link.businessId))) return null;
  const p = await prisma.property.findFirst({ where: { id: link.propertyId, businessId: link.businessId }, select: PROPERTY_SELECT });
  if (!p || !isPublicListing(p)) return null;
  if (countView) await prisma.propertyShareLink.update({ where: { id: link.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } });
  return { link, site, agent: publicAgentCard(site), property: (await withCatalog(link.businessId, [p]))[0] };
}

/**
 * Records a public enquiry in the site owner's CRM: reuses a contact with the same phone/email in that business,
 * writes one ConsentRecord per granted purpose (with evidence), and queues an outbox event for notification.
 * Never sends any message itself.
 */
export async function recordPublicLead(
  site: { businessId: string; ownerUserId: string; slug: string },
  form: LeadForm,
  origin: { kind: "site" | "share"; propertyId?: string; shareLinkId?: string; ipHash: string; userAgent: string },
) {
  return prisma.$transaction(async (tx) => {
    const scope = { userId: site.ownerUserId, businessId: site.businessId };
    const or = [form.phone ? { phone: form.phone } : null, form.email ? { email: form.email } : null].filter(Boolean) as object[];
    const existing = await tx.crmContact.findFirst({ where: { ...scope, OR: or } });
    const sourceDetails = JSON.stringify({ via: origin.kind, slug: site.slug, propertyId: origin.propertyId ?? null, shareLinkId: origin.shareLinkId ?? null });
    const contact = existing ?? await tx.crmContact.create({
      data: { ...scope, name: form.name, phone: form.phone, email: form.email, status: "lead", source: "public_form", sourceDetails, notes: form.message ?? undefined },
    });
    const evidence = JSON.stringify({ form: origin.kind, slug: site.slug, propertyId: origin.propertyId ?? null, ipHash: origin.ipHash, userAgent: origin.userAgent.slice(0, 200) });
    const channel = form.phone ? "phone" : "email";
    const consents = [{ purpose: "inquiry" }, ...(form.consentMarketing ? [{ purpose: "marketing" }] : [])];
    for (const c of consents) {
      await tx.consentRecord.create({ data: { businessId: site.businessId, crmContactId: contact.id, channel, purpose: c.purpose, status: "granted", policyVersion: form.policyVersion, source: "public_form", evidence } });
    }
    // Canonical inbox: one web_form conversation per contact; the enquiry is an inbound message.
    const conv = await tx.inboxConversation.upsert({
      where: { businessId_crmContactId_channel: { businessId: site.businessId, crmContactId: contact.id, channel: "web_form" } },
      create: { businessId: site.businessId, ownerUserId: site.ownerUserId, crmContactId: contact.id, channel: "web_form", unread: 1 },
      update: { unread: { increment: 1 }, status: "open", lastMessageAt: new Date() },
    });
    await tx.inboxMessage.create({ data: { conversationId: conv.id, direction: "in", status: "received", body: form.message ?? "" } });
    const event = await tx.outboxEvent.create({
      data: {
        businessId: site.businessId, topic: "realestate.lead.public",
        payload: JSON.stringify({ contactId: contact.id, conversationId: conv.id, ownerUserId: site.ownerUserId, existing: !!existing, propertyId: origin.propertyId ?? null }),
        idempotencyKey: `public-lead:${contact.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      },
    });
    return { contactId: contact.id, existing: !!existing, eventId: event.id };
  });
}
