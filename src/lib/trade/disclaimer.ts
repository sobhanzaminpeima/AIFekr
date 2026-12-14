/** Shown on every signal, forecast and AI report. */
export const TRADE_DISCLAIMER_FA =
  "این محتوا تحلیلی و آموزشی است و توصیهٔ سرمایه‌گذاری نیست. عملکرد گذشته تضمین آینده نیست. معامله در فارکس، کریپتو و سهام می‌تواند به از دست رفتن تمام سرمایه منجر شود. AIFekr هیچ معامله‌ای به جای شما انجام نمی‌دهد.";

export const PAPER_LABEL_FA = "حساب آزمایشی — پول واقعی درگیر نیست";

/** Words marketing and AI output must never contain. */
export const BANNED_CLAIMS_FA = ["سود تضمینی", "درآمد تضمینی", "بدون ریسک", "۱۰۰٪ دقیق", "صد در صد", "حتما سود"];

export function containsBannedClaim(text: string): string | null {
  return BANNED_CLAIMS_FA.find((w) => text.includes(w)) ?? null;
}
