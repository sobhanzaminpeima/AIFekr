import { isFailing, providerHealth, redact, type ProviderHealth } from "@/lib/monitoring/providerHealth";
import { readSpeechQuota, SpeechFailure } from "./provider";
import { VoiceError } from "./domain";

export type SpeechConnection = {
  /** ok = ElevenLabs answered and the last generation did not fail; failing = it did, or the key was refused. */
  state: "ok" | "failing" | "not_configured";
  code: string | null; httpStatus: number | null; detail: string | null;
  quota: { used: number; limit: number } | null;
  last: ProviderHealth | null;
  checkedAt: string;
};
let cached: { at: number; value: SpeechConnection } | null = null;

/** Asks ElevenLabs itself (account read, free) instead of trusting that a key exists. Cached for 30 s. */
export async function checkSpeechConnection(now = Date.now()): Promise<SpeechConnection> {
  if (cached && now - cached.at < 30_000) return cached.value;
  const last = await providerHealth("elevenlabs").catch(() => null);
  const base = { last, checkedAt: new Date(now).toISOString() };
  let value: SpeechConnection;
  try {
    const quota = await readSpeechQuota();
    const empty = quota.used >= quota.limit;
    const bad = isFailing(last) || empty;
    value = { ...base, quota, state: bad ? "failing" : "ok", code: empty ? "PROVIDER_QUOTA_EXCEEDED" : bad ? last!.code : null, httpStatus: bad && !empty ? last!.httpStatus : null, detail: bad && !empty ? last!.detail : null };
  } catch (e) {
    const code = e instanceof VoiceError ? e.code : "ELEVENLABS_UNREACHABLE";
    value = { ...base, quota: null, state: code === "ELEVENLABS_NOT_CONFIGURED" ? "not_configured" : "failing", code, httpStatus: e instanceof SpeechFailure ? e.httpStatus : null, detail: e instanceof SpeechFailure ? redact(e.detail) : null };
  }
  cached = { at: now, value };
  return value;
}
