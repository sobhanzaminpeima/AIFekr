// Accounting modes: one ledger engine, a different front door per kind of business.
// The mode only decides what is SHOWN and what the home page looks like; every mode
// writes the same double-entry books, so switching mode never loses or hides data
// for good (the "professional" mode always shows everything).

export const ACCOUNTING_MODES = ["str_host", "real_estate", "service", "retail", "freelancer", "professional"] as const;
export type AccountingMode = (typeof ACCOUNTING_MODES)[number];

export const MODE_CURRENCIES = ["IRT", "USD", "EUR", "GBP", "TRY"] as const;

export function isAccountingMode(v: unknown): v is AccountingMode {
  return typeof v === "string" && (ACCOUNTING_MODES as readonly string[]).includes(v);
}

export function scopeKeyOf(workspaceUserId: string, businessId?: string | null) {
  return `${workspaceUserId}:${businessId || ""}`;
}

/** First guess for a workspace that has not chosen: its own data says what it does. */
export function suggestMode(input: { shortTermUnits: number; otherProperties: number; invoices: number }): AccountingMode {
  if (input.shortTermUnits > 0 && input.shortTermUnits >= input.otherProperties) return "str_host";
  if (input.otherProperties > 0) return "real_estate";
  if (input.invoices > 0) return "service";
  return "freelancer";
}

/** Most common currency among the workspace's properties, else the language default. */
export function suggestCurrency(propertyCurrencies: (string | null)[], lang: string): string {
  const counts = new Map<string, number>();
  for (const c of propertyCurrencies) if (c && (MODE_CURRENCIES as readonly string[]).includes(c)) counts.set(c, (counts.get(c) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top || (lang === "fa" ? "IRT" : lang === "de" ? "EUR" : lang === "tr" ? "TRY" : "USD");
}
