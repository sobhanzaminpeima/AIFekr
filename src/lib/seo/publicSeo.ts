import { LEGAL_META, LEGAL_PAGES, type LegalPage } from "@/lib/marketing/legal";
import type { Metadata } from "next";
import type { Lang } from "@/lib/i18n/server";
import { tri } from "@/lib/i18n/tri";
import { copy, features, solutionCatalog, text, type Copy } from "@/lib/marketing/catalog";
import { guides, guideUpdatedAt } from "@/lib/marketing/guides";
import { solutionDetails } from "@/lib/marketing/solutionDetails";
import { faqItems } from "@/components/marketing/Sections";
import { absoluteUrl, pageJsonLd, pageMetadata, SITE_NAME, SITE_URL } from "@/lib/seo/site";
import { localizedPublicPath } from "@/lib/seo/locales";
import { siteRootMetadata } from "@/lib/seo/rootMetadata";

/**
 * Titles, descriptions and structured data of the public pages, in one place
 * so the classic pages and the new design (through /api/public/site) publish
 * exactly the same SEO for the same URL.
 */
type Text4 = { fa: string; en: string; de: string; tr: string };
const four = (c: Copy): Text4 => ({ fa: c[0], en: c[1], de: c[2], tr: c[3] });

/**
 * Search titles/descriptions for feature pages whose on-page name does not match how people search
 * (e.g. "text to speech" for Voice Studio) or whose description is too long for a snippet.
 * Claims must stay within what the feature page itself says.
 */
export const FEATURE_SEO: Record<string, { title: Copy; desc: Copy }> = {
  "voice-studio": {
    title: ["تبدیل متن به صدا با هوش مصنوعی؛ استودیوی صدای فارسی", "AI Text to Speech for Persian & More | Voice Studio", "KI-Text-to-Speech für Persisch & mehr | Sprachstudio", "Farsça ve Diğer Diller için AI Metin Okuma | Ses Stüdyosu"],
    desc: ["متن فارسی را به گفتار طبیعی تبدیل کنید؛ گوینده را پیش‌نمایش کنید و MP3 بگیرید. هزینه پیش از ساخت نمایش داده می‌شود و تولید ناموفق برگشت دارد.", "Turn text into natural speech in Persian and other languages. Preview a speaker, download MP3. Cost is shown before you generate; failed runs are refunded.", "Text in natürliche Sprache verwandeln, auf Persisch und mehr. Sprecher vorhören, MP3 laden. Kosten vorab sichtbar; Fehlversuche werden erstattet.", "Metni Farsça ve diğer dillerde doğal sese dönüştürün. Sesi önizleyin, MP3 indirin. Maliyet önceden gösterilir; başarısız üretim iade edilir."],
  },
  seo: {
    title: ["تحلیل سئو سایت با هوش مصنوعی؛ بررسی صفحه و Search Console", "AI Website SEO Audit | Page Checks, GA4 & Search Console", "KI-SEO-Audit für Websites | Seiten, GA4 & Search Console", "Yapay Zekâ ile Site SEO Analizi | GA4 ve Search Console"],
    desc: ["سئوی صفحه و کل سایت را بررسی کنید، آمادگی برای جست‌وجوی هوش مصنوعی را بسنجید و کلمه‌های نزدیک صفحهٔ اول گوگل را از آمار GA4 و Search Console پیدا کنید.", "Audit pages and whole sites, check AI search readiness, and find keywords close to Google's first page from your GA4 and Search Console data.", "Seiten und Websites prüfen, KI-Suchbereitschaft messen und Keywords nahe Googles Seite 1 aus GA4- und Search-Console-Daten finden.", "Sayfaları ve siteleri denetleyin, yapay zekâ arama hazırlığını ölçün, GA4 ve Search Console verilerinden ilk sayfaya yakın kelimeleri bulun."],
  },
  trade: {
    title: ["چارت زنده و تمرین ترید با حساب آزمایشی | فارکس، کریپتو، طلا", "Live Charts & Paper Trading Practice | Forex, Crypto, Gold", "Live-Charts & Demohandel üben | Forex, Krypto, Gold", "Canlı Grafik ve Demo İşlem Pratiği | Forex, Kripto, Altın"],
    desc: ["چارت زنده طلا، فارکس، کریپتو و سهام آمریکا با حساب آزمایشی و چک‌لیست ریسک. سفارش واقعی ثبت نمی‌شود و توصیهٔ سرمایه‌گذاری نیست.", "Live charts for gold, forex, crypto and US stocks with a paper account and risk checklist. No real orders and no investment advice.", "Live-Charts für Gold, Forex, Krypto und US-Aktien mit Demokonto und Risiko-Checkliste. Keine echten Orders, keine Anlageberatung.", "Altın, forex, kripto ve ABD hisseleri için canlı grafik, demo hesap ve risk listesi. Gerçek emir ve yatırım tavsiyesi yoktur."],
  },
};

