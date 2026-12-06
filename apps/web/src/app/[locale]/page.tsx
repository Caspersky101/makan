import { notFound } from 'next/navigation';
import { isLocale, type CategoryDto } from '@makan/shared';
import { api } from '@/lib/api';
import { parseSearchState } from '@/lib/search-state';
import { MapExplorer } from '@/components/map-explorer';

export default async function HomePage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const initial = parseSearchState(await searchParams);
  let categories: CategoryDto[] = [];
  try { categories = await api.categories(); } catch { /* API down: chips hidden, map still loads */ }
  return <MapExplorer locale={locale} initial={initial} categories={categories} />;
}
