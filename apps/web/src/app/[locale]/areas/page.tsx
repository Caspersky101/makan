import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isLocale, label, PURPOSES, type AreaPageData, type Locale } from '@makan/shared';
import { seoApi } from '@/lib/api';
import { getAreasDict } from '@/lib/i18n-areas';
import { areaHref, SITE_URL } from '@/lib/site';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getAreasDict(locale);
  return {
    title: t.areasTitle, description: t.areasSub,
    alternates: { canonical: `${SITE_URL}/${locale}/areas`, languages: { ar: `${SITE_URL}/ar/areas`, en: `${SITE_URL}/en/areas` } },
  };
}

/** Every open area with listings, as a tree, with a link per purpose. */
export default async function AreasIndex({ params }: { params: Params }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getAreasDict(locale);
  const sm = await seoApi.sitemap().catch(() => ({ areas: [], listings: [] }));
  const paths = [...new Set(sm.areas.map((a) => a.path))].sort().slice(0, 80);
  const pages = (await Promise.all(paths.map((p) => seoApi.areaPage(p, 'sale').catch(() => null)))).filter(Boolean) as AreaPageData[];
  const name = (d: AreaPageData) => (locale === 'ar' ? d.nameAr : d.nameEn);
  // A city that only repeats its governorate's name (Cairo › Cairo) is folded into it.
  const byPath = new Map(pages.map((d) => [d.path, d]));
  const parentOf = (p: string) => p.split('/').slice(0, -1).join('/');
  const hidden = new Set(pages.filter((d) => byPath.get(parentOf(d.path))?.nameEn === d.nameEn).map((d) => d.path));
  const depth = (p: string) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/')).filter((x) => !hidden.has(x)).length;

  return (
    <div className="min-h-dvh">
      <SiteHeader locale={locale as Locale} altHref={`/${locale === 'ar' ? 'en' : 'ar'}/areas`} />
      <main className="mx-auto max-w-4xl px-4 pb-8 pt-6">
        <h1 className="text-3xl font-semibold tracking-tight">{t.areasTitle}</h1>
        <p className="mt-2 text-muted">{t.areasSub}</p>
        <ul className="mt-6 space-y-2">
          {pages.filter((d) => !hidden.has(d.path)).map((d) => {
            const best = PURPOSES.find((p) => d.counts[p] > 0) ?? 'sale';
            return (
              <li key={d.path} style={{ marginInlineStart: `${depth(d.path) * 1.25}rem` }}
                className="flex flex-wrap items-center gap-2 rounded-3xl bg-white px-4 py-3 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
                <Link href={areaHref(locale as Locale, best, d.path)} className={`me-auto ${depth(d.path) === 0 ? 'text-lg font-semibold' : 'font-medium'} hover:underline`}>{name(d)}</Link>
                {PURPOSES.filter((p) => d.counts[p] > 0).map((p) => (
                  <Link key={p} href={areaHref(locale as Locale, p, d.path)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-sand-200 px-3 text-[13px] hover:border-ink">
                    {label('purpose', p, locale as Locale)}<span className="text-muted">{d.counts[p]}</span>
                  </Link>
                ))}
              </li>
            );
          })}
        </ul>
      </main>
      <SiteFooter locale={locale as Locale} />
    </div>
  );
}
