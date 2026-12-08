import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { listQuerySchema, OWNER_CONFIRMATIONS_TO_SHOW, reportSchema, type ListResponse, type ListingDetails } from '@makan/shared';
import { inLaunchedArea, listingWhere, nearPoint } from '../lib/filters-sql';
import { readAccessToken } from '../lib/auth';
import { bumpDaily } from './engagement';
import { cardCols, loadLocationRefs, mediaUrl, ORDER_BY, toCard } from '../lib/cards';

const localeQuery = z.object({ locale: z.enum(['ar', 'en']).default('ar') });
const refParams = z.object({ ref: z.string().regex(/^[A-Z]{1,3}-\d{3,10}$/) });

export const listingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/v1/listings', {
    schema: { tags: ['listings'], summary: 'Search listings (list view)', querystring: listQuerySchema.merge(localeQuery) },
  }, async (req): Promise<ListResponse> => {
    const q = req.query;
    const where = listingWhere(q, q.bbox);
    const pt = nearPoint(q);
    // "Nearest" needs a point; without one it falls back to the default order.
    const order = q.sort === 'nearest' ? (pt ? sql`ST_Distance(l.display_location, ${pt})` : ORDER_BY.recommended!) : ORDER_BY[q.sort]!;
    const [{ total }] = (await app.db.execute(sql`SELECT count(*)::int AS total FROM listings l WHERE ${where}`)) as unknown as [{ total: number }];
    const rows = (await app.db.execute(sql`
      SELECT ${cardCols} FROM listings l JOIN property_categories c ON c.id = l.category_id
      WHERE ${where} ORDER BY ${order}, l.id
      LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`)) as unknown as Record<string, any>[];
    const locs = await loadLocationRefs(app.db, rows);
    return { total, page: q.page, pageSize: q.pageSize, items: rows.map((r) => toCard(r, locs, q.locale)) };
  });

  app.get('/v1/listings/:ref', {
    schema: { tags: ['listings'], summary: 'Listing details (public: never includes the unit number, or the floor when hidden)', params: refParams, querystring: localeQuery },
  }, async (req, reply): Promise<ListingDetails | undefined> => {
    const rows = (await app.db.execute(sql`
      SELECT ${cardCols}, l.description, l.price_negotiable, l.land_area_m2::float8 AS land_area_m2, l.garden_m2::float8 AS garden_m2,
        CASE WHEN l.show_floor THEN l.floor END AS floor, CASE WHEN l.show_floor THEN l.total_floors END AS total_floors, l.view, l.legal_status, l.maintenance_fee_egp::float8 AS maintenance_fee,
        l.monthly_installment_egp::float8 AS monthly_installment, l.down_payment_pct::float8 AS down_payment_pct,
        l.utilities, l.attributes, l.street_name, l.views_count, l.allow_chat,
        l.contact_phone IS NOT NULL AS has_phone, l.contact_whatsapp IS NOT NULL AS has_whatsapp,
        (SELECT count(*) FILTER (WHERE f.verdict = 'owner')::int FROM contact_feedback f WHERE f.listing_id = l.id) AS owner_votes,
        (SELECT count(*) FILTER (WHERE f.verdict = 'broker')::int FROM contact_feedback f WHERE f.listing_id = l.id) AS broker_votes,
        u.name AS user_name, u.account_type, o.name_ar AS org_name_ar, o.name_en AS org_name_en, o.type AS org_type,
        coalesce(o.verification_status = 'verified', bp.verification_status = 'verified', false) AS verified
      FROM listings l JOIN property_categories c ON c.id = l.category_id
      JOIN users u ON u.id = l.owner_user_id
      LEFT JOIN organizations o ON o.id = l.organization_id
      LEFT JOIN broker_profiles bp ON bp.user_id = u.id
      WHERE l.ref_code = ${req.params.ref} AND l.status IN ('active', 'sold', 'rented') AND l.deleted_at IS NULL AND ${inLaunchedArea}`)) as unknown as Record<string, any>[];
    const r = rows[0];
    if (!r) return reply.code(404).send({ error: 'not_found' }) as never;
    const locale = req.query.locale;
    const [locs, amen, media] = await Promise.all([
      loadLocationRefs(app.db, [r]),
      app.db.execute(sql`SELECT a.slug, a.name_ar AS "nameAr", a.name_en AS "nameEn" FROM listing_amenities la JOIN amenities a ON a.id = la.amenity_id WHERE la.listing_id = ${r.id} ORDER BY a.sort`),
      app.db.execute(sql`SELECT kind, storage_key, width, height FROM listing_media WHERE listing_id = ${r.id} AND status = 'ready' ORDER BY sort`),
    ]);
    const card = toCard(r, locs, locale);
    const orgName = locale === 'en' ? r.org_name_en ?? r.org_name_ar : r.org_name_ar;
    return {
      ...card,
      description: r.description, priceNegotiable: r.price_negotiable, landAreaM2: r.land_area_m2, gardenM2: r.garden_m2,
      floor: r.floor, totalFloors: r.total_floors, view: r.view, legalStatus: r.legal_status,
      maintenanceFee: r.maintenance_fee, monthlyInstallment: r.monthly_installment, downPaymentPct: r.down_payment_pct,
      utilities: r.utilities, attributes: r.attributes, streetName: r.street_name, viewsCount: r.views_count,
      amenities: amen as unknown as ListingDetails['amenities'],
      media: (media as unknown as Record<string, any>[]).map((m) => ({ kind: m.kind, url: mediaUrl(m.storage_key), width: m.width, height: m.height })),
      advertiser: {
        kind: r.org_type ?? (r.account_type === 'broker' ? 'broker' : 'individual'),
        name: orgName ?? r.user_name, verified: r.verified,
      },
      contact: { phone: r.has_phone, whatsapp: r.has_whatsapp, chat: r.allow_chat },
      // Shown only while nobody who contacted has said "broker".
      confirmedOwnerBy: r.broker_votes === 0 && r.owner_votes >= OWNER_CONFIRMATIONS_TO_SHOW ? r.owner_votes : 0,
    };
  });

  /** Reveal the advertiser's numbers. Logged as a lead (per channel). */
  app.post('/v1/listings/:ref/contact', {
    schema: { tags: ['listings'], summary: 'Reveal contact numbers and record a lead', params: refParams, body: z.object({ channel: z.enum(['call', 'whatsapp']) }) },
  }, async (req, reply) => {
    const rows = (await app.db.execute(sql`
      SELECT l.id, l.owner_user_id, l.contact_phone, l.contact_whatsapp FROM listings l
      WHERE l.ref_code = ${req.params.ref} AND l.status = 'active' AND l.deleted_at IS NULL AND ${inLaunchedArea}`)) as unknown as Record<string, any>[];
    const r = rows[0];
    if (!r) return reply.code(404).send({ error: 'not_found' });
    // Signed-in visitors are linked to the lead; the owner checking their own numbers is not a lead.
    const user = await readAccessToken(app.auth, req);
    if (user?.id !== r.owner_user_id) {
      await app.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO leads (id, listing_id, user_id, channel) VALUES (gen_random_uuid(), ${r.id}, ${user?.id ?? null}, ${req.body.channel})`);
        await tx.execute(sql`UPDATE listings SET leads_count = leads_count + 1 WHERE id = ${r.id}`);
        await tx.execute(bumpDaily('leads', r.id));
      });
    }
    return { phone: r.contact_phone, whatsapp: r.contact_whatsapp };
  });

  /** Signed-in users flag a live listing (broker posing as owner, fake, scam…). One open report per user per listing. */
  app.post('/v1/listings/:ref/report', {
    preHandler: app.requireUser,
    config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
    schema: { tags: ['listings'], summary: 'Report a listing', params: refParams, body: reportSchema },
  }, async (req, reply) => {
    const rows = (await app.db.execute(sql`
      SELECT l.id, l.owner_user_id FROM listings l
      WHERE l.ref_code = ${req.params.ref} AND l.status IN ('active', 'sold', 'rented') AND l.deleted_at IS NULL AND ${inLaunchedArea}`)) as unknown as Record<string, any>[];
    const l = rows[0];
    if (!l) return reply.code(404).send({ error: 'not_found' });
    if (l.owner_user_id === req.user!.id) return reply.code(403).send({ error: 'own_listing' });
    const ins = (await app.db.execute(sql`
      INSERT INTO reports (id, listing_id, reporter_id, reason, details)
      VALUES (gen_random_uuid(), ${l.id}, ${req.user!.id}, ${req.body.reason}, ${req.body.details || null})
      ON CONFLICT DO NOTHING RETURNING id`)) as unknown as unknown[];
    if (!ins.length) return reply.code(409).send({ error: 'already_reported' });
    return reply.code(201).send({ ok: true });
  });
};
