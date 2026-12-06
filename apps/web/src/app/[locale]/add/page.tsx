import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isLocale } from '@makan/shared';
import { getPublishDict } from '@/lib/i18n-publish';
import { AddWizard } from '@/components/add-wizard';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getPublishDict(locale).addTitle, robots: { index: false } } : {};
}

export default async function AddPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ id?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { id } = await searchParams;
  const draftId = id && /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
  // Keyed so that "add another" starts a fresh wizard.
  return <AddWizard key={draftId ?? 'new'} locale={locale} draftId={draftId} />;
}
