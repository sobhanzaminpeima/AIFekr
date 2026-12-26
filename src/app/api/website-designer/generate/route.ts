export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { routedStreamChat } from "@/lib/ai/router";
import { streamCustomProvider } from "@/lib/ai/customProviders";
import { withToolCredits } from "@/lib/utils/withToolCredits";

const SYSTEM = `You are an award-winning web designer and senior front-end engineer (ex-Awwwards jury, ex-Stripe / Linear / Apple web design craft) who builds complete, responsive, production-ready, self-contained HTML websites.

Hard rules for every website you generate:
- Output ONLY ONE self-contained HTML file: all CSS inside a single <style> tag in <head>, all JS inside a single <script> tag at the end of <body>. Do NOT use Tailwind, Bootstrap, or any external CSS/JS framework CDN.
- Allowed external resources: Google Fonts <link> (e.g. Vazirmatn for Persian, Inter/Plus Jakarta Sans/Playfair Display for English as appropriate) and crisp inline <svg> icons (never Font Awesome CDN).
- Strictly follow the USER's requested brand colors, theme polarity (light, dark, or mixed), design style, and language/direction. NEVER force orange or dark mode unless the user explicitly asked for it! If the user selects "auto", pick the most authentic, tasteful, high-contrast palette for their specific industry.
- Build a disciplined CSS design system in :root custom properties (color tokens, typography scale using clamp(), spacing scale, radius scale, elevation shadows) and reuse tokens everywhere.
- Visual craft: generous whitespace, balanced rhythm between sections (alternating light/tint/contrast surfaces, asymmetric splits, featured cards, subtle borders and depth), refined hover micro-interactions, IntersectionObserver scroll-reveal animations, sticky header that adapts cleanly on scroll, and a working mobile hamburger menu in vanilla JS.
- Media: use tasteful CSS mesh/gradient art, refined inline SVG illustrations/diagrams, or curated high-resolution photography URLs (never broken images or ugly gray placeholder boxes).
- Content integrity: write persuasive, specific, realistic copy tailored to the business and industry (never Lorem ipsum). If the user omitted phone, email, Instagram, or address, do NOT invent fake contact numbers — use a clean contact form or clearly omit those fields.
- SEO & Accessibility: semantic HTML5 (<header>, <nav>, <main>, <section>, <footer>), single <h1>, logical heading hierarchy, meta description, proper dir/lang attributes, strong WCAG text contrast, aria-labels on interactive buttons.
- Complete output: never truncate. Write clean, compact, well-structured CSS so every requested section fits comfortably through the closing </html> tag.`;

interface BriefInput {
  businessName: string;
  tagline?: string;
  industry: string;
  audience?: string;
  goal?: string;
  prompt?: string;
  colorPref?: string;
  primaryColor?: string;
  secondaryColor?: string;
  themeMode?: string;
  style?: string;
  language?: string;
  fontMood?: string;
  sections: string[];
  ctaText?: string;
  ctaUrl?: string;
  offers?: string;
  phone?: string;
  instagram?: string;
  email?: string;
  address?: string;
  referenceNotes?: string;
}

