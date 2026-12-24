/**
 * Comment keyword matching. People type the same word many ways: Arabic ي/ك,
 * a half-space, a space or nothing between the parts of "سی‌آر‌ام".
 */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[\s\u200B-\u200F\u2060\uFEFF]+/g, " ")
    .trim();
}

export function matchesKeyword(text: string, keyword: string): boolean {
  const t = normalizeForMatch(text), k = normalizeForMatch(keyword);
  if (!k) return false;
  if (t.includes(k)) return true;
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
