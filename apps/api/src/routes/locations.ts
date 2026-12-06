import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { resolveLocation } from '../lib/resolve-location';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { bboxSchema, type BoundaryFeatureCollection, type LocationSearchResult, type ResolvedLocation } from '@makan/shared';
import { bboxEnvelope, normalizeAr, normalizeArText } from '../lib/filters-sql';

const LEVEL_RANK = sql`CASE l.level WHEN 'compound' THEN 1 WHEN 'district' THEN 2 WHEN 'city' THEN 3 WHEN 'governorate' THEN 4 ELSE 5 END`;

const resultCols = sql`
  l.id, l.level, l.name_ar AS "nameAr", l.name_en AS "nameEn", l.slug,
  ST_Y(l.center::geometry) AS lat, ST_X(l.center::geometry) AS lng, l.listing_count_cache AS "listingCount",
  CASE WHEN l.boundary IS NOT NULL THEN json_build_object(
    'west', ST_XMin(l.boundary::geometry), 'south', ST_YMin(l.boundary::geometry),
    'east', ST_XMax(l.boundary::geometry), 'north', ST_YMax(l.boundary::geometry)) END AS bounds,
  -- open if this place, a place around it, or a place inside it is launched
  EXISTS (SELECT 1 FROM locations a WHERE a.launched AND (l.path <@ a.path OR a.path <@ l.path)) AS launched,
  p1.name_ar AS p1_ar, p1.name_en AS p1_en, p2.name_ar AS p2_ar, p2.name_en AS p2_en, p3.name_ar AS p3_ar, p3.name_en AS p3_en`;
const parentJoins = sql`
  LEFT JOIN locations p1 ON p1.id = l.parent_id
  LEFT JOIN locations p2 ON p2.id = p1.parent_id
  LEFT JOIN locations p3 ON p3.id = p2.parent_id`;

function toResult(r: Record<string, any>): LocationSearchResult {
  const ctx = (lang: 'ar' | 'en') => {
    const names = [r[`p1_${lang}`], r[`p2_${lang}`], r[`p3_${lang}`]].filter(Boolean) as string[];
    const self = lang === 'ar' ? r.nameAr : r.nameEn;
    return [...new Set([self, ...names])].join(lang === 'ar' ? '، ' : ', ');
  };
  return {
    id: r.id, level: r.level, nameAr: r.nameAr, nameEn: r.nameEn, slug: r.slug, lat: r.lat, lng: r.lng,
    bounds: r.bounds, listingCount: r.listingCount, contextAr: ctx('ar'), contextEn: ctx('en'), launched: r.launched,
  };
}

