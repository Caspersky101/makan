import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { dir, isLocale, LOCALES } from '@makan/shared';
import { getDict } from '@/lib/i18n';
import { AuthProvider } from '@/lib/auth';
import { FavoritesProvider } from '@/lib/favorites';
import '../globals.css';

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDict(locale);
  return {
    title: { default: `${t.brand} — ${t.tagline}`, template: `%s | ${t.brand}` },
    description: t.tagline,
    alternates: { languages: { ar: '/ar', en: '/en' } },
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f2f2f2' };

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} dir={dir(locale)}>
      <body><AuthProvider><FavoritesProvider>{children}</FavoritesProvider></AuthProvider></body>
    </html>
  );
}
