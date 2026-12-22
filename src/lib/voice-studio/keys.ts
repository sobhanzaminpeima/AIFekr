import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { encryptSecret, decryptSecret } from "@/lib/crypto/secretBox";
import { VoiceError } from "./domain";
import type { SpeechCatalog } from "./provider";

/**
 * Extra, named ElevenLabs keys next to the original one, so that an account
 * that ran out of quota can be swapped without losing its key. The original
 * key (SiteSetting voiceStudioSecret, else ELEVENLABS_API_KEY) has the id
 * "default". One key is active at a time.
 */
export const DEFAULT_KEY = "default";
const KEYS = "voiceStudioKeys", ACTIVE = "voiceStudioActiveKey", MAX_KEYS = 10;
const stored = z.array(z.object({ id: z.string(), name: z.string(), secret: z.string(), addedAt: z.string() }));
export const keyName = z.string().trim().min(2).max(60);
type Tx = Pick<typeof prisma, "siteSetting" | "auditLog">;

async function readKeys(db: Tx) {
  const row = await db.siteSetting.findUnique({ where: { key: KEYS } });
  return row ? stored.parse(JSON.parse(row.value)) : [];
}
const put = (db: Tx, key: string, value: string) => db.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
const audit = (db: Tx, actorId: string, action: string, name: string) => db.auditLog.create({ data: { actorId, action: `voice_studio.${action}`, metadata: JSON.stringify({ name }) } });

/** The original key, or null when none was ever set. */
async function defaultSecret(db: Tx) {
  const row = await db.siteSetting.findUnique({ where: { key: "voiceStudioSecret" } });
  return row ? decryptSecret(row.value) : process.env.ELEVENLABS_API_KEY || null;
}
async function activeId(db: Tx, keys: { id: string }[]) {
  const id = (await db.siteSetting.findUnique({ where: { key: ACTIVE } }))?.value;
  return id && keys.some((k) => k.id === id) ? id : DEFAULT_KEY;
}
export async function secretOf(id: string): Promise<string | null> {
  if (id === DEFAULT_KEY) return defaultSecret(prisma);
  const hit = (await readKeys(prisma)).find((k) => k.id === id);
  return hit ? decryptSecret(hit.secret) : null;
}
export async function activeSecret(): Promise<string | null> {
  return secretOf(await activeId(prisma, await readKeys(prisma)));
}
/** Names only: a stored key is never sent back to any browser. */
export async function listKeys() {
  const keys = await readKeys(prisma), active = await activeId(prisma, keys);
  return [
    ...((await defaultSecret(prisma)) ? [{ id: DEFAULT_KEY, name: null as string | null, addedAt: null as string | null, active: active === DEFAULT_KEY }] : []),
    ...keys.map((k) => ({ id: k.id, name: k.name as string | null, addedAt: k.addedAt as string | null, active: k.id === active })),
  ];
}
const saveCatalog = (db: Tx, { models, voices, fetchedAt }: SpeechCatalog) => put(db, "voiceStudioCatalog", JSON.stringify({ models, voices, fetchedAt }));

/** Stores a key that ElevenLabs already accepted and makes it the active one. */
export async function addKey(actorId: string, name: string, secret: string, catalog: SpeechCatalog) {
  await prisma.$transaction(async (tx) => {
    const keys = await readKeys(tx);
    if (keys.some((k) => k.name.toLowerCase() === name.toLowerCase())) throw new VoiceError("KEY_NAME_TAKEN");
    if (keys.length >= MAX_KEYS) throw new VoiceError("TOO_MANY_KEYS");
    const id = crypto.randomUUID();
    await put(tx, KEYS, JSON.stringify([...keys, { id, name, secret: encryptSecret(secret), addedAt: new Date().toISOString() }]));
    await put(tx, ACTIVE, id);
    await saveCatalog(tx, catalog);
    await audit(tx, actorId, "key_added", name);
  });
}
export async function activateKey(actorId: string, id: string, catalog: SpeechCatalog) {
  await prisma.$transaction(async (tx) => {
    const hit = id === DEFAULT_KEY ? { name: DEFAULT_KEY } : (await readKeys(tx)).find((k) => k.id === id);
    if (!hit) throw new VoiceError("KEY_NOT_FOUND", 404);
    await put(tx, ACTIVE, id);
    await saveCatalog(tx, catalog);
    await audit(tx, actorId, "key_activated", hit.name);
  });
}
/** Only an added key that is not in use can go; the original one always stays. */
export async function removeKey(actorId: string, id: string) {
  await prisma.$transaction(async (tx) => {
    const keys = await readKeys(tx), hit = keys.find((k) => k.id === id);
    if (!hit) throw new VoiceError("KEY_NOT_FOUND", 404);
    if ((await activeId(tx, keys)) === id) throw new VoiceError("KEY_IN_USE");
    await put(tx, KEYS, JSON.stringify(keys.filter((k) => k.id !== id)));
    await audit(tx, actorId, "key_removed", hit.name);
  });
}
