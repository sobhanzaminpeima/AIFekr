/// Credits granted to BOTH the referrer and the referred user once the
/// referred user completes their first paid purchase (see
/// src/app/api/payment/verify/route.ts). ~1/3 of the free-signup bonus —
/// meaningful without letting a referral loop rival an actual purchase.
export const REFERRAL_BONUS_CREDITS = 100;

export const CREDIT_COSTS = {
  AI_COURSE_GENERATION: 100,
  chat: 1,
  image_standard: 5,
  image_hd: 10,
  video_5s: 20,
  video_10s: 35,
  video_30s: 80,
  music_30s: 10,
  music_60s: 18,
  music_120s: 30,
  tool: 2,
  /** AIFekr Live, per spoken turn: transcription + answer, plus per started 100 characters read aloud (lib/live/service.ts). */
  live_turn: 2,
  live_tts_100: 7,
  /** AIFekr Live, live mode (GPT-Live): per started minute of call; owner-approved 2026-11-03 (65% margin at the cheapest credit). */
  live_realtime_minute: 66,
} as const;

export const PLAN_LIMITS = {
  FREE: {
    dailyChats: 20,
    monthlyImages: 90,
    monthlyVideos: 0,
    monthlyMusics: 0,
    weeklyVideos: 0,
    dailyImages: 3,
    initialCredits: 100,
  },
  // ── New Iran tiers ──────────────────────────────────────────
  ECHO: {
    dailyChats: -1,       // 50/3h enforced in chat route
    monthlyImages: 450,   // 15/day
    monthlyVideos: 0,
    monthlyMusics: 0,
    weeklyVideos: 0,
    dailyImages: 15,
    initialCredits: 300,
  },
  PLUS: {
    dailyChats: -1,       // 100/3h
    monthlyImages: -1,
    monthlyVideos: 0,
    monthlyMusics: -1,
    weeklyVideos: 0,
    dailyImages: -1,
    initialCredits: 800,
  },
  PRO: {
    dailyChats: -1,       // 150/3h
    monthlyImages: -1,
    monthlyVideos: -1,
    monthlyMusics: -1,
    weeklyVideos: 80,     // 20/week
    dailyImages: -1,
    initialCredits: 2000,
  },
  ALPHA: {
    dailyChats: -1,       // 750/3h
    monthlyImages: -1,
    monthlyVideos: -1,
    monthlyMusics: -1,
    weeklyVideos: 400,    // 100/week
    dailyImages: -1,
    initialCredits: 8000,
  },
  // ── International (USD) tiers ────────────────────────────────
  STARTER_USD: {
    dailyChats: -1,
    monthlyImages: 450,
    monthlyVideos: 0,
    monthlyMusics: 0,
    weeklyVideos: 0,
    dailyImages: 15,
    initialCredits: 300,
  },
  PLUS_USD: {
    dailyChats: -1,
    monthlyImages: -1,
    monthlyVideos: 0,
    monthlyMusics: -1,
    weeklyVideos: 0,
    dailyImages: -1,
    initialCredits: 800,
  },
  PRO_USD: {
    dailyChats: -1,
    monthlyImages: -1,
    monthlyVideos: -1,
    monthlyMusics: -1,
    weeklyVideos: 80,
    dailyImages: -1,
    initialCredits: 2000,
  },
  ULTRA_USD: {
    dailyChats: -1,
    monthlyImages: -1,
    monthlyVideos: -1,
    monthlyMusics: -1,
    weeklyVideos: 400,
    dailyImages: -1,
    initialCredits: 8000,
  },
  // ── Legacy plan codes (kept for existing users) ──────────────
  BASIC: {
    dailyChats: -1,
    monthlyImages: 50,
    monthlyVideos: 5,
    monthlyMusics: 10,
    weeklyVideos: 0,
    dailyImages: -1,
    initialCredits: 500,
  },
  TEAM: {
    dailyChats: -1,
    monthlyImages: -1,
    monthlyVideos: -1,
    monthlyMusics: -1,
    weeklyVideos: 400,
    dailyImages: -1,
    initialCredits: 5000,
  },
} as const;

