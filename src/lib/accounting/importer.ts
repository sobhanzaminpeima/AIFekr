// Import from Holoo / Sepidar / Excel (finance phase 6). Those programs export reports to Excel; the user
// pastes the rows (copied straight from Excel = tab separated) or uploads a CSV. Headers are recognised in
// Persian or English, Persian digits and thousands separators are understood, and nothing is written until
// the user has seen the preview. Pure functions only; the route does the writing.
import { parseCsv } from "@/lib/utils/csv";

export type ImportKind = "accounts" | "parties" | "items";

const H: Record<string, string[]> = {
  code: ["کد", "کد حساب", "کد کالا", "کد طرف حساب", "شماره حساب", "code", "account code", "sku"],
  name: ["نام", "شرح", "عنوان", "نام حساب", "عنوان حساب", "نام کالا", "شرح کالا", "نام طرف حساب", "نام شخص", "name", "title", "account", "description", "item"],
  debit: ["بدهکار", "گردش بدهکار", "مانده بدهکار", "debit", "dr"],
  credit: ["بستانکار", "گردش بستانکار", "مانده بستانکار", "credit", "cr"],
  balance: ["مانده", "مانده حساب", "balance"],
  type: ["نوع", "ماهیت", "گروه", "type", "kind"],
  phone: ["تلفن", "موبایل", "همراه", "شماره تماس", "تلفن همراه", "phone", "mobile", "tel"],
  email: ["ایمیل", "email", "e-mail"],
  qty: ["تعداد", "موجودی", "مقدار", "مانده تعدادی", "qty", "quantity", "stock", "on hand"],
  unit: ["واحد", "واحد سنجش", "unit"],
  cost: ["بهای واحد", "قیمت خرید", "فی خرید", "نرخ خرید", "فی", "میانگین", "cost", "unit cost", "purchase price"],
  price: ["قیمت فروش", "فی فروش", "نرخ فروش", "price", "sale price"],
};

const fold = (s: string) => s.replace(/[‌\s_:.\-]+/g, " ").replace(/ي/g, "ی").replace(/ك/g, "ک").trim().toLowerCase();

/** Column index for each known field, by exact then partial header match. */
export function detectColumns(header: string[]): Partial<Record<keyof typeof H, number>> {
  const cols = header.map(fold);
  const out: Partial<Record<keyof typeof H, number>> = {};
  const taken = new Set<number>();
  for (const pass of ["exact", "partial"] as const) {
    for (const [field, names] of Object.entries(H)) {
      if (out[field as keyof typeof H] !== undefined) continue;
      const idx = cols.findIndex((c, i) => !taken.has(i) && names.some((n) => (pass === "exact" ? c === fold(n) : c.includes(fold(n)))));
      if (idx >= 0) { out[field as keyof typeof H] = idx; taken.add(idx); }
    }
  }
  return out;
}

/** "۱٬۲۵۰٫۵", "(3,000)", "1.250,00 TL" style numbers to a JS number; null when empty or unreadable. */
export function parseAmount(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s || s === "-" || s === "—") return null;
  s = s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[()\s+-]/g, "").replace(/[^\d.,٫٬]/g, "");
  s = s.replace(/٬/g, ",").replace(/٫/g, ".");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** Rows from pasted text: tab separated when copied from Excel, otherwise CSV. Blank lines dropped. */
export function parseTable(text: string): string[][] {
  const t = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  if (!t) return [];
  const rows = t.includes("\t") ? t.split("\n").map((l) => l.split("\t")) : parseCsv(t);
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c));
}

export type AccountType = "asset" | "liability" | "equity" | "revenue" | "expense";

/** Best guess of an account's nature from its name (Persian or English); the user confirms in the preview. */
export function guessAccountType(name: string, code?: string): AccountType {
  const n = fold(name);
  const has = (...w: string[]) => w.some((x) => n.includes(fold(x)));
  if (has("استهلاک انباشته", "accumulated depreciation")) return "asset";
  if (has("هزینه", "بهای تمام", "خرید", "expense", "cost of", "salary", "حقوق و دستمزد", "اجاره پرداخت")) return "expense";
  if (has("فروش", "درآمد", "revenue", "income", "sales")) return "revenue";
  if (has("سرمایه", "سود انباشته", "زیان انباشته", "اندوخته", "equity", "capital", "retained", "برداشت")) return "equity";
  if (has("پرداختنی", "بستانکاران", "وام", "تسهیلات", "پیش دریافت", "ذخیره", "payable", "loan", "liabilit", "accrued", "مالیات پرداختنی")) return "liability";
  if (has("صندوق", "بانک", "دریافتنی", "بدهکاران", "موجودی", "پیش پرداخت", "اموال", "دارایی", "ساختمان", "زمین", "وسایط", "اثاثه", "cash", "bank", "receivable", "inventory", "prepaid", "asset", "equipment")) return "asset";
  // Iranian standard charts number groups 1–2 assets, 3–4 liabilities, 5 equity, 6 revenue, 7–9 expenses.
  const first = (code || "").replace(/\D/g, "")[0];
  return first === "1" || first === "2" ? "asset" : first === "3" || first === "4" ? "liability" : first === "5" ? "equity" : first === "6" ? "revenue" : first ? "expense" : "asset";
}

export type AccountRow = { line: number; code: string; name: string; type: AccountType; debit: number; credit: number };
export type PartyRow = { line: number; name: string; phone: string | null; email: string | null; kind: "customer" | "supplier"; balance: number | null };
export type ItemRow = { line: number; code: string | null; name: string; unit: string | null; qty: number; cost: number; price: number | null };
export type Preview<T> = { rows: T[]; skipped: { line: number; reason: string }[]; columns: Record<string, string> };

