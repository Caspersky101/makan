import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  BROKER_VERDICTS_FOR_REVIEW, CONTACT_VERDICTS, listingFiltersSchema, MAX_SAVED_SEARCHES, NOTIFY_MODES, savedSearchSchema,
  type ContactFeedbackState, type FavoritesResponse, type ListingStats, type SavedSearch,
} from '@makan/shared';
import { refreshLocationCounts } from '@makan/db';
import { notify } from '../lib/moderation';
import { readAccessToken } from '../lib/auth';
import { cardCols, loadLocationRefs, toCard } from '../lib/cards';
import { inLaunchedArea, listingWhere } from '../lib/filters-sql';
import { uuidv7 } from 'uuidv7';

type Row = Record<string, any>;
const refParams = z.object({ ref: z.string().regex(/^[A-Z]{1,3}-\d{3,10}$/) });
const idParams = z.object({ id: z.string().uuid() });
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless/i;

/** Bump today's row of a listing's daily stats. */
export const bumpDaily = (col: 'views' | 'leads' | 'favorites' | 'sign_scans', listingId: string, by = 1) => sql`
  INSERT INTO listing_daily_stats (listing_id, day, ${sql.identifier(col)}) VALUES (${listingId}, (now() AT TIME ZONE 'Africa/Cairo')::date, ${Math.max(by, 0)})
  ON CONFLICT (listing_id, day) DO UPDATE SET ${sql.identifier(col)} = greatest(listing_daily_stats.${sql.identifier(col)} + ${by}, 0)`;

/** Public listings a visitor can see (for favorites and view counting). */
const visible = sql`l.deleted_at IS NULL AND ${inLaunchedArea}`;

