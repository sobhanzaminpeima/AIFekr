export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { TAX_PACKS, missingRates, packFor } from "@/lib/accounting/taxPacks";

export async function GET(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  return NextResponse.json({ packs: TAX_PACKS });
}

/** Adds a country's VAT rates that this workspace does not have yet. A pack's default only becomes the workspace default if it has none. */
export async function POST(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  const pack = packFor(String(b.country || ""));
  if (!pack) return fail("Unknown country");
  const scope = { workspaceUserId: a.scope.workspaceUserId, ...(a.scope.businessId ? { businessId: a.scope.businessId } : {}) };
  const existing = await prisma.accountingTaxRate.findMany({ where: scope });
  const hasDefault = existing.some((e) => e.isDefault);
  const add = missingRates(pack, existing, a.lang);
  if (add.length) await prisma.accountingTaxRate.createMany({ data: add.map((r) => ({ ...scope, businessId: a.scope.businessId, name: r.name, ratePercent: r.ratePercent, isDefault: r.isDefault && !hasDefault })) });
  const taxRates = await prisma.accountingTaxRate.findMany({ where: scope, orderBy: { ratePercent: "asc" } });
  return NextResponse.json({ added: add.length, taxRates });
}