export const HOME_TITLE: Text4 = { fa: "AIFekr | هوش مصنوعی کسب‌وکار، CRM و ابزارهای دانشجویی", en: "AIFekr | Business AI, CRM and Student Tools", de: "AIFekr | Business-KI, CRM und Lernwerkzeuge", tr: "AIFekr | İşletme Yapay Zekâsı, CRM ve Öğrenci Araçları" };
export const ABOUT_TITLE: Text4 = { fa: "درباره AIFekr؛ هوش مصنوعی برای کار و یادگیری", en: "About AIFekr: AI for work and learning", de: "Über AIFekr: KI für Arbeit und Lernen", tr: "AIFekr hakkında: iş ve öğrenim için yapay zekâ" };
export const ABOUT_DESCRIPTION: Text4 = { fa: "با AIFekr آشنا شوید: فضای یکپارچهٔ گفتگو، محتوا، CRM و مطالعه؛ با اعتبار مشخص، کنترل کاربر و بررسی خروجی‌های هوش مصنوعی.", en: "Meet AIFekr: a shared workspace for AI chat, content, CRM and learning, with clear credits, user control and review of AI output.", de: "AIFekr kennenlernen: ein gemeinsamer Bereich für KI-Chat, Inhalte, CRM und Lernen mit klaren Credits, Nutzerkontrolle und Prüfung der KI-Ausgaben.", tr: "AIFekr'i tanıyın: belirli krediler, kullanıcı kontrolü ve yapay zekâ çıktılarının incelenmesiyle sohbet, içerik, CRM ve öğrenim alanı." };
export const CONTACT_TITLE: Text4 = { fa: "تماس با ما — پشتیبانی و همکاری", en: "Contact Us — Support & Partnerships", de: "Kontakt — Support & Partnerschaften", tr: "İletişim — Destek ve İş Birliği" };
export const CONTACT_DESCRIPTION: Text4 = { fa: "با تیم AiFekr در ارتباط باشید: پشتیبانی، همکاری و سؤال درباره بسته‌های هوش مصنوعی صنعتی.", en: "Get in touch with the AiFekr team: support, partnerships and questions about our industry AI packs.", de: "Kontaktieren Sie das AiFekr-Team: Support, Partnerschaften und Fragen zu unseren Branchen-KI-Paketen.", tr: "AiFekr ekibiyle iletişime geçin: destek, iş birliği ve sektörel yapay zekâ paketleri hakkında sorular." };
export const GUIDES_TITLE: Copy = ["راهنمای کاربردی هوش مصنوعی برای کار و مطالعه", "Practical AI guides for work and study", "Praktische KI-Leitfäden für Arbeit und Studium", "İş ve öğrenim için uygulamalı yapay zekâ rehberleri"];
export const GUIDES_DESCRIPTION: Copy = ["راهنماهای AIFekr برای پیگیری مشتری، تولید محتوای سئو و برنامه‌ریزی مطالعه؛ با مراحل روشن، نمونهٔ کاربرد و محدودیت‌های واقعی ابزارها.", "AIFekr guides for customer follow-up, SEO content and study planning, with practical steps and real tool limitations.", "AIFekr-Leitfäden für Kundennachverfolgung, SEO-Inhalte und Lernplanung mit praktischen Schritten und tatsächlichen Grenzen.", "Müşteri takibi, SEO içeriği ve çalışma planı için pratik adımlar ve gerçek araç sınırlamaları içeren AIFekr rehberleri."];

export type PublicSeo = { metadata: Metadata; jsonLd: Record<string, unknown>[] };

