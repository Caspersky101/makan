import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Db } from '@makan/db';
import { findBrokerWording, findContactInText, type ModerationSignal } from '@makan/shared';
import { PHASH_MAX_DISTANCE } from './images';

type Row = Record<string, any>;
const rowsOf = async (p: Promise<unknown>) => (await p) as unknown as Row[];
type Exec = Pick<Db, 'execute'>;

/** Below this many comparable listings the price check says nothing. */
const PRICE_MIN_SAMPLE = 5;
const PRICE_LOW = 0.4;
const PRICE_HIGH = 2.5;
const NEW_ACCOUNT_DAYS = 3;

/**
 * Risk signals for listings under review. One round of queries for the whole page, not per listing.
 * Signals inform the moderator; none of them rejects a listing on its own.
 */
export async function computeSignals(db: Db, ids: string[]): Promise<Map<string, ModerationSignal[]>> {
  const out = new Map<string, ModerationSignal[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

  const base = await rowsOf(db.execute(sql`
    SELECT l.id, l.title_ar, l.description, l.location_verified_at IS NOT NULL AS verified,
      u.created_at > now() - make_interval(days => ${NEW_ACCOUNT_DAYS}) AS new_account,
      (SELECT count(*)::int FROM listings o WHERE o.owner_user_id = l.owner_user_id AND o.deleted_at IS NULL
         AND o.created_at > now() - interval '30 days') AS created_30d,
      (SELECT count(*)::int FROM reports r WHERE r.listing_id = l.id AND r.status = 'open') AS open_reports,
      -- Same contact number used by another account (as its login or on its listings).
      (SELECT count(DISTINCT x.uid)::int FROM (
         SELECT o.id AS uid FROM users o WHERE o.phone = l.contact_phone AND o.id <> l.owner_user_id
         UNION SELECT o.owner_user_id FROM listings o WHERE o.contact_phone = l.contact_phone AND o.owner_user_id <> l.owner_user_id AND o.deleted_at IS NULL
       ) x) AS phone_other_accounts,
      u.account_type = 'broker' AS broker_account,
      -- Other publishing accounts signed in from the same device (same address and same browser) lately.
      -- The address alone is not enough: mobile networks share addresses between many people.
      (SELECT count(DISTINCT o.user_id)::int FROM auth_sessions o
         JOIN auth_sessions m ON m.ip = o.ip AND m.user_agent = o.user_agent AND m.user_id = l.owner_user_id
           AND m.created_at > now() - interval '30 days'
         WHERE o.user_id <> l.owner_user_id AND o.ip IS NOT NULL AND o.user_agent IS NOT NULL AND o.created_at > now() - interval '30 days'
           AND EXISTS (SELECT 1 FROM listings x WHERE x.owner_user_id = o.user_id AND x.status <> 'draft' AND x.deleted_at IS NULL)
      ) AS same_device_accounts,
      (SELECT count(*) FILTER (WHERE f.verdict = 'broker')::int FROM contact_feedback f WHERE f.listing_id = l.id) AS said_broker,
      (SELECT count(*) FILTER (WHERE f.verdict = 'owner')::int FROM contact_feedback f WHERE f.listing_id = l.id) AS said_owner
    FROM listings l JOIN users u ON u.id = l.owner_user_id
    WHERE l.id IN (${idList})`));

  // Same photo (within a few bits) on another listing: another owner is a strong sign of copying.
  const photos = await rowsOf(db.execute(sql`
    SELECT m.listing_id AS id,
      count(DISTINCT o.listing_id) FILTER (WHERE ol.owner_user_id <> l.owner_user_id)::int AS other_owner,
      count(DISTINCT o.listing_id) FILTER (WHERE ol.owner_user_id = l.owner_user_id)::int AS same_owner,
      (array_agg(DISTINCT ol.ref_code))[1:5] AS refs
    FROM listing_media m
    JOIN listings l ON l.id = m.listing_id
    JOIN listing_media o ON o.listing_id <> m.listing_id AND o.phash IS NOT NULL
      AND bit_count(('x' || o.phash)::bit(64) # ('x' || m.phash)::bit(64)) <= ${PHASH_MAX_DISTANCE}
    JOIN listings ol ON ol.id = o.listing_id AND ol.deleted_at IS NULL
    WHERE m.listing_id IN (${idList}) AND m.phash IS NOT NULL
    GROUP BY m.listing_id`));

  // Price per m² against active listings of the same purpose, category, period and city.
  const prices = await rowsOf(db.execute(sql`
    SELECT l.id, (l.price_egp / l.area_m2)::float8 AS ppm, s.median::float8 AS median, s.n
    FROM listings l
    CROSS JOIN LATERAL (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY o.price_egp / o.area_m2) AS median, count(*)::int AS n
      FROM listings o
      WHERE o.status = 'active' AND o.deleted_at IS NULL AND o.id <> l.id AND o.purpose = l.purpose
        AND o.category_id = l.category_id AND o.price_period = l.price_period AND o.city_id = l.city_id AND o.area_m2 > 0
    ) s
    WHERE l.id IN (${idList}) AND l.area_m2 > 0 AND l.price_egp IS NOT NULL`));

  for (const r of base) {
    const s = out.get(r.id)!;
    const contact = findContactInText(`${r.title_ar ?? ''}\n${r.description ?? ''}`);
    if (contact.length) s.push({ code: 'contact_in_text', level: 'high', detail: { matches: contact.slice(0, 5) } });
    if (r.broker_account) s.push({ code: 'broker_account', level: 'high' });
    if (r.said_broker > 0) s.push({ code: 'contacts_say_broker', level: 'high', detail: { count: r.said_broker, confirmedOwner: r.said_owner } });
    else if (r.said_owner > 0) s.push({ code: 'contacts_confirm_owner', level: 'info', detail: { count: r.said_owner } });
    const wording = findBrokerWording(`${r.title_ar ?? ''}\n${r.description ?? ''}`);
    if (wording.length) s.push({ code: 'broker_wording', level: 'warn', detail: { kinds: wording } });
    if (r.same_device_accounts > 0) s.push({ code: 'shared_network', level: 'warn', detail: { accounts: r.same_device_accounts } });
    if (r.phone_other_accounts > 0) s.push({ code: 'phone_on_other_accounts', level: 'high', detail: { accounts: r.phone_other_accounts } });
    if (r.open_reports > 0) s.push({ code: 'reported', level: r.open_reports >= 3 ? 'high' : 'warn', detail: { count: r.open_reports } });
    if (r.created_30d >= 6) s.push({ code: 'many_listings', level: 'warn', detail: { last30d: r.created_30d } });
    if (r.new_account) s.push({ code: 'new_account', level: 'info' });
    if (!r.verified) s.push({ code: 'not_verified_on_site', level: 'info' });
  }
  for (const p of photos) {
    if (p.other_owner > 0) out.get(p.id)!.push({ code: 'photo_used_elsewhere', level: 'high', detail: { listings: p.other_owner, refs: p.refs } });
    else if (p.same_owner > 0) out.get(p.id)!.push({ code: 'photo_used_elsewhere', level: 'warn', detail: { listings: p.same_owner, refs: p.refs, sameOwner: true } });
  }
  for (const p of prices) {
    if (p.n < PRICE_MIN_SAMPLE || !p.median) continue;
    const ratio = p.ppm / p.median;
    if (ratio < PRICE_LOW || ratio > PRICE_HIGH) {
      out.get(p.id)!.push({ code: 'price_outlier', level: 'warn', detail: { ratio: Math.round(ratio * 100) / 100, medianPerM2: Math.round(p.median), sample: p.n } });
    }
  }
  const rank = { high: 0, warn: 1, info: 2 } as const;
  for (const s of out.values()) s.sort((a, b) => rank[a.level] - rank[b.level]);
  return out;
}

export async function notify(db: Exec, userId: string, type: string, payload: Record<string, unknown>) {
  await db.execute(sql`INSERT INTO notifications (id, user_id, type, payload) VALUES (${uuidv7()}, ${userId}, ${type}, ${JSON.stringify(payload)}::jsonb)`);
}

export async function audit(db: Exec, a: { actorId: string | null; action: string; entityType: string; entityId: string | null; before?: unknown; after?: unknown; ip?: string }) {
  await db.execute(sql`
    INSERT INTO audit_log (id, actor_id, action, entity_type, entity_id, before, after, ip)
    VALUES (${uuidv7()}, ${a.actorId}, ${a.action}, ${a.entityType}, ${a.entityId},
      ${a.before === undefined ? null : JSON.stringify(a.before)}::jsonb, ${a.after === undefined ? null : JSON.stringify(a.after)}::jsonb, ${a.ip ?? null})`);
}

export const LISTING_TTL_DAYS = 90;

/** Move active listings past their expiry date to `expired` and tell the owners. Returns the count. */
export async function expireListings(db: Db): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await rowsOf(tx.execute(sql`
      UPDATE listings SET status = 'expired', updated_at = now()
      WHERE status = 'active' AND expires_at < now() AND deleted_at IS NULL AND NOT is_demo
      RETURNING id, ref_code, owner_user_id, title_ar`));
    for (const r of rows) {
      await tx.execute(sql`
        INSERT INTO listing_status_history (id, listing_id, from_status, to_status, reason)
        VALUES (${uuidv7()}, ${r.id}, 'active', 'expired', ${`expired after ${LISTING_TTL_DAYS} days`})`);
      await notify(tx, r.owner_user_id, 'listing_expired', { listingId: r.id, ref: r.ref_code, title: r.title_ar });
    }
    return rows.length;
  });
}
