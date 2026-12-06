import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';
import { createDb } from '../client';

const url = process.argv[2] ?? process.env.DATABASE_URL;
const { db, client } = createDb(url, { max: 1 });
await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)) });
console.log('✓ migrations applied');
await client.end();