// Toman prices (for display and ZarinPal × 10 = rial)
export const PLAN_PRICES_TOMAN: Record<string, number> = {
  FREE: 0,
  ECHO: 149000,
  PLUS: 449000,
  PRO: 1290000,
  ALPHA: 3990000,
  // Legacy
  BASIC: 150000,
  TEAM: 800000,
};

// USD prices (cents)
export const PLAN_PRICES_USD: Record<string, number> = {
  FREE: 0,
  STARTER_USD: 900,
  PLUS_USD: 1900,
  PRO_USD: 4900,
  ULTRA_USD: 9900,
};

// Rial prices for DB/ZarinPal (toman × 10)
export const PLAN_PRICES: Record<string, number> = {
  FREE: 0,
  ECHO: 1490000,
  PLUS: 4490000,
  PRO: 12900000,
  ALPHA: 39900000,
  BASIC: 1500000,
  TEAM: 8000000,
};

export const PLAN_NAMES_FA: Record<string, string> = {
  FREE: "رایگان",
  ECHO: "اکو",
  PLUS: "پلاس",
  PRO: "پرو",
  ALPHA: "الفا",
  STARTER_USD: "Starter",
  PLUS_USD: "Plus",
  PRO_USD: "Pro",
  ULTRA_USD: "Ultra",
  BASIC: "پایه",
  TEAM: "تیمی",
};

/**
 * Text-LLM "tool" features that are charged per use. Each gets its own
 * admin-editable price in Credit Rules (key `tool_<feature>`), defaulting to
 * the general `tool` cost, so an expensive section (say the website designer)
 * can be priced apart from a cheap one without a deploy.
 */
export const TOOL_FEATURES: Record<string, string> = {
  "mobile.transcribe": "موبایل — رونویسی صدای فیکا",
  "accounting.ask": "حسابداری — دستیار مالی (پرسش)",
  "accounting.cash-flow-narrative": "حسابداری — روایت جریان نقدی",
  "accounting.owner-statement-assist": "حسابداری — کمک صورت‌حساب مالک",
  "accounting.propose": "حسابداری — پیشنهاد سند/دسته‌بندی",
  "accounting.voice": "حسابداری صوتی — پیش‌نویس از جمله",
  "text.translate": "ترجمهٔ متن",
  "business-doctor": "دکتر کسب‌وکار",
  "ceo.boardroom": "CEO — هیئت‌مدیره",
  "ceo.question": "CEO — پرسش",
  "ceo.auto-run": "CEO — گزارش خودکار روزانه",
  "ceo.orchestrator-run": "CEO — تحلیل ارکستراتور",
  "ceo.followup-drafts": "CEO — پیش‌نویس پیگیری",
  "sales.agent": "فروش — عامل فروش",
  "sales.followup-drafts": "فروش — پیش‌نویس پیگیری",
  "meeting": "جلسه هوشمند",
  "seo.analyze": "سئو — تحلیل",
  "seo.improve": "سئو — بهبود با AI",
  "seo.suggest": "سئو — پیشنهاد",
  "seo.pipeline": "سئو — عامل چندمرحله‌ای",
  "seo.audit-fix": "سئو — رفع مشکلات ممیزی",
  "social.generate": "شبکه اجتماعی — تولید محتوا",
  "social.competitors": "شبکه اجتماعی — تحلیل رقبا",
  "social.ig-report": "اینستاگرام — گزارش",
  "social.ig-image": "اینستاگرام — تحلیل تصویر",
  "social.instagram-auto-reply": "اینستاگرام — پاسخ هوشمند دایرکت",
  "startup.generate": "استارتاپ — تولید",
  "website-designer": "طراح وب‌سایت",
  "image.translate": "ترجمه تصویر",
  "crm.agent-run": "CRM — اجرای عامل تحلیل",
  "crm.lead-matcher": "CRM — تطبیق سرنخ",
  "crm.listing-copy": "CRM — متن آگهی ملک",
  "crm.host-assistant": "CRM — دستیار میزبان (ثبت هزینه و مهمان)",
  "crm.pricing-advice": "CRM — پیشنهاد قیمت ملک",
  "crm.agency-report": "CRM — گزارش آژانس",
  "student.ocr": "دانشجو — OCR تصویر و اسلاید",
  "student.transcribe": "دانشجو — رونویسی صوت درس",
  "student.academy-tutor": "دانشجو — مربی دورهٔ آکادمی",
  "student.academy-description": "آکادمی — بازتولید معرفی",
  "student.academy-chapter": "آکادمی — بازتولید فصل",
  "student.academy-lesson": "آکادمی — بازتولید درس",
  "student.academy-quiz": "آکادمی — بازتولید آزمون",
  "student.academy-examples": "آکادمی — بازتولید مثال‌ها",
  "student.academy-summary": "آکادمی — بازتولید خلاصه",
  "student.academy-flashcards": "آکادمی — بازتولید فلش‌کارت‌ها",
};

