import crypto from "crypto";
import { prisma } from "@/lib/db/prisma";
import { getFxRates } from "@/lib/utils/currency";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";

/**
 * USDT (and other crypto) checkout through BluPay's hosted invoice page.
 *
 * Money never activates from the browser: only a signed webhook or the return
 * redirect may trigger settlement, and both re-read the invoice from BluPay's
 * API (the authoritative status) and check it belongs to this order and
 * amount before anything is granted. Secrets live only in the server env:
 * BLUPAY_API_KEY, BLUPAY_WEBHOOK_SECRET (and optional BLUPAY_SHOP_ID).
 */

const BASE = "https://blupay.me/api";
export const BLUPAY_GATEWAY = "blupay";

export function blupayConfigured() {
  return !!process.env.BLUPAY_API_KEY && !!process.env.BLUPAY_WEBHOOK_SECRET;
}

type Envelope<T> = { error: boolean; number: number; message: T | string };
export type BlupayInvoice = { link: string; status: string; orderId?: string | null; currencyAmount: string; currencySymbol: string; paymentUrl?: string; isSandbox?: boolean };

async function call<T>(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const key = process.env.BLUPAY_API_KEY;
  if (!key) throw new Error("BLUPAY_NOT_CONFIGURED");
  const headers: Record<string, string> = { Accept: "application/json", "X-API-Key": key };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  const res = await fetch(BASE + path, { method: init.method || "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), redirect: "manual", signal: AbortSignal.timeout(15000), cache: "no-store" });
  const data = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || !data || data.error) throw new Error(`BLUPAY_${res.status}: ${data && typeof data.message === "string" ? data.message : "request failed"}`);
  return data.message as T;
}

const LINK = /^[A-Za-z0-9_-]{6,40}$/;
export function getInvoice(link: string) {
  if (!LINK.test(link)) throw new Error("BLUPAY_BAD_LINK");
  return call<BlupayInvoice>(`/v1/invoices/${encodeURIComponent(link)}/`);
}

/** The order's price as BluPay should quote it: the order's own currency, or US dollars when BluPay doesn't price in it. */
export async function invoiceAmount(p: { amount: number; transferCurrency: string | null; transferMinor: number | null }, forceUsd = false): Promise<{ currencyAmount: string; currencySymbol: string }> {
  const cur = p.transferCurrency === "IRR" ? "IRT" : p.transferCurrency || "USD";
  const value = cur === "IRT" ? p.amount : (p.transferMinor || 0) / 100;
  // BluPay prices in USD, EUR and IRT (not TRY): anything else is quoted in dollars.
  if (!["USD", "EUR", "IRT"].includes(cur)) forceUsd = true;
  if (!forceUsd || cur === "USD") return { currencyAmount: cur === "IRT" ? String(Math.round(value)) : value.toFixed(2), currencySymbol: cur };
  const rates = await getFxRates();
  const perUsd = cur === "IRT" ? rates.usdToToman : cur === "TRY" ? rates.usdToTry : cur === "EUR" ? rates.usdToEur : NaN;
  const usd = value / perUsd;
  if (!Number.isFinite(usd) || usd <= 0) throw new Error("BLUPAY_NO_RATE");
  return { currencyAmount: (Math.ceil(usd * 100) / 100).toFixed(2), currencySymbol: "USD" };
}

/**
 * Opens (or reuses) a BluPay invoice for a pending order and switches the order to the blupay
 * gateway. The invoice link is stored as the order's authority and its exact price in
 * bankSnapshot, so settlement can check both.
 */
export async function startBlupayCheckout(paymentId: string): Promise<{ paymentUrl: string }> {
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p || p.status !== "PENDING") throw new Error("NOT_PAYABLE");
  if (p.gateway === BLUPAY_GATEWAY && p.authority) {
    const snap = JSON.parse(p.bankSnapshot || "{}");
    if (snap.paymentUrl) return { paymentUrl: snap.paymentUrl };
  }
  if (p.receiptAt) throw new Error("RECEIPT_ALREADY_SENT");
  const app = publicAppUrl();
  const returnUrl = new URL("/api/payment/blupay/return", app); returnUrl.searchParams.set("paymentId", p.id);
  const create = (price: { currencyAmount: string; currencySymbol: string }) => call<BlupayInvoice>("/v1/invoices/", {
    method: "POST",
    idempotencyKey: `aifekr-${p.id}-${price.currencySymbol}`,
    body: {
      ...price,
      ...(process.env.BLUPAY_SHOP_ID ? { shopId: process.env.BLUPAY_SHOP_ID } : {}),
      orderId: p.id,
      orderDescription: `AIFekr ${p.plan}`,
      redirectUrl: returnUrl.toString(),
      webhookUrl: new URL("/api/webhooks/blupay", app).toString(),
      timeForPayment: 60,
    },
  });
  let price = await invoiceAmount(p);
  let invoice: BlupayInvoice;
  try { invoice = await create(price); }
  catch (e) {
    // A currency BluPay doesn't price in (400) falls back to the dollar value of the same order.
    if (price.currencySymbol === "USD" || !(e instanceof Error) || !e.message.startsWith("BLUPAY_400")) throw e;
    price = await invoiceAmount(p, true);
    invoice = await create(price);
  }
  if (!invoice.link || !invoice.paymentUrl) throw new Error("BLUPAY_BAD_RESPONSE");
  const claimed = await prisma.payment.updateMany({
    where: { id: p.id, status: "PENDING", receiptAt: null },
    data: { gateway: BLUPAY_GATEWAY, authority: invoice.link, bankSnapshot: JSON.stringify({ paymentUrl: invoice.paymentUrl, invoice: invoice.link, currencyAmount: price.currencyAmount, currencySymbol: price.currencySymbol, previousGateway: p.gateway }) },
  });
  if (!claimed.count) throw new Error("NOT_PAYABLE");
  return { paymentUrl: invoice.paymentUrl };
}

/** Whether an invoice read from BluPay pays exactly this order. */
export function invoiceMatches(p: { id: string; authority: string | null; bankSnapshot: string | null }, inv: BlupayInvoice) {
  let snap: { currencyAmount?: string; currencySymbol?: string } = {};
  try { snap = JSON.parse(p.bankSnapshot || "{}"); } catch {}
  return inv.link === p.authority && (inv.orderId == null || inv.orderId === p.id) && !!snap.currencySymbol && inv.currencySymbol === snap.currencySymbol && Number(inv.currencyAmount) === Number(snap.currencyAmount) && (!inv.isSandbox || process.env.BLUPAY_ALLOW_SANDBOX === "true");
}

/** Webhook check: HMAC-SHA256(secret, timestamp + raw body) as hex, within five minutes. */
export function verifyBlupaySignature(rawBody: string, timestamp: string | null, signature: string | null, now = Date.now()): boolean {
  const secret = process.env.BLUPAY_WEBHOOK_SECRET;
  if (!secret || !timestamp || !signature || !/^[0-9]{10,16}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const ms = timestamp.length <= 10 ? Number(timestamp) * 1000 : Number(timestamp);
  if (Math.abs(now - ms) > 300_000) return false;
  const expected = crypto.createHmac("sha256", secret).update(timestamp).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
