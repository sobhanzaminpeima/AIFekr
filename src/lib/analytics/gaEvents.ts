/**
 * Maps verified first-party records (GrowthEvent, Payment) to the GA4 events
 * the browser forwards with gtag. Only allowlisted names and low-cardinality,
 * non-personal parameters leave the server: no prompts, emails, phone numbers,
 * card data or free text. Money is sent in an ISO 4217 currency in major units.
 */

export type GaEvent = { key: string; name: string; params: Record<string, string | number | GaItem[]> };
export type GaItem = { item_id: string; item_name: string; item_category: string; price: number; quantity: number };

/** Internal GrowthEvent names → GA4 event names. Everything else stays first-party only. */
export const GA_EVENT_MAP: Record<string, string> = {
  user_signed_up: "sign_up",
  first_value_achieved: "first_value_achieved",
};

/** Gateways that move real money. Admin/QA grants and free activations are never revenue. */
const PAID_GATEWAYS = new Set(["zarinpal", "bank_transfer", "nowpayments"]);
const ISO_MINOR_CURRENCIES = new Set(["TRY", "EUR", "USD"]);

const clean = (v: unknown, max = 40) => (typeof v === "string" ? v.replace(/[^\w\-.]/g, "").slice(0, max) : "");

export function growthToGa(row: { id: string; name: string; moduleId: string | null; metadata: string; authProvider?: string | null }): GaEvent | null {
  const name = GA_EVENT_MAP[row.name];
  if (!name) return null;
  const params: Record<string, string | number> = {};
  if (row.moduleId) params.module = clean(row.moduleId);
  if (name === "sign_up") params.method = row.authProvider === "google" ? "google" : row.authProvider === "phone" ? "phone" : "email";
  return { key: `evt:${row.id}`, name, params };
}

/**
 * A verified successful payment as a GA4 purchase. Payment.amount is stored in
 * toman (IRT); GA has no toman, so it is reported as IRR (×10). Lira/euro/dollar
 * transfers use the transferred minor units of that currency.
 */
export function paymentToGa(p: { id: string; plan: string; gateway: string; status: string; amount: number; transferMinor: number | null; transferCurrency: string | null; category?: string | null }): GaEvent | null {
  if (p.status !== "SUCCESS" || !PAID_GATEWAYS.has(p.gateway)) return null;
  let value: number, currency: string;
  if (p.transferCurrency && ISO_MINOR_CURRENCIES.has(p.transferCurrency) && (p.transferMinor ?? 0) > 0) {
    value = Math.round(p.transferMinor!) / 100;
    currency = p.transferCurrency;
  } else {
    if (!(p.amount > 0)) return null;
    value = Math.round(p.amount) * 10;
    currency = "IRR";
  }
  if (!(value > 0)) return null;
  const plan = clean(p.plan, 60) || "unknown";
  const item: GaItem = { item_id: plan, item_name: plan, item_category: clean(p.category ?? "", 30) || (plan.startsWith("CREDITS_") ? "CREDITS" : plan.split("_")[0]), price: value, quantity: 1 };
  return { key: `pay:${p.id}`, name: "purchase", params: { transaction_id: p.id, value, currency, items: [item] } };
}
