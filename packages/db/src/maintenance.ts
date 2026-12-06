import { sql } from 'drizzle-orm';
import type { Db } from './client';

/** Recompute locations.listing_count_cache from active listings at every level. */
export async function refreshLocationCounts(db: Db) {
  await db.execute(sql`
    WITH c AS (
      SELECT loc_id, count(*)::int AS n FROM (
        SELECT governorate_id AS loc_id FROM listings WHERE status = 'active' AND deleted_at IS NULL
        UNION ALL SELECT city_id FROM listings WHERE status = 'active' AND deleted_at IS NULL
        UNION ALL SELECT district_id FROM listings WHERE status = 'active' AND deleted_at IS NULL AND district_id IS NOT NULL
        UNION ALL SELECT compound_id FROM listings WHERE status = 'active' AND deleted_at IS NULL AND compound_id IS NOT NULL
      ) x GROUP BY loc_id
    )
    UPDATE locations l SET listing_count_cache = coalesce(c.n, 0)
    FROM locations l2 LEFT JOIN c ON c.loc_id = l2.id
    WHERE l.id = l2.id AND l.listing_count_cache IS DISTINCT FROM coalesce(c.n, 0)`);
}

/**
 * Public position for an "approximate" listing: a one-time random offset of 250–600 m.
 * Stored once, never recomputed per request (re-randomising would let averaging reveal the pin).
 */
export function approximatePoint(lat: number, lng: number, rand: () => number = Math.random) {
  const distance = 250 + rand() * 350;
  const bearing = rand() * 2 * Math.PI;
  const dLat = (distance * Math.cos(bearing)) / 111_320;
  const dLng = (distance * Math.sin(bearing)) / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { lat: lat + dLat, lng: lng + dLng };
}
