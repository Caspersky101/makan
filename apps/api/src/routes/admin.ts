import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { uuidv7 } from 'uuidv7';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { refreshLocationCounts } from '@makan/db';
import {
  LISTING_STATUSES, REVIEW_REASONS, reviewDecisionSchema, USER_STATUSES,
  type AdminQueueItem, type AdminStats,
} from '@makan/shared';
import { ADMIN_ROLES, requireRole, STAFF_ROLES } from '../lib/auth';
import { mediaUrl } from '../lib/cards';
import { thumbKey } from '../lib/images';
import { audit, computeSignals, LISTING_TTL_DAYS, notify } from '../lib/moderation';

type Row = Record<string, any>;
const rowsOf = async (p: Promise<unknown>) => (await p) as unknown as Row[];
const one = async (p: Promise<unknown>) => (await rowsOf(p))[0];
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

const idParams = z.object({ id: z.string().uuid() });
const page = z.object({ cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });

/** What the owner reads: the chosen reasons in Arabic, then the moderator's note. */
const ownerNote = (reasons: (keyof typeof REVIEW_REASONS)[], note?: string) =>
  [...reasons.map((r) => `• ${REVIEW_REASONS[r].ar}`), ...(note ? [note] : [])].join('\n');

/**
 * Moderation and administration. Everything here needs a staff role (moderator, admin, super_admin);
 * user bans, role changes and launch areas need admin. Every change is written to audit_log.
 */
