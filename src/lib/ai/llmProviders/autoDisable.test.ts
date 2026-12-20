import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { disableRejectedProvider } from "./run";

const id = `autodisable-${Date.now()}`;
afterAll(async () => {
  await prisma.llmProvider.deleteMany({ where: { id } });
  await prisma.errorLog.deleteMany({ where: { source: "llm-provider:auth" } });
});

describe("a provider that rejects its key", () => {
  it("is switched off with a readable note until an admin re-enables it", async () => {
    await prisma.llmProvider.create({ data: { id, name: "Test provider", adapter: "coarena", baseUrl: "https://example.test/v1", credentialRef: "env:NONE", enabled: true, healthStatus: "HEALTHY" } });
    await disableRejectedProvider(id, "Test provider", "AUTH");
    const row = await prisma.llmProvider.findUniqueOrThrow({ where: { id } });
    expect(row.enabled).toBe(false);
    expect(row.healthStatus).toBe("OFFLINE");
    expect(row.lastError).toBe("AUTH");
    const log = await prisma.errorLog.findFirst({ where: { source: "llm-provider:auth" }, orderBy: { createdAt: "desc" } });
    expect(log?.message).toContain("switched off");
  });
});