export function homeMetadata(lang: Lang): Metadata {
  const meta = pageMetadata(lang, "/", HOME_TITLE, four(copy.intro));
  if (typeof meta.title === "string") meta.title = { absolute: meta.title };
  return meta;
}
export function homeJsonLd(lang: Lang): Record<string, unknown>[] {
  return [{ "@context": "https://schema.org", "@type": "Organization", name: SITE_NAME, alternateName: ["ای آی فکر", "آی‌فکر"], url: SITE_URL, logo: `${SITE_URL}/icon-512.png` }, { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: SITE_URL, inLanguage: lang }, { "@context": "https://schema.org", "@type": "SoftwareApplication", name: SITE_NAME, applicationCategory: "BusinessApplication", operatingSystem: "Web", description: text(lang, copy.intro) }, { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqItems.map(f => ({ "@type": "Question", name: text(lang, f.q), acceptedAnswer: { "@type": "Answer", text: text(lang, f.a) } })) }];
}
export function featureJsonLd(lang: Lang, f: (typeof features)[number]): Record<string, unknown>[] {
  return [...pageJsonLd(lang, `/features/${f.slug}`, "WebPage", text(lang, f.title)), { "@context": "https://schema.org", "@type": "SoftwareApplication", name: `AIFekr ${text(lang, f.title)}`, description: text(lang, f.desc), applicationCategory: "BusinessApplication", operatingSystem: "Web", inLanguage: ["fa", "en", "de", "tr"], url: absoluteUrl(`/features/${f.slug}`), publisher: { "@type": "Organization", name: "AIFekr", url: SITE_URL } }];
}
export function guideJsonLd(lang: Lang, guide: (typeof guides)[number]): Record<string, unknown>[] {
  const url = absoluteUrl(localizedPublicPath(`/guides/${guide.slug}`, lang));
  return [...pageJsonLd(lang, `/guides/${guide.slug}`, "WebPage", text(lang, guide.title)), { "@context": "https://schema.org", "@type": "Article", headline: text(lang, guide.title), description: text(lang, guide.description), url, mainEntityOfPage: url, inLanguage: lang, datePublished: guideUpdatedAt(guide), dateModified: guideUpdatedAt(guide), image: absoluteUrl("/opengraph-image"), author: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/") }, publisher: { "@type": "Organization", name: SITE_NAME, logo: { "@type": "ImageObject", url: absoluteUrl("/icon-512.png") } } }];
}

/** SEO for a public path served in the new design, or null when the path is not one of those pages. */
export function publicSeo(lang: Lang, path: string): PublicSeo | null {
  if (path === "/") return { metadata: homeMetadata(lang), jsonLd: homeJsonLd(lang) };
  // Persian only (Instagram visitors): one address, no language alternates. The image comes from the page itself (aifekr-ui).
  if (path === "/lp/crm") {
    const title = "CRM فارسی AI فکر | ۳ روز رایگان، بدون کارت بانکی", description = "مشتری‌ها، پیگیری‌ها، فاکتور و قراردادت یه‌جا. هر روز ببین اول سراغ کی بری. ۳ روز رایگان شروع کن.";
    const url = `${SITE_URL}/lp/crm`;
    return { metadata: { title: { absolute: title }, description, alternates: { canonical: url }, openGraph: { type: "website", url, siteName: "AIFekr", title, description, locale: "fa_IR" }, twitter: { card: "summary_large_image", title, description } }, jsonLd: [] };
  }
  if (path === "/pricing") return { metadata: pageMetadata(lang, "/pricing", four(copy.pricing), four(copy.plansDesc)), jsonLd: pageJsonLd(lang, "/pricing", "WebPage", tri(lang, "قیمت پکیج‌های AIFekr", "AIFekr pricing", "AIFekr Preise", "AIFekr fiyatları")) };
  if (path === "/about") return { metadata: pageMetadata(lang, "/about", ABOUT_TITLE, ABOUT_DESCRIPTION), jsonLd: pageJsonLd(lang, "/about", "AboutPage") };
  if (path === "/contact") return { metadata: pageMetadata(lang, "/contact", CONTACT_TITLE, CONTACT_DESCRIPTION), jsonLd: pageJsonLd(lang, "/contact", "ContactPage") };
  const legal = (LEGAL_PAGES as readonly string[]).includes(path.slice(1)) ? (path.slice(1) as LegalPage) : null;
  if (legal) return { metadata: pageMetadata(lang, path, ...LEGAL_META[legal]), jsonLd: pageJsonLd(lang, path) };
  if (path === "/guides") return { metadata: pageMetadata(lang, "/guides", four(GUIDES_TITLE), four(GUIDES_DESCRIPTION)), jsonLd: pageJsonLd(lang, "/guides", "CollectionPage") };
  const [, section, slug, extra] = path.split("/");
  if (!slug || extra !== undefined) return null;
  if (section === "features") {
    const f = features.find(f => f.slug === slug);
    const o = f && FEATURE_SEO[f.slug];
    return f ? { metadata: pageMetadata(lang, `/features/${f.slug}`, four(o ? o.title : f.title), four(o ? o.desc : f.desc)), jsonLd: featureJsonLd(lang, f) } : null;
  }
  if (section === "solutions") {
    const s = solutionCatalog.find(s => s.slug === slug);
    return s ? { metadata: pageMetadata(lang, `/solutions/${s.slug}`, four(s.title), four(solutionDetails[s.slug].description)), jsonLd: pageJsonLd(lang, `/solutions/${s.slug}`, "WebPage", text(lang, s.title)) } : null;
  }
  if (section === "guides") {
    const g = guides.find(g => g.slug === slug);
    return g ? { metadata: pageMetadata(lang, `/guides/${g.slug}`, four(g.title), four(g.description)), jsonLd: guideJsonLd(lang, g) } : null;
  }
  return null;
}

/**
 * The page metadata merged the way Next merges the classic root layout into a
 * page: page keys replace layout keys, and a plain page title gets the
 * layout's "%s | AIFekr" template. metadataBase is sent as a string.
 */
export function standaloneMetadata(lang: Lang, page: Metadata): Record<string, unknown> {
  const base = siteRootMetadata(lang);
  // The classic root's app/opengraph-image file gives Open Graph and Twitter
  // their image wherever a page does not set its own.
  const image = { url: "/opengraph-image", type: "image/png", width: 1200, height: 630, alt: "AiFekr — AI agents for your business" };
  const root = { ...base, openGraph: { ...base.openGraph, images: [image] }, twitter: { ...base.twitter, images: [image] } };
  const title = typeof page.title === "string" ? { absolute: `${page.title} | AIFekr` } : page.title ?? root.title;
  return { ...root, ...page, title, metadataBase: SITE_URL };
}
