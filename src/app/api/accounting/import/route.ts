export const dynamic = "force-dynamic";

import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { tri } from "@/lib/i18n/tri";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { openingLines, parseTable, previewAccounts, previewItems, previewParties, type AccountRow, type AccountType } from "@/lib/accounting/importer";
import { ensureDefaultChartOfAccounts } from "@/lib/accounting/chartOfAccounts";
import { postJournalEntry } from "@/lib/accounting/ledger";
import { applyMovement, postMovements } from "@/lib/inventory/stock";

const TYPES: AccountType[] = ["asset", "liability", "equity", "revenue", "expense"];
const MAX_TEXT = 2_000_000;

/**
 * Import from Holoo / Sepidar / Excel. action "preview" only reads; action "apply" writes what the user
 * confirmed. Accounts become one balanced opening entry (the difference goes to 3900), keyed by a hash
 * of the confirmed rows, so applying the same file twice posts once.
 */
export async function POST(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  const kind = b.kind === "parties" || b.kind === "items" ? b.kind : b.kind === "accounts" ? "accounts" : null;
  if (!kind) return fail("kind must be accounts, parties or items");
  const text = typeof b.text === "string" ? b.text : "";
  if (!text.trim()) return fail(tri(a.lang, "متنی برای ورود نیست", "Nothing to import", "Nichts zu importieren"));
  if (text.length > MAX_TEXT) return fail(tri(a.lang, "فایل خیلی بزرگ است (حداکثر ۲ مگابایت)", "File too large (2 MB max)", "Datei zu groß (max. 2 MB)"));
  const table = parseTable(text);
  if (table.length < 2) return fail(tri(a.lang, "سطر عنوان و حداقل یک سطر داده لازم است", "A header row and at least one data row are needed", "Kopfzeile und mindestens eine Datenzeile nötig"));
  if (table.length > 5001) return fail(tri(a.lang, "حداکثر ۵۰۰۰ سطر در هر بار", "At most 5,000 rows at a time", "Höchstens 5.000 Zeilen"));
  const defaultKind = b.partyKind === "supplier" ? "supplier" : "customer";
  const preview = kind === "accounts" ? previewAccounts(table) : kind === "parties" ? previewParties(table, defaultKind) : previewItems(table);
  if (b.action !== "apply") return NextResponse.json({ kind, ...preview });

  const ws = a.scope.workspaceUserId, biz = a.scope.businessId;
  const scope = { workspaceUserId: ws, ...(biz ? { businessId: biz } : {}) };

  if (kind === "accounts") {
    // The user may correct each row's account type in the preview.
    const overrides: Record<string, string> = b.types && typeof b.types === "object" ? b.types : {};
    const rows = (preview.rows as AccountRow[]).map((r) => ({ ...r, type: (TYPES.includes(overrides[r.line] as AccountType) ? overrides[r.line] : r.type) as AccountType }));
    if (!rows.length) return fail(tri(a.lang, "سطر قابل ورودی پیدا نشد", "No importable rows found", "Keine importierbaren Zeilen"));
    await ensureDefaultChartOfAccounts(ws, biz);
    const existing = await prisma.accountingAccount.findMany({ where: scope, select: { code: true, name: true } });
    const byCode = new Map(existing.map((e) => [e.code, e.name]));
    const mapped: { code: string; debit: number; credit: number }[] = [];
    let created = 0;
    for (const r of rows) {
      let code = (r.code || "").slice(0, 30);
      // Same account already there (imported earlier, possibly under a "-imp" code): reuse it.
      const stem = code || "IMP";
      const same = [...byCode].find(([c, n]) => n === r.name && (c === code || c.startsWith(`${stem}-imp`)));
      if (same) { mapped.push({ code: same[0], debit: r.debit, credit: r.credit }); continue; }
      if (!code || byCode.has(code)) code = `${stem}-imp`;
      let n = 1; const baseCode = code;
      while (byCode.has(code)) code = `${baseCode}${++n}`;
      await prisma.accountingAccount.create({ data: { workspaceUserId: ws, businessId: biz ?? undefined, code, name: r.name, nameEn: r.name, type: r.type, isSystem: false } });
      byCode.set(code, r.name); created++;
      mapped.push({ code, debit: r.debit, credit: r.credit });
    }
    const { lines, difference } = openingLines(mapped);
    const hash = createHash("sha256").update(JSON.stringify(mapped)).digest("hex").slice(0, 24);
    const date = typeof b.date === "string" && !isNaN(new Date(b.date).getTime()) ? new Date(b.date) : new Date();
    try {
      await postJournalEntry({ workspaceUserId: ws, businessId: biz ?? undefined, postedBy: a.user.id, entryDate: date, memo: "Opening balances imported", sourceRef: `import:opening:${hash}`, lines });
    } catch (e) {
      return fail(tri(a.lang, `حساب‌ها ساخته شدند ولی سند افتتاحیه ثبت نشد: ${(e as Error).message}`, `Accounts created, but the opening entry failed: ${(e as Error).message}`, `Konten angelegt, Eröffnungsbuchung fehlgeschlagen: ${(e as Error).message}`), 409);
    }
    return NextResponse.json({ applied: rows.length, accountsCreated: created, difference, skipped: preview.skipped });
  }

  if (kind === "parties") {
    let customers = 0, suppliers = 0, existed = 0;
    for (const r of preview.rows as { name: string; phone: string | null; email: string | null; kind: string }[]) {
      if (r.kind === "supplier") {
        const dup = await prisma.accountingVendor.findFirst({ where: { ...scope, OR: [{ name: r.name }, ...(r.phone ? [{ phone: r.phone }] : [])] } });
        if (dup) { existed++; continue; }
        await prisma.accountingVendor.create({ data: { workspaceUserId: ws, businessId: biz ?? undefined, name: r.name, phone: r.phone, email: r.email, notes: "Imported" } });
        suppliers++;
      } else {
        const dup = await prisma.crmContact.findFirst({ where: { userId: ws, OR: [{ name: r.name }, ...(r.phone ? [{ phone: r.phone }] : [])] } });
        if (dup) { existed++; continue; }
        await prisma.crmContact.create({ data: { userId: ws, ...(biz ? { businessId: biz } : {}), name: r.name, phone: r.phone, email: r.email, source: "import" } });
        customers++;
      }
    }
    return NextResponse.json({ customers, suppliers, existed, skipped: preview.skipped });
  }

  // Items: products with stock tracking; counted stock enters at its cost. postValue=false when the
  // accounts import already carried the inventory balance, so stock is not valued twice.
  const postValue = b.postValue !== false;
  let createdItems = 0, updated = 0;
  const moved = [];
  for (const r of preview.rows as { code: string | null; name: string; unit: string | null; qty: number; cost: number; price: number | null }[]) {
    let p = await prisma.crmProduct.findFirst({ where: { userId: ws, ...(biz ? { businessId: biz } : {}), OR: [{ name: r.name }, ...(r.code ? [{ sku: r.code }] : [])] } });
    if (p) { if (!p.trackStock) p = await prisma.crmProduct.update({ where: { id: p.id }, data: { trackStock: true } }); updated++; }
    else { p = await prisma.crmProduct.create({ data: { userId: ws, ...(biz ? { businessId: biz } : {}), name: r.name, sku: r.code || undefined, unit: r.unit || undefined, price: r.price ?? 0, trackStock: true } }); createdItems++; }
    if (r.qty > 0) {
      const productId = p.id;
      const m = await prisma.$transaction((tx) => applyMovement(tx, a.scope, { productId, quantity: r.qty, unitCost: r.cost, type: "opening", note: "Imported", createdBy: a.user.id }));
      moved.push(m);
    }
  }
  const ok = postValue ? await postMovements(a.scope, moved, "Opening stock imported") : true;
  return NextResponse.json({ created: createdItems, updated, stockLines: moved.length, ledgerWarning: ok ? null : "ledger", skipped: preview.skipped });
}
