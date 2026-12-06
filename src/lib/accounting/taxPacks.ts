// Country tax packs (finance phase 5): the standard VAT rates of each market AIFekr sells in, added in one
// click as AccountingTaxRate rows. Rates are the published standard rates as of late 2026; the pack says
// so on screen and the user can edit or delete any of them, because rules change and some businesses
// qualify for special schemes. Nothing here files a return: the VAT report sums what was recorded.
export type TaxPack = { country: string; fa: string; en: string; currency: string; rates: { name: string; nameEn: string; ratePercent: number; isDefault?: boolean }[]; notesFa: string; notesEn: string };

export const TAX_PACKS: TaxPack[] = [
  { country: "IR", fa: "ایران", en: "Iran", currency: "IRT", rates: [
      { name: "مالیات بر ارزش افزوده ۱۰٪", nameEn: "VAT 10%", ratePercent: 10, isDefault: true },
      { name: "معاف", nameEn: "Exempt", ratePercent: 0 },
    ], notesFa: "نرخ عمومی ارزش افزوده ۱۰٪ (۹٪ مالیات + ۱٪ عوارض). اجارهٔ مسکونی و برخی کالاها معاف‌اند.", notesEn: "Standard VAT 10% (9% tax + 1% levy). Residential rent and some goods are exempt." },
  { country: "CY", fa: "قبرس", en: "Cyprus", currency: "EUR", rates: [
      { name: "ارزش افزوده ۱۹٪", nameEn: "VAT 19%", ratePercent: 19, isDefault: true },
      { name: "ارزش افزوده ۹٪ (اقامت کوتاه‌مدت و رستوران)", nameEn: "VAT 9% (short stays, restaurants)", ratePercent: 9 },
      { name: "ارزش افزوده ۵٪", nameEn: "VAT 5%", ratePercent: 5 },
      { name: "ارزش افزوده ۳٪", nameEn: "VAT 3%", ratePercent: 3 },
      { name: "معاف", nameEn: "Exempt", ratePercent: 0 },
    ], notesFa: "اقامت کوتاه‌مدت (مثل Airbnb) معمولاً ۹٪ است. ثبت در ارزش افزوده بالاتر از سقف فروش سالانه الزامی است.", notesEn: "Short-term accommodation (e.g. Airbnb) is usually 9%. VAT registration is required above the annual turnover threshold." },
  { country: "TRNC", fa: "قبرس شمالی", en: "North Cyprus", currency: "TRY", rates: [
      { name: "KDV ۱۶٪", nameEn: "KDV 16%", ratePercent: 16, isDefault: true },
      { name: "KDV ۱۰٪ (اقامتگاه)", nameEn: "KDV 10% (accommodation)", ratePercent: 10 },
      { name: "KDV ۵٪", nameEn: "KDV 5%", ratePercent: 5 },
      { name: "معاف", nameEn: "Exempt", ratePercent: 0 },
    ], notesFa: "نرخ‌های KDV قبرس شمالی؛ اجارهٔ کوتاه‌مدت ممکن است مشمول عوارض شهرداری هم باشد.", notesEn: "North Cyprus KDV rates; short lets may also owe a municipal accommodation levy." },
  { country: "TR", fa: "ترکیه", en: "Türkiye", currency: "TRY", rates: [
      { name: "KDV ۲۰٪", nameEn: "KDV 20%", ratePercent: 20, isDefault: true },
      { name: "KDV ۱۰٪", nameEn: "KDV 10%", ratePercent: 10 },
      { name: "KDV ۱٪", nameEn: "KDV 1%", ratePercent: 1 },
      { name: "مالیات اقامت ۲٪", nameEn: "Accommodation tax 2%", ratePercent: 2 },
      { name: "معاف", nameEn: "Exempt", ratePercent: 0 },
    ], notesFa: "مالیات اقامت ۲٪ جدا از KDV روی اقامتگاه‌ها اعمال می‌شود.", notesEn: "The 2% accommodation tax applies to lodging on top of KDV." },
  { country: "GB", fa: "بریتانیا", en: "United Kingdom", currency: "GBP", rates: [
      { name: "ارزش افزوده ۲۰٪", nameEn: "VAT 20%", ratePercent: 20, isDefault: true },
      { name: "ارزش افزوده ۵٪", nameEn: "VAT 5%", ratePercent: 5 },
      { name: "صفر درصد", nameEn: "Zero-rated", ratePercent: 0 },
    ], notesFa: "ثبت در VAT بالاتر از سقف فروش سالانه الزامی است.", notesEn: "VAT registration is required above the annual turnover threshold." },
  { country: "DE", fa: "آلمان", en: "Germany", currency: "EUR", rates: [
      { name: "MwSt ۱۹٪", nameEn: "VAT 19%", ratePercent: 19, isDefault: true },
      { name: "MwSt ۷٪ (اقامت و غذا)", nameEn: "VAT 7% (accommodation, food)", ratePercent: 7 },
      { name: "معاف", nameEn: "Exempt", ratePercent: 0 },
    ], notesFa: "کسب‌وکار کوچک (Kleinunternehmer) می‌تواند بدون ارزش افزوده کار کند.", notesEn: "Small businesses (Kleinunternehmer) may opt out of charging VAT." },
  { country: "AE", fa: "امارات", en: "UAE", currency: "USD", rates: [
      { name: "VAT ۵٪", nameEn: "VAT 5%", ratePercent: 5, isDefault: true },
      { name: "صفر درصد", nameEn: "Zero-rated", ratePercent: 0 },
    ], notesFa: "نرخ عمومی ۵٪.", notesEn: "Standard rate 5%." },
];

export const packFor = (country: string) => TAX_PACKS.find((p) => p.country === country.toUpperCase()) ?? null;

/** Rates of a pack not yet present (matched by rate and name), so applying a pack twice adds nothing. */
export function missingRates(pack: TaxPack, existing: { name: string; ratePercent: number }[], lang: string) {
  const have = new Set(existing.map((e) => `${e.ratePercent}|${e.name.trim().toLowerCase()}`));
  return pack.rates
    .filter((r) => !have.has(`${r.ratePercent}|${r.name.trim().toLowerCase()}`) && !have.has(`${r.ratePercent}|${r.nameEn.trim().toLowerCase()}`))
    .map((r) => ({ name: lang === "fa" ? r.name : r.nameEn, ratePercent: r.ratePercent, isDefault: !!r.isDefault }));
}
