import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';

// Load the repo-root .env (apps and scripts run from their own folders).
config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

export type Db = ReturnType<typeof createDb>['db'];

export function createDb(url = process.env.DATABASE_URL, opts: { max?: number } = {}) {
  if (!url) throw new Error('DATABASE_URL is not set');
  const client = postgres(url, { max: opts.max ?? 10, onnotice: () => {} });
  const db = drizzle(client, { schema, casing: 'snake_case' });
  return { db, client };
}
