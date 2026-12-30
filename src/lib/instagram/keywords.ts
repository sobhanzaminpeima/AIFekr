/**
 * Comment keyword matching with full Persian/Arabic Unicode normalization:
 * - Arabic ي/ى/ئ → ی, ك → ک, ة → ه, أ/إ/آ → ا
 * - Removes diacritics (harakat), tatweel, emojis, variation selectors & punctuation
 * - Collapses zero-width characters (ZWNJ/ZWJ/ZWSP/BOM) and extra whitespace
 * - Case-insensitive English matching
 * - Intentional-intent guard for ambiguous short Persian word "فکر" so unrelated
 *   sentences like «به نظرم فکر خوبی نیست» do NOT trigger the campaign.
 */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[يىئ]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/[أإآ]/g, "ا")
    .replace(/[\u064B-\u065F\u0670\u0640\uFE0E\uFE0F]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/[^\p{L}\p{N}\s\u200B-\u200F\u2060\uFEFF+]/gu, " ")
    .replace(/[\s\u200B-\u200F\u2060\uFEFF]+/g, " ")
    .trim();
}

const NON_INTENT_FEKR_PATTERNS = [
  /به\s*نظرم.*فکر/,
  /فکر\s*(?:خوبی|بدی|جالبی|درستی)\s*(?:نیست|نبود|نیس)/,
  /فکر\s*(?:نکنم|نمی\s*کنم|می\s*کنم|کردم|می\s*کنی|کنید)/,
  /یه\s*فکر\s*(?:بد|دیگه)/,
  /فکری\s*به\s*حالم/,
];

function isAmbiguousStandaloneFekr(normKeyword: string): boolean {
  return normKeyword === "فکر";
}

function isNonIntentFekrComment(normText: string): boolean {
  return NON_INTENT_FEKR_PATTERNS.some((re) => re.test(normText));
}

export function matchesKeyword(text: string, keyword: string): boolean {
  const t = normalizeForMatch(text), k = normalizeForMatch(keyword);
  if (!k) return false;
  if (isAmbiguousStandaloneFekr(k) && isNonIntentFekrComment(t)) return false;
  if (t.includes(k)) {
    // For standalone "فکر", require whole-word boundary (so "تفکر" / "مفکر" don't falsely match).
    if (isAmbiguousStandaloneFekr(k)) {
      return /(?:^| )فکر(?: |$)/u.test(t);
    }
    return true;
  }
  // The same letters with spaces in other places. A hit that crosses a space
  // must cover whole words, so "کف کرد" never counts as "فکر".
  const letters = [...k.replace(/ /g, "")];
  const spaced = new RegExp(letters.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(" ?"), "gu");
  for (const m of t.matchAll(spaced)) {
    const before = t[m.index - 1], after = t[m.index + m[0].length];
    const wholeWords = (!before || !/[\p{L}\p{N}]/u.test(before)) && (!after || !/[\p{L}\p{N}]/u.test(after));
    if (!m[0].includes(" ") || wholeWords) return true;
  }
  return false;
}

/** `keywords` is the campaign's comma or Persian-comma separated list. */
export function matchesAnyKeyword(text: string, keywords: string): boolean {
  return keywords.split(/[,،]/).some((k) => matchesKeyword(text, k));
}
