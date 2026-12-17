import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "crypto";
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
import { verifyBlupaySignature, invoiceMatches } from "./blupay";

const secret = "test-secret";
const sign = (ts: string, body: string) => crypto.createHmac("sha256", secret).update(ts).update(body).digest("hex");

describe("BluPay webhook signature", () => {
  beforeEach(() => { process.env.BLUPAY_WEBHOOK_SECRET = secret; });
  const now = 1_800_000_000_000;
  const body = '{"event_id":"evt_1","data":{"order_id":"p1"}}';
  it("accepts a fresh, correctly signed body", () => {
    const ts = String(now - 1000);
    expect(verifyBlupaySignature(body, ts, sign(ts, body), now)).toBe(true);
  });
  it("rejects a changed body, a stale timestamp and a malformed signature", () => {
    const ts = String(now);
    expect(verifyBlupaySignature(body + " ", ts, sign(ts, body), now)).toBe(false);
    const old = String(now - 301_000);
    expect(verifyBlupaySignature(body, old, sign(old, body), now)).toBe(false);
    expect(verifyBlupaySignature(body, ts, "abc", now)).toBe(false);
    expect(verifyBlupaySignature(body, null, sign(ts, body), now)).toBe(false);
  });
  it("fails closed without a secret", () => {
    delete process.env.BLUPAY_WEBHOOK_SECRET;
    const ts = String(now);
    expect(verifyBlupaySignature(body, ts, sign(ts, body), now)).toBe(false);
  });
});

describe("invoiceMatches", () => {
  const p = { id: "p1", authority: "abcDEF123456", bankSnapshot: JSON.stringify({ currencyAmount: "29.00", currencySymbol: "USD" }) };
  const inv = { link: "abcDEF123456", status: "Paid", orderId: "p1", currencyAmount: "29", currencySymbol: "USD", isSandbox: false };
  it("matches only the same invoice, order and price", () => {
    expect(invoiceMatches(p, inv)).toBe(true);
    expect(invoiceMatches(p, { ...inv, currencyAmount: "1.00" })).toBe(false);
    expect(invoiceMatches(p, { ...inv, orderId: "other" })).toBe(false);
    expect(invoiceMatches(p, { ...inv, link: "zzzzzzzzzzzz" })).toBe(false);
    expect(invoiceMatches(p, { ...inv, isSandbox: true })).toBe(false);
  });
});
