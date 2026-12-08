import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  formatArea, formatPriceFull, formatPriceShort, isLocale, label, type ListingDetails, type Locale,
} from '@makan/shared';
import { api, ApiError } from '@/lib/api';
import { getDict } from '@/lib/i18n';
import { CardImage, locationLine } from '@/components/listing-card';
import { ContactButtons } from '@/components/contact-buttons';
import { getTrustDict } from '@/lib/i18n-trust';
import { ReportButton } from '@/components/report-button';
import { FavoriteButton } from '@/components/favorite-button';
import { ViewBeacon } from '@/components/view-beacon';
import { Icon, Logo } from '@/components/icons';
import { SiteFooter } from '@/components/site-chrome';
import { areaHref, JsonLd, SITE_URL, slugPath } from '@/lib/site';

type Params = Promise<{ locale: string; ref: string }>;

async function load(locale: string, ref: string) {
  if (!isLocale(locale)) notFound();
  try {
    return await api.listing(ref, locale);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, ref } = await params;
  const l = await load(locale, ref);
  return {
    title: l.title,
    description: `${formatPriceFull(l.price, locale as Locale, l.pricePeriod)} · ${locationLine(l, locale as Locale)} · ${l.description.slice(0, 140)}`,
    alternates: {
      canonical: `${SITE_URL}/${locale}/listing/${l.ref}`,
      languages: { ar: `${SITE_URL}/ar/listing/${l.ref}`, en: `${SITE_URL}/en/listing/${l.ref}` },
    },
    openGraph: { title: l.title, type: 'website', url: `${SITE_URL}/${locale}/listing/${l.ref}`, images: l.media.slice(0, 1).map((m) => m.url) },
  };
}

/** Static map preview (one cheap request instead of a dynamic map load). The pin is the building. */
function staticMapUrl(l: ListingDetails, locale: Locale) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) return null;
  const p = new URLSearchParams({ size: '640x320', scale: '2', zoom: '17', center: `${l.lat},${l.lng}`, language: locale, region: 'EG', key });
  p.append('markers', `color:0x4b3bff|${l.lat},${l.lng}`);
  return `https://maps.googleapis.com/maps/api/staticmap?${p}`;
}

function Fact({ label: k, value }: { label: string; value: React.ReactNode }) {
  if (value == null || value === '') return null;
  return (
    <div className="flex justify-between gap-4 border-b border-sand-100 py-2.5 text-[14px] last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className="text-end font-medium">{value}</dd>
    </div>
  );
}

