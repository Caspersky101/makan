import Link from 'next/link';
import { formatArea, formatPriceFull, formatPriceShort, label, type ListingCard as Card, type Locale } from '@makan/shared';
import { getDict } from '@/lib/i18n';
import { categoryIcon, Icon } from './icons';

const tone: Record<string, string> = {
  sale: 'from-brand-100 to-brand-200 text-brand-700',
  rent: 'from-[#e3f4f1] to-[#c5e8e2] text-rent',
  daily: 'from-[#fcebe2] to-[#f6d3c0] text-daily',
};

/** Photo, or an illustrated placeholder while listings have no photos (demo data). */
export function CardImage({ card, className = '' }: { card: Card; className?: string }) {
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br ${tone[card.purpose]} ${className}`}>
      {card.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="grid h-full w-full place-items-center opacity-70">
          <Icon name={categoryIcon(card.category.group, card.category.slug)} size={44} strokeWidth={1.3} />
        </div>
      )}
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
    <div className="flex flex-wrap gap-1.5">
      {b.slice(0, 4).map((x) => <span key={x} className="rounded-md bg-sand-100 px-2 py-0.5 text-[11.5px] text-ink/80">{x}</span>)}
    </div>
  );
}

export function ListingCard({ card, locale, active, onHover }: {
  card: Card; locale: Locale; active?: boolean; onHover?: (ref: string | null) => void;
}) {
  const t = getDict(locale);
  return (
    <Link href={`/${locale}/listing/${card.ref}`}
      onMouseEnter={() => onHover?.(card.ref)} onMouseLeave={() => onHover?.(null)}
      className={`group flex gap-3 rounded-2xl border bg-white p-2.5 transition hover:shadow-md ${active ? 'border-brand-500 shadow-md' : 'border-sand-200'}`}>
      <CardImage card={card} className="h-28 w-32 shrink-0 rounded-xl sm:h-32 sm:w-40" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[17px] font-bold text-brand-900">{formatPriceFull(card.price, locale, card.pricePeriod)}</p>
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
