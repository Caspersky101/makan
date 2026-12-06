import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** Key/value system metadata. `environment` guards demo-data seeding. */
export const systemMeta = pgTable('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
