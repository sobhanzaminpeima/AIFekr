import type { Prisma } from "@prisma/client";

export const preferences = ["legalName", "registration", "taxId", "vat", "billing", "shipping",
  "registered", "operating", "financeEmail", "mobile", "whatsapp", "terms", "instructions", "footer", "days"] as const;

export async function documentProfile(db: Prisma.TransactionClient, userId: string, businessId: string | null) {
  const select = { name: true, industry: true, email: true, website: true, phone: true, logoUrl: true, documentSettings: true };
  const company = businessId
    ? await db.businessWorkspace.findUnique({ where: { id: businessId }, select })
    : await db.company.findUnique({ where: { userId }, select });
  if (!company) return {};
  const { documentSettings, ...base } = company;
  const settings: Record<string, string> = JSON.parse(documentSettings || "{}");
  return { ...base, ...settings };
}

export async function snapshot(db: Prisma.TransactionClient, userId: string, businessId: string | null, id: string) {
  const customer = await db.crmContact.findFirstOrThrow({
    where: { id, userId, businessId }, select: { name: true, company: true, phone: true, email: true },
  });
  return JSON.stringify({ company: await documentProfile(db, userId, businessId), customer });
}
