import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { mapQuerySchema, type MapCluster, type MapPoint, type MapResponse } from '@makan/shared';
import { listingWhere, promotedExpr } from '../lib/filters-sql';

/** Above this many results in view, the server returns grid clusters instead of points. */
export const POINTS_THRESHOLD = 400;
const MAX_POINTS = 1000;
/** Cluster cell size in screen pixels (Google tiles are 256 px). */
const CELL_PX = 110;

const pointCols = sql`
  l.id, l.ref_code AS ref, ST_Y(l.display_location::geometry) AS lat, ST_X(l.display_location::geometry) AS lng,
  l.price_egp::float8 AS price, l.price_period AS "pricePeriod", c.slug AS category,
  l.location_precision AS precision, ${promotedExpr(['promoted_marker', 'featured'])} AS promoted,
  l.location_verified_at IS NOT NULL AS verified`;

export const mapRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/v1/map/listings', {
    schema: {
      tags: ['map'],
      summary: 'Listings in a map viewport: individual price points, or server-side clusters when zoomed out',
      querystring: mapQuerySchema,
    },
  }, async (req, reply): Promise<MapResponse> => {
    const q = req.query;
    const cacheKey = `map:${req.url}`;
    const cached = await app.cache.get<MapResponse>(cacheKey);
    if (cached) { reply.header('x-cache', 'hit'); return cached; }

    const where = listingWhere(q, q.bbox);
    const [{ total }] = (await app.db.execute(sql`SELECT count(*)::int AS total FROM listings l WHERE ${where}`)) as unknown as [{ total: number }];

    let res: MapResponse;
    if (total <= app.mapPointsThreshold || q.zoom >= 17) {
      const rows = (await app.db.execute(sql`
        SELECT ${pointCols} FROM listings l JOIN property_categories c ON c.id = l.category_id
        WHERE ${where} ORDER BY promoted DESC, l.published_at DESC LIMIT ${MAX_POINTS}`)) as unknown as Omit<MapPoint, 'type'>[];
      res = { mode: 'points', total, items: rows.map((r) => ({ type: 'point', ...r })) };
    } else {
      const cell = (CELL_PX * 360) / (256 * 2 ** q.zoom);
      const rows = (await app.db.execute(sql`
        WITH f AS (
          SELECT ${pointCols}, l.display_location::geometry AS g
          FROM listings l JOIN property_categories c ON c.id = l.category_id WHERE ${where}
        )
        SELECT count(*)::int AS count, avg(lat) AS lat, avg(lng) AS lng, min(price) AS "minPrice",
               min(lng) AS west, min(lat) AS south, max(lng) AS east, max(lat) AS north,
               (array_agg(json_build_object('id', id, 'ref', ref, 'lat', lat, 'lng', lng, 'price', price,
                 'pricePeriod', "pricePeriod", 'category', category, 'precision', precision, 'promoted', promoted)))[1] AS one
        FROM f GROUP BY ST_SnapToGrid(g, ${cell}, ${cell})`)) as unknown as Array<{
        count: number; lat: number; lng: number; minPrice: number; west: number; south: number; east: number; north: number;
        one: Omit<MapPoint, 'type'>;
      }>;
      res = {
        mode: 'clusters', total,
        items: rows.map((r): MapPoint | MapCluster => r.count === 1
          ? { type: 'point', ...r.one }
          : { type: 'cluster', lat: r.lat, lng: r.lng, count: r.count, minPrice: r.minPrice,
              bounds: { west: r.west, south: r.south, east: r.east, north: r.north } }),
      };
    }
    await app.cache.set(cacheKey, res, 30);
    return res;
  });
};
