import { sql } from 'drizzle-orm';
import type { Db } from '@makan/db';
import type { ResolvedLocation } from '@makan/shared';

type Node = { id: string; level: string; nameAr: string; nameEn: string; launched: boolean; path: string };

/**
 * Which governorate / city / district / compound contains a point.
 *
 * Boundaries win when we have them (compounds today; districts and cities once official
 * boundaries are imported). Otherwise the nearest centre within a radius that fits the
 * level is used — good enough to route a pin to its area, and refined automatically as
 * boundaries are added.
 */
export async function resolveLocation(db: Db, lat: number, lng: number): Promise<ResolvedLocation & { ids: Record<string, string | null> }> {
  const pt = sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
  const rows = (await db.execute(sql`
    WITH candidates AS (
      SELECT id, level, path, launched,
        CASE WHEN boundary IS NOT NULL AND ST_Covers(boundary, ${pt}) THEN 0 ELSE 1 END AS outside,
        ST_Distance(center, ${pt}) AS dist,
        CASE WHEN boundary IS NOT NULL THEN ST_Area(boundary) END AS area
      FROM locations
      WHERE is_active AND (
        (boundary IS NOT NULL AND ST_Covers(boundary, ${pt}))
        OR (boundary IS NULL AND level = 'district' AND ST_DWithin(center, ${pt}, 3500))
        OR (boundary IS NULL AND level = 'city' AND ST_DWithin(center, ${pt}, 15000))
        OR (boundary IS NULL AND level = 'governorate' AND ST_DWithin(center, ${pt}, 120000))
      )
    )
    SELECT id FROM candidates
    ORDER BY outside, CASE level WHEN 'sub_area' THEN 0 WHEN 'compound' THEN 1 WHEN 'district' THEN 2 WHEN 'city' THEN 3 ELSE 4 END,
      area NULLS LAST, dist
    LIMIT 1`)) as unknown as Array<{ id: string }>;

  const empty = { launched: false, governorate: null, city: null, district: null, compound: null, ids: { governorate: null, city: null, district: null, compound: null } };
  const deepest = rows[0];
  if (!deepest) return empty;

  const chain = (await db.execute(sql`
    SELECT a.id, a.level, a.name_ar AS "nameAr", a.name_en AS "nameEn", a.launched, a.path::text AS path
    FROM locations d JOIN locations a ON a.path @> d.path
    WHERE d.id = ${deepest.id} ORDER BY nlevel(a.path)`)) as unknown as Node[];

  const at = (level: string) => {
    const n = chain.filter((c) => c.level === level).at(-1);
    return n ? { id: n.id, nameAr: n.nameAr, nameEn: n.nameEn } : null;
  };
  const out = {
    launched: chain.some((c) => c.launched),
    governorate: at('governorate'), city: at('city'), district: at('district'), compound: at('compound'),
  };
  // A compound can sit straight under a city; a district can only be the compound's own ancestor.
  return { ...out, ids: { governorate: out.governorate?.id ?? null, city: out.city?.id ?? null, district: out.district?.id ?? null, compound: out.compound?.id ?? null } };
}
