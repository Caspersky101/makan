import type { Locale } from './i18n';
import type { PricePeriod } from './enums';
import { LABELS } from './labels';

const trim = (n: number) => {
  const s = n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
};

/**
 * Short price for map markers: "4.5 مليون", "850 ألف", "1.2 مليار" / "4.5M", "850K".
 * Uses Western digits in Arabic too, matching common Egyptian real-estate usage.
 */
export function formatPriceShort(egp: number, locale: Locale): string {
  const abs = Math.abs(egp);
  if (abs >= 1e9) return locale === 'ar' ? `${trim(egp / 1e9)} مليار` : `${trim(egp / 1e9)}B`;
  if (abs >= 1e6) return locale === 'ar' ? `${trim(egp / 1e6)} مليون` : `${trim(egp / 1e6)}M`;
  if (abs >= 1e3) return locale === 'ar' ? `${trim(egp / 1e3)} ألف` : `${trim(egp / 1e3)}K`;
  return String(Math.round(egp));
}

/** Full price: "4,500,000 ج.م" / "EGP 4,500,000", with the period for rentals. */
export function formatPriceFull(egp: number, locale: Locale, period: PricePeriod = 'total'): string {
  const num = new Intl.NumberFormat('en-US').format(Math.round(egp));
  const base = locale === 'ar' ? `${num} ج.م` : `EGP ${num}`;
  const p = LABELS.pricePeriod[period][locale];
  return p ? `${base} ${p}` : base;
}

export function formatArea(m2: number, locale: Locale): string {
  const num = new Intl.NumberFormat('en-US').format(Math.round(m2));
  return locale === 'ar' ? `${num} م²` : `${num} m²`;
}
