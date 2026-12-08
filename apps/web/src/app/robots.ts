import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  // Outside production every page is kept out of search engines.
  if (process.env.NEXT_PUBLIC_SITE_INDEXABLE !== '1') return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/*/admin', '/*/account', '/*/add', '/*/login'] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
