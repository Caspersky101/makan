/** Run the saved-search alerts job once (the API also runs it every 15 minutes). */
import { createDb } from '@makan/db';
import { runSavedSearchAlerts } from '../lib/alerts';

const { db, client } = createDb();
try {
  console.log(`✓ sent ${await runSavedSearchAlerts(db)} saved-search alerts`);
} finally {
  await client.end();
}
