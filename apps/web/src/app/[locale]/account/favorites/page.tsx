import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isLocale } from '@makan/shared';
import { getEngagementDict } from '@/lib/i18n-engagement';
import { FavoritesPage } from '@/components/account-pages';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getEngagementDict(locale).favorites, robots: { index: false } } : {};
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <FavoritesPage locale={locale} />;
}
