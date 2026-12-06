import { createDb } from '@makan/db';
import { purgeDemo } from './purge-lib';

const { db, client } = createDb(undefined, { max: 1 });
try {
  await purgeDemo(db);
  console.log('✓ demo data removed');
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
