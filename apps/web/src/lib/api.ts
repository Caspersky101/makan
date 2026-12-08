import type {
  BBox, BoundaryFeatureCollection, CategoryDto, ListResponse, ListingDetails, LocationSearchResult, MapResponse, Purpose,
} from '@makan/shared';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function get<T>(path: string, init?: RequestInit & { next?: { revalidate?: number } }): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, init);
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${path}`);
  return res.json() as Promise<T>;
}

export const bboxParam = (b: BBox) => [b.west, b.south, b.east, b.north].map((n) => n.toFixed(5)).join(',');

export const api = {
  categories: (purpose?: Purpose) => get<CategoryDto[]>(`/v1/categories${purpose ? `?purpose=${purpose}` : ''}`, { next: { revalidate: 300 } }),
  map: (qs: string, signal?: AbortSignal) => get<MapResponse>(`/v1/map/listings?${qs}`, { signal }),
  list: (qs: string, signal?: AbortSignal) => get<ListResponse>(`/v1/listings?${qs}`, { signal }),
  listing: (ref: string, locale: string) => get<ListingDetails>(`/v1/listings/${encodeURIComponent(ref)}?locale=${locale}`, { cache: 'no-store' }),
  searchLocations: (q: string, signal?: AbortSignal) => get<LocationSearchResult[]>(`/v1/locations/search?q=${encodeURIComponent(q)}&limit=6`, { signal }),
  launchAreas: () => get<LocationSearchResult[]>(`/v1/locations/launch-areas`),
  location: (id: string) => get<LocationSearchResult>(`/v1/locations/${id}`),
  boundaries: (b: BBox, zoom: number, signal?: AbortSignal) =>
    get<BoundaryFeatureCollection>(`/v1/locations/boundaries?bbox=${bboxParam(b)}&zoom=${Math.floor(zoom)}`, { signal }),
  contact: async (ref: string, channel: 'call' | 'whatsapp') => {
    const res = await fetch(`${API_URL}/v1/listings/${encodeURIComponent(ref)}/contact`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel }),
    });
    if (!res.ok) throw new ApiError(res.status, 'contact failed');
    return res.json() as Promise<{ phone: string | null; whatsapp: string | null }>;
  },
};

/** Server-side reads for the area pages and the sitemap (cached for five minutes). */
export const seoApi = {
  areaPage: (path: string, purpose: Purpose, category?: string | null) =>
    get<import('@makan/shared').AreaPageData>(`/v1/areas/page?${new URLSearchParams({ path, purpose, ...(category ? { category } : {}) })}`, { next: { revalidate: 300 } }),
  sitemap: () => get<import('@makan/shared').SitemapData>('/v1/sitemap', { next: { revalidate: 900 } }),
};
