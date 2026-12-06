import { sql } from 'drizzle-orm';
import { assertNonProduction, refreshLocationCounts, type Db } from '@makan/db';

/** Removes every row flagged is_demo (and rows that hang off them). */
export async function purgeDemo(db: Db) {
  await assertNonProduction(db, 'purge demo data');
  await db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM promotions WHERE listing_id IN (SELECT id FROM listings WHERE is_demo)
                          OR granted_by_admin_id IN (SELECT id FROM users WHERE is_demo)`);
    await tx.execute(sql`DELETE FROM listings WHERE is_demo`); // media, amenities, history… cascade
    await tx.execute(sql`DELETE FROM projects WHERE is_demo`);
    await tx.execute(sql`DELETE FROM compound_details WHERE location_id IN (SELECT id FROM locations WHERE is_demo)`);
    await tx.execute(sql`DELETE FROM locations WHERE is_demo`);
    await tx.execute(sql`DELETE FROM organizations WHERE is_demo`); // members cascade
    await tx.execute(sql`DELETE FROM users WHERE is_demo`);
  });
  await refreshLocationCounts(db);
}
