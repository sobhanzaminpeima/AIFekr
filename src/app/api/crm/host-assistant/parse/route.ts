export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { getServerLang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { withToolCredits } from "@/lib/utils/withToolCredits";
import { uploadToStorage, getStorageKey } from "@/lib/storage/r2";
import { buildHostPrompt, extractJson, normalizeProposal } from "@/lib/realEstate/hostAssistant";
import { hostAssistantContext } from "@/lib/realEstate/hostAssistantAccess";

const MAX_IMAGE = 6 * 1024 * 1024;

/** Reads the manager's note and/or receipt photo and proposes expenses and bookings. Writes nothing. */
async function handlePost(req: NextRequest): Promise<Response> {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);
  const lang = await getServerLang();
  const ctx = await hostAssistantContext(user, lang);
  if ("error" in ctx) return ctx.error as Response;

  const body = (await req.json().catch(() => ({}))) as { text?: unknown; image?: unknown };
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
  const image = typeof body.image === "string" ? body.image : "";
  const m = image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (image && !m) return NextResponse.json({ error: tri(lang, "فرمت عکس پشتیبانی نمی‌شود (JPG/PNG/WEBP)", "Unsupported image format (JPG/PNG/WEBP)", "Bildformat nicht unterstützt (JPG/PNG/WEBP)") }, { status: 400 });
  const buf = m ? Buffer.from(m[2], "base64") : null;
  if (buf && buf.length > MAX_IMAGE) return NextResponse.json({ error: tri(lang, "عکس بزرگ‌تر از ۶ مگابایت است", "Image is larger than 6 MB", "Bild ist größer als 6 MB") }, { status: 400 });
  if (!text && !buf) return NextResponse.json({ error: tri(lang, "متن یا عکس رسید را وارد کنید", "Enter a note or a receipt photo", "Notiz oder Belegfoto eingeben") }, { status: 400 });
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: tri(lang, "سرویس هوش مصنوعی در دسترس نیست", "AI service unavailable", "KI-Dienst nicht verfügbar") }, { status: 503 });

  const today = new Date().toISOString().slice(0, 10);
  const content: unknown[] = [{ type: "text", text: text || "(only a receipt image — extract the expense from it)" }];
  if (m) content.push({ type: "image_url", image_url: { url: image, detail: "high" } });

  let answer = "";
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0,
        max_tokens: 2500,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: buildHostPrompt(ctx.properties, today, ctx.defaultCurrency) },
          { role: "user", content },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) throw new Error(`openai ${res.status}`);
    const data = await res.json();
    answer = data.choices?.[0]?.message?.content || "";
  } catch (e) {
    console.error("[host-assistant] AI call failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: tri(lang, "تحلیل انجام نشد، دوباره تلاش کنید (اعتبار برگشت داده شد)", "Analysis failed, please retry (credits refunded)", "Analyse fehlgeschlagen, bitte erneut versuchen") }, { status: 502 });
  }

  const proposal = normalizeProposal(extractJson(answer), ctx.properties, today, ctx.defaultCurrency);

  // Keep the receipt so it can be attached to the expense it produced.
  let receiptUrl: string | null = null;
  if (buf && m) {
    try {
      const ext = m[1] === "image/png" ? "png" : m[1] === "image/webp" ? "webp" : "jpg";
      receiptUrl = await uploadToStorage(buf, getStorageKey(ctx.ws.workspaceUserId, "document", `receipt.${ext}`), m[1]);
    } catch (e) {
      console.warn("[host-assistant] receipt upload failed", e instanceof Error ? e.message : e);
    }
  }

  return NextResponse.json({
    ...proposal,
    receiptUrl,
    properties: ctx.properties.map((p) => ({ id: p.id, title: p.title })),
    defaultCurrency: ctx.defaultCurrency,
  });
}

export const POST = withToolCredits("crm.host-assistant", handlePost);
