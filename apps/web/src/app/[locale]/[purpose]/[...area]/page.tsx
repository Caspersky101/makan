import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  DEFAULT_PRICE_PERIOD, formatPriceFull, formatPriceShort, isLocale, label, PURPOSES, purposeFromSegment,
  type AreaPageData, type ListResponse, type Locale, type Purpose,
} from '@makan/shared';
import { api, ApiError, seoApi } from '@/lib/api';
import { getAreasDict } from '@/lib/i18n-areas';
import { areaHref, JsonLd, SITE_URL } from '@/lib/site';
import { ListingCard } from '@/components/listing-card';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { Icon } from '@/components/icons';

type Params = Promise<{ locale: string; purpose: string; area: string[] }>;
type Search = Promise<{ page?: string }>;
const PAGE_SIZE = 24;

/** /ar/for-sale/cairo/new-cairo[/apartment]: the last segment may be a property type. */
async function load(params: Awaited<Params>) {
  const { locale, area } = params;
  const purpose = purposeFromSegment(params.purpose);
  if (!isLocale(locale) || !purpose || !area?.length || area.length > 6 || area.some((s) => !/^[a-z0-9-]+$/.test(s))) notFound();
  const categories = await api.categories().catch(() => []);
  const last = area[area.length - 1]!;
  const category = area.length > 1 && categories.some((c) => c.slug === last) ? last : null;
  const path = (category ? area.slice(0, -1) : area).join('/');
  try {
    return { locale, purpose, data: await seoApi.areaPage(path, purpose, category) };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
}

const nameOf = (x: { nameAr: string; nameEn: string }, locale: Locale) => (locale === 'ar' ? x.nameAr : x.nameEn);

function heading(d: AreaPageData, locale: Locale) {
  const t = getAreasDict(locale);
  const what = d.category ? nameOf(d.category, locale) : t.properties;
  return `${what} ${label('purpose', d.purpose, locale)} ${t.inArea} ${nameOf(d, locale)}`;
}

const price = (n: number | null, locale: Locale, purpose: Purpose) => (n == null ? null : formatPriceFull(n, locale, DEFAULT_PRICE_PERIOD[purpose]));

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const p = await params;
  const { locale, purpose, data: d } = await load(p);
  const t = getAreasDict(locale);
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const self = areaHref(locale, purpose, d.path, d.category?.slug);
  const med = price(d.stats.medianPrice, locale, purpose);
  return {
    title: `${heading(d, locale)} — ${t.listingsFromOwners(d.stats.count)}${page > 1 ? ` · ${t.page(page)}` : ''}`,
    description: t.about(nameOf(d, locale), (d.category ? nameOf(d.category, locale) : t.properties) + ' ' + label('purpose', purpose, locale), d.stats.count, med, null).slice(0, 300),
    alternates: {
      canonical: `${SITE_URL}${self}${page > 1 ? `?page=${page}` : ''}`,
      languages: Object.fromEntries((['ar', 'en'] as const).map((l) => [l, `${SITE_URL}${areaHref(l, purpose, d.path, d.category?.slug)}`])),
    },
    robots: d.stats.count === 0 ? { index: false, follow: true } : undefined,
  };
}

