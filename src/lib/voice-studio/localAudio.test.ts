import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
let dir = "";
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), "voice-local-")); process.env.VOICE_LOCAL_AUDIO_DIR = dir; });
afterAll(async () => { delete process.env.VOICE_LOCAL_AUDIO_DIR; await rm(dir, { recursive: true, force: true }); });
it("keeps audio on disk under a local: key and reads it back, then removes it", async () => {
  const { saveLocalAudio, readLocalAudio, removeLocalAudio, isLocalKey } = await import("./localAudio");
  const key = await saveLocalAudio("voice-studio/user_1/0b6c-1f.mp3", Buffer.from("mp3-bytes"));
  expect(isLocalKey(key)).toBe(true);
  expect((await readLocalAudio(key)).toString()).toBe("mp3-bytes");
  await removeLocalAudio(key);
  await expect(readLocalAudio(key)).rejects.toThrow();
});
it("refuses keys that could escape the audio folder", async () => {
  const { readLocalAudio, saveLocalAudio } = await import("./localAudio");
  await expect(readLocalAudio("local:voice-studio/../../etc/passwd")).rejects.toThrow("INVALID_LOCAL_AUDIO_KEY");
  await expect(saveLocalAudio("voice-studio/u/../x.mp3", Buffer.from("x"))).rejects.toThrow("INVALID_LOCAL_AUDIO_KEY");
  expect(isLocal("voice-studio/u/a.mp3")).toBe(false);
});
const isLocal = (k: string) => k.startsWith("local:");