function headerAndBody(table: string[][]) {
  const [header, ...body] = table;
  return { header: header || [], body, cols: detectColumns(header || []) };
}
const colNames = (header: string[], cols: Partial<Record<string, number>>) => Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, header[i!]]));

/** Trial-balance style rows: debit/credit columns, or one signed "balance" column (positive = debit). */
export function previewAccounts(table: string[][]): Preview<AccountRow> {
  const { header, body, cols } = headerAndBody(table);
  const rows: AccountRow[] = [], skipped: { line: number; reason: string }[] = [];
  if (cols.name === undefined) return { rows, skipped: [{ line: 1, reason: "no name column" }], columns: colNames(header, cols) };
  body.forEach((r, i) => {
    const line = i + 2;
    const name = (r[cols.name!] || "").trim();
    if (!name || /^(جمع|total|مجموع)/i.test(name)) return skipped.push({ line, reason: "total or empty row" }) as unknown as void;
    let debit = cols.debit !== undefined ? parseAmount(r[cols.debit]) ?? 0 : 0;
    let credit = cols.credit !== undefined ? parseAmount(r[cols.credit]) ?? 0 : 0;
    if (cols.debit === undefined && cols.credit === undefined && cols.balance !== undefined) {
      const b = parseAmount(r[cols.balance]) ?? 0;
      debit = b > 0 ? b : 0; credit = b < 0 ? -b : 0;
    }
    if (debit < 0) { credit += -debit; debit = 0; }
    if (credit < 0) { debit += -credit; credit = 0; }
    const net = Math.round((debit - credit) * 100) / 100;
    if (net === 0) return skipped.push({ line, reason: "zero balance" }) as unknown as void;
    const code = cols.code !== undefined ? (r[cols.code] || "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).trim() : "";
    rows.push({ line, code, name: name.slice(0, 120), type: guessAccountType(name, code), debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 });
  });
  return { rows, skipped, columns: colNames(header, cols) };
}

export function previewParties(table: string[][], defaultKind: "customer" | "supplier"): Preview<PartyRow> {
  const { header, body, cols } = headerAndBody(table);
  const rows: PartyRow[] = [], skipped: { line: number; reason: string }[] = [];
  if (cols.name === undefined) return { rows, skipped: [{ line: 1, reason: "no name column" }], columns: colNames(header, cols) };
  const seen = new Set<string>();
  body.forEach((r, i) => {
    const line = i + 2;
    const name = (r[cols.name!] || "").trim().slice(0, 120);
    if (!name || /^(جمع|total)/i.test(name)) return void skipped.push({ line, reason: "empty row" });
    const phone = cols.phone !== undefined ? (r[cols.phone] || "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[^\d+]/g, "") || null : null;
    const key = phone || fold(name);
    if (seen.has(key)) return void skipped.push({ line, reason: "duplicate" });
    seen.add(key);
    const t = cols.type !== undefined ? fold(r[cols.type] || "") : "";
    const kind = /تامین|تأمین|فروشنده|بستانکار|supplier|vendor/.test(t) ? "supplier" : /مشتری|خریدار|بدهکار|customer|client/.test(t) ? "customer" : defaultKind;
    let balance: number | null = null;
    if (cols.balance !== undefined) balance = parseAmount(r[cols.balance]);
    else if (cols.debit !== undefined || cols.credit !== undefined) balance = (parseAmount(r[cols.debit ?? -1]) ?? 0) - (parseAmount(r[cols.credit ?? -1]) ?? 0);
    const email = cols.email !== undefined ? (r[cols.email] || "").trim() || null : null;
    rows.push({ line, name, phone, email: email && /.+@.+\..+/.test(email) ? email : null, kind, balance });
  });
  return { rows, skipped, columns: colNames(header, cols) };
}

export function previewItems(table: string[][]): Preview<ItemRow> {
  const { header, body, cols } = headerAndBody(table);
  const rows: ItemRow[] = [], skipped: { line: number; reason: string }[] = [];
  if (cols.name === undefined) return { rows, skipped: [{ line: 1, reason: "no name column" }], columns: colNames(header, cols) };
  body.forEach((r, i) => {
    const line = i + 2;
    const name = (r[cols.name!] || "").trim().slice(0, 120);
    if (!name || /^(جمع|total)/i.test(name)) return void skipped.push({ line, reason: "empty row" });
    const qty = cols.qty !== undefined ? parseAmount(r[cols.qty]) ?? 0 : 0;
    const cost = cols.cost !== undefined ? parseAmount(r[cols.cost]) ?? 0 : 0;
    if (qty < 0) return void skipped.push({ line, reason: "negative stock" });
    if (qty > 0 && cost <= 0) return void skipped.push({ line, reason: "stock without a unit cost" });
    rows.push({ line, code: cols.code !== undefined ? (r[cols.code] || "").trim() || null : null, name, unit: cols.unit !== undefined ? (r[cols.unit] || "").trim() || null : null, qty, cost, price: cols.price !== undefined ? parseAmount(r[cols.price]) : null });
  });
  return { rows, skipped, columns: colNames(header, cols) };
}

/** Opening entry for imported balances: each account's net balance, the difference to Opening Balance Equity (3900) so it always balances. */
export function openingLines(rows: { code: string; debit: number; credit: number }[]) {
  const lines = rows.filter((r) => r.debit || r.credit).map((r) => ({ accountCode: r.code, ...(r.debit ? { debit: r.debit } : { credit: r.credit }) }));
  const d = Math.round(rows.reduce((s, r) => s + r.debit - r.credit, 0) * 100) / 100;
  if (d > 0) lines.push({ accountCode: "3900", credit: d });
  if (d < 0) lines.push({ accountCode: "3900", debit: -d });
  return { lines, difference: d };
}
