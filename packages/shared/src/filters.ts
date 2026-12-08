import { z } from 'zod';
import {
  COMPLETION_STATUSES, FINISHING_LEVELS, FURNISHING_STATUSES, PAYMENT_METHODS, PURPOSES, SALE_SOURCES,
} from './enums';

/** Comma-separated list in a query string → array, validated item by item. */
const csv = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : v),
    z.array(item).max(20),
  );

const int = z.coerce.number().int().nonnegative();

/** Egypt bounding box (generous) — requests outside it are rejected. */
export const EGYPT_BOUNDS = { west: 24.5, south: 21.5, east: 37.2, north: 32.0 } as const;

export const bboxSchema = z
  .string()
  .transform((s, ctx) => {
    const parts = s.split(',').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'bbox must be west,south,east,north' });
      return z.NEVER;
    }
    const [west, south, east, north] = parts as [number, number, number, number];
    if (west >= east || south >= north) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'bbox is inverted' });
      return z.NEVER;
    }
    return {
      west: Math.max(west, EGYPT_BOUNDS.west),
      south: Math.max(south, EGYPT_BOUNDS.south),
      east: Math.min(east, EGYPT_BOUNDS.east),
      north: Math.min(north, EGYPT_BOUNDS.north),
    };
  });
export type BBox = { west: number; south: number; east: number; north: number };

/**
 * Listing search filters. The same object drives the map, the list, saved searches
 * and the URL, on web and mobile.
 */
export const listingFiltersSchema = z.object({
  purpose: z.enum(PURPOSES).default('sale'),
  categories: csv(z.string().regex(/^[a-z0-9_-]+$/)).optional(),
  locationId: z.string().uuid().optional(),
  priceMin: int.optional(),
  priceMax: int.optional(),
  areaMin: int.optional(),
  areaMax: int.optional(),
  bedrooms: csv(z.coerce.number().int().min(0).max(10)).optional(), // 5 means 5+
  bathroomsMin: int.optional(),
  finishing: csv(z.enum(FINISHING_LEVELS)).optional(),
  furnishing: csv(z.enum(FURNISHING_STATUSES)).optional(),
  paymentMethod: z.enum(['cash', 'installments']).optional(), // "installments" also matches cash_or_installments
  downPaymentMax: int.optional(),
  installmentYearsMin: int.optional(),
  completion: csv(z.enum(COMPLETION_STATUSES)).optional(),
  deliveryByYear: z.coerce.number().int().min(2000).max(2100).optional(),
  saleSource: z.enum(SALE_SOURCES).optional(),
  /** "Near me": a circle around a point (all three together; radius in metres). */
  nearLat: z.coerce.number().min(EGYPT_BOUNDS.south).max(EGYPT_BOUNDS.north).optional(),
  nearLng: z.coerce.number().min(EGYPT_BOUNDS.west).max(EGYPT_BOUNDS.east).optional(),
  nearRadius: z.coerce.number().int().min(100).max(5000).optional(),
});
export type ListingFilters = z.infer<typeof listingFiltersSchema>;

export const LIST_SORTS = ['recommended', 'nearest', 'newest', 'price_asc', 'price_desc', 'price_per_m2_asc', 'area_desc'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

/** Radii offered for "near me", in metres; the first is the default. */
export const NEAR_RADII = [500, 300, 1000, 2000] as const;

export const mapQuerySchema = listingFiltersSchema.extend({
  bbox: bboxSchema,
  zoom: z.coerce.number().min(0).max(22),
});
export type MapQuery = z.infer<typeof mapQuerySchema>;

export const listQuerySchema = listingFiltersSchema.extend({
  bbox: bboxSchema.optional(),
  sort: z.enum(LIST_SORTS).default('recommended'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

// Keep these exported for UI option lists.
export { PAYMENT_METHODS };