export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  const staff = [app.requireUser, requireRole(STAFF_ROLES)];
  const admin = [app.requireUser, requireRole(ADMIN_ROLES)];
  const tags = ['admin'];

  /* ------------------------------------------------------------ dashboard */
  app.get('/v1/admin/stats', { preHandler: staff, schema: { tags, summary: 'Dashboard counters' } }, async (): Promise<AdminStats> => {
    const r = (await one(app.db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM listings WHERE status = 'pending_review' AND deleted_at IS NULL) AS pending,
        (SELECT extract(epoch FROM now() - min(submitted_at)) / 3600 FROM listings WHERE status = 'pending_review' AND deleted_at IS NULL) AS oldest_h,
        (SELECT count(*)::int FROM reports WHERE status = 'open') AS open_reports,
        (SELECT count(*)::int FROM listings WHERE status = 'active' AND deleted_at IS NULL AND NOT is_demo) AS active,
        (SELECT count(*)::int FROM users WHERE created_at > now() - interval '7 days' AND NOT is_demo) AS new_users,
        (SELECT count(*)::int FROM listings WHERE submitted_at > now() - interval '7 days' AND NOT is_demo) AS new_listings,
        (SELECT count(*)::int FROM listing_reviews WHERE action = 'approve' AND created_at > now() - interval '7 days') AS approved,
        (SELECT count(*)::int FROM listing_reviews WHERE action = 'reject' AND created_at > now() - interval '7 days') AS rejected`)))!;
    return {
      pendingReview: r.pending, oldestPendingHours: r.oldest_h == null ? null : Math.round(Number(r.oldest_h) * 10) / 10,
      openReports: r.open_reports, activeListings: r.active, newUsers7d: r.new_users, newListings7d: r.new_listings,
      approved7d: r.approved, rejected7d: r.rejected,
    };
  });

  /* ---------------------------------------------------------------- queue */
  app.get('/v1/admin/listings', {
    preHandler: staff,
    schema: {
      tags, summary: 'Review queue (pending, oldest first) or any status; with risk signals',
      querystring: page.extend({
        status: z.enum(LISTING_STATUSES).default('pending_review'),
        q: z.string().trim().max(80).optional(),
        reported: z.coerce.boolean().optional(),
      }),
    },
  }, async (req): Promise<{ items: (AdminQueueItem & { signals: unknown[] })[]; nextCursor: string | null }> => {
    const { status, q, limit, cursor, reported } = req.query;
    const pending = status === 'pending_review';
    // Pending: oldest first (fair queue). Other statuses: most recently changed first.
    const sortCol = pending ? sql`coalesce(l.submitted_at, l.created_at)` : sql`l.updated_at`;
    const [cTime, cId] = cursor ? cursor.split('|') : [];
    const after = cTime && cId
      ? (pending ? sql`AND (${sortCol}, l.id) > (${cTime}::timestamptz, ${cId}::uuid)` : sql`AND (${sortCol}, l.id) < (${cTime}::timestamptz, ${cId}::uuid)`)
      : sql``;
    const search = q
      ? sql`AND (l.ref_code ILIKE ${q + '%'} OR u.phone LIKE ${'%' + q.replace(/\D/g, '').slice(-9) + '%'} OR u.name ILIKE ${'%' + q + '%'} OR l.title_ar ILIKE ${'%' + q + '%'})`
      : sql``;
    const rows = await rowsOf(app.db.execute(sql`
      SELECT l.id, l.ref_code, l.status, l.purpose, l.title_ar, l.price_egp::float8 AS price, l.price_period,
        ${sortCol} AS sort_at, l.submitted_at, l.location_verified_at IS NOT NULL AS verified,
        c.name_ar AS cat_name_ar, coalesce(cp.name_ar, d.name_ar, ci.name_ar) AS area_ar,
        u.id AS owner_id, u.name AS owner_name, u.phone AS owner_phone,
        (SELECT m.storage_key FROM listing_media m WHERE m.listing_id = l.id AND m.status = 'ready' ORDER BY m.sort LIMIT 1) AS cover_key,
        (SELECT count(*)::int FROM reports r WHERE r.listing_id = l.id AND r.status = 'open') AS open_reports
      FROM listings l JOIN users u ON u.id = l.owner_user_id JOIN property_categories c ON c.id = l.category_id
      LEFT JOIN locations cp ON cp.id = l.compound_id LEFT JOIN locations d ON d.id = l.district_id LEFT JOIN locations ci ON ci.id = l.city_id
      WHERE l.status = ${status} AND l.deleted_at IS NULL ${search} ${after}
        ${reported ? sql`AND EXISTS (SELECT 1 FROM reports r WHERE r.listing_id = l.id AND r.status = 'open')` : sql``}
      ORDER BY ${sortCol} ${pending ? sql`ASC` : sql`DESC`}, l.id ${pending ? sql`ASC` : sql`DESC`}
      LIMIT ${limit + 1}`));
    const more = rows.length > limit;
    const pageRows = rows.slice(0, limit);
    const signals = await computeSignals(app.db, pageRows.map((r) => r.id));
    const last = pageRows.at(-1);
    return {
      items: pageRows.map((r) => {
        const s = signals.get(r.id) ?? [];
        return {
          id: r.id, ref: r.ref_code, status: r.status, purpose: r.purpose, title: r.title_ar, price: r.price, pricePeriod: r.price_period,
          categoryNameAr: r.cat_name_ar, areaAr: r.area_ar ?? '', coverUrl: r.cover_key ? mediaUrl(thumbKey(r.cover_key)) : null,
          submittedAt: iso(r.submitted_at), owner: { id: r.owner_id, name: r.owner_name, phone: r.owner_phone },
          verifiedOnSite: r.verified, signalCount: s.length, highSignals: s.filter((x) => x.level === 'high').length,
          openReports: r.open_reports, signals: s,
        };
      }),
      nextCursor: more && last ? `${new Date(last.sort_at).toISOString()}|${last.id}` : null,
    };
  });

  /* ------------------------------------------------------- listing detail */
  app.get('/v1/admin/listings/:id', {
    preHandler: staff, schema: { tags, summary: 'Everything about one listing, including private fields (exact pin, unit number)', params: idParams },
  }, async (req, reply) => {
    const r = await one(app.db.execute(sql`
      SELECT l.*, l.price_egp::float8 AS price, l.area_m2::float8 AS area, l.land_area_m2::float8 AS land_area,
        ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng,
        c.slug AS cat_slug, c.name_ar AS cat_name_ar,
        g.name_ar AS gov_ar, ci.name_ar AS city_ar, d.name_ar AS district_ar, cp.name_ar AS compound_ar,
        u.name AS owner_name, u.phone AS owner_phone, u.status AS owner_status, u.role AS owner_role, u.created_at AS owner_created_at,
        (SELECT count(*)::int FROM listings o WHERE o.owner_user_id = u.id AND o.deleted_at IS NULL) AS owner_listing_count
      FROM listings l JOIN users u ON u.id = l.owner_user_id JOIN property_categories c ON c.id = l.category_id
      JOIN locations g ON g.id = l.governorate_id JOIN locations ci ON ci.id = l.city_id
      LEFT JOIN locations d ON d.id = l.district_id LEFT JOIN locations cp ON cp.id = l.compound_id
      WHERE l.id = ${req.params.id} AND l.deleted_at IS NULL`));
    if (!r) return reply.code(404).send({ error: 'not_found' });
    const [media, amenities, reviews, history, reports, signals] = await Promise.all([
      rowsOf(app.db.execute(sql`SELECT id, storage_key, width, height, phash FROM listing_media WHERE listing_id = ${r.id} AND status = 'ready' ORDER BY sort`)),
      rowsOf(app.db.execute(sql`SELECT a.name_ar FROM listing_amenities la JOIN amenities a ON a.id = la.amenity_id WHERE la.listing_id = ${r.id} ORDER BY a.sort`)),
      rowsOf(app.db.execute(sql`
        SELECT v.action, v.reason_codes, v.notes, v.created_at, u.name AS reviewer FROM listing_reviews v JOIN users u ON u.id = v.reviewer_id
        WHERE v.listing_id = ${r.id} ORDER BY v.created_at DESC`)),
      rowsOf(app.db.execute(sql`
        SELECT h.from_status, h.to_status, h.reason, h.created_at, u.name AS actor FROM listing_status_history h LEFT JOIN users u ON u.id = h.actor_id
        WHERE h.listing_id = ${r.id} ORDER BY h.created_at DESC LIMIT 50`)),
      rowsOf(app.db.execute(sql`
        SELECT r.id, r.reason, r.details, r.status, r.created_at, u.name AS reporter FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
        WHERE r.listing_id = ${r.id} ORDER BY r.created_at DESC LIMIT 50`)),
      computeSignals(app.db, [r.id]),
    ]);
    return {
      id: r.id, ref: r.ref_code, status: r.status, isDemo: r.is_demo, purpose: r.purpose,
      category: { slug: r.cat_slug, nameAr: r.cat_name_ar },
      title: r.title_ar, description: r.description, price: r.price, pricePeriod: r.price_period, priceNegotiable: r.price_negotiable,
      areaM2: r.area, landAreaM2: r.land_area, bedrooms: r.bedrooms, bathrooms: r.bathrooms, floor: r.floor, showFloor: r.show_floor,
      totalFloors: r.total_floors, finishing: r.finishing, furnishing: r.furnishing, paymentMethod: r.payment_method,
      saleSource: r.sale_source, completionStatus: r.completion_status, legalStatus: r.legal_status,
      amenities: amenities.map((a) => a.name_ar),
      location: {
        lat: r.lat, lng: r.lng, precision: r.location_precision,
        areaPath: [r.gov_ar, r.city_ar, r.district_ar, r.compound_ar].filter(Boolean),
        streetName: r.street_name, buildingNo: r.building_no, unitNo: r.unit_no,
        verifiedOnSite: r.location_verified_at ? { at: iso(r.location_verified_at), distanceM: r.location_verify_distance_m, accuracyM: r.location_verify_accuracy_m } : null,
      },
      contact: { phone: r.contact_phone, whatsapp: r.contact_whatsapp },
      owner: {
        id: r.owner_user_id, name: r.owner_name, phone: r.owner_phone, status: r.owner_status, role: r.owner_role,
        createdAt: iso(r.owner_created_at), listingCount: r.owner_listing_count,
      },
      media: media.map((m) => ({ id: m.id, url: mediaUrl(m.storage_key), thumbUrl: mediaUrl(thumbKey(m.storage_key)), width: m.width, height: m.height })),
      signals: signals.get(r.id) ?? [],
      submittedAt: iso(r.submitted_at), publishedAt: iso(r.published_at), expiresAt: iso(r.expires_at), createdAt: iso(r.created_at),
      reviews: reviews.map((v) => ({ action: v.action, reasons: v.reason_codes, note: v.notes, at: iso(v.created_at), reviewer: v.reviewer })),
      history: history.map((h) => ({ from: h.from_status, to: h.to_status, reason: h.reason, at: iso(h.created_at), actor: h.actor })),
      reports: reports.map((x) => ({ id: x.id, reason: x.reason, details: x.details, status: x.status, at: iso(x.created_at), reporter: x.reporter })),
    };
  });

  /* -------------------------------------------------------------- decide */
  app.post('/v1/admin/listings/:id/review', {
    preHandler: staff,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: {
      tags, params: idParams, body: reviewDecisionSchema,
      summary: 'approve (pending → active) · request_changes · reject. Changes and rejection also work on live listings (take-down).',
    },
  }, async (req, reply) => {
    const d = req.body;
    const actor = req.user!.id;
    const l = await one(app.db.execute(sql`SELECT id, status, owner_user_id, ref_code, title_ar, is_demo FROM listings WHERE id = ${req.params.id} AND deleted_at IS NULL`));
    if (!l) return reply.code(404).send({ error: 'not_found' });
    const from = d.action === 'approve' ? ['pending_review'] : ['pending_review', 'active', 'paused'];
    if (!from.includes(l.status)) return reply.code(409).send({ error: 'invalid_transition', status: l.status });
    if (l.owner_user_id === actor) return reply.code(403).send({ error: 'cannot_review_own_listing' });

    const to = d.action === 'approve' ? 'active' : d.action === 'reject' ? 'rejected' : 'changes_requested';
    const reasons = d.action === 'approve' ? [] : d.reasons;
    const note = d.note || null;
    const ownerText = d.action === 'approve' ? null : ownerNote(d.reasons, d.note);

    const done = await app.db.transaction(async (tx) => {
      const set = d.action === 'approve'
        ? sql`status = 'active', published_at = coalesce(published_at, now()), expires_at = now() + make_interval(days => ${LISTING_TTL_DAYS}), updated_at = now()`
        : sql`status = ${to}, updated_at = now()`;
      // Guarded on the status we read, so two moderators deciding at once cannot both win.
      const ok = await one(tx.execute(sql`UPDATE listings SET ${set} WHERE id = ${l.id} AND status = ${l.status} RETURNING id`));
      if (!ok) return false;
      await tx.execute(sql`
        INSERT INTO listing_reviews (id, listing_id, reviewer_id, action, reason_codes, notes)
        VALUES (${uuidv7()}, ${l.id}, ${actor}, ${d.action}, ${sql`ARRAY[${sql.join(reasons.map((x) => sql`${x}`), sql`, `)}]::text[]`}, ${note})`);
      await tx.execute(sql`
        INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason)
        VALUES (${uuidv7()}, ${l.id}, ${l.status}, ${to}, ${actor}, ${ownerText ?? 'approved'})`);
      await notify(tx, l.owner_user_id, `listing_${to}`, { listingId: l.id, ref: l.ref_code, title: l.title_ar, reasons, note });
      await audit(tx, { actorId: actor, action: `listing.${d.action}`, entityType: 'listing', entityId: l.id, before: { status: l.status }, after: { status: to, reasons, note }, ip: req.ip });
      return true;
    });
    if (!done) return reply.code(409).send({ error: 'status_changed' });
    if (to === 'active' || l.status === 'active') { await refreshLocationCounts(app.db); await app.cache.clear(); }
    return { id: l.id, status: to };
  });

  /* ------------------------------------------------------------- reports */
  app.get('/v1/admin/reports', {
    preHandler: staff,
    schema: { tags, summary: 'Reports from users, newest first', querystring: page.extend({ status: z.enum(['open', 'resolved', 'dismissed']).default('open') }) },
  }, async (req) => {
    const { status, limit, cursor } = req.query;
    const [cTime, cId] = cursor ? cursor.split('|') : [];
    const rows = await rowsOf(app.db.execute(sql`
      SELECT r.id, r.reason, r.details, r.status, r.created_at, r.handled_at,
        l.id AS listing_id, l.ref_code, l.title_ar, l.status AS listing_status,
        ru.name AS reporter_name, hu.name AS handler_name,
        (SELECT count(*)::int FROM reports x WHERE x.listing_id = l.id AND x.status = 'open') AS open_on_listing
      FROM reports r JOIN listings l ON l.id = r.listing_id
      LEFT JOIN users ru ON ru.id = r.reporter_id LEFT JOIN users hu ON hu.id = r.handled_by
      WHERE r.status = ${status} ${cTime && cId ? sql`AND (r.created_at, r.id) < (${cTime}::timestamptz, ${cId}::uuid)` : sql``}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit + 1}`));
    const more = rows.length > limit;
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items: items.map((r) => ({
        id: r.id, reason: r.reason, details: r.details, status: r.status, createdAt: iso(r.created_at), handledAt: iso(r.handled_at),
        listing: { id: r.listing_id, ref: r.ref_code, title: r.title_ar, status: r.listing_status }, openOnListing: r.open_on_listing,
        reporter: r.reporter_name, handler: r.handler_name,
      })),
      nextCursor: more && last ? `${new Date(last.created_at).toISOString()}|${last.id}` : null,
    };
  });

  app.post('/v1/admin/reports/:id', {
    preHandler: staff,
    schema: {
      tags, params: idParams, summary: 'Close a report. resolve = acted on (take the listing down separately); dismiss = no problem found',
      body: z.object({ action: z.enum(['resolve', 'dismiss']), allOnListing: z.boolean().default(false) }),
    },
  }, async (req, reply) => {
    const r = await one(app.db.execute(sql`SELECT id, listing_id, status FROM reports WHERE id = ${req.params.id}`));
    if (!r) return reply.code(404).send({ error: 'not_found' });
    if (r.status !== 'open') return reply.code(409).send({ error: 'already_handled' });
    const status = req.body.action === 'resolve' ? 'resolved' : 'dismissed';
    const closed = await rowsOf(app.db.execute(sql`
      UPDATE reports SET status = ${status}, handled_by = ${req.user!.id}, handled_at = now()
      WHERE status = 'open' AND ${req.body.allOnListing ? sql`listing_id = ${r.listing_id}` : sql`id = ${r.id}`} RETURNING id`));
    await audit(app.db, { actorId: req.user!.id, action: `report.${req.body.action}`, entityType: 'listing', entityId: r.listing_id, after: { reports: closed.map((c) => c.id) }, ip: req.ip });
    return { closed: closed.length, status };
  });

  /* --------------------------------------------------------------- users */
  app.get('/v1/admin/users', {
    preHandler: staff,
    schema: { tags, summary: 'Find users by phone, name or id', querystring: z.object({ q: z.string().trim().max(80).optional(), status: z.enum(USER_STATUSES).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }) },
  }, async (req) => {
    const { q, status, limit } = req.query;
    const digits = q?.replace(/\D/g, '') ?? '';
    const isUuid = !!q && /^[0-9a-f-]{36}$/i.test(q);
    const rows = await rowsOf(app.db.execute(sql`
      SELECT u.id, u.name, u.phone, u.role, u.status, u.account_type, u.created_at, u.is_demo,
        (SELECT count(*)::int FROM listings l WHERE l.owner_user_id = u.id AND l.deleted_at IS NULL) AS listings,
        (SELECT count(*)::int FROM listings l WHERE l.owner_user_id = u.id AND l.status = 'active' AND l.deleted_at IS NULL) AS active,
        (SELECT count(*)::int FROM reports r JOIN listings l ON l.id = r.listing_id WHERE l.owner_user_id = u.id) AS reports_against
      FROM users u
      WHERE u.deleted_at IS NULL ${status ? sql`AND u.status = ${status}` : sql``}
        ${q ? (isUuid ? sql`AND u.id = ${q}::uuid` : sql`AND (u.name ILIKE ${'%' + q + '%'} ${digits.length >= 4 ? sql`OR u.phone LIKE ${'%' + digits.replace(/^0/, '') + '%'}` : sql``})`) : sql``}
      ORDER BY u.created_at DESC LIMIT ${limit}`));
    return rows.map((u) => ({
      id: u.id, name: u.name, phone: u.phone, role: u.role, status: u.status, accountType: u.account_type, isDemo: u.is_demo,
      createdAt: iso(u.created_at), listings: u.listings, activeListings: u.active, reportsAgainst: u.reports_against,
    }));
  });

  app.post('/v1/admin/users/:id/status', {
    preHandler: admin,
    schema: {
      tags, params: idParams, summary: 'Suspend, ban or reactivate. Suspend/ban signs the user out everywhere and pauses their live listings.',
      body: z.object({ status: z.enum(USER_STATUSES), reason: z.string().trim().min(3).max(500) }),
    },
  }, async (req, reply) => {
    const { status, reason } = req.body;
    const actor = req.user!;
    const u = await one(app.db.execute(sql`SELECT id, status, role FROM users WHERE id = ${req.params.id} AND deleted_at IS NULL`));
    if (!u) return reply.code(404).send({ error: 'not_found' });
    if (u.id === actor.id) return reply.code(403).send({ error: 'cannot_change_self' });
    if (u.role !== 'user' && actor.role !== 'super_admin') return reply.code(403).send({ error: 'cannot_change_staff' });
    if (u.status === status) return { id: u.id, status, pausedListings: 0 };

    const paused = await app.db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE users SET status = ${status}, updated_at = now() WHERE id = ${u.id}`);
      let rows: Row[] = [];
      if (status !== 'active') {
        await tx.execute(sql`UPDATE auth_sessions SET revoked_at = now() WHERE user_id = ${u.id} AND revoked_at IS NULL`);
        rows = await rowsOf(tx.execute(sql`
          WITH old AS (
            SELECT id, status FROM listings
            WHERE owner_user_id = ${u.id} AND status IN ('active', 'pending_review') AND deleted_at IS NULL FOR UPDATE
          )
          UPDATE listings l SET status = 'paused', updated_at = now() FROM old WHERE l.id = old.id
          RETURNING l.id, old.status AS prev`));
        for (const l of rows) {
          await tx.execute(sql`
            INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason)
            VALUES (${uuidv7()}, ${l.id}, ${l.prev}, 'paused', ${actor.id}, ${`account ${status}`})`);
        }
      }
      await audit(tx, { actorId: actor.id, action: `user.${status}`, entityType: 'user', entityId: u.id, before: { status: u.status }, after: { status, reason, pausedListings: rows.length }, ip: req.ip });
      return rows.length;
    });
    if (paused) { await refreshLocationCounts(app.db); await app.cache.clear(); }
    return { id: u.id, status, pausedListings: paused };
  });

  /**
   * Mark an account as a broker (or undo it). At launch only owners publish, so a broker's live and
   * pending listings are taken down and new ones are refused until broker packages open. The account
   * itself stays usable for browsing.
   */
  app.post('/v1/admin/users/:id/broker', {
    preHandler: staff,
    schema: {
      tags, params: idParams, summary: 'Mark as broker (takes down live and pending listings, blocks publishing) or undo',
      body: z.object({ broker: z.boolean(), reason: z.string().trim().min(3).max(500) }),
    },
  }, async (req, reply) => {
    const actor = req.user!;
    const { broker, reason } = req.body;
    const u = await one(app.db.execute(sql`SELECT id, role, account_type FROM users WHERE id = ${req.params.id} AND deleted_at IS NULL`));
    if (!u) return reply.code(404).send({ error: 'not_found' });
    if (u.id === actor.id) return reply.code(403).send({ error: 'cannot_change_self' });
    if (u.role !== 'user') return reply.code(403).send({ error: 'cannot_change_staff' });
    if ((u.account_type === 'broker') === broker) return { id: u.id, broker, archivedListings: 0 };

    const taken = await app.db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE users SET account_type = ${broker ? 'broker' : 'individual'}, updated_at = now() WHERE id = ${u.id}`);
      let rows: Row[] = [];
      if (broker) {
        rows = await rowsOf(tx.execute(sql`
          WITH old AS (
            SELECT id, status FROM listings
            WHERE owner_user_id = ${u.id} AND status IN ('active', 'pending_review', 'paused', 'changes_requested') AND deleted_at IS NULL FOR UPDATE
          )
          UPDATE listings l SET status = 'archived', updated_at = now() FROM old WHERE l.id = old.id
          RETURNING l.id, old.status AS prev`));
        for (const l of rows) {
          await tx.execute(sql`
            INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason)
            VALUES (${uuidv7()}, ${l.id}, ${l.prev}, 'archived', ${actor.id}, 'account is a broker')`);
        }
        await tx.execute(sql`UPDATE reports SET status = 'resolved', handled_at = now(), handled_by = ${actor.id}
          WHERE status = 'open' AND reason = 'broker' AND listing_id IN (SELECT id FROM listings WHERE owner_user_id = ${u.id})`);
      }
      await notify(tx, u.id, broker ? 'account_marked_broker' : 'account_broker_cleared', { listings: rows.length });
      await audit(tx, { actorId: actor.id, action: broker ? 'user.mark_broker' : 'user.clear_broker', entityType: 'user', entityId: u.id, before: { accountType: u.account_type }, after: { broker, reason, archivedListings: rows.length }, ip: req.ip });
      return rows.length;
    });
    if (taken) { await refreshLocationCounts(app.db); await app.cache.clear(); }
    return { id: u.id, broker, archivedListings: taken };
  });

  app.post('/v1/admin/users/:id/role', {
    preHandler: admin,
    schema: { tags, params: idParams, summary: 'Grant or remove the moderator role (admins). Only a super admin grants admin.', body: z.object({ role: z.enum(['user', 'moderator', 'admin']) }) },
  }, async (req, reply) => {
    const actor = req.user!;
    const { role } = req.body;
    const u = await one(app.db.execute(sql`SELECT id, role FROM users WHERE id = ${req.params.id} AND deleted_at IS NULL`));
    if (!u) return reply.code(404).send({ error: 'not_found' });
    if (u.id === actor.id) return reply.code(403).send({ error: 'cannot_change_self' });
    const superOnly = role === 'admin' || u.role === 'admin' || u.role === 'super_admin';
    if (superOnly && actor.role !== 'super_admin') return reply.code(403).send({ error: 'forbidden' });
    await app.db.execute(sql`UPDATE users SET role = ${role}, updated_at = now() WHERE id = ${u.id}`);
    await audit(app.db, { actorId: actor.id, action: 'user.role', entityType: 'user', entityId: u.id, before: { role: u.role }, after: { role }, ip: req.ip });
    return { id: u.id, role };
  });

  /* ---------------------------------------------------------- launch areas */
  app.get('/v1/admin/areas', {
    preHandler: staff, schema: { tags, summary: 'Governorates, cities and districts with launch state and listing counts' },
  }, async () => {
    const rows = await rowsOf(app.db.execute(sql`
      SELECT l.id, l.parent_id, l.level, l.name_ar, l.name_en, l.launched, l.listing_count_cache AS n,
        EXISTS (SELECT 1 FROM locations a WHERE a.launched AND a.path @> l.path AND a.id <> l.id) AS launched_by_parent
      FROM locations l WHERE l.level IN ('governorate', 'city', 'district') AND l.is_active
      ORDER BY l.path`));
    return rows.map((r) => ({
      id: r.id, parentId: r.parent_id, level: r.level, nameAr: r.name_ar, nameEn: r.name_en,
      launched: r.launched, launchedByParent: r.launched_by_parent, listingCount: r.n,
    }));
  });

  app.patch('/v1/admin/areas/:id', {
    preHandler: admin, schema: { tags, params: idParams, summary: 'Open or close an area for browsing and publishing', body: z.object({ launched: z.boolean() }) },
  }, async (req, reply) => {
    const r = await one(app.db.execute(sql`UPDATE locations SET launched = ${req.body.launched}, updated_at = now() WHERE id = ${req.params.id} RETURNING id, name_ar`));
    if (!r) return reply.code(404).send({ error: 'not_found' });
    await audit(app.db, { actorId: req.user!.id, action: req.body.launched ? 'area.launch' : 'area.close', entityType: 'location', entityId: r.id, after: { launched: req.body.launched }, ip: req.ip });
    await app.cache.clear();
    return { id: r.id, launched: req.body.launched };
  });

  /* ----------------------------------------------------------- audit log */
  app.get('/v1/admin/audit', {
    preHandler: admin, schema: { tags, summary: 'Latest staff actions', querystring: z.object({ entityId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }) },
  }, async (req) => {
    const rows = await rowsOf(app.db.execute(sql`
      SELECT a.action, a.entity_type, a.entity_id, a.before, a.after, a.created_at, u.name AS actor
      FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
      ${req.query.entityId ? sql`WHERE a.entity_id = ${req.query.entityId}` : sql``}
      ORDER BY a.created_at DESC LIMIT ${req.query.limit}`));
    return rows.map((a) => ({ action: a.action, entityType: a.entity_type, entityId: a.entity_id, before: a.before, after: a.after, at: iso(a.created_at), actor: a.actor }));
  });
};
