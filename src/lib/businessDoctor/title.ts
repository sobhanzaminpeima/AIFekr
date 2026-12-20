export const UNKNOWN = "نامشخص";

/** A saved report's title: the business name, else the question, else the report's first heading. */
export function reportTitle(name: string | undefined | null, question: string | undefined | null, result: string): string {
  const clean = (t: string) => t.replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
  const short = (t: string) => (t.length > 80 ? `${t.slice(0, 77).trimEnd()}…` : t);
  if (name && clean(name) && clean(name) !== UNKNOWN) return short(clean(name));
  if (question && clean(question)) return short(clean(question));
  const heading = result.split("\n").map(clean).find((l) => l.length > 3);
  return heading ? short(heading) : "گزارش تشخیص کسب‌وکار";
}

