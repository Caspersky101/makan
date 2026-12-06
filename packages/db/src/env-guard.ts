import { eq } from 'drizzle-orm';
import { DB_ENVIRONMENTS, type DbEnvironment } from '@makan/shared';
import type { Db } from './client';
import { systemMeta } from './schema';

export async function getDbEnvironment(db: Db): Promise<DbEnvironment | null> {
  const row = await db.query.systemMeta.findFirst({ where: eq(systemMeta.key, 'environment') });
  return row && (DB_ENVIRONMENTS as readonly string[]).includes(row.value) ? (row.value as DbEnvironment) : null;
}

/**
 * Throws unless the database is explicitly marked as a non-production environment.
 * A database with no marker is treated as production.
 */
export async function assertNonProduction(db: Db, action: string) {
  const env = await getDbEnvironment(db);
  if (env !== 'development' && env !== 'staging' && env !== 'test') {
    throw new Error(
      `Refusing to ${action}: database environment is "${env ?? 'unset (treated as production)'}". ` +
        `Demo data may only be loaded into development, staging or test databases.`,
    );
  }
  return env;
}
