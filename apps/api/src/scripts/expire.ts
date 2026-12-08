/** Run the listing expiry job once (the API also runs it hourly). */
import { createDb } from '@makan/db';
import { expireListings } from '../lib/moderation';

const { db, client } = createDb();
try {
  console.log(`✓ expired ${await expireListings(db)} listings`);
} finally {
  await client.end();
}
