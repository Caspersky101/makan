import type { Purpose } from './enums';

/** Public URL segment for each purpose on area pages: /ar/for-sale/cairo/new-cairo */
export const PURPOSE_SEGMENTS: Record<Purpose, string> = { sale: 'for-sale', rent: 'for-rent', daily: 'daily-rent' };
export const purposeFromSegment = (s: string): Purpose | null =>
  (Object.entries(PURPOSE_SEGMENTS).find(([, v]) => v === s)?.[0] as Purpose | undefined) ?? null;

export interface AreaLink {
  /** Slug path from the governorate down, e.g. "cairo/new-cairo/fifth-settlement". */
  path: string;
  level: string;
  nameAr: string;
  nameEn: string;
  /** Live listings for the requested purpose. */
  count: number;
}

export interface AreaCategoryStat {
  slug: string;
  group: string;
  nameAr: string;
  nameEn: string;
  count: number;
  medianPrice: number | null;
  medianPricePerM2: number | null;
}

/** Everything an area landing page shows (one purpose, optionally one category). */
export interface AreaPageData {
  id: string;
  level: string;
  path: string;
  nameAr: string;
  nameEn: string;
  lat: number;
  lng: number;
  bounds: { west: number; south: number; east: number; north: number } | null;
  /** From the governorate down to this area (inclusive). */
  breadcrumbs: Array<Pick<AreaLink, 'path' | 'nameAr' | 'nameEn'>>;
  purpose: Purpose;
  category: { slug: string; nameAr: string; nameEn: string } | null;
  /** Live listings per purpose (all categories), for the purpose tabs. */
  counts: Record<Purpose, number>;
  stats: {
    count: number;
    medianPrice: number | null;
    medianPricePerM2: number | null;
    minPrice: number | null;
    maxPrice: number | null;
    updatedAt: string | null;
  };
  categories: AreaCategoryStat[];
  bedrooms: Array<{ bedrooms: number; count: number; medianPrice: number | null }>;
  children: AreaLink[];
}

export interface SitemapData {
  areas: Array<{ path: string; purpose: Purpose; count: number; updatedAt: string | null }>;
  listings: Array<{ ref: string; updatedAt: string }>;
}