export default async function AreaPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const p = await params;
  const { locale, purpose, data: d } = await load(p);
  const t = getAreasDict(locale);
  const page = Math.max(1, Math.min(50, Number((await searchParams).page) || 1));
  const qs = new URLSearchParams({ purpose, locationId: d.id, sort: 'newest', page: String(page), pageSize: String(PAGE_SIZE), locale });
  if (d.category) qs.set('categories', d.category.slug);
  const list: ListResponse = d.stats.count ? await api.list(qs.toString()) : { total: 0, page: 1, pageSize: PAGE_SIZE, items: [] };
  const pages = Math.ceil(list.total / PAGE_SIZE);
  const self = areaHref(locale, purpose, d.path, d.category?.slug);
  const area = nameOf(d, locale);
  const what = `${d.category ? nameOf(d.category, locale) : t.properties} ${label('purpose', purpose, locale)}`;
  const mapHref = `/${locale}?${new URLSearchParams({ ...(purpose !== 'sale' ? { purpose } : {}), loc: d.id, ...(d.category ? { cat: d.category.slug } : {}), lat: d.lat.toFixed(5), lng: d.lng.toFixed(5), z: d.level === 'compound' ? '15' : d.level === 'district' ? '14' : '12' })}`;
  const crumbs = d.breadcrumbs.filter((b, i, a) => i === 0 || nameOf(b, locale) !== nameOf(a[i - 1]!, locale) || b.path === d.path);
  const tiles: Array<[string, string | null]> = [
    [t.count, d.stats.count.toLocaleString('en-US')],
    [t.medianPrice, price(d.stats.medianPrice, locale, purpose)],
    [t.medianPricePerM2, purpose === 'sale' ? price(d.stats.medianPricePerM2, locale, 'sale') : null],
    [t.priceRange, d.stats.minPrice != null && d.stats.maxPrice != null && d.stats.count > 1
      ? `${formatPriceShort(d.stats.minPrice, locale)} – ${formatPriceShort(d.stats.maxPrice, locale)}` : null],
  ];
  const pageLink = (n: number) => `${self}${n > 1 ? `?page=${n}` : ''}`;

  return (
    <div className="min-h-dvh">
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              ...crumbs.map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: nameOf(b, locale), item: `${SITE_URL}${areaHref(locale, purpose, b.path)}` })),
              ...(d.category ? [{ '@type': 'ListItem', position: crumbs.length + 1, name: nameOf(d.category, locale), item: `${SITE_URL}${self}` }] : []),
            ],
          },
          {
            '@type': 'ItemList', name: heading(d, locale), numberOfItems: list.total,
            itemListElement: list.items.map((c, i) => ({ '@type': 'ListItem', position: (page - 1) * PAGE_SIZE + i + 1, url: `${SITE_URL}/${locale}/listing/${c.ref}` })),
          },
        ],
      }} />
      <SiteHeader locale={locale} mapHref={mapHref} altHref={areaHref(locale === 'ar' ? 'en' : 'ar', purpose, d.path, d.category?.slug)} />

      <main className="mx-auto max-w-6xl px-4 pb-8 pt-4">
        <nav aria-label="breadcrumb" className="flex flex-wrap items-center gap-1 text-[13px] text-muted">
          <Link href={`/${locale}/areas`} className="hover:text-ink">{t.browseAreas}</Link>
          {crumbs.map((b) => (
            <span key={b.path} className="inline-flex items-center gap-1">
              <Icon name="chevron" size={14} className="rtl:rotate-180" />
              {b.path === d.path && !d.category
                ? <span className="text-ink">{nameOf(b, locale)}</span>
                : <Link href={areaHref(locale, purpose, b.path)} className="hover:text-ink">{nameOf(b, locale)}</Link>}
            </span>
          ))}
          {d.category && <span className="inline-flex items-center gap-1"><Icon name="chevron" size={14} className="rtl:rotate-180" /><span className="text-ink">{nameOf(d.category, locale)}</span></span>}
        </nav>

        <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{heading(d, locale)}</h1>
        <p className="mt-2 text-muted">{d.stats.count ? t.listingsFromOwners(d.stats.count) : t.noListings}</p>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {PURPOSES.map((x) => (
            <Link key={x} href={areaHref(locale, x, d.path, d.category?.slug)} aria-current={x === purpose ? 'page' : undefined}
              className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-medium ${x === purpose ? 'bg-ink text-white' : 'bg-white text-ink/75 hover:text-ink'}`}>
              {label('purpose', x, locale)}
              <span className={`rounded-full px-1.5 text-[11.5px] ${x === purpose ? 'bg-white/20' : 'bg-sand-100'}`}>{d.counts[x]}</span>
            </Link>
          ))}
          <Link href={mapHref} className="ms-auto inline-flex h-10 items-center gap-2 rounded-full border border-ink px-4 text-[14px] font-medium hover:bg-ink hover:text-white">
            <Icon name="map" size={17} />{t.openOnMap}
          </Link>
        </div>

        {d.stats.count > 0 && (
          <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tiles.filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="rounded-3xl bg-white p-4 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
                <p className="text-[13px] text-muted">{k}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{v}</p>
              </div>
            ))}
          </section>
        )}

        {d.children.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-semibold">{t.subAreas}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {d.children.map((c) => (
                <li key={c.path}>
                  <Link href={areaHref(locale, purpose, c.path, d.category?.slug)} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[14px] hover:bg-sand-50">
                    {nameOf(c, locale)}<span className="text-[12px] text-muted">{c.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {d.categories.length > 1 && (
          <section className="mt-8">
            <h2 className="text-lg font-semibold">{t.types}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {d.category && (
                <li><Link href={areaHref(locale, purpose, d.path)} className="inline-flex h-10 items-center rounded-full bg-white px-4 text-[14px] hover:bg-sand-50">{t.allTypes}</Link></li>
              )}
              {d.categories.map((c) => (
                <li key={c.slug}>
                  <Link href={areaHref(locale, purpose, d.path, c.slug)} aria-current={d.category?.slug === c.slug ? 'page' : undefined}
                    className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] ${d.category?.slug === c.slug ? 'bg-ink text-white' : 'bg-white hover:bg-sand-50'}`}>
                    {nameOf(c, locale)}<span className={`text-[12px] ${d.category?.slug === c.slug ? 'text-white/70' : 'text-muted'}`}>{c.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {d.bedrooms.length > 1 && (
          <section className="mt-8 max-w-xl">
            <h2 className="text-lg font-semibold">{t.byBedrooms}</h2>
            <dl className="mt-3 divide-y divide-sand-100 rounded-3xl bg-white px-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
              {d.bedrooms.map((b) => (
                <div key={b.bedrooms} className="flex items-center justify-between gap-4 py-3 text-[14px]">
                  <dt className="text-muted">{t.bedrooms(b.bedrooms)} <span className="text-[12px]">({b.count})</span></dt>
                  <dd className="font-semibold tabular-nums">{price(b.medianPrice, locale, purpose)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {list.items.length > 0 && (
          <section className="mt-10">
            <h2 className="text-lg font-semibold">{t.latest}</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {list.items.map((c) => <ListingCard key={c.ref} card={c} locale={locale} />)}
            </div>
            {pages > 1 && (
              <nav className="mt-6 flex items-center justify-center gap-3 text-[14px]" aria-label="pagination">
                {page > 1 && <Link href={pageLink(page - 1)} rel="prev" className="inline-flex h-10 items-center rounded-full bg-white px-5 hover:bg-sand-50">{t.prev}</Link>}
                <span className="text-muted">{t.page(page)} / {pages}</span>
                {page < pages && <Link href={pageLink(page + 1)} rel="next" className="inline-flex h-10 items-center rounded-full bg-white px-5 hover:bg-sand-50">{t.next}</Link>}
              </nav>
            )}
          </section>
        )}

        {d.stats.count > 0 && (
          <p className="mt-10 max-w-3xl text-[14.5px] leading-7 text-ink/80">
            {t.about(area, what, d.stats.count, price(d.stats.medianPrice, locale, purpose), purpose === 'sale' ? price(d.stats.medianPricePerM2, locale, 'sale') : null)}
          </p>
        )}
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
