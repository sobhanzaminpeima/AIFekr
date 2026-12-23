/**
 * What an invitation may promise: only the plans the account really has right
 * now, with their real end dates. The same file serves the new design
 * (aifekr-ui lib/invite-offer.ts); keep the two in step.
 */
export type InviteLang = "fa" | "en" | "de" | "tr";
export type InviteAccount = { plan?: string | null; planExpiry?: string | Date | null; crmPlan?: string | null; crmPlanExpiry?: string | Date | null; realEstatePackage?: boolean | null; trialEndsAt?: string | Date | null };
export type InvitePackage = { planCode: string; name: string; nameEn?: string | null };

const COPY = {
  fa: { until: (d: string) => `تا ${d}`, active: "الان روی حسابت فعاله", ready: "حسابت آماده‌ست و می‌تونی همین الان شروع کنی.", free: "حساب رایگان", crmSolo: "CRM انفرادی", crmTeam: "CRM تیمی", estate: "پکیج املاک", and: " و " },
  en: { until: (d: string) => `until ${d}`, active: "active on your account now", ready: "Your account is ready and you can start right away.", free: "Free account", crmSolo: "CRM Solo", crmTeam: "CRM Team", estate: "Real Estate package", and: " and " },
  de: { until: (d: string) => `bis ${d}`, active: "jetzt in deinem Konto aktiv", ready: "Dein Konto ist bereit, du kannst sofort loslegen.", free: "Kostenloses Konto", crmSolo: "CRM Solo", crmTeam: "CRM Team", estate: "Immobilien-Paket", and: " und " },
  tr: { until: (d: string) => `${d} tarihine kadar`, active: "şu anda hesabında etkin", ready: "Hesabın hazır, hemen başlayabilirsin.", free: "Ücretsiz hesap", crmSolo: "CRM Solo", crmTeam: "CRM Team", estate: "Emlak paketi", and: " ve " },
} as const;
const TAG = { fa: "fa-IR", en: "en-GB", de: "de-DE", tr: "tr-TR" } as const;

export function inviteOffer(account: InviteAccount, lang: InviteLang, packages: InvitePackage[] = [], now = Date.now()): { line: string; badges: string[]; footer: string } {
  const c = COPY[lang];
  const ends = (v: string | Date | null | undefined) => (v ? new Date(v).getTime() : null);
  const live = (end: number | null) => end === null || end > now;
  const date = (end: number) => new Date(end).toLocaleDateString(TAG[lang], { year: "numeric", month: "long", day: "numeric" });
  const items: { name: string; end: number | null }[] = [];
  const planEnd = ends(account.planExpiry), crmEnd = ends(account.crmPlanExpiry), trialEnd = ends(account.trialEndsAt);
  if (account.plan && account.plan !== "FREE" && live(planEnd)) {
    const p = packages.find((x) => x.planCode === account.plan);
    items.push({ name: (p && (lang === "fa" ? p.name : p.nameEn || p.name)) || account.plan, end: planEnd });
  }
  if (account.crmPlan && account.crmPlan !== "NONE" && live(crmEnd)) items.push({ name: account.crmPlan === "TEAM" ? c.crmTeam : c.crmSolo, end: crmEnd });
  if (account.realEstatePackage && trialEnd !== null && trialEnd > now) items.push({ name: c.estate, end: trialEnd });
  if (!items.length) return { line: c.ready, badges: [c.free], footer: "" };
  const label = (i: { name: string; end: number | null }) => (i.end === null ? i.name : `${i.name} (${c.until(date(i.end))})`);
  const dated = items.map((i) => i.end).filter((e): e is number => e !== null);
  return { line: `${items.map(label).join(c.and)} ${c.active}.`, badges: items.map(label), footer: dated.length ? c.until(date(Math.min(...dated))) : "" };
}
