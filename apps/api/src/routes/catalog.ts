import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { PURPOSES, type AmenityDto, type CategoryDto } from '@makan/shared';

export const catalogRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/v1/categories', {
    schema: { tags: ['catalog'], summary: 'Property categories, optionally only those valid for a purpose', querystring: z.object({ purpose: z.enum(PURPOSES).optional() }) },
  }, async (req, reply): Promise<CategoryDto[]> => {
    reply.header('cache-control', 'public, max-age=300');
    const rows = (await app.db.execute(sql`
      SELECT slug, "group", name_ar AS "nameAr", name_en AS "nameEn", icon, allowed_purposes::text[] AS purposes, fields
      FROM property_categories WHERE is_active
      ${req.query.purpose ? sql`AND ${req.query.purpose}::purpose = ANY(allowed_purposes)` : sql``}
      ORDER BY sort`)) as unknown as CategoryDto[];
    return rows;
  });

  app.get('/v1/amenities', { schema: { tags: ['catalog'], summary: 'Amenities a listing can tick' } }, async (_req, reply): Promise<AmenityDto[]> => {
    reply.header('cache-control', 'public, max-age=300');
    return (await app.db.execute(sql`SELECT slug, name_ar AS "nameAr", name_en AS "nameEn", "group", icon FROM amenities ORDER BY sort`)) as unknown as AmenityDto[];
  });

  app.get('/v1/health', { schema: { tags: ['system'] } }, async () => {
    await app.db.execute(sql`SELECT 1`);
    return { ok: true };
  });
};
