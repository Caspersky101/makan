import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@makan/db';
import type { ListingCard, LocationRef } from '@makan/shared';
import { promotedExpr } from './filters-sql';
import { thumbKey } from './images';

export const mediaUrl = (key: string) => `${process.env.MEDIA_BASE_URL ?? 'http://localhost:4000/media'}/${key}`;

/** Columns for a listing card (alias l, category c). Never selects l.location (the private pin). */
export const cardCols = sql`
  l.id, l.ref_code, l.purpose, l.title_ar, l.title_en, l.price_egp::float8 AS price, l.price_period,
  CASE WHEN l.area_m2 > 0 THEN round(l.price_egp / l.area_m2)::float8 END AS price_per_m2,
  l.area_m2::float8 AS area_m2, l.bedrooms, l.bathrooms, l.finishing, l.furnishing, l.payment_method,
  l.down_payment_egp::float8 AS down_payment, l.installment_years::float8 AS installment_years,
  l.completion_status, l.delivery_date::text AS delivery_date, l.sale_source, l.location_precision,
  ST_Y(l.display_location::geometry) AS lat, ST_X(l.display_location::geometry) AS lng,
  l.governorate_id, l.city_id, l.district_id, l.compound_id, l.published_at,
  l.location_verified_at IS NOT NULL AS verified_on_site,
  c.slug AS cat_slug, c.name_ar AS cat_name_ar, c.name_en AS cat_name_en, c."group" AS cat_group,
  (SELECT m.storage_key FROM listing_media m WHERE m.listing_id = l.id AND m.status = 'ready' AND m.kind = 'photo' ORDER BY m.sort LIMIT 1) AS cover_key,
  (SELECT count(*)::int FROM listing_media m WHERE m.listing_id = l.id AND m.status = 'ready') AS photo_count,
  ${promotedExpr(['featured', 'top_of_list'])} AS featured`;

export type CardRow = Record<string, any>;

export async function loadLocationRefs(db: Db, rows: CardRow[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.governorate_id, r.city_id, r.district_id, r.compound_id]).filter(Boolean))];
  if (!ids.length) return new Map<string, LocationRef>();
  const locs = (await db.execute(sql`
    SELECT id, level, name_ar AS "nameAr", name_en AS "nameEn", slug FROM locations
    WHERE id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`)) as unknown as LocationRef[];
  return new Map(locs.map((l) => [l.id, l]));
}

export function toCard(r: CardRow, locs: Map<string, LocationRef>, locale: 'ar' | 'en'): ListingCard {
  const chain = [r.governorate_id, r.city_id, r.district_id, r.compound_id]
    .map((id) => (id ? locs.get(id) : undefined))
    .filter((l): l is LocationRef => !!l)
    // "Cairo › Cairo" → keep one
    .filter((l, i, arr) => i === 0 || l.nameEn !== arr[i - 1]!.nameEn);
  return {
    id: r.id, ref: r.ref_code, purpose: r.purpose,
    category: { slug: r.cat_slug, nameAr: r.cat_name_ar, nameEn: r.cat_name_en, group: r.cat_group },
    title: locale === 'en' && r.title_en ? r.title_en : r.title_ar,
    price: r.price, pricePeriod: r.price_period, pricePerM2: r.price_per_m2, areaM2: r.area_m2,
    bedrooms: r.bedrooms, bathrooms: r.bathrooms, finishing: r.finishing, furnishing: r.furnishing,
    paymentMethod: r.payment_method, downPayment: r.down_payment, installmentYears: r.installment_years,
    completionStatus: r.completion_status, deliveryDate: r.delivery_date, saleSource: r.sale_source,
    precision: r.location_precision, lat: r.lat, lng: r.lng, locations: chain,
    coverUrl: r.cover_key ? mediaUrl(thumbKey(r.cover_key)) : null, photoCount: r.photo_count,
    featured: r.featured, verifiedOnSite: r.verified_on_site, publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
  };
}

export const ORDER_BY: Record<string, SQL> = {
  recommended: sql`featured DESC, l.last_bumped_at DESC NULLS LAST, l.published_at DESC`,
  newest: sql`l.published_at DESC`,
  price_asc: sql`l.price_egp ASC`,
  price_desc: sql`l.price_egp DESC`,
  price_per_m2_asc: sql`price_per_m2 ASC NULLS LAST`,
  area_desc: sql`l.area_m2 DESC NULLS LAST`,
};
