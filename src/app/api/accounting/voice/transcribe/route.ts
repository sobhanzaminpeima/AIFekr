export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { transcribeMobile, transcriptionQuote, validAudio } from "@/lib/mobile/transcription";
import { getServerLang } from "@/lib/i18n/server";

/** Cost and availability of speech-to-text, shown before recording. */
export async function GET(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  return NextResponse.json(await transcriptionQuote());
}

/**
 * Speech to text for voice accounting through the existing transcription service: credits are
 * reserved first, refunded if the provider fails, and the request key makes a retry return the
 * same text instead of charging again.
 */
export async function POST(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const form = await req.formData().catch(() => null);
  const sent = form?.get("audio");
  // Browsers record as e.g. "audio/webm;codecs=opus": the codec suffix is dropped before the type check.
  const file = sent instanceof File ? new File([sent], sent.name || "voice.webm", { type: sent.type.split(";")[0].trim().toLowerCase() }) : sent;
  const key = String(form?.get("requestKey") || "");
  const accepted = Number(form?.get("acceptedCredits"));
  if (!(file instanceof File) || !validAudio(file)) return fail("Unsupported or empty audio");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) return fail("Invalid request key");
  const r = await transcribeMobile(a.user.id, file, `acct-${key}`, Number.isFinite(accepted) ? accepted : 0, await getServerLang());
  return NextResponse.json(r.body, { status: r.status });
}
