/**
 * DEVELOPMENT ONLY: approve listings waiting for review, until the moderation dashboard
 * (phase 3) exists. Refuses to run against a production database.
 *
 *   pnpm dev:approve            # every pending listing
 *   pnpm dev:approve M-100004   # one listing
 */
import { sql } from 'drizzle-orm';
import { assertNonProduction, createDb, refreshLocationCounts } from '@makan/db';

const { db, client } = createDb();
try {
  await assertNonProduction(db, 'auto-approve listings');
  const ref = process.argv[2];
  const rows = (await db.execute(sql`
    UPDATE listings SET status = 'active', published_at = now(), expires_at = now() + interval '90 days', updated_at = now()
    WHERE status = 'pending_review' AND deleted_at IS NULL ${ref ? sql`AND ref_code = ${ref}` : sql`AND NOT is_demo`}
    RETURNING id, ref_code`)) as unknown as Array<{ id: string; ref_code: string }>;
  for (const r of rows) {
    await db.execute(sql`
      INSERT INTO listing_status_history (id, listing_id, from_status, to_status, reason)
      VALUES (gen_random_uuid(), ${r.id}, 'pending_review', 'active', 'dev auto-approve')`);
  }
  await refreshLocationCounts(db);
  console.log(rows.length ? `✓ approved: ${rows.map((r) => r.ref_code).join(', ')}` : 'nothing to approve');
} finally {
  await client.end();
}
