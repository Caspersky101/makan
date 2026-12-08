import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { PURPOSES, type AreaPageData, type Purpose, type SitemapData } from '@makan/shared';
import { inLaunchedArea, listingWhere } from '../lib/filters-sql';

type Row = Record<string, any>;
const num = (v: unknown) => (v == null ? null : Math.round(Number(v)));

/** Every location with its slug path ("cairo/new-cairo/..."). About a hundred rows. */
const SLUG_PATHS = sql`
  WITH RECURSIVE sp AS (
    SELECT id, slug::text AS p FROM locations WHERE parent_id IS NULL AND is_active
    UNION ALL
    SELECT c.id, sp.p || '/' || c.slug FROM locations c JOIN sp ON c.parent_id = sp.id WHERE c.is_active)`;

/** Open for the public: the place, an enclosing place or a place inside it is launched. */
const isOpen = (alias: string) => sql.raw(`EXISTS (SELECT 1 FROM locations a WHERE a.launched AND (${alias}.path <@ a.path OR a.path <@ ${alias}.path))`);

/** Landing pages per area (and purpose / category) and the data behind the sitemap. */
export const areaRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/v1/areas/page', {
    schema: {
      tags: ['areas'], summary: 'Area landing page: counts, prices, categories, sub-areas',
      querystring: z.object({
        path: z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+){0,4}$/),
        purpose: z.enum(PURPOSES).default('sale'),
        category: z.string().regex(/^[a-z0-9-]+$/).optional(),
      }),
    },
  }, async (req, reply): Promise<AreaPageData | undefined> => {
    const { path, purpose, category } = req.query;
    const cacheKey = `area:${path}:${purpose}:${category ?? ''}`;
    const hit = await app.cache.get<AreaPageData>(cacheKey);
    if (hit) { reply.header('cache-control', 'public, max-age=300'); return hit; }

    const [loc] = (await app.db.execute(sql`
      ${SLUG_PATHS}
      SELECT l.id, l.level, l.name_ar, l.name_en, l.path::text AS lpath, sp.p AS path,
        ST_Y(l.center::geometry) AS lat, ST_X(l.center::geometry) AS lng,
        CASE WHEN l.boundary IS NOT NULL THEN json_build_object(
          'west', ST_XMin(l.boundary::geometry), 'south', ST_YMin(l.boundary::geometry),
          'east', ST_XMax(l.boundary::geometry), 'north', ST_YMax(l.boundary::geometry)) END AS bounds,
        ${isOpen('l')} AS open
      FROM sp JOIN locations l ON l.id = sp.id WHERE sp.p = ${path}`)) as unknown as Row[];
    if (!loc || !loc.open) return reply.code(404).send({ error: 'not_found' });

    let cat: Row | undefined;
    if (category) {
      [cat] = (await app.db.execute(sql`SELECT id, slug, name_ar, name_en FROM property_categories WHERE slug = ${category} AND is_active`)) as unknown as Row[];
      if (!cat) return reply.code(404).send({ error: 'not_found' });
    }
    const where = listingWhere({ purpose, locationId: loc.id, ...(cat ? { categories: [cat.slug] } : {}) });
    const ppm2 = sql`l.price_egp / NULLIF(l.area_m2, 0)`;
    const anyPurpose = sql`l.status = 'active' AND l.deleted_at IS NULL AND ${inLaunchedArea}
      AND (l.governorate_id = ${loc.id} OR l.city_id = ${loc.id} OR l.district_id = ${loc.id} OR l.compound_id = ${loc.id})
      ${cat ? sql`AND l.category_id = ${cat.id}` : sql``}`;

    const [crumbs, counts, stats, cats, beds, children] = await Promise.all([
      app.db.execute(sql`
        ${SLUG_PATHS}
        SELECT sp.p AS path, l.name_ar, l.name_en FROM locations l JOIN sp ON sp.id = l.id
        WHERE l.path @> ${loc.lpath}::ltree ORDER BY nlevel(l.path)`),
      app.db.execute(sql`SELECT l.purpose, count(*)::int AS n FROM listings l WHERE ${anyPurpose} GROUP BY l.purpose`),
      app.db.execute(sql`
        SELECT count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY l.price_egp) AS med,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY ${ppm2}) AS med_m2,
          min(l.price_egp) AS lo, max(l.price_egp) AS hi, max(coalesce(l.published_at, l.updated_at)) AS updated
        FROM listings l WHERE ${where}`),
      app.db.execute(sql`
        SELECT c.slug, c.group::text AS grp, c.name_ar, c.name_en, count(*)::int AS n,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY l.price_egp) AS med,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY ${ppm2}) AS med_m2
        FROM listings l JOIN property_categories c ON c.id = l.category_id
        WHERE ${listingWhere({ purpose, locationId: loc.id })}
        GROUP BY c.slug, c.group, c.name_ar, c.name_en, c.sort ORDER BY n DESC, c.sort`),
      app.db.execute(sql`
        SELECT least(l.bedrooms, 5)::int AS b, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY l.price_egp) AS med
        FROM listings l WHERE ${where} AND l.bedrooms IS NOT NULL GROUP BY 1 ORDER BY 1`),
      app.db.execute(sql`
        ${SLUG_PATHS}
        SELECT sp.p AS path, c.level, c.name_ar, c.name_en,
          (SELECT count(*)::int FROM listings l WHERE ${where}
             AND (l.city_id = c.id OR l.district_id = c.id OR l.compound_id = c.id)) AS n
        FROM locations c JOIN sp ON sp.id = c.id
        WHERE c.parent_id = ${loc.id} AND c.is_active AND ${isOpen('c')}
        ORDER BY n DESC, c.sort, c.name_ar`),
    ]);

    const s = (stats as unknown as Row[])[0]!;
    const countBy = Object.fromEntries((counts as unknown as Row[]).map((r) => [r.purpose, r.n]));
    const data: AreaPageData = {
      id: loc.id, level: loc.level, path: loc.path, nameAr: loc.name_ar, nameEn: loc.name_en, lat: loc.lat, lng: loc.lng, bounds: loc.bounds,
      breadcrumbs: (crumbs as unknown as Row[]).map((r) => ({ path: r.path, nameAr: r.name_ar, nameEn: r.name_en })),
      purpose, category: cat ? { slug: cat.slug, nameAr: cat.name_ar, nameEn: cat.name_en } : null,
      counts: Object.fromEntries(PURPOSES.map((p) => [p, countBy[p] ?? 0])) as Record<Purpose, number>,
      stats: {
        count: s.n, medianPrice: num(s.med), medianPricePerM2: num(s.med_m2), minPrice: num(s.lo), maxPrice: num(s.hi),
        updatedAt: s.updated ? new Date(s.updated).toISOString() : null,
      },
      categories: (cats as unknown as Row[]).map((r) => ({
        slug: r.slug, group: r.grp, nameAr: r.name_ar, nameEn: r.name_en, count: r.n, medianPrice: num(r.med), medianPricePerM2: num(r.med_m2),
      })),
      bedrooms: (beds as unknown as Row[]).map((r) => ({ bedrooms: r.b, count: r.n, medianPrice: num(r.med) })),
      // A city that repeats its governorate (Cairo › Cairo) is still listed: it is a real sub-area.
      children: (children as unknown as Row[]).filter((r) => r.n > 0).map((r) => ({ path: r.path, level: r.level, nameAr: r.name_ar, nameEn: r.name_en, count: r.n })),
    };
    await app.cache.set(cacheKey, data, 300);
    reply.header('cache-control', 'public, max-age=300');
    return data;
  });

  app.get('/v1/sitemap', {
    schema: { tags: ['areas'], summary: 'Open area pages (per purpose) and live listings, for the sitemap' },
  }, async (_req, reply): Promise<SitemapData> => {
    const [areas, listings] = await Promise.all([
      app.db.execute(sql`
        ${SLUG_PATHS}
        SELECT sp.p AS path, l.purpose, count(*)::int AS n, max(coalesce(l.updated_at, l.published_at)) AS updated
        FROM locations loc JOIN sp ON sp.id = loc.id
        JOIN listings l ON loc.id IN (l.governorate_id, l.city_id, l.district_id, l.compound_id)
        WHERE l.status = 'active' AND l.deleted_at IS NULL AND ${inLaunchedArea} AND ${isOpen('loc')}
        GROUP BY sp.p, l.purpose ORDER BY sp.p, l.purpose`),
      app.db.execute(sql`
        SELECT l.ref_code, l.updated_at FROM listings l
        WHERE l.status = 'active' AND l.deleted_at IS NULL AND ${inLaunchedArea}
        ORDER BY l.published_at DESC NULLS LAST LIMIT 40000`),
    ]);
    reply.header('cache-control', 'public, max-age=900');
    return {
      areas: (areas as unknown as Row[]).map((r) => ({ path: r.path, purpose: r.purpose, count: r.n, updatedAt: r.updated ? new Date(r.updated).toISOString() : null })),
      listings: (listings as unknown as Row[]).map((r) => ({ ref: r.ref_code, updatedAt: new Date(r.updated_at).toISOString() })),
    };
  });
};
