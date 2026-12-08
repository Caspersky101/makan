import { date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { geographyPolygon, id, timestamps } from './types';
import * as e from './enums';
import { users } from './accounts';
import { listings } from './listings';

export const favorites = pgTable('favorites', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.listingId] }), index('favorites_listing_idx').on(t.listingId)]);

export const savedSearches = pgTable('saved_searches', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  filters: jsonb('filters').notNull(),
  area: geographyPolygon('area'),
  notify: e.notifyModeEnum('notify').notNull().default('daily'),
  lastNotifiedAt: timestamp('last_notified_at', { withTimezone: true }),
  /** Listings published after this were not yet checked for alerts. */
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }).notNull().defaultNow(),
  ...timestamps,
}, (t) => [index('saved_searches_user_idx').on(t.userId)]);

export const leads = pgTable('leads', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id),
  channel: e.leadChannelEnum('channel').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('leads_listing_idx').on(t.listingId, t.createdAt)]);

/**
 * After contacting an advertiser, a visitor can say whether they reached the owner or a broker.
 * One answer per person and listing (they can change it).
 */
export const contactFeedback = pgTable('contact_feedback', {
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  verdict: e.contactVerdictEnum('verdict').notNull(),
  ...timestamps,
}, (t) => [primaryKey({ columns: [t.listingId, t.userId] }), index('contact_feedback_listing_idx').on(t.listingId, t.verdict)]);

export const conversations = pgTable('conversations', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  buyerId: uuid('buyer_id').notNull().references(() => users.id),
  sellerId: uuid('seller_id').notNull().references(() => users.id),
  ...timestamps,
});

export const messages = pgTable('messages', {
  id: id(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  senderId: uuid('sender_id').notNull().references(() => users.id),
  body: text('body').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('messages_conversation_idx').on(t.conversationId, t.createdAt)]);

export const notifications = pgTable('notifications', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull().default({}),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)]);

export const listingDailyStats = pgTable('listing_daily_stats', {
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  views: integer('views').notNull().default(0),
  leads: integer('leads').notNull().default(0),
  favorites: integer('favorites').notNull().default(0),
  /** Visitors who opened the listing by scanning its printed sign (once a day per person). */
  signScans: integer('sign_scans').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.listingId, t.day] })]);

/** One row per listing, viewer and day: a view is counted once a day per person. Old days are pruned. */
export const listingViewMarks = pgTable('listing_view_marks', {
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  /** User id, or a hash of the visitor's address and browser. */
  viewer: text('viewer').notNull(),
  day: date('day').notNull(),
}, (t) => [primaryKey({ columns: [t.listingId, t.viewer, t.day] }), index('listing_view_marks_day_idx').on(t.day)]);
