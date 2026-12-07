export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { withToolCredits } from "@/lib/utils/withToolCredits";
import { draftFromSentence } from "@/lib/accounting/voiceCommand";
import { tri } from "@/lib/i18n/tri";

/** Kill switch: SiteSetting accounting_voice_enabled = "false" turns voice accounting off for everyone. */
export async function voiceEnabled() {
  return (await prisma.siteSetting.findUnique({ where: { key: "accounting_voice_enabled" } }))?.value !== "false";
}

/** One spoken or typed sentence becomes a reviewable draft. Nothing is written to the books here. */
async function handlePost(req: NextRequest) {
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  if (!(await voiceEnabled())) return fail(tri(a.lang, "حسابداری صوتی موقتاً غیرفعال است", "Voice accounting is temporarily off", "Sprachbuchhaltung ist vorübergehend aus"), 503);
  const b = await req.json().catch(() => ({}));
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (text.length < 3 || text.length > 1000) return fail(tri(a.lang, "جمله را کامل‌تر بگویید", "Please say a complete sentence", "Bitte einen vollständigen Satz"));
  const { draft, proposalId } = await draftFromSentence(a.scope, text, a.user.id);
  return NextResponse.json({ draft, proposalId });
}

export const POST = withToolCredits("accounting.voice", handlePost);
