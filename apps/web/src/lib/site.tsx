import { PURPOSE_SEGMENTS, type Locale, type Purpose } from '@makan/shared';

/** Public origin of the site, for canonical URLs, the sitemap and structured data. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** /ar/for-sale/cairo/new-cairo[/apartment] */
export const areaHref = (locale: Locale, purpose: Purpose, path: string, category?: string | null) =>
  `/${locale}/${PURPOSE_SEGMENTS[purpose]}/${path}${category ? `/${category}` : ''}`;

/** Slug path of a listing's area chain (governorate → … → the given depth). */
export const slugPath = (locs: Array<{ slug: string }>, depth = locs.length) => locs.slice(0, depth).map((l) => l.slug).join('/');

/** Inline JSON-LD (escaped so it cannot close the script tag). */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
