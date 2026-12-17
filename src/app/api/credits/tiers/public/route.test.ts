import { expect, it, vi } from "vitest";
vi.mock("@/lib/db/prisma", () => ({ prisma: { creditPricingTier: { findMany: vi.fn(async (q: { select: Record<string, boolean> }) => { expect(Object.keys(q.select).sort()).toEqual(["badge", "creditsAmount", "discountPercent", "id", "priceToman"]); return [{ id: "t1", creditsAmount: 200, priceToman: 118000, discountPercent: 0, badge: "starter" }]; }) } } }));
vi.mock("@/lib/voice-studio/config", () => ({ voicePolicy: async () => ({ creditsPerInterval: 50, billingInterval: 30 }) }));
import { GET } from "./route";
it("lists active credit packs and the voice price without signing in", async () => {
  const res = await GET();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ tiers: [{ id: "t1", creditsAmount: 200, priceToman: 118000, discountPercent: 0, badge: "starter" }], voice: { credits: 50, seconds: 30 } });
});
