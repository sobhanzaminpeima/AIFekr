import { beforeEach, expect, it, vi } from "vitest";
// In memory: other test files share the database and clear the same settings.
const rows = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/db/prisma", () => {
  const db = {
    siteSetting: {
      findUnique: async ({ where }: { where: { key: string } }) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null),
      upsert: async ({ where, create }: { where: { key: string }; create: { value: string } }) => void rows.set(where.key, create.value),
    },
    auditLog: { create: async () => ({}) },
  };
  return { prisma: { ...db, $transaction: (run: (tx: typeof db) => unknown) => run(db) } };
});
import { encryptSecret } from "@/lib/crypto/secretBox";
import { voiceCredentials } from "./config";
import { activateKey, addKey, DEFAULT_KEY, listKeys, removeKey } from "./keys";

const catalog = { models: [], voices: [], fetchedAt: "2026-12-23T00:00:00.000Z" };
const inUse = async () => (await voiceCredentials()).key;
beforeEach(() => {
  process.env.JWT_SECRET ||= "test-only-jwt-secret-for-voice-keys";
  rows.clear();
  rows.set("voiceStudioSecret", encryptSecret("original-test-key"));
});

it("uses the original key until another one is added", async () => {
  expect(await inUse()).toBe("original-test-key");
  expect(await listKeys()).toEqual([{ id: DEFAULT_KEY, name: null, addedAt: null, active: true }]);
});
it("adds a named key, uses it, and keeps the original one", async () => {
  await addKey("admin", "Second", "second-test-key", catalog);
  expect(await inUse()).toBe("second-test-key");
  const list = await listKeys();
  expect(list.map((k) => [k.name, k.active])).toEqual([[null, false], ["Second", true]]);
  await activateKey("admin", DEFAULT_KEY, catalog);
  expect(await inUse()).toBe("original-test-key");
});
it("never stores or lists a key in plain text", async () => {
  await addKey("admin", "Second", "second-test-key", catalog);
  expect(JSON.stringify([...rows]) + JSON.stringify(await listKeys())).not.toContain("second-test-key");
});
it("refuses a repeated name, and removing the key in use or the original", async () => {
  await addKey("admin", "Second", "second-test-key", catalog);
  await expect(addKey("admin", "second", "third-test-key", catalog)).rejects.toThrow("KEY_NAME_TAKEN");
  const id = (await listKeys())[1].id;
  await expect(removeKey("admin", id)).rejects.toThrow("KEY_IN_USE");
  await expect(removeKey("admin", DEFAULT_KEY)).rejects.toThrow("KEY_NOT_FOUND");
  await activateKey("admin", DEFAULT_KEY, catalog);
  await removeKey("admin", id);
  expect(await listKeys()).toHaveLength(1);
});
