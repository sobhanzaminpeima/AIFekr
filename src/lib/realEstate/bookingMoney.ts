/**
 * Money on a short-term rental booking, and reading platform payout exports.
 *
 * Accounting meaning (also used by the owner statement):
 *  - grossAmount: accommodation charged to the guest, without cleaning fee and taxes -> income
 *  - cleaningFee: cleaning charged to the guest -> income
 *  - platformFee: the platform's commission -> expense of the stay
 *  - taxAmount: occupancy/tourist tax collected for the authorities -> pass-through, not income
 *  - securityDeposit: held for the guest -> liability, not income
 *  - payoutAmount: what the platform actually paid out (used when gross is unknown)
 */

export const BOOKING_MONEY_FIELDS = ["grossAmount", "platformFee", "cleaningFee", "taxAmount", "securityDeposit", "payoutAmount"] as const;
export type BookingMoneyField = (typeof BOOKING_MONEY_FIELDS)[number];
export type BookingMoney = Partial<Record<BookingMoneyField, number | null>> & { currency?: string | null; externalRef?: string | null };

const CURRENCIES = new Set(["IRT", "IRR", "USD", "EUR", "GBP", "TRY", "AED", "CAD", "AUD"]);
const MAX = 1e13;

/** Validates money fields from a request body. Absent keys stay absent (PATCH keeps them);
 *  null or "" clears a value. Returns an error key on bad input. */
export function readBookingMoney(body: Record<string, unknown>): { ok: true; data: BookingMoney } | { ok: false; field: string } {
  const data: BookingMoney = {};
  for (const key of BOOKING_MONEY_FIELDS) {
    if (!(key in body)) continue;
    const raw = body[key];
    if (raw === null || raw === "") { data[key] = null; continue; }
    const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0 || n > MAX) return { ok: false, field: key };
    data[key] = Math.round(n * 100) / 100;
  }
  if ("currency" in body) {
    const c = body.currency == null || body.currency === "" ? null : String(body.currency).toUpperCase();
    if (c && !CURRENCIES.has(c)) return { ok: false, field: "currency" };
    data.currency = c;
  }
  if ("externalRef" in body) {
    const r = body.externalRef == null ? "" : String(body.externalRef).trim();
    if (r.length > 80) return { ok: false, field: "externalRef" };
    data.externalRef = r || null;
  }
  return { ok: true, data };
}

export type StayMoney = { grossAmount: number | null; platformFee: number | null; cleaningFee: number | null; payoutAmount: number | null };

/**
 * The owner-statement lines of one booking for the part of the stay inside a month.
 * Amounts are split by nights so a stay crossing a month boundary is not counted twice.
 * Taxes and deposits never become lines: they are not the owner's money.
 */
export function stayLines(b: StayMoney, nightsInMonth: number, totalNights: number, nightlyPrice: number) {
  const share = totalNights > 0 ? nightsInMonth / totalNights : 0;
  const part = (v: number) => Math.round(v * share * 100) / 100;
  const lines: { kind: "income" | "expense"; what: "stay" | "net_payout" | "estimate" | "cleaning" | "platform_fee"; amount: number }[] = [];
  if (b.grossAmount != null) {
    lines.push({ kind: "income", what: "stay", amount: part(b.grossAmount) });
    if (b.cleaningFee) lines.push({ kind: "income", what: "cleaning", amount: part(b.cleaningFee) });
    if (b.platformFee) lines.push({ kind: "expense", what: "platform_fee", amount: part(b.platformFee) });
  } else if (b.payoutAmount != null) {
    // Only the net payout is known: it already has the platform fee taken off.
    lines.push({ kind: "income", what: "net_payout", amount: part(b.payoutAmount) });
  } else {
    lines.push({ kind: "income", what: "estimate", amount: nightsInMonth * nightlyPrice });
    if (b.cleaningFee) lines.push({ kind: "income", what: "cleaning", amount: part(b.cleaningFee) });
    if (b.platformFee) lines.push({ kind: "expense", what: "platform_fee", amount: part(b.platformFee) });
  }
  return lines.filter((l) => l.amount > 0);
}

// ---------------------------------------------------------------------------------------------
// Payout / reservation exports (CSV) from Airbnb and Booking.com.