export const locationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/v1/locations/search', {
    schema: {
      tags: ['locations'], summary: 'Search governorates, cities, districts and compounds (Arabic or English, typo-tolerant)',
      querystring: z.object({ q: z.string().trim().min(1).max(80), limit: z.coerce.number().int().min(1).max(20).default(8) }),
    },
  }, async (req): Promise<LocationSearchResult[]> => {
    const q = normalizeArText(req.query.q);
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const prefix = `${q.replace(/[%_]/g, '')}%`;
    const nameAr = normalizeAr(sql`l.name_ar`);
    const nameEn = sql`lower(l.name_en)`;
    const aliases = normalizeAr(sql`array_to_string(l.aliases, ' | ')`);
    const rows = (await app.db.execute(sql`
      SELECT ${resultCols},
        (${nameAr} = ${q} OR ${nameEn} = ${q} OR ${q} = ANY(SELECT translate(lower(a), 'أإآةى', 'اااهي') FROM unnest(l.aliases) a)) AS exact,
        (${nameAr} LIKE ${prefix} OR ${nameEn} LIKE ${prefix}) AS starts,
        greatest(similarity(${nameAr}, ${q}), similarity(${nameEn}, ${q}), similarity(${aliases}, ${q})) AS score
      FROM locations l ${parentJoins}
      WHERE l.is_active
        -- hide a city that merely repeats its governorate's name (e.g. Cairo › Cairo)
        AND NOT (l.level = 'city' AND p1.name_en = l.name_en)
        AND (
        ${nameAr} LIKE ${like} OR ${nameEn} LIKE ${like} OR ${aliases} LIKE ${like}
        OR similarity(${nameAr}, ${q}) > 0.3 OR similarity(${nameEn}, ${q}) > 0.3)
      ORDER BY exact DESC, starts DESC, l.listing_count_cache DESC, score DESC, ${LEVEL_RANK}
      LIMIT ${req.query.limit}`)) as unknown as Record<string, any>[];
    return rows.map(toResult);
  });

  app.get('/v1/locations/launch-areas', {
    schema: { tags: ['locations'], summary: 'Areas currently open for browsing and publishing' },
  }, async (_req, reply): Promise<LocationSearchResult[]> => {
    reply.header('cache-control', 'public, max-age=300');
    const rows = (await app.db.execute(sql`
      SELECT ${resultCols} FROM locations l ${parentJoins}
      WHERE l.launched AND l.is_active ORDER BY l.listing_count_cache DESC`)) as unknown as Record<string, any>[];
    return rows.map(toResult);
  });

  app.get('/v1/locations/resolve', {
    schema: {
      tags: ['locations'], summary: 'Which area a map pin falls in, and whether it is open for publishing',
      querystring: z.object({ lat: z.coerce.number().min(21.5).max(32), lng: z.coerce.number().min(24.5).max(37.2) }),
    },
  }, async (req): Promise<ResolvedLocation> => {
    const { ids: _ids, ...loc } = await resolveLocation(app.db, req.query.lat, req.query.lng);
    return loc;
  });

  app.get('/v1/locations/:id', {
    schema: { tags: ['locations'], summary: 'One location with its parents and bounds', params: z.object({ id: z.string().uuid() }) },
  }, async (req, reply) => {
    const rows = (await app.db.execute(sql`SELECT ${resultCols} FROM locations l ${parentJoins} WHERE l.id = ${req.params.id}`)) as unknown as Record<string, any>[];
    if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
    return toResult(rows[0]);
  });

  app.get('/v1/locations/boundaries', {
    schema: {
      tags: ['locations'], summary: 'Compound outlines (GeoJSON) intersecting a viewport',
      querystring: z.object({ bbox: bboxSchema, zoom: z.coerce.number().min(0).max(22) }),
    },
  }, async (req, reply): Promise<BoundaryFeatureCollection> => {
    const { bbox, zoom } = req.query;
    if (zoom < 11) return { type: 'FeatureCollection', features: [] };
    const cacheKey = `boundaries:${req.url}`;
    const hit = await app.cache.get<BoundaryFeatureCollection>(cacheKey);
    if (hit) { reply.header('x-cache', 'hit'); return hit; }
    // Simplify to about one screen pixel at this zoom.
    const tolerance = 360 / (256 * 2 ** zoom);
    const rows = (await app.db.execute(sql`
      SELECT l.id, l.level, l.name_ar, l.name_en, l.listing_count_cache AS n,
        ST_AsGeoJSON(ST_SimplifyPreserveTopology(l.boundary::geometry, ${tolerance}), 6)::json AS geom
      FROM locations l
      WHERE l.level = 'compound' AND l.is_active AND l.boundary IS NOT NULL
        AND ST_Intersects(l.boundary, ${bboxEnvelope(bbox)})
      LIMIT 300`)) as unknown as Record<string, any>[];
    const res: BoundaryFeatureCollection = {
      type: 'FeatureCollection',
      features: rows.map((r) => ({
        type: 'Feature', id: r.id, geometry: r.geom,
        properties: { id: r.id, level: r.level, nameAr: r.name_ar, nameEn: r.name_en, listingCount: r.n },
      })),
    };
    await app.cache.set(cacheKey, res, 300);
    return res;
  });
};
