import type { LocationLevel, LocationPrecision, PricePeriod, Purpose } from './enums';

/** Response shapes of the public API (v1). Shared by web and mobile clients. */

export interface MapPoint {
  type: 'point';
  id: string;
  ref: string;
  lat: number;
  lng: number;
  price: number;
  pricePeriod: PricePeriod;
  category: string;
  precision: LocationPrecision;
  promoted: boolean;
  /** "Verified on site": the advertiser confirmed the pin from the building itself. */
  verified: boolean;
}

export interface MapCluster {
  type: 'cluster';
  lat: number;
  lng: number;
  count: number;
  minPrice: number;
  /** Bounds of the listings inside this cluster, for zoom-to-fit on tap. */
  bounds: { west: number; south: number; east: number; north: number };
}

export interface MapResponse {
  mode: 'points' | 'clusters';
  total: number;
  items: Array<MapPoint | MapCluster>;
}

export interface LocationRef {
  id: string;
  level: LocationLevel;
  nameAr: string;
  nameEn: string;
  slug: string;
}

export interface ListingCard {
  id: string;
  ref: string;
  purpose: Purpose;
  category: { slug: string; nameAr: string; nameEn: string; group: string };
  title: string;
  price: number;
  pricePeriod: PricePeriod;
  pricePerM2: number | null;
  areaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  finishing: string | null;
  furnishing: string | null;
  paymentMethod: string | null;
  downPayment: number | null;
  installmentYears: number | null;
  completionStatus: string | null;
  deliveryDate: string | null;
  saleSource: string | null;
  precision: LocationPrecision;
  lat: number;
  lng: number;
  locations: LocationRef[]; // governorate → … → compound
  coverUrl: string | null;
  photoCount: number;
  featured: boolean;
  verifiedOnSite: boolean;
  publishedAt: string | null;
}

export interface ListResponse {
  total: number;
  page: number;
  pageSize: number;
  items: ListingCard[];
}

export interface ListingDetails extends ListingCard {
  description: string;
  priceNegotiable: boolean;
  landAreaM2: number | null;
  gardenM2: number | null;
  floor: number | null;
  totalFloors: number | null;
  view: string | null;
  legalStatus: string | null;
  maintenanceFee: number | null;
  monthlyInstallment: number | null;
  downPaymentPct: number | null;
  utilities: Record<string, boolean>;
  attributes: Record<string, unknown>;
  amenities: Array<{ slug: string; nameAr: string; nameEn: string }>;
  media: Array<{ kind: string; url: string; width: number | null; height: number | null }>;
  streetName: string | null;
  advertiser: { kind: 'individual' | 'broker' | 'agency' | 'developer'; name: string; verified: boolean };
  contact: { whatsapp: boolean; phone: boolean; chat: boolean };
  /** How many people who contacted confirmed they reached the owner (0 until enough, or once anyone says "broker"). */
  confirmedOwnerBy: number;
  viewsCount: number;
}

export interface LocationSearchResult extends LocationRef {
  /** "التجمع الخامس، القاهرة الجديدة، القاهرة" */
  contextAr: string;
  contextEn: string;
  lat: number;
  lng: number;
  bounds: { west: number; south: number; east: number; north: number } | null;
  listingCount: number;
  /** Open for browsing (itself, an enclosing area, or an area inside it is launched). */
  launched: boolean;
}

export interface CategoryDto {
  slug: string;
  group: string;
  nameAr: string;
  nameEn: string;
  icon: string;
  purposes: Purpose[];
  fields: import('./publish').CategoryFields;
}

export interface AmenityDto { slug: string; nameAr: string; nameEn: string; group: string; icon: string | null }

export interface BoundaryFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    properties: { id: string; level: LocationLevel; nameAr: string; nameEn: string; listingCount: number };
    geometry: unknown;
  }>;
}
