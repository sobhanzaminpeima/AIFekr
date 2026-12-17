import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Fallback storage for finished Voice Studio audio when the upload to R2 keeps dropping
 * (the production server's link to Cloudflare resets intermittently). The provider already
 * billed the audio, so losing it on a storage hiccup is the worst outcome. Files live under the
 * backend root (shared by every release, outside any build directory) and are moved to R2
 * by the worker's maintenance tick once the link is back.
 */
export const LOCAL_PREFIX = "local:";
const root = () => path.resolve(process.env.VOICE_LOCAL_AUDIO_DIR || path.join(process.cwd(), "private-media"));
export const isLocalKey = (key: string | null | undefined): key is string => !!key && key.startsWith(LOCAL_PREFIX);

function fileFor(storedKey: string) {
  const rel = storedKey.slice(LOCAL_PREFIX.length);
  if (!/^voice-studio\/[A-Za-z0-9_-]+\/[A-Za-z0-9-]+\.mp3$/.test(rel)) throw new Error("INVALID_LOCAL_AUDIO_KEY");
  return path.join(root(), rel);
}
export async function saveLocalAudio(key: string, bytes: Buffer) {
  const stored = LOCAL_PREFIX + key, file = fileFor(stored);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, bytes, { mode: 0o600 });
  return stored;
}
export const readLocalAudio = async (storedKey: string) => readFile(fileFor(storedKey));
export const removeLocalAudio = async (storedKey: string) => rm(fileFor(storedKey), { force: true });
