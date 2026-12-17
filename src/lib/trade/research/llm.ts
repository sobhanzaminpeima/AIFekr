import { getAvailableProviders, streamProvider } from "@/lib/ai/providers";
import type { Llm } from "./run";

/**
 * Default model for the research agents: the cheapest working ones reachable through the relay
 * (OpenRouter GPT-4o mini, then Gemini Flash), whichever is configured first.
 */
export function defaultTradeLlm(preferred: RegExp[] = [/gpt-4o-mini/i, /gemini.*flash/i]): Llm | null {
  const providers = getAvailableProviders();
  const pick = preferred.map((re) => providers.find((p) => re.test(p.model) || re.test(p.id))).find(Boolean);
  if (!pick) return null;
  return async (system, user) => {
    let out = "";
    await streamProvider(pick, [{ role: "user", content: user }], system, (t) => {
      out += t;
    }, 900, AbortSignal.timeout(45_000));
    return out;
  };
}