/** RFC 4180-ish CSV: quotes, escaped quotes, commas/newlines inside quotes, ; or tab separators. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].map((c) => [c, firstLine.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const norm = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Header names seen in Airbnb "transaction history"/reservations and Booking.com reservation exports. */
const HEADERS: Record<string, string[]> = {
  ref: ["confirmation code", "reservation code", "book number", "booking number", "reservation number", "reservation id"],
  checkIn: ["start date", "check in", "arrival", "checkin"],
  checkOut: ["end date", "check out", "departure", "checkout"],
  nights: ["nights", "number of nights", "room nights"],
  guest: ["guest", "guest name", "guest names", "booker name", "guest name s"],
  listing: ["listing", "property", "property name", "unit"],
  type: ["type", "transaction type"],
  status: ["status", "reservation status"],
  gross: ["gross earnings", "price", "total price", "room revenue", "accommodation", "amount gross"],
  amount: ["amount", "earnings", "total payout"],
  payout: ["paid out", "payout", "payout amount", "net"],
  fee: ["service fee", "host fee", "commission amount", "commission", "platform fee"],
  cleaning: ["cleaning fee", "cleaning"],
  tax: ["occupancy taxes", "occupancy tax", "city tax", "tourist tax", "taxes", "vat"],
  currency: ["currency"],
};

function num(v: string | undefined): number | null {
  if (v == null) return null;
  let t = v.replace(/[^\d.,\-]/g, "");
  if (!t) return null;
  // "1.234,56" -> 1234.56 ; "1,234.56" -> 1234.56 ; "1234,56" -> 1234.56
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
  const n = Math.abs(Number(t));
  return Number.isFinite(n) ? n : null;
}

function day(v: string | undefined): Date | null {
  if (!v) return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(s);
  // Airbnb exports MM/DD/YYYY; Booking.com uses YYYY-MM-DD. A first part > 12 can only be a day.
  if (m) { const a = +m[1], b = +m[2]; const [mo, d] = a > 12 ? [b, a] : [a, b]; return new Date(Date.UTC(+m[3], mo - 1, d)); }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

export type ImportedStay = {
  externalRef: string | null; checkIn: Date; checkOut: Date; guestName: string | null; listing: string | null;
  grossAmount: number | null; platformFee: number | null; cleaningFee: number | null; taxAmount: number | null; payoutAmount: number | null;
  currency: string | null; cancelled: boolean;
};
export type PayoutParse = { platform: "airbnb" | "booking" | "generic"; stays: ImportedStay[]; skipped: { row: number; reason: string }[]; columns: string[] };

/** Reads an export into stays. Rows that are payouts, adjustments or unreadable are reported, not guessed. */
export function parsePayoutCsv(text: string): PayoutParse {
  const rows = parseCsv(text);
  if (rows.length < 2) return { platform: "generic", stays: [], skipped: [{ row: 1, reason: "empty" }], columns: [] };
  const header = rows[0].map(norm);
  const col: Partial<Record<keyof typeof HEADERS, number>> = {};
  for (const [key, names] of Object.entries(HEADERS)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i >= 0) col[key as keyof typeof HEADERS] = i;
  }
  const platform = col.ref !== undefined && header[col.ref] === "confirmation code" ? "airbnb" : header.includes("book number") ? "booking" : "generic";
  const get = (r: string[], k: keyof typeof HEADERS) => (col[k] === undefined ? undefined : r[col[k]!]?.trim());
  const stays: ImportedStay[] = [];
  const skipped: PayoutParse["skipped"] = [];
  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const type = (get(r, "type") ?? "").toLowerCase();
    if (type && !/reservation|booking/.test(type)) { skipped.push({ row: line, reason: `type:${type}` }); return; }
    const checkIn = day(get(r, "checkIn"));
    let checkOut = day(get(r, "checkOut"));
    const nights = num(get(r, "nights"));
    if (checkIn && !checkOut && nights) checkOut = new Date(checkIn.getTime() + nights * 86400000);
    if (!checkIn || !checkOut || checkOut <= checkIn) { skipped.push({ row: line, reason: "dates" }); return; }
    const status = (get(r, "status") ?? "").toLowerCase();
    const fee = num(get(r, "fee")), cleaning = num(get(r, "cleaning")), tax = num(get(r, "tax"));
    let gross = num(get(r, "gross"));
    let payout = num(get(r, "payout")) ?? null;
    const amount = num(get(r, "amount"));
    // Airbnb's "Amount" is the host's net for the reservation; "Gross earnings" includes cleaning.
    if (platform === "airbnb") {
      if (payout == null && amount != null) payout = amount;
      if (gross != null && cleaning) gross = Math.max(0, gross - cleaning);
    } else if (gross == null && amount != null) gross = amount;
    stays.push({
      externalRef: get(r, "ref") || null, checkIn, checkOut,
      guestName: (get(r, "guest") || "").slice(0, 120) || null, listing: (get(r, "listing") || "").slice(0, 200) || null,
      grossAmount: gross, platformFee: fee, cleaningFee: cleaning, taxAmount: tax, payoutAmount: payout,
      currency: (get(r, "currency") || "").toUpperCase().slice(0, 3) || null,
      cancelled: /cancel/.test(status),
    });
  });
  return { platform, stays, skipped, columns: rows[0] };
}
