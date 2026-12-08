import { sql } from 'drizzle-orm';
import type { createDb } from '@makan/db';
import { listingFiltersSchema } from '@makan/shared';
import { listingWhere } from './filters-sql';
import { notify } from './moderation';

type Db = ReturnType<typeof createDb>['db'];
type Row = Record<string, any>;

/**
 * Saved-search alerts: for each search that is due ("instant" on every run, "daily" once a day),
 * find listings published since it was last checked and leave one notification with the count
 * and the first few refs. Returns the number of notifications sent. SMS and push come later.
 */
export async function runSavedSearchAlerts(db: Db, now = new Date()): Promise<number> {
  const due = (await db.execute(sql`
    SELECT id, user_id, name, filters, notify FROM saved_searches
    WHERE notify = 'instant' OR (notify = 'daily' AND last_checked_at < ${now.toISOString()}::timestamptz - interval '20 hours')
    ORDER BY last_checked_at LIMIT 5000`)) as unknown as Row[];
  let sent = 0;
  for (const s of due) {
    const f = listingFiltersSchema.safeParse(s.filters);
    let matched = 0;
    if (f.success) {
      const rows = (await db.execute(sql`
        SELECT l.ref_code FROM listings l
        WHERE ${listingWhere(f.data)} AND l.owner_user_id <> ${s.user_id}
          AND l.published_at > (SELECT last_checked_at FROM saved_searches WHERE id = ${s.id})
          AND l.published_at <= ${now.toISOString()}::timestamptz
        ORDER BY l.published_at DESC`)) as unknown as Row[];
      matched = rows.length;
      if (matched) {
        await notify(db, s.user_id, 'saved_search_matches', {
          searchId: s.id, title: s.name, count: matched, refs: rows.slice(0, 3).map((r) => r.ref_code),
        });
        sent++;
      }
    }
    await db.execute(sql`
      UPDATE saved_searches SET last_checked_at = ${now.toISOString()}::timestamptz
        ${matched ? sql`, last_notified_at = ${now.toISOString()}::timestamptz` : sql``}
      WHERE id = ${s.id}`);
  }
  return sent;
}

/** View de-duplication marks are only needed for the current day. */
export async function pruneViewMarks(db: Db) {
  await db.execute(sql`DELETE FROM listing_view_marks WHERE day < (now() AT TIME ZONE 'Africa/Cairo')::date - 1`);
}
