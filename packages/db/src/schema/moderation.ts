import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { id } from './types';
import * as e from './enums';
import { users } from './accounts';
import { listings } from './listings';

export const listingReviews = pgTable('listing_reviews', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  reviewerId: uuid('reviewer_id').notNull().references(() => users.id),
  action: e.reviewActionEnum('action').notNull(),
  reasonCodes: text('reason_codes').array().notNull().default([]),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('listing_reviews_listing_idx').on(t.listingId)]);

export const reports = pgTable('reports', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  reporterId: uuid('reporter_id').references(() => users.id),
  reason: e.reportReasonEnum('reason').notNull(),
  details: text('details'),
  status: e.reportStatusEnum('status').notNull().default('open'),
  handledBy: uuid('handled_by').references(() => users.id),
  handledAt: timestamp('handled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('reports_status_idx').on(t.status, t.createdAt)]);

export const moderationRules = pgTable('moderation_rules', {
  id: id(),
  kind: text('kind').notNull(),
  config: jsonb('config').notNull().default({}),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable('audit_log', {
  id: id(),
  actorId: uuid('actor_id').references(() => users.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id'),
  before: jsonb('before'),
  after: jsonb('after'),
  ip: text('ip'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('audit_log_entity_idx').on(t.entityType, t.entityId), index('audit_log_created_idx').on(t.createdAt)]);
