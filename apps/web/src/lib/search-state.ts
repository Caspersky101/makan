import { LIST_SORTS, PURPOSES, type ListSort, type Purpose } from '@makan/shared';

/** Filter fields beyond purpose/category/location. Names match the API query parameters. */
export const FILTER_KEYS = [
  'priceMin', 'priceMax', 'areaMin', 'areaMax', 'bedrooms', 'bathroomsMin', 'finishing', 'furnishing',
  'paymentMethod', 'downPaymentMax', 'installmentYearsMin', 'completion', 'deliveryByYear', 'saleSource',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Partial<Record<FilterKey, string>>;

export interface Camera { lat: number; lng: number; zoom: number }
/** "Near me": a circle around where the visitor is standing (radius in metres). */
export interface Near { lat: number; lng: number; radius: number }

export interface SearchState {
  purpose: Purpose;
  categories: string[];
  locationId?: string;
  filters: Filters;
  view: 'map' | 'list';
  sort: ListSort;
  camera?: Camera;
  near?: Near;
}

const parseNear = (v: string | undefined): Near | undefined => {
  const [lat, lng, radius] = (v ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(radius) && radius! >= 100 && radius! <= 5000
    ? { lat: lat!, lng: lng!, radius: radius! } : undefined;
};

/** Default view: the launch areas, from Sheikh Zayed in the west to New Cairo in the east. */
export const DEFAULT_CAMERA: Camera = { lat: 30.04, lng: 31.24, zoom: 10.6 };

export function parseSearchState(params: URLSearchParams | Record<string, string | string[] | undefined>): SearchState {
  const getter = params instanceof URLSearchParams
    ? (k: string) => params.get(k) ?? undefined
    : (k: string) => { const v = params[k]; return Array.isArray(v) ? v[0] : v; };
  const purpose = getter('purpose');
  const sort = getter('sort');
  const lat = Number(getter('lat')), lng = Number(getter('lng')), zoom = Number(getter('z'));
  const filters: Filters = {};
  for (const k of FILTER_KEYS) { const v = getter(k); if (v) filters[k] = v; }
  return {
    purpose: (PURPOSES as readonly string[]).includes(purpose ?? '') ? (purpose as Purpose) : 'sale',
    categories: (getter('cat') ?? '').split(',').filter(Boolean),
    locationId: getter('loc') || undefined,
    filters,
    view: getter('view') === 'list' ? 'list' : 'map',
    sort: (LIST_SORTS as readonly string[]).includes(sort ?? '') ? (sort as ListSort) : 'recommended',
    near: parseNear(getter('near')),
    camera: Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(zoom) && zoom > 0 ? { lat, lng, zoom } : undefined,
  };
}

/** URL of the page (shareable, restorable). */
export function toPageParams(s: SearchState): URLSearchParams {
  const p = new URLSearchParams();
  if (s.purpose !== 'sale') p.set('purpose', s.purpose);
  if (s.categories.length) p.set('cat', s.categories.join(','));
  if (s.locationId) p.set('loc', s.locationId);
  for (const [k, v] of Object.entries(s.filters)) if (v) p.set(k, v);
  if (s.near) p.set('near', `${s.near.lat.toFixed(5)},${s.near.lng.toFixed(5)},${s.near.radius}`);
  if (s.view === 'list') p.set('view', 'list');
  if (s.sort !== 'recommended') p.set('sort', s.sort);
  if (s.camera) {
    p.set('lat', s.camera.lat.toFixed(5));
    p.set('lng', s.camera.lng.toFixed(5));
    p.set('z', String(Math.round(s.camera.zoom * 10) / 10));
  }
  return p;
}

/** API query (filters only — bbox/zoom/sort/page are added by the caller). */
export function toApiParams(s: Pick<SearchState, 'purpose' | 'categories' | 'locationId' | 'filters'> & { near?: Near }): URLSearchParams {
  const p = new URLSearchParams({ purpose: s.purpose });
  if (s.categories.length) p.set('categories', s.categories.join(','));
  if (s.locationId) p.set('locationId', s.locationId);
  for (const [k, v] of Object.entries(s.filters)) if (v) p.set(k, v);
  if (s.near) {
    p.set('nearLat', s.near.lat.toFixed(5)); p.set('nearLng', s.near.lng.toFixed(5)); p.set('nearRadius', String(s.near.radius));
  }
  return p;
}

export const activeFilterCount = (f: Filters) =>
  Object.keys(f).filter((k) => !(k === 'priceMax' && f.priceMin) && !(k === 'areaMax' && f.areaMin)).length;

/** Map page URL params for stored API filters (a saved search). */
export function filtersToPageParams(f: Record<string, unknown>): URLSearchParams {
  const p = new URLSearchParams();
  const str = (v: unknown) => (Array.isArray(v) ? v.join(',') : String(v));
  if (f.purpose && f.purpose !== 'sale') p.set('purpose', String(f.purpose));
  if (Array.isArray(f.categories) && f.categories.length) p.set('cat', f.categories.join(','));
  if (f.locationId) p.set('loc', String(f.locationId));
  if (f.nearLat != null && f.nearLng != null) {
    p.set('near', `${f.nearLat},${f.nearLng},${f.nearRadius ?? 500}`);
    p.set('sort', 'nearest');
  }
  for (const k of FILTER_KEYS) if (f[k] != null && f[k] !== '' && !(Array.isArray(f[k]) && !(f[k] as unknown[]).length)) p.set(k, str(f[k]));
  p.set('view', 'list');
  return p;
}

/** Straight-line distance in metres (for "120 m away" on cards). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(h));
}
