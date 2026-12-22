import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ charge: vi.fn(), upload: vi.fn(), generate: vi.fn(), create: vi.fn(), remove: vi.fn(), log: vi.fn(), order: [] as string[] }));
vi.mock("@/lib/auth/middleware", () => ({ requireAuth: async () => ({ id: "u1", plan: "PRO", credits: 1000 }), unauthorizedResponse: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/utils/featureToggles", () => ({ isFeatureEnabled: async () => true, FEATURE_DISABLED_MESSAGE: { image: "off" } }));
vi.mock("@/lib/utils/teamCredits", () => ({ getAvailableCredits: async () => 1000, chargeAndLog: m.charge }));
vi.mock("@/lib/utils/creditCosts", () => ({ getCreditCosts: async () => ({ image_standard: 5, image_hd: 10 }) }));
vi.mock("@/lib/utils/planLimits", () => ({ getLimitsForPlan: async () => ({ monthlyImages: -1 }) }));
vi.mock("@/lib/ai/qwen", () => ({ isQwenImageAvailable: true, generateImages: m.generate, generateImageFromReference: m.generate }));
vi.mock("@/lib/ai/openaiImage", () => ({ isOpenAIImageAvailable: false }));
vi.mock("@/lib/storage/r2", () => ({ uploadWithRetry: m.upload, storeRemoteFile: m.upload, getStorageKey: (_u: string, _t: string, f: string) => f }));
vi.mock("@/lib/logging/errorLog", () => ({ logError: m.log }));
vi.mock("@/lib/monitoring/providerHealth", () => ({ trackProvider: (_i: string, _n: string, call: () => unknown) => call() }));
vi.mock("@/lib/growth/generation", () => ({ withGenerationTracking: (_k: string, h: unknown) => h }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: (all: Promise<unknown>[]) => Promise.all(all), generatedImage: { create: m.create, deleteMany: m.remove } } }));
import { POST } from "./route";

const call = (count: number) => POST(new NextRequest("http://localhost/api/image/generate", { method: "POST", body: JSON.stringify({ prompt: "a cat", count }) }));
const images = (n: number) => m.generate.mockResolvedValue(Array.from({ length: n }, () => "data:image/webp;base64,AAAA"));
m.create.mockImplementation(async ({ data }: { data: { url: string } }) => { m.order.push("save"); return { id: `img-${data.url}`, ...data }; });
afterEach(() => { m.charge.mockReset(); m.upload.mockReset(); m.remove.mockClear(); m.log.mockClear(); m.order.length = 0; });

describe("an image is charged only once it is stored", () => {
  it("takes no credits when storage fails, and logs it", async () => {
    images(1); m.upload.mockRejectedValue(new Error("read ECONNRESET"));
    const res = await call(1);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("IMAGE_NOT_SAVED");
    expect(m.charge).not.toHaveBeenCalled();
    expect(m.log).toHaveBeenCalledTimes(1);
  });
  it("charges only the images that were stored", async () => {
    images(3); m.upload.mockResolvedValueOnce("https://cdn/1").mockRejectedValueOnce(new Error("reset")).mockResolvedValueOnce("https://cdn/3");
    m.charge.mockImplementation(async () => { m.order.push("charge"); return true; });
    const body = await (await call(3)).json();
    expect(body.images).toHaveLength(2);
    expect(body.credits_used).toBe(10);
    expect(m.charge.mock.calls[0][1]).toBe(10);
    expect(m.order).toEqual(["save", "save", "charge"]);
  });
  it("removes the saved rows when the balance ran out meanwhile", async () => {
    images(1); m.upload.mockResolvedValue("https://cdn/1"); m.charge.mockResolvedValue(false);
    expect((await call(1)).status).toBe(402);
    expect(m.remove).toHaveBeenCalledWith({ where: { id: { in: ["img-https://cdn/1"] } } });
  });
});
