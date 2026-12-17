export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { getProfitAndLoss } from "@/lib/accounting/reports";
import { ledgerCurrency, toLedger } from "@/lib/accounting/ledgerCurrency";
import { toDate } from "@/lib/inventory/purchases";
import { cents } from "@/lib/crm/invoiceMoney";

/**
 * Every branch (business) the owner runs, side by side for one period: revenue, costs and profit in the
 * branch's own books currency, plus a consolidated total converted into one reporting currency.
 */
export async function GET(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const sp = req.nextUrl.searchParams;
  const now = new Date();
  const from = toDate(sp.get("from") || "") || new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const to = toDate(sp.get("to") || "") || now;
  if (from > to) return fail("from must be before to");
  const ws = a.scope.workspaceUserId;
  const businesses = await prisma.businessWorkspace.findMany({ where: { organization: { ownerId: ws }, status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, currency: true, country: true } });
  const reportCurrency = (sp.get("currency") || (await ledgerCurrency(ws, a.scope.businessId))).toUpperCase();

  const rows: { id: string; name: string; country: string | null; currency: string; revenue: number; expenses: number; profit: number; margin: number | null; inReport: { revenue: number; expenses: number; profit: number } | null; topCosts: { code: string; name: string; amount: number }[] }[] = [];
  let missingRate = false;
  for (const b of businesses) {
    const pl = await getProfitAndLoss(ws, from, to, b.id);
    const books = await ledgerCurrency(ws, b.id);
    const conv = await toLedger(1, books, reportCurrency);
    if (!conv) missingRate = true;
    const k = conv?.value ?? null;
    rows.push({
      id: b.id, name: b.name, country: b.country, currency: books,
      revenue: pl.revenueTotal, expenses: pl.expenseTotal, profit: pl.netProfit,
      margin: pl.revenueTotal > 0 ? Math.round((pl.netProfit / pl.revenueTotal) * 1000) / 10 : null,
      inReport: k === null ? null : { revenue: cents(pl.revenueTotal * k), expenses: cents(pl.expenseTotal * k), profit: cents(pl.netProfit * k) },
      topCosts: pl.expenseByAccount.sort((x, y) => y.amount - x.amount).slice(0, 3).map((e) => ({ code: e.code, name: a.lang === "fa" ? e.name : e.nameEn || e.name, amount: e.amount })),
    });
  }
  const sum = (f: "revenue" | "expenses" | "profit") => cents(rows.reduce((s, r) => s + (r.inReport?.[f] ?? 0), 0));
  return NextResponse.json({ from, to, reportCurrency, branches: rows, total: { revenue: sum("revenue"), expenses: sum("expenses"), profit: sum("profit") }, missingRate });
}