function buildCreatePrompt(d: BriefInput) {
  const isEn = d.language === "en";
  const isBi = d.language === "bilingual";
  const htmlAttrs = isEn ? `lang="en" dir="ltr"` : `lang="fa" dir="rtl"`;
  const fontLine = isEn
    ? "Inter or Plus Jakarta Sans (Google Fonts)"
    : isBi
      ? "Vazirmatn + Inter (Google Fonts)"
      : "Vazirmatn (Google Fonts, weights 300–800)";

  const colorDirective =
    d.colorPref === "auto" || (!d.colorPref && !d.primaryColor)
      ? `Choose an authentic, high-craft palette that fits the "${d.industry}" industry (do NOT default to orange/black unless it genuinely fits this brand).`
      : [
          d.colorPref ? `Palette preference: ${d.colorPref}` : "",
          d.primaryColor ? `Primary brand color: ${d.primaryColor}` : "",
          d.secondaryColor ? `Accent/secondary color: ${d.secondaryColor}` : "",
        ]
          .filter(Boolean)
          .join(" | ");

  const themeDirective =
    d.themeMode === "light"
      ? "LIGHT theme (clean bright background, dark readable text, airy elevation)."
      : d.themeMode === "dark"
        ? "DARK theme (deep refined dark canvas, crisp light text, subtle border contrast)."
        : "Auto theme — choose light or dark (or tasteful alternating light/dark sections) based on what converts best for this industry and style.";

  const contactLines = [
    d.phone ? `- Phone / WhatsApp: ${d.phone}` : "",
    d.instagram ? `- Instagram: ${d.instagram}` : "",
    d.email ? `- Email: ${d.email}` : "",
    d.address ? `- Address / City: ${d.address}` : "",
  ].filter(Boolean);

  const sectionList = d.sections.length
    ? d.sections.join(", ")
    : "Hero, About, Services/Features, Stats, Testimonials, FAQ, Contact/CTA";

  return `Design and build a COMPLETE, PRODUCTION-READY, visually exceptional website. Output ONLY the HTML file inside a \`\`\`html ... \`\`\` block — no explanations, no truncation.

**Core Brand Brief:**
- Business Name: ${d.businessName}
${d.tagline ? `- Tagline / Slogan: ${d.tagline}` : ""}
- Industry: ${d.industry}
- Language & Direction: ${isEn ? "English (LTR)" : isBi ? "Bilingual Persian + English (RTL primary)" : "Persian / Farsi (RTL)"}
${d.audience ? `- Target Audience: ${d.audience}` : ""}
${d.goal ? `- Primary Conversion Goal: ${d.goal}` : ""}
${d.prompt ? `- User's Full Description & Vision:\n${d.prompt}` : ""}

**Visual Direction (STRICT — follow the user's preferences, NOT any default brand template):**
- Theme Polarity: ${themeDirective}
- Colors: ${colorDirective}
- Design Style: ${d.style || "Modern, clean, editorial polish"}
- Typography Mood: ${d.fontMood || "Clean modern"} — load ${fontLine}

**Content & Conversion:**
- Required Sections (build every single one distinctly): ${sectionList}
${d.offers ? `- Key Products / Services / Pricing Details:\n${d.offers}` : ""}
${d.ctaText ? `- Primary CTA Button Text: ${d.ctaText}` : ""}
${d.ctaUrl ? `- Primary CTA Link: ${d.ctaUrl}` : ""}
${contactLines.length ? `- Real Contact Details (use these exact values):\n${contactLines.join("\n")}` : "- Contact Details: None provided — include a clean working UI contact/lead form without inventing fake phone numbers or addresses."}
${d.referenceNotes ? `- Extra Design Notes / Reference Vibe:\n${d.referenceNotes}` : ""}

**Technical Checklist:**
- <!DOCTYPE html><html ${htmlAttrs}>
- Include <meta name="viewport" content="width=device-width, initial-scale=1">, <meta name="description" ...>, <title>${d.businessName} — ${d.industry}</title>
- Google Fonts link + single compact <style> with :root design tokens, responsive CSS grid/flex, smooth transitions, hover states, mobile hamburger drawer
- Footer with copyright year ${new Date().getFullYear()} and exact business name "${d.businessName}"
- Single inline <script> for mobile nav toggle, sticky header scroll state, smooth scrolling, FAQ accordion (if FAQ included), and IntersectionObserver reveal animations
- Finish completely through closing </body></html>.`;
}

function buildEditPrompt(existingHtml: string, instructions: string, businessName: string) {
  return `You are editing an existing self-contained HTML website for "${businessName}". Apply the user's requested changes carefully while keeping everything else cohesive, responsive, and unbroken.

**User's Requested Changes:**
${instructions}

**Existing HTML:**
\`\`\`html
${existingHtml.slice(0, 60000)}
\`\`\`

Output ONLY the FULL updated self-contained HTML file inside a \`\`\`html ... \`\`\` block (never partial snippets, never diff format, always complete through </html>).`;
}

function extractHtml(raw: string): string {
  const fenced = raw.match(/```html\s*\n([\s\S]*?)```/i) || raw.match(/```\s*\n(<!doctype[\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const docStart = raw.search(/<!doctype\s+html/i);
  if (docStart >= 0) return raw.slice(docStart).replace(/```\s*$/, "").trim();
  return raw.trim();
}

async function handlePost(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return unauthorizedResponse(req);

  if (user.trialLimited) {
    return NextResponse.json({ error: "برای استفاده از این بخش باید اکانت خود را ارتقا دهید", requiresUpgrade: true }, { status: 403 });
  }

  try {
    const body = await req.json();
    const {
      businessName = "",
      tagline = "",
      industry = "",
      audience = "",
      goal = "",
      prompt: freePrompt = "",
      colorPref = "auto",
      primaryColor = "",
      secondaryColor = "",
      themeMode = "auto",
      style = "",
      language = "fa",
      fontMood = "",
      sections = [],
      ctaText = "",
      ctaUrl = "",
      offers = "",
      phone = "",
      instagram = "",
      email = "",
      address = "",
      referenceNotes = "",
      previousSiteId = "",
      editInstructions = "",
    } = body;

    let prompt = "";
    let resolvedName = String(businessName || "").trim();
    let briefMeta: Record<string, unknown> = {};

    if (previousSiteId && String(editInstructions || "").trim()) {
      const existing = await prisma.generatedWebsite.findUnique({ where: { id: String(previousSiteId) } });
      if (!existing || existing.userId !== user.id) {
        return NextResponse.json({ error: "وب‌سایت قبلی یافت نشد" }, { status: 404 });
      }
      resolvedName = resolvedName || existing.businessName;
      prompt = buildEditPrompt(existing.htmlCode, String(editInstructions).trim(), resolvedName);
      try {
        briefMeta = existing.brief ? JSON.parse(existing.brief) : {};
      } catch {}
      briefMeta = { ...briefMeta, lastEdit: String(editInstructions).trim(), editedFrom: existing.id };
    } else {
      if (!resolvedName || !String(industry || "").trim()) {
        return NextResponse.json({ error: "نام کسب‌وکار و صنعت الزامی است" }, { status: 400 });
      }
      const cleanSections = Array.isArray(sections)
        ? sections.map((s) => String(s).trim()).filter(Boolean)
        : String(sections || "")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);

      const input: BriefInput = {
        businessName: resolvedName,
        tagline: String(tagline || "").trim(),
        industry: String(industry).trim(),
        audience: String(audience || "").trim(),
        goal: String(goal || "").trim(),
        prompt: String(freePrompt || "").trim(),
        colorPref: String(colorPref || "auto").trim(),
        primaryColor: /^#[0-9a-f]{6}$/i.test(String(primaryColor || "")) ? String(primaryColor) : "",
        secondaryColor: /^#[0-9a-f]{6}$/i.test(String(secondaryColor || "")) ? String(secondaryColor) : "",
        themeMode: ["light", "dark", "auto"].includes(themeMode) ? themeMode : "auto",
        style: String(style || "").trim(),
        language: ["fa", "en", "bilingual"].includes(language) ? language : "fa",
        fontMood: String(fontMood || "").trim(),
        sections: cleanSections,
        ctaText: String(ctaText || "").trim(),
        ctaUrl: String(ctaUrl || "").trim(),
        offers: String(offers || "").trim(),
        phone: String(phone || "").trim(),
        instagram: String(instagram || "").trim(),
        email: String(email || "").trim(),
        address: String(address || "").trim(),
        referenceNotes: String(referenceNotes || "").trim(),
      };
      prompt = buildCreatePrompt(input);
      briefMeta = {
        industry: input.industry,
        audience: input.audience,
        goal: input.goal,
        colorPref: input.colorPref,
        primaryColor: input.primaryColor,
        secondaryColor: input.secondaryColor,
        themeMode: input.themeMode,
        style: input.style,
        language: input.language,
        sections: input.sections,
      };
    }

    let fullContent = "";
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        try {
          const onChunk = (text: string) => {
            fullContent += text;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text })}\n\n`));
          };
          const dlNewModel = process.env.WEBSITE_DESIGNER_CUSTOM_MODEL || "custom:cmy4i8c6p000011yzs7gaf9lh";
          try {
            await streamCustomProvider(dlNewModel, [{ role: "user", content: prompt }], SYSTEM, onChunk, 14000);
          } catch (customErr) {
            console.warn("Website designer custom provider unavailable, falling back:", customErr);
            fullContent = "";
            await routedStreamChat([{ role: "user", content: prompt }], SYSTEM, onChunk, () => {}, undefined, undefined, 16000);
          }

          const htmlCode = extractHtml(fullContent);
          const created = await prisma.generatedWebsite.create({
            data: {
              userId: user.id,
              businessName: resolvedName,
              htmlCode,
              brief: JSON.stringify(briefMeta),
            },
          });

          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ siteId: created.id })}\n\n`));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch (err) {
          console.error("Website designer stream error:", err);
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: "Failed" })}\n\n`));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" },
    });
  } catch (err) {
    console.error("Website designer error:", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withToolCredits("website-designer", handlePost);
