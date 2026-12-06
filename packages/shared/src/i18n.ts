export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ar';
export const isLocale = (v: string): v is Locale => (LOCALES as readonly string[]).includes(v);
export const dir = (locale: Locale) => (locale === 'ar' ? 'rtl' : 'ltr');
