// Host assistant: turns a manager's free text ("for Caesar 12, electricity 40 GBP, cleaning 25")
// and/or a receipt photo into proposed expenses and bookings. Nothing is written here:
// the caller shows the proposal, the manager edits it and only then /apply records it.

export const HOST_EXPENSE_CODES: Record<string, string> = {
  "5300": "قبض برق / آب / گاز",
  "5310": "اینترنت",
  "5320": "شارژ ساختمان (service charge)",
  "5400": "نظافت و لاندری",
  "5410": "تعمیرات و نگهداری",
  "5420": "اقلام مصرفی مهمان",
  "5900": "سایر هزینه‌ها",
};

const CURRENCIES = new Set(["GBP", "EUR", "USD", "TRY", "IRT"]);

export type PropertyRef = { id: string; title: string; address?: string | null };

export type ProposedExpense = {
  propertyId: string | null;
  propertyHint: string;
  accountCode: string;
  amount: number;
  currency: string;
  description: string;
  date: string;
};

export type ProposedBooking = {
  propertyId: string | null;
  propertyHint: string;
  guestName: string;
  guestPhone: string | null;
  guestCount: number | null;
  checkIn: string;
  checkOut: string;
  grossAmount: number | null;
  platformFee: number | null;
  cleaningFee: number | null;
  currency: string;
  notes: string;
};

export type HostProposal = { expenses: ProposedExpense[]; bookings: ProposedBooking[]; questions: string[] };

export function buildHostPrompt(properties: PropertyRef[], today: string, defaultCurrency: string): string {
  const list = properties.map((p) => `- ${p.title}${p.address ? ` (${p.address})` : ""}`).join("\n");
  const codes = Object.entries(HOST_EXPENSE_CODES).map(([c, n]) => `${c} = ${n}`).join("\n");
  return `You are the bookkeeping assistant of a short-term-rental (Airbnb) manager. Read the manager's note (Persian, English or Turkish) and/or the receipt image and extract every expense and every guest booking.
Today is ${today}. Default currency: ${defaultCurrency}. Allowed currencies: GBP, EUR, USD, TRY, IRT.
The manager's units:
${list || "(none)"}
Expense account codes:
${codes}
Rules:
- propertyHint: copy the unit name exactly as it appears in the list above; empty string if the expense is general / not for one unit.
- One cost per expense item; never invent amounts. If a figure is missing, skip the item and add a short question in Persian to "questions".
- Relative dates ("yesterday", "دیروز", "last Monday") are resolved against today. Dates are YYYY-MM-DD.
- Bookings need checkIn and checkOut; "3 nights from 12 Dec" means checkOut = 15 Dec.
- grossAmount = what the guest paid in total, if stated.
Answer with JSON only, no prose:
{"expenses":[{"propertyHint":"","accountCode":"5300","amount":0,"currency":"GBP","description":"","date":"YYYY-MM-DD"}],
 "bookings":[{"propertyHint":"","guestName":"","guestPhone":null,"guestCount":null,"checkIn":"YYYY-MM-DD","checkOut":"YYYY-MM-DD","grossAmount":null,"platformFee":null,"cleaningFee":null,"currency":"GBP","notes":""}],
 "questions":[]}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Best unit for a hint: exact title, then containment, then most shared words (digits count double so "Caesar 12" beats "Caesar 15"). */
export function matchProperty(hint: string, properties: PropertyRef[]): string | null {
  const h = norm(hint || "");
  if (!h) return null;
  const exact = properties.find((p) => norm(p.title) === h);
  if (exact) return exact.id;
  const contains = properties.filter((p) => norm(p.title).includes(h) || h.includes(norm(p.title)));
  if (contains.length === 1) return contains[0].id;
  const words = h.split(" ");
  let best: { id: string; score: number } | null = null;
  let tie = false;
  for (const p of properties) {
    const pw = new Set(norm(`${p.title} ${p.address || ""}`).split(" "));
    const score = words.reduce((s, w) => s + (pw.has(w) ? (/^\d+$/.test(w) ? 2 : 1) : 0), 0);
    if (!score) continue;
    if (!best || score > best.score) { best = { id: p.id, score }; tie = false; }
    else if (score === best.score) tie = true;
  }
  return best && !tie ? best.id : null;
}

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s).getTime());
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) / 100 : null;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cur = (v: unknown, fallback: string) => {
  const c = typeof v === "string" ? v.toUpperCase() : "";
  return CURRENCIES.has(c) ? c : fallback;
};

/** Pulls the JSON object out of a model answer (tolerates ```json fences and prose around it). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

/** Validates the model output into a safe proposal; drops anything unusable rather than guessing. */
export function normalizeProposal(raw: unknown, properties: PropertyRef[], today: string, defaultCurrency: string): HostProposal {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.slice(0, 50) : []);
  const owned = new Set(properties.map((p) => p.id));
  // A unit the manager picked wins over the hint ("" = general); an id outside the workspace is ignored.
  const unit = (row: Record<string, unknown>, hint: string) =>
    typeof row.propertyId === "string" ? (owned.has(row.propertyId) ? row.propertyId : null) : matchProperty(hint, properties);
  const expenses: ProposedExpense[] = [];
  for (const e of arr(r.expenses) as Record<string, unknown>[]) {
    const amount = num(e?.amount);
    if (!amount) continue;
    const hint = str(e.propertyHint, 120);
    const code = String(e.accountCode || "");
    expenses.push({
      propertyId: unit(e, hint),
      propertyHint: hint,
      accountCode: HOST_EXPENSE_CODES[code] ? code : "5900",
      amount,
      currency: cur(e.currency, defaultCurrency),
      description: str(e.description, 300) || HOST_EXPENSE_CODES[code] || "هزینه",
      date: isDate(e.date) ? e.date : today,
    });
  }
  const bookings: ProposedBooking[] = [];
  for (const b of arr(r.bookings) as Record<string, unknown>[]) {
    if (!isDate(b?.checkIn) || !isDate(b?.checkOut) || b.checkOut <= b.checkIn) continue;
    const hint = str(b.propertyHint, 120);
    const count = num(b.guestCount);
    bookings.push({
      propertyId: unit(b, hint),
      propertyHint: hint,
      guestName: str(b.guestName, 120),
      guestPhone: str(b.guestPhone, 40) || null,
      guestCount: count !== null && Number.isInteger(count) && count <= 100 ? count : null,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      grossAmount: num(b.grossAmount),
      platformFee: num(b.platformFee),
      cleaningFee: num(b.cleaningFee),
      currency: cur(b.currency, defaultCurrency),
      notes: str(b.notes, 300),
    });
  }
  const questions = arr(r.questions).filter((q): q is string => typeof q === "string").map((q) => q.slice(0, 200)).slice(0, 10);
  return { expenses, bookings, questions };
}
