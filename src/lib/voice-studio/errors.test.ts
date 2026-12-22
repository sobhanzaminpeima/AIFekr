import { describe, expect, it } from "vitest";
import { publicJobCode, publicVoiceCode, publicVoiceMessage, VOICE_ERRORS } from "./errors";
describe("what customers see when voice fails", () => {
  it("never passes a provider code on", () => {
    for (const c of ["ELEVENLABS_HTTP_401", "ELEVENLABS_QUOTA_EXCEEDED", "PROVIDER_QUOTA_EXCEEDED", "CATALOG_EXPIRED", "PRECHECK_FAILED_REFUNDED"]) expect(publicVoiceCode(c)).toBe("VOICE_TEMPORARILY_UNAVAILABLE");
    expect(publicVoiceCode("INSUFFICIENT_CREDITS")).toBe("INSUFFICIENT_CREDITS");
  });
  it("tells a refunded job from one still being checked", () => {
    expect(publicJobCode("FAILED", "ELEVENLABS_HTTP_401")).toBe("VOICE_FAILED_REFUNDED");
    expect(publicJobCode("FAILED", "OUTPUT_OVER_LIMIT_FULL_REFUND")).toBe("VOICE_TOO_LONG_REFUNDED");
    expect(publicJobCode("REVIEW", "PROVIDER_OUTCOME_UNKNOWN")).toBe("VOICE_UNDER_REVIEW");
    expect(publicJobCode("READY", null)).toBeNull();
  });
  it("has words, not codes, in every language", () => {
    for (const lang of ["fa", "en", "de", "tr"] as const) for (const c of ["ELEVENLABS_HTTP_401", "SOMETHING_NEW"]) expect(publicVoiceMessage(c, lang)).not.toMatch(/[A-Z]{3,}_|ElevenLabs/);
    for (const c of ["VOICE_TEMPORARILY_UNAVAILABLE", "VOICE_FAILED_REFUNDED", "VOICE_UNDER_REVIEW", "VOICE_TOO_LONG_REFUNDED"]) expect(VOICE_ERRORS[c]).toHaveLength(4);
  });
});