export const engagementRoutes: FastifyPluginAsyncZod = async (app) => {
  /* --------------------------------------------------------------- views */
  app.post('/v1/listings/:ref/view', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: {
      tags: ['engagement'], summary: 'Count a view (once a day per person; owners and bots are not counted)', params: refParams,
      body: z.object({ source: z.enum(['sign']).optional() }).nullish(),
    },
  }, async (req, reply) => {
    const ua = req.headers['user-agent'] ?? '';
    if (!ua || BOT_UA.test(ua)) return reply.code(202).send({ counted: false });
    const [l] = (await app.db.execute(sql`
      SELECT l.id, l.owner_user_id FROM listings l WHERE l.ref_code = ${req.params.ref} AND l.status = 'active' AND ${visible}`)) as unknown as Row[];
    if (!l) return reply.code(404).send({ error: 'not_found' });
    const user = await readAccessToken(app.auth, req);
    if (user?.id === l.owner_user_id) return reply.code(202).send({ counted: false });
    const viewer = user ? `u:${user.id}` : `a:${createHash('sha256').update(`${req.ip}|${ua}`).digest('base64url').slice(0, 22)}`;
    const mark = (tx: Pick<typeof app.db, 'execute'>, who: string) => tx.execute(sql`
      INSERT INTO listing_view_marks (listing_id, viewer, day) VALUES (${l.id}, ${who}, (now() AT TIME ZONE 'Africa/Cairo')::date)
      ON CONFLICT DO NOTHING RETURNING 1`) as unknown as Promise<Row[]>;
    const counted = await app.db.transaction(async (tx) => {
      // A scan of the printed sign is counted on its own (also once a day per person).
      if (req.body?.source === 'sign' && (await mark(tx, `sign:${viewer}`)).length) await tx.execute(bumpDaily('sign_scans', l.id));
      if (!(await mark(tx, viewer)).length) return false;
      await tx.execute(sql`UPDATE listings SET views_count = views_count + 1 WHERE id = ${l.id}`);
      await tx.execute(bumpDaily('views', l.id));
      return true;
    });
    return reply.code(202).send({ counted });
  });

  /* ---------------------------------------------------- contact feedback */
  // People who contacted an advertiser say whether they reached the owner or a broker. Only their
  // answers count (a competitor cannot vote without having contacted), one per person and listing.
  const feedbackState = async (ref: string, userId: string) => {
    const [r] = (await app.db.execute(sql`
      SELECT l.id, l.owner_user_id, l.status, l.ref_code, l.title_ar,
        EXISTS (SELECT 1 FROM leads x WHERE x.listing_id = l.id AND x.user_id = ${userId}) AS contacted,
        (SELECT f.verdict FROM contact_feedback f WHERE f.listing_id = l.id AND f.user_id = ${userId}) AS verdict
      FROM listings l WHERE l.ref_code = ${ref} AND l.deleted_at IS NULL`)) as unknown as Row[];
    return r ? { ...r, eligible: Boolean(r.contacted && r.owner_user_id !== userId) } as Row : null;
  };

  app.get('/v1/me/contact-feedback/:ref', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'Can I say whether I reached the owner, and what I said', params: refParams },
  }, async (req, reply): Promise<ContactFeedbackState | undefined> => {
    const s = await feedbackState(req.params.ref, req.user!.id);
    if (!s) return reply.code(404).send({ error: 'not_found' });
    return { eligible: s.eligible, verdict: s.verdict ?? null };
  });

  app.put('/v1/me/contact-feedback/:ref', {
    preHandler: app.requireUser,
    config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
    schema: {
      tags: ['engagement'], params: refParams, body: z.object({ verdict: z.enum(CONTACT_VERDICTS) }),
      summary: `After contacting: owner, broker or no answer. "broker" also files a report; ${BROKER_VERDICTS_FOR_REVIEW} people saying so send a live listing back to review.`,
    },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const s = await feedbackState(req.params.ref, userId);
    if (!s) return reply.code(404).send({ error: 'not_found' });
    if (!s.eligible) return reply.code(403).send({ error: 'not_contacted' });
    const { verdict } = req.body;
    const sentToReview = await app.db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO contact_feedback (listing_id, user_id, verdict) VALUES (${s.id}, ${userId}, ${verdict})
        ON CONFLICT (listing_id, user_id) DO UPDATE SET verdict = EXCLUDED.verdict, updated_at = now()`);
      if (verdict !== 'broker') return false;
      await tx.execute(sql`
        INSERT INTO reports (id, listing_id, reporter_id, reason, details)
        VALUES (gen_random_uuid(), ${s.id}, ${userId}, 'broker', 'said after contacting the advertiser')
        ON CONFLICT DO NOTHING`);
      const [{ n }] = (await tx.execute(sql`
        SELECT count(*)::int AS n FROM contact_feedback WHERE listing_id = ${s.id} AND verdict = 'broker'`)) as unknown as [{ n: number }];
      if (n < BROKER_VERDICTS_FOR_REVIEW) return false;
      const moved = (await tx.execute(sql`
        UPDATE listings SET status = 'pending_review', submitted_at = now(), updated_at = now()
        WHERE id = ${s.id} AND status = 'active' RETURNING id`)) as unknown as Row[];
      if (!moved.length) return false;
      await tx.execute(sql`
        INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason)
        VALUES (${uuidv7()}, ${s.id}, 'active', 'pending_review', NULL, ${`${n} people who contacted said it is a broker`})`);
      await notify(tx, s.owner_user_id, 'listing_broker_review', { listingId: s.id, ref: s.ref_code, title: s.title_ar });
      return true;
    });
    if (sentToReview) { await refreshLocationCounts(app.db); await app.cache.clear(); }
    return { eligible: true, verdict, sentToReview };
  });

  /* ----------------------------------------------------------- favorites */
  app.get('/v1/me/favorites/refs', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'Refs of the listings I saved (to fill in the hearts)' },
  }, async (req): Promise<string[]> => {
    const rows = (await app.db.execute(sql`
      SELECT l.ref_code FROM favorites f JOIN listings l ON l.id = f.listing_id WHERE f.user_id = ${req.user!.id}`)) as unknown as Row[];
    return rows.map((r) => r.ref_code);
  });

  app.get('/v1/me/favorites', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'My saved listings, newest first', querystring: z.object({ locale: z.enum(['ar', 'en']).default('ar') }) },
  }, async (req): Promise<FavoritesResponse> => {
    const uid = req.user!.id;
    const [rows, gone] = await Promise.all([
      app.db.execute(sql`
        SELECT ${cardCols} FROM favorites f JOIN listings l ON l.id = f.listing_id JOIN property_categories c ON c.id = l.category_id
        WHERE f.user_id = ${uid} AND l.status = 'active' AND ${visible} ORDER BY f.created_at DESC LIMIT 200`),
      app.db.execute(sql`
        SELECT count(*)::int AS n FROM favorites f JOIN listings l ON l.id = f.listing_id
        WHERE f.user_id = ${uid} AND NOT (l.status = 'active' AND ${visible})`),
    ]);
    const locs = await loadLocationRefs(app.db, rows as unknown as Row[]);
    return { items: (rows as unknown as Row[]).map((r) => toCard(r, locs, req.query.locale)), unavailable: (gone as unknown as Row[])[0]!.n };
  });

  app.put('/v1/me/favorites/:ref', {
    preHandler: app.requireUser,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: { tags: ['engagement'], summary: 'Save a listing', params: refParams },
  }, async (req, reply) => {
    const [l] = (await app.db.execute(sql`
      SELECT l.id FROM listings l WHERE l.ref_code = ${req.params.ref} AND l.status = 'active' AND ${visible}`)) as unknown as Row[];
    if (!l) return reply.code(404).send({ error: 'not_found' });
    const n = (await app.db.execute(sql`SELECT count(*)::int AS n FROM favorites WHERE user_id = ${req.user!.id}`)) as unknown as Row[];
    if (n[0]!.n >= 500) return reply.code(409).send({ error: 'too_many_favorites' });
    await app.db.transaction(async (tx) => {
      const ins = (await tx.execute(sql`
        INSERT INTO favorites (user_id, listing_id) VALUES (${req.user!.id}, ${l.id}) ON CONFLICT DO NOTHING RETURNING 1`)) as unknown as Row[];
      if (!ins.length) return;
      await tx.execute(sql`UPDATE listings SET favorites_count = favorites_count + 1 WHERE id = ${l.id}`);
      await tx.execute(bumpDaily('favorites', l.id));
    });
    return { saved: true };
  });

  app.delete('/v1/me/favorites/:ref', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'Remove a saved listing', params: refParams },
  }, async (req) => {
    await app.db.transaction(async (tx) => {
      const del = (await tx.execute(sql`
        DELETE FROM favorites f USING listings l
        WHERE f.listing_id = l.id AND l.ref_code = ${req.params.ref} AND f.user_id = ${req.user!.id} RETURNING l.id`)) as unknown as Row[];
      if (!del.length) return;
      await tx.execute(sql`UPDATE listings SET favorites_count = greatest(favorites_count - 1, 0) WHERE id = ${del[0]!.id}`);
    });
    return { saved: false };
  });

  /* ------------------------------------------------------ saved searches */
  const toSaved = (r: Row): SavedSearch => ({
    id: r.id, name: r.name, filters: r.filters, notify: r.notify, total: r.total, newSince: r.new_since, createdAt: new Date(r.created_at).toISOString(),
  });
  const loadSaved = async (userId: string, id?: string) => {
    const rows = (await app.db.execute(sql`
      SELECT s.id, s.name, s.filters, s.notify, s.created_at, s.updated_at FROM saved_searches s
      WHERE s.user_id = ${userId} ${id ? sql`AND s.id = ${id}` : sql``} ORDER BY s.created_at DESC`)) as unknown as Row[];
    // Counts per search with the same WHERE as the map and list (filters re-validated on read).
    return Promise.all(rows.map(async (r) => {
      const f = listingFiltersSchema.safeParse(r.filters);
      if (!f.success) return toSaved({ ...r, total: 0, new_since: 0 });
      const [c] = (await app.db.execute(sql`
        SELECT count(*)::int AS total, count(*) FILTER (WHERE l.published_at > (SELECT updated_at FROM saved_searches WHERE id = ${r.id}))::int AS new_since
        FROM listings l WHERE ${listingWhere(f.data)} AND l.owner_user_id <> ${userId}`)) as unknown as Row[];
      return toSaved({ ...r, filters: f.data, ...c });
    }));
  };

  app.get('/v1/me/saved-searches', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'My saved searches with how many listings match and how many are new' },
  }, async (req): Promise<SavedSearch[]> => loadSaved(req.user!.id));

  app.post('/v1/me/saved-searches', {
    preHandler: app.requireUser,
    config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
    schema: { tags: ['engagement'], summary: 'Save a search (alerts for new matches)', body: savedSearchSchema },
  }, async (req, reply) => {
    const uid = req.user!.id;
    const [n] = (await app.db.execute(sql`SELECT count(*)::int AS n FROM saved_searches WHERE user_id = ${uid}`)) as unknown as Row[];
    if (n!.n >= MAX_SAVED_SEARCHES) return reply.code(409).send({ error: 'too_many_saved_searches', max: MAX_SAVED_SEARCHES });
    const id = uuidv7();
    await app.db.execute(sql`
      INSERT INTO saved_searches (id, user_id, name, filters, notify) VALUES (${id}, ${uid}, ${req.body.name}, ${JSON.stringify(req.body.filters)}::jsonb, ${req.body.notify})`);
    return reply.code(201).send((await loadSaved(uid, id))[0]);
  });

  app.patch('/v1/me/saved-searches/:id', {
    preHandler: app.requireUser,
    schema: {
      tags: ['engagement'], summary: 'Rename, change alerts, or mark as seen (resets the "new" count)', params: idParams,
      body: z.object({ name: z.string().trim().min(1).max(80).optional(), notify: z.enum(NOTIFY_MODES).optional(), seen: z.literal(true).optional() }),
    },
  }, async (req, reply) => {
    const b = req.body;
    const set = [sql`updated_at = ${b.seen ? sql`now()` : sql`updated_at`}`];
    if (b.name) set.push(sql`name = ${b.name}`);
    if (b.notify) set.push(sql`notify = ${b.notify}`);
    const rows = (await app.db.execute(sql`
      UPDATE saved_searches SET ${sql.join(set, sql`, `)} WHERE id = ${req.params.id} AND user_id = ${req.user!.id} RETURNING id`)) as unknown as Row[];
    if (!rows.length) return reply.code(404).send({ error: 'not_found' });
    return (await loadSaved(req.user!.id, req.params.id))[0];
  });

  app.delete('/v1/me/saved-searches/:id', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'Delete a saved search', params: idParams },
  }, async (req, reply) => {
    const rows = (await app.db.execute(sql`DELETE FROM saved_searches WHERE id = ${req.params.id} AND user_id = ${req.user!.id} RETURNING id`)) as unknown as Row[];
    if (!rows.length) return reply.code(404).send({ error: 'not_found' });
    return reply.code(204).send();
  });

  /* -------------------------------------------------- owner statistics */
  app.get('/v1/me/listings/:id/stats', {
    preHandler: app.requireUser,
    schema: { tags: ['engagement'], summary: 'Views, contacts and saves per day for my listing', params: idParams, querystring: z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }) },
  }, async (req, reply): Promise<ListingStats | undefined> => {
    const { days } = req.query;
    const [l] = (await app.db.execute(sql`
      SELECT id, city_id, category_id, purpose, views_count, leads_count, favorites_count, published_at
      FROM listings WHERE id = ${req.params.id} AND owner_user_id = ${req.user!.id} AND deleted_at IS NULL`)) as unknown as Row[];
    if (!l) return reply.code(404).send({ error: 'not_found' });
    const since = sql`(now() AT TIME ZONE 'Africa/Cairo')::date - ${days - 1}::int`;
    const [series, channels, similar, scans] = await Promise.all([
      app.db.execute(sql`
        SELECT to_char(d, 'YYYY-MM-DD') AS day, coalesce(s.views, 0) AS views, coalesce(s.leads, 0) AS leads, coalesce(s.favorites, 0) AS favorites,
          coalesce(s.sign_scans, 0) AS sign_scans
        FROM generate_series(${since}, (now() AT TIME ZONE 'Africa/Cairo')::date, interval '1 day') d
        LEFT JOIN listing_daily_stats s ON s.listing_id = ${l.id} AND s.day = d::date ORDER BY d`),
      app.db.execute(sql`
        SELECT channel, count(*)::int AS n FROM leads
        WHERE listing_id = ${l.id} AND (created_at AT TIME ZONE 'Africa/Cairo')::date >= ${since} GROUP BY channel`),
      // Views per day of each similar live listing over its days in the window, then the median.
      app.db.execute(sql`
        WITH per AS (
          SELECT o.id, coalesce(sum(s.views), 0)::float8
            / greatest(1, least(${days}, (now()::date - coalesce(o.published_at, o.created_at)::date) + 1)) AS vpd
          FROM listings o LEFT JOIN listing_daily_stats s ON s.listing_id = o.id AND s.day >= ${since}
          WHERE o.status = 'active' AND o.deleted_at IS NULL AND o.id <> ${l.id}
            AND o.city_id = ${l.city_id} AND o.category_id = ${l.category_id} AND o.purpose = ${l.purpose}
          GROUP BY o.id)
        SELECT count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY vpd) AS med FROM per`),
      app.db.execute(sql`SELECT coalesce(sum(sign_scans), 0)::int AS n FROM listing_daily_stats WHERE listing_id = ${l.id}`),
    ]);
    const d = (series as unknown as Row[]).map((r) => ({ day: r.day, views: r.views, leads: r.leads, favorites: r.favorites, signScans: r.sign_scans }));
    const sum = (k: 'views' | 'leads' | 'favorites' | 'signScans') => d.reduce((s, x) => s + x[k], 0);
    const ch = Object.fromEntries((channels as unknown as Row[]).map((r) => [r.channel, r.n]));
    const live = l.published_at ? Math.min(days, Math.floor((Date.now() - new Date(l.published_at).getTime()) / 86_400_000) + 1) : days;
    const sim = (similar as unknown as Row[])[0]!;
    return {
      days: d,
      totals: { views: sum('views'), leads: sum('leads'), favorites: sum('favorites'), calls: ch.call ?? 0, whatsapp: ch.whatsapp ?? 0, signScans: sum('signScans') },
      allTime: { views: l.views_count, leads: l.leads_count, favorites: l.favorites_count, signScans: (scans as unknown as Row[])[0]!.n },
      // Hidden until enough similar listings have real history (a median of 0 compares with nothing).
      similarMedianViewsPerDay: sim.n >= 5 && Number(sim.med) > 0 ? Math.round(Number(sim.med) * 10) / 10 : null,
      viewsPerDay: Math.round((sum('views') / Math.max(1, live)) * 10) / 10,
    };
  });
};
