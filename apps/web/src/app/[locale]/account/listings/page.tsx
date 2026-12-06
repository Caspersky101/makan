import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isLocale } from '@makan/shared';
import { getPublishDict } from '@/lib/i18n-publish';
import { MyListings } from '@/components/my-listings';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getPublishDict(locale).myListings, robots: { index: false } } : {};
}

export default async function MyListingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <MyListings locale={locale} />;
}
