import type { MetadataRoute } from 'next';
import { seoApi } from '@/lib/api';
import { areaHref, SITE_URL } from '@/lib/site';

// Rendered per request: the API answer itself is cached for 15 minutes, and only a good one is,
// so a moment of API downtime never leaves an empty sitemap cached.
export const dynamic = 'force-dynamic';

/** Home, the areas index, every open area page per purpose, and every live listing, in Arabic and English. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const data = await seoApi.sitemap().catch(() => ({ areas: [], listings: [] }));
  const both = (path: (l: 'ar' | 'en') => string) => ({ languages: { ar: `${SITE_URL}${path('ar')}`, en: `${SITE_URL}${path('en')}` } });
  return [
    { url: `${SITE_URL}/ar`, alternates: both((l) => `/${l}`), changeFrequency: 'hourly', priority: 1 },
    { url: `${SITE_URL}/ar/areas`, alternates: both((l) => `/${l}/areas`), changeFrequency: 'daily', priority: 0.8 },
    ...data.areas.map((a) => ({
      url: `${SITE_URL}${areaHref('ar', a.purpose, a.path)}`,
      alternates: both((l) => areaHref(l, a.purpose, a.path)),
      lastModified: a.updatedAt ?? undefined, changeFrequency: 'daily' as const, priority: 0.7,
    })),
    ...data.listings.map((x) => ({
      url: `${SITE_URL}/ar/listing/${x.ref}`,
      alternates: both((l) => `/${l}/listing/${x.ref}`),
      lastModified: x.updatedAt, changeFrequency: 'weekly' as const, priority: 0.5,
    })),
  ];
}
