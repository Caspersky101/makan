import Link from 'next/link';
import type { Locale } from '@makan/shared';
import { getDict } from '@/lib/i18n';
import { getAreasDict } from '@/lib/i18n-areas';
import { Icon, Logo } from './icons';
import { UserMenu } from './user-menu';

/** Header for content pages (area pages, areas index). */
export function SiteHeader({ locale, mapHref, altHref }: { locale: Locale; mapHref?: string; altHref?: string }) {
  const t = getDict(locale);
  return (
    <header className="sticky top-0 z-20 bg-[#f4f4f4]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3">
        <Link href={`/${locale}`} className="flex items-center gap-1.5">
          <Logo size={30} /><span className="text-lg font-semibold tracking-tight">{t.brand}</span>
        </Link>
        <div className="ms-auto flex items-center gap-2">
          {altHref && (
            <Link href={altHref} className="hidden h-10 items-center gap-1.5 rounded-full px-3 text-sm hover:bg-white sm:inline-flex">
              <Icon name="globe" size={17} />{locale === 'ar' ? 'English' : 'عربي'}
            </Link>
          )}
          <Link href={mapHref ?? `/${locale}`} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm shadow-[0_2px_10px_rgba(0,0,0,0.06)] hover:bg-sand-50">
            <Icon name="map" size={17} />{t.map}
          </Link>
          <UserMenu locale={locale} />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ locale }: { locale: Locale }) {
  const a = getAreasDict(locale);
  return (
    <footer className="mt-16 border-t border-sand-200">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-8 text-[13.5px] text-muted">
        <span className="flex items-center gap-1.5 text-ink"><Logo size={22} />{a.footerNote}</span>
        <nav className="ms-auto flex gap-5">
          <Link href={`/${locale}/areas`} className="hover:text-ink">{a.browseAreas}</Link>
          <Link href={`/${locale}/add`} className="hover:text-ink">{a.addUnit}</Link>
        </nav>
      </div>
    </footer>
  );
}
