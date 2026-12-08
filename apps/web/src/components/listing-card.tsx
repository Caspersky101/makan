import Link from 'next/link';
import { formatArea, formatPriceFull, formatPriceShort, label, type ListingCard as Card, type Locale } from '@makan/shared';
import { getDict } from '@/lib/i18n';
import { Icon } from './icons';
import { FavoriteButton } from './favorite-button';

/**
 * Demo listings have no photos: they show a neutral illustration instead (published listings
 * always have at least three real photos).
 */
const illustration = (group: string, slug: string) =>
  ['villa', 'townhouse', 'twin-house', 'chalet'].includes(slug) ? '/illustrations/villa-day.svg'
    : group === 'residential' ? '/illustrations/interior-light.svg' : '/illustrations/tower.svg';

/** Photo, or an illustration while a (demo) listing has no photos. */
export function CardImage({ card, className = '', locale }: { card: Card; className?: string; locale?: Locale }) {
  return (
    <div className={`relative overflow-hidden bg-sand-100 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={card.coverUrl ?? illustration(card.category.group, card.category.slug)} alt="" className="h-full w-full object-cover" loading="lazy" />
      {locale && <FavoriteButton refCode={card.ref} locale={locale} className="absolute end-2 top-2 h-8 w-8" size={16} />}
      {card.featured && (
        <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-full bg-promo px-2 py-0.5 text-[11px] font-semibold text-ink">
          <Icon name="star" size={12} fill="currentColor" />
        </span>
      )}
    </div>
  );
}

export function Specs({ card, locale }: { card: Card; locale: Locale }) {
  const t = getDict(locale);
  const items: Array<[string, string]> = [];
  if (card.bedrooms != null) items.push(['bed', t.beds(card.bedrooms)]);
  if (card.bathrooms != null) items.push(['bath', t.baths(card.bathrooms)]);
  if (card.areaM2) items.push(['area', formatArea(card.areaM2, locale)]);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
      {items.map(([icon, text]) => (
        <span key={icon} className="inline-flex items-center gap-1"><Icon name={icon} size={15} />{text}</span>
      ))}
    </div>
  );
}

export function locationLine(card: Card, locale: Locale) {
  return card.locations.slice(1).reverse().map((l) => (locale === 'ar' ? l.nameAr : l.nameEn)).join(locale === 'ar' ? '، ' : ', ');
}

export function Badges({ card, locale }: { card: Card; locale: Locale }) {
  const t = getDict(locale);
  const b: string[] = [];
  if (card.paymentMethod === 'installments' || card.paymentMethod === 'cash_or_installments') {
    b.push(card.downPayment && card.installmentYears
      ? `${t.downPayment} ${formatPriceShort(card.downPayment, locale)} · ${t.years(card.installmentYears)}`
      : t.installments);
  }
  if (card.completionStatus && card.completionStatus !== 'ready') {
    b.push(card.deliveryDate ? `${t.delivery} ${card.deliveryDate.slice(0, 4)}` : label('completion', card.completionStatus, locale));
  } else if (card.completionStatus === 'ready' && card.purpose === 'sale') b.push(label('completion', 'ready', locale));
  if (card.finishing) b.push(label('finishing', card.finishing, locale));
  if (card.purpose !== 'sale' && card.furnishing) b.push(label('furnishing', card.furnishing, locale));
  if (card.saleSource === 'developer') b.push(label('saleSource', 'developer', locale));
  return (
    <div className="flex flex-wrap gap-1.5 overflow-hidden">
      {b.slice(0, 4).map((x) => <span key={x} className="rounded-full border border-sand-200 bg-white px-2.5 py-0.5 text-[11.5px] text-ink/80">{x}</span>)}
    </div>
  );
}

export function ListingCard({ card, locale, active, onHover, awayLabel }: {
  card: Card; locale: Locale; active?: boolean; onHover?: (ref: string | null) => void;
  /** "120 m away", when searching near the visitor. */
  awayLabel?: string;
}) {
  const t = getDict(locale);
  return (
    <Link href={`/${locale}/listing/${card.ref}`}
      // Hover handlers only on the map page (client); area pages render this on the server.
      {...(onHover ? { onMouseEnter: () => onHover(card.ref), onMouseLeave: () => onHover(null) } : {})}
      className={`group flex gap-3 overflow-hidden rounded-3xl border bg-white p-2 shadow-[0_6px_20px_rgba(0,0,0,0.05)] transition hover:shadow-[0_12px_30px_rgba(0,0,0,0.09)] ${active ? 'border-ink' : 'border-transparent'}`}>
      <CardImage card={card} locale={locale} className="h-28 w-32 shrink-0 rounded-2xl sm:h-32 sm:w-40" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[17px] font-bold">{formatPriceFull(card.price, locale, card.pricePeriod)}</p>
          {awayLabel && <span className="shrink-0 rounded-full bg-ink px-2 py-0.5 text-[11.5px] font-medium text-white">{awayLabel}</span>}
        </div>
        <h3 className="line-clamp-1 text-[14px] font-medium group-hover:text-brand-700">{card.title}</h3>
        <p className="flex items-center gap-1 truncate text-[12.5px] text-muted">
          <Icon name="pin" size={14} className="shrink-0" />
          <span className="truncate">{locationLine(card, locale)}</span>
          {card.verifiedOnSite && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium text-verified" title={t.verifiedOnSiteHint}>
              <Icon name="verified" size={13} />{t.verifiedOnSite}
            </span>
          )}
        </p>
        <Specs card={card} locale={locale} />
        <Badges card={card} locale={locale} />
      </div>
    </Link>
  );
}
