import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isLocale } from '@makan/shared';
import { getPublishDict } from '@/lib/i18n-publish';
import { LoginFlow } from '@/components/login-flow';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: getPublishDict(locale).signIn, robots: { index: false } } : {};
}

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { next } = await searchParams;
  // Only same-site relative paths, never an open redirect.
  const safeNext = next && /^\/(ar|en)(\/|$)/.test(next) && !next.startsWith('//') ? next : `/${locale}`;
  return <LoginFlow locale={locale} next={safeNext} />;
}