export default async function ListingPage({ params }: { params: Params }) {
  const { locale: loc, ref } = await params;
  const l = await load(loc, ref);
  const locale = loc as Locale;
  const t = getDict(locale);
  const mapUrl = staticMapUrl(l, locale);
  const onMapHref = `/${locale}?${new URLSearchParams({ ...(l.purpose !== 'sale' ? { purpose: l.purpose } : {}), lat: l.lat.toFixed(5), lng: l.lng.toFixed(5), z: '16' })}`;
  const yes = locale === 'ar' ? 'نعم' : 'Yes';

  const url = `${SITE_URL}/${locale}/listing/${l.ref}`;
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'RealEstateListing', '@id': url, url, name: l.title, description: l.description,
        ...(l.publishedAt ? { datePosted: l.publishedAt } : {}),
        image: l.media.map((m) => m.url).slice(0, 6),
        offers: {
          '@type': 'Offer', price: l.price, priceCurrency: 'EGP', availability: 'https://schema.org/InStock',
          businessFunction: l.purpose === 'sale' ? 'https://purl.org/goodrelations/v1#Sell' : 'https://purl.org/goodrelations/v1#LeaseOut',
        },
        contentLocation: {
          '@type': 'Place',
          address: {
            '@type': 'PostalAddress', addressCountry: 'EG',
            ...(l.streetName ? { streetAddress: l.streetName } : {}),
            addressLocality: l.locations.at(-1) ? (locale === 'ar' ? l.locations.at(-1)!.nameAr : l.locations.at(-1)!.nameEn) : undefined,
            addressRegion: l.locations[0] ? (locale === 'ar' ? l.locations[0].nameAr : l.locations[0].nameEn) : undefined,
          },
          geo: { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lng },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          ...l.locations.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: locale === 'ar' ? x.nameAr : x.nameEn, item: `${SITE_URL}${areaHref(locale, l.purpose, slugPath(l.locations, i + 1))}` })),
          { '@type': 'ListItem', position: l.locations.length + 1, name: l.title, item: url },
        ],
      },
    ],
  };

  return (
    <div className="min-h-dvh">
      <JsonLd data={ld} />
      <ViewBeacon refCode={l.ref} />
      <header className="sticky top-0 z-20 bg-[#f4f4f4]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link href={`/${locale}`} className="flex items-center gap-1.5">
            <Logo size={30} /><span className="text-lg font-semibold tracking-tight">{t.brand}</span>
          </Link>
          <Link href={onMapHref} className="ms-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm shadow-[0_2px_10px_rgba(0,0,0,0.06)] hover:bg-sand-50">
            <Icon name="map" size={17} />{t.openOnMap}
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          {/* breadcrumb */}
          <nav className="flex flex-wrap items-center gap-1 text-[13px] text-muted" aria-label="breadcrumb">
            <Link href={areaHref(locale, l.purpose, slugPath(l.locations, 1))} className="hover:text-ink">{label('purpose', l.purpose, locale)}</Link>
            {l.locations.map((x, i) => (
              <span key={x.id} className="inline-flex items-center gap-1">
                <Icon name="chevron" size={14} className="rtl:rotate-180" />
                <Link href={areaHref(locale, l.purpose, slugPath(l.locations, i + 1))} className="hover:text-ink">{locale === 'ar' ? x.nameAr : x.nameEn}</Link>
              </span>
            ))}
          </nav>

          {l.media.length > 0 ? (
            <div className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={l.media[0]!.url} alt={l.title} className="aspect-[16/9] w-full rounded-[2rem] bg-sand-100 object-cover" />
              {l.media.length > 1 && (
                <div className="no-scrollbar flex gap-2 overflow-x-auto">
                  {l.media.slice(1).map((m) => (
                    <a key={m.url} href={m.url} target="_blank" rel="noreferrer" className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url.replace(/\.webp$/, '_t.webp')} alt="" loading="lazy" className="h-24 w-32 rounded-2xl bg-sand-100 object-cover sm:h-28 sm:w-40" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <CardImage card={l} className="aspect-[16/9] w-full rounded-[2rem]" />
          )}

          <section>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-ink px-3 py-1 text-xs font-medium text-white">{locale === 'ar' ? l.category.nameAr : l.category.nameEn}</span>
              {l.featured && <span className="rounded-full bg-promo px-3 py-1 text-xs font-semibold">{t.featured}</span>}
              {l.verifiedOnSite && <span className="inline-flex items-center gap-1 rounded-full bg-verified/10 px-3 py-1 text-xs font-semibold text-verified"><Icon name="verified" size={14} />{t.verifiedOnSite}</span>}
              {l.priceNegotiable && <span className="rounded-full bg-sand-100 px-3 py-1 text-xs">{t.negotiable}</span>}
            </div>
            <div className="mt-3 flex items-start justify-between gap-3"><h1 className="text-2xl font-semibold leading-snug">{l.title}</h1><FavoriteButton refCode={l.ref} locale={locale} className="h-11 w-11 shrink-0" size={20} /></div>
            <p className="mt-1 flex items-center gap-1 text-muted"><Icon name="pin" size={16} />{locationLine(l, locale)}{l.streetName ? ` · ${l.streetName}` : ''}</p>
            <p className="mt-4 text-3xl font-bold tracking-tight">{formatPriceFull(l.price, locale, l.pricePeriod)}</p>
            {l.pricePerM2 && l.purpose === 'sale' && <p className="mt-1 text-sm text-muted">{t.pricePerM2}: {formatPriceFull(l.pricePerM2, locale)}</p>}
          </section>

          <section className="grid grid-cols-3 gap-2 sm:max-w-md">
            {l.bedrooms != null && <div className="rounded-2xl bg-white p-3 text-center shadow-[0_4px_18px_rgba(0,0,0,0.04)]"><Icon name="bed" className="mx-auto text-ink" /><p className="mt-1 text-sm font-medium">{t.beds(l.bedrooms)}</p></div>}
            {l.bathrooms != null && <div className="rounded-2xl bg-white p-3 text-center shadow-[0_4px_18px_rgba(0,0,0,0.04)]"><Icon name="bath" className="mx-auto text-ink" /><p className="mt-1 text-sm font-medium">{t.baths(l.bathrooms)}</p></div>}
            {l.areaM2 != null && <div className="rounded-2xl bg-white p-3 text-center shadow-[0_4px_18px_rgba(0,0,0,0.04)]"><Icon name="area" className="mx-auto text-ink" /><p className="mt-1 text-sm font-medium">{formatArea(l.areaM2, locale)}</p></div>}
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-3xl bg-white p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
              <h2 className="mb-2 font-semibold">{t.egyptSpecs}</h2>
              <dl>
                <Fact label={t.payment} value={l.paymentMethod && label('paymentMethod', l.paymentMethod, locale)} />
                <Fact label={t.downPayment} value={l.downPayment && `${formatPriceFull(l.downPayment, locale)}${l.downPaymentPct ? ` (${l.downPaymentPct}%)` : ''}`} />
                <Fact label={t.installmentYearsMin.replace(/\s*\(.*\)/, '')} value={l.installmentYears && t.years(l.installmentYears)} />
                <Fact label={t.monthly} value={l.monthlyInstallment && formatPriceFull(l.monthlyInstallment, locale)} />
                <Fact label={t.completion} value={l.completionStatus && label('completion', l.completionStatus, locale)} />
                <Fact label={t.delivery} value={l.deliveryDate?.slice(0, 7)} />
                <Fact label={t.saleSource} value={l.saleSource && label('saleSource', l.saleSource, locale)} />
                <Fact label={t.finishing} value={l.finishing && label('finishing', l.finishing, locale)} />
                <Fact label={t.furnishing} value={l.furnishing && label('furnishing', l.furnishing, locale)} />
                <Fact label={t.maintenance} value={l.maintenanceFee && formatPriceShort(l.maintenanceFee, locale)} />
              </dl>
            </section>
            <section className="rounded-3xl bg-white p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
              <h2 className="mb-2 font-semibold">{t.keyFacts}</h2>
              <dl>
                <Fact label={t.ref} value={<span dir="ltr">{l.ref}</span>} />
                <Fact label={t.floor} value={l.floor != null ? `${l.floor}${l.totalFloors ? ` / ${l.totalFloors}` : ''}` : null} />
                <Fact label={t.land} value={l.landAreaM2 && formatArea(l.landAreaM2, locale)} />
                <Fact label={t.garden} value={l.gardenM2 && formatArea(l.gardenM2, locale)} />
                <Fact label={t.legal} value={l.legalStatus && label('legalStatus', l.legalStatus, locale)} />
                <Fact label={locale === 'ar' ? 'غاز طبيعي' : 'Natural gas'} value={l.utilities.natural_gas ? yes : null} />
                <Fact label={locale === 'ar' ? 'عداد كهرباء' : 'Electricity meter'} value={l.utilities.electricity_meter ? yes : null} />
              </dl>
            </section>
          </div>

          {l.amenities.length > 0 && (
            <section>
              <h2 className="mb-3 font-semibold">{t.amenities}</h2>
              <ul className="flex flex-wrap gap-2">
                {l.amenities.map((a) => (
                  <li key={a.slug} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
                    <Icon name="check" size={15} className="text-ink" />{locale === 'ar' ? a.nameAr : a.nameEn}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="mb-2 font-semibold">{t.description}</h2>
            <p className="whitespace-pre-line leading-8 text-ink/90">{l.description}</p>
          </section>

          <section>
            <h2 className="mb-3 font-semibold">{t.location}</h2>
            <Link href={onMapHref} className="block overflow-hidden rounded-3xl shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
              {mapUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={mapUrl} alt={t.location} className="aspect-[2/1] w-full object-cover" loading="lazy" />
              ) : (
                <div className="grid aspect-[2/1] place-items-center bg-sand-100 text-ink">
                  <span className="inline-flex items-center gap-2 font-medium"><Icon name="map" />{t.openOnMap}</span>
                </div>
              )}
            </Link>
            <p className="mt-2 flex items-start gap-1.5 text-sm text-muted">
              {l.verifiedOnSite
                ? <><Icon name="verified" size={17} className="mt-0.5 shrink-0 text-verified" /><span><b className="font-semibold text-verified">{t.verifiedOnSite}</b> — {t.verifiedOnSiteHint}. </span></>
                : <Icon name="pin" size={16} className="mt-0.5 shrink-0" />}
              <span>{t.exactPinNote}</span>
            </p>
          </section>
        </div>

        {/* sidebar */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-3xl bg-white p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
            <p className="text-sm text-muted">{t.advertiser}</p>
            <p className="mt-1 flex items-center gap-2 text-lg font-semibold">
              {l.advertiser.name}
              {l.advertiser.verified && <span className="inline-flex items-center gap-0.5 rounded-full bg-ink px-2 py-0.5 text-[11px] font-medium text-white"><Icon name="check" size={12} />{t.verified}</span>}
            </p>
            <p className="text-sm text-muted">{t.advertiserKinds[l.advertiser.kind]}</p>
            {l.confirmedOwnerBy > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-[13px] font-medium text-verified">
                <Icon name="verified" size={15} className="mt-0.5 shrink-0" />{getTrustDict(locale).confirmedOwner(l.confirmedOwnerBy)}
              </p>
            )}
            <div className="mt-4"><ContactButtons refCode={l.ref} locale={locale} phone={l.contact.phone} whatsapp={l.contact.whatsapp} title={l.title} /></div>
            <p className="mt-4 flex items-center gap-1 text-xs text-muted"><Icon name="eye" size={14} />{t.views(l.viewsCount)}</p>
          </div>
          <div className="px-2"><ReportButton refCode={l.ref} locale={locale} /></div>
        </aside>
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