/** English names of the tool features, used in the credit ledger for every non-Persian language. */
export const TOOL_FEATURES_EN: Record<string, string> = {
  "mobile.transcribe": "Mobile — FIKA voice transcription",
  "student.academy-tutor": "Student — Academy course tutor",
  "student.academy-description": "Academy — regenerate description",
  "student.academy-chapter": "Academy — regenerate chapter",
  "student.academy-lesson": "Academy — regenerate lesson",
  "student.academy-quiz": "Academy — regenerate quiz",
  "student.academy-examples": "Academy — regenerate examples",
  "student.academy-summary": "Academy — regenerate summary",
  "student.academy-flashcards": "Academy — regenerate flashcards",
  "accounting.ask": "Accounting — finance assistant", "accounting.cash-flow-narrative": "Accounting — cash-flow summary",
  "accounting.owner-statement-assist": "Accounting — owner statement assist", "accounting.propose": "Accounting — categorisation proposal", "accounting.voice": "Voice accounting — draft from sentence", "text.translate": "Text translation",
  "business-doctor": "Business doctor", "ceo.boardroom": "CEO — boardroom", "ceo.question": "CEO — question",
  "ceo.auto-run": "CEO — daily briefing", "ceo.orchestrator-run": "CEO — orchestrator analysis", "ceo.followup-drafts": "CEO — follow-up drafts",
  "sales.agent": "Sales — sales agent", "sales.followup-drafts": "Sales — follow-up drafts", "meeting": "Smart meeting",
  "seo.analyze": "SEO — analysis", "seo.improve": "SEO — improve with AI", "seo.suggest": "SEO — suggestion",
  "seo.pipeline": "SEO — blog post (content team)", "seo.audit-fix": "SEO — fix audit issues",
  "social.generate": "Social — content generation", "social.competitors": "Social — competitor analysis",
  "social.ig-report": "Instagram — report", "social.ig-image": "Instagram — image analysis", "social.instagram-auto-reply": "Instagram — AI DM reply",
  "startup.generate": "Startup — generate", "website-designer": "Website designer", "image.translate": "Image prompt translation",
  "crm.agent-run": "CRM — analysis agent", "crm.lead-matcher": "CRM — lead matcher", "crm.listing-copy": "CRM — listing copy", "crm.host-assistant": "CRM — host assistant",
  "crm.pricing-advice": "CRM — pricing advice", "crm.agency-report": "CRM — agency report",
  "student.ocr": "Student — image and slide OCR", "student.transcribe": "Student — lecture transcription",
};

/** Display name of a tool feature in the user's language (English for languages without their own table). */
export const toolFeatureLabel = (feature: string, lang: string): string =>
  (lang === "fa" ? TOOL_FEATURES[feature] : TOOL_FEATURES_EN[feature]) ?? TOOL_FEATURES_EN[feature] ?? feature;

export const toolCostKey = (feature: string) => "tool_" + feature.replace(/[.-]/g, "_");

/** Per-feature defaults: every tool starts at the general `tool` price. */
export const TOOL_COST_DEFAULTS: Record<string, number> = Object.fromEntries(
  Object.keys(TOOL_FEATURES).map((f) => [toolCostKey(f), CREDIT_COSTS.tool]),
);

export const TOOL_COST_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(TOOL_FEATURES).map(([f, label]) => [toolCostKey(f), label]),
);
