/**
 * Marks which environment a database belongs to. Demo seeding refuses to run unless
 * this says development/staging/test. Usage: pnpm db:set-env development [--force]
 * Changing an existing value requires --force; changing FROM production is not allowed here.
 */
import { DB_ENVIRONMENTS } from '@makan/shared';
import { createDb } from '../client';
import { getDbEnvironment } from '../env-guard';
import { systemMeta } from '../schema';

const target = process.argv[2];
const force = process.argv.includes('--force');
if (!target || !(DB_ENVIRONMENTS as readonly string[]).includes(target)) {
  console.error(`Usage: set-env <${DB_ENVIRONMENTS.join('|')}> [--force]`);
  process.exit(1);
}
const { db, client } = createDb(undefined, { max: 1 });
const current = await getDbEnvironment(db);
if (current === target) {
  console.log(`✓ database environment already "${target}"`);
} else if (current === 'production') {
  console.error('✗ This database is marked production. Changing that must be done manually by a DBA.');
  process.exitCode = 1;
} else if (current && !force) {
  console.error(`✗ Database is marked "${current}". Re-run with --force to change it to "${target}".`);
  process.exitCode = 1;
} else {
  await db.insert(systemMeta).values({ key: 'environment', value: target })
    .onConflictDoUpdate({ target: systemMeta.key, set: { value: target, updatedAt: new Date() } });
  console.log(`✓ database environment set to "${target}"`);
}
await client.end();
