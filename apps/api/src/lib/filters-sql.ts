import { sql, type SQL } from 'drizzle-orm';
import type { BBox, ListingFilters } from '@makan/shared';

/** Arabic-insensitive normalisation used for search (أ/إ/آ→ا, ة→ه, ى→ي). */
export const normalizeAr = (col: SQL) => sql`translate(lower(${col}), 'أإآةى', 'اااهي')`;
export const normalizeArText = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();

export const bboxEnvelope = (b: BBox) =>
  sql`ST_MakeEnvelope(${b.west}, ${b.south}, ${b.east}, ${b.north}, 4326)::geography`;

/**
 * WHERE clause for public listing searches (alias `l`). Only active, non-deleted listings.
 * Used identically by the map, the list and (later) saved-search alerts.
 */
/** Listing `l` lies in an area that is open (launched) for the public. */
export const inLaunchedArea = sql`EXISTS (
  SELECT 1 FROM locations la WHERE la.launched
    AND la.id IN (l.governorate_id, l.city_id, l.district_id, l.compound_id))`;

/** The "near me" point as geography, when the filters carry one. */
export const nearPoint = (f: ListingFilters) =>
  f.nearLat != null && f.nearLng != null ? sql`ST_SetSRID(ST_MakePoint(${f.nearLng}, ${f.nearLat}), 4326)::geography` : null;

export function listingWhere(f: ListingFilters, bbox?: BBox): SQL {
  const c: SQL[] = [sql`l.status = 'active'`, sql`l.deleted_at IS NULL`, sql`l.purpose = ${f.purpose}`, inLaunchedArea];
  if (bbox) c.push(sql`ST_Intersects(l.display_location, ${bboxEnvelope(bbox)})`);
  if (f.categories?.length) {
    c.push(sql`l.category_id IN (SELECT id FROM property_categories WHERE slug IN (${sql.join(f.categories.map((s) => sql`${s}`), sql`, `)}))`);
  }
  if (f.locationId) {
    const id = f.locationId;
    c.push(sql`(l.governorate_id = ${id} OR l.city_id = ${id} OR l.district_id = ${id} OR l.compound_id = ${id})`);
  }
  if (f.priceMin != null) c.push(sql`l.price_egp >= ${f.priceMin}`);
  if (f.priceMax != null) c.push(sql`l.price_egp <= ${f.priceMax}`);
  if (f.areaMin != null) c.push(sql`l.area_m2 >= ${f.areaMin}`);
  if (f.areaMax != null) c.push(sql`l.area_m2 <= ${f.areaMax}`);
  if (f.bedrooms?.length) {
    const exact = f.bedrooms.filter((b) => b < 5);
    const parts: SQL[] = [];
    if (exact.length) parts.push(sql`l.bedrooms IN (${sql.join(exact.map((b) => sql`${b}`), sql`, `)})`);
    if (f.bedrooms.some((b) => b >= 5)) parts.push(sql`l.bedrooms >= 5`);
    c.push(sql`(${sql.join(parts, sql` OR `)})`);
  }
  if (f.bathroomsMin != null) c.push(sql`l.bathrooms >= ${f.bathroomsMin}`);
  if (f.finishing?.length) c.push(sql`l.finishing::text IN (${sql.join(f.finishing.map((v) => sql`${v}`), sql`, `)})`);
  if (f.furnishing?.length) c.push(sql`l.furnishing::text IN (${sql.join(f.furnishing.map((v) => sql`${v}`), sql`, `)})`);
  if (f.paymentMethod === 'cash') c.push(sql`l.payment_method IN ('cash', 'cash_or_installments')`);
  if (f.paymentMethod === 'installments') c.push(sql`l.payment_method IN ('installments', 'cash_or_installments')`);
  if (f.downPaymentMax != null) c.push(sql`l.down_payment_egp <= ${f.downPaymentMax}`);
  if (f.installmentYearsMin != null) c.push(sql`l.installment_years >= ${f.installmentYearsMin}`);
  if (f.completion?.length) c.push(sql`l.completion_status::text IN (${sql.join(f.completion.map((v) => sql`${v}`), sql`, `)})`);
  if (f.deliveryByYear != null) c.push(sql`(l.completion_status = 'ready' OR l.delivery_date < make_date(${f.deliveryByYear + 1}, 1, 1))`);
  if (f.saleSource) c.push(sql`l.sale_source = ${f.saleSource}`);
  const pt = nearPoint(f);
  if (pt) c.push(sql`ST_DWithin(l.display_location, ${pt}, ${f.nearRadius ?? 500})`);
  return sql.join(c, sql` AND `);
}

/** Is there an active promotion of one of these kinds on listing `l`? */
export const promotedExpr = (kinds: string[]) => sql`EXISTS (
  SELECT 1 FROM promotions p WHERE p.listing_id = l.id AND p.status = 'active'
    AND now() BETWEEN p.starts_at AND p.ends_at
    AND p.kind::text IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)}))`;
