import { containsBannedClaim } from "../disclaimer";
import type { Evidence } from "./evidence";

const FA = "۰۱۲۳۴۵۶۷۸۹";
const AR = "٠١٢٣٤٥٦٧٨٩";

export function toLatinDigits(s: string): string {
  return s.replace(/[۰-۹٠-٩]/g, (d) => String(FA.indexOf(d) >= 0 ? FA.indexOf(d) : AR.indexOf(d))).replace(/٫/g, ".").replace(/٬/g, ",");
}

/** Numbers written in the text; evidence ids like [E12] and small counts (0–10) are ignored. */
export function numbersIn(text: string): number[] {
  const clean = toLatinDigits(text).replace(/\[E\d+\]/g, "").replace(/(\d),(\d{3})/g, "$1$2");
  return (clean.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter((x) => !(Number.isInteger(x) && Math.abs(x) <= 10));
}

/**
 * The model may only repeat numbers it was given. A number counts as given when it matches an
 * evidence value (or its absolute value) to within its own rounding.
 */
export function unsupportedNumbers(text: string, evidence: readonly Evidence[]): number[] {
  // Labels ("RSI(14)", "MA 20") and timestamps carry numbers the model may repeat too.
  const known = evidence.flatMap((e) => [
    ...(typeof e.value === "number" ? [e.value, Math.abs(e.value)] : numbersIn(String(e.value))),
    ...numbersIn(e.label),
    ...numbersIn(e.asOf.replace(/[-T:.Z]/g, " ")),
  ]);
  return numbersIn(text).filter((x) => {
    const decimals = (String(x).split(".")[1] ?? "").length;
    const tol = 0.5 * 10 ** -decimals + 1e-9;
    return !known.some((k) => Math.abs(Math.abs(x) - Math.abs(k)) <= tol);
  });
}

export type GuardResult = { ok: boolean; unsupported: number[]; banned: string | null };

export function guard(text: string, evidence: readonly Evidence[]): GuardResult {
  const unsupported = unsupportedNumbers(text, evidence);
  const banned = containsBannedClaim(text);
  return { ok: unsupported.length === 0 && !banned, unsupported, banned };
}
