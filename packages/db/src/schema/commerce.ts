import { bigint, boolean, index, integer, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { id, timestamps } from './types';
import * as e from './enums';
import { organizations, users } from './accounts';
import { listings } from './listings';

const egp = (name: string) => bigint(name, { mode: 'number' });

export const products = pgTable('products', {
  id: id(),
  code: text('code').notNull(),
  kind: e.productKindEnum('kind').notNull(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  durationDays: smallint('duration_days'),
  priceEgp: egp('price_egp').notNull(),
  quota: jsonb('quota'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex('products_code_uq').on(t.code)]);

export const orders = pgTable('orders', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id),
  organizationId: uuid('organization_id').references(() => organizations.id),
  totalEgp: egp('total_egp').notNull(),
  status: e.orderStatusEnum('status').notNull().default('pending'),
  ...timestamps,
}, (t) => [index('orders_user_idx').on(t.userId)]);

export const orderItems = pgTable('order_items', {
  id: id(),
  orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id),
  listingId: uuid('listing_id').references(() => listings.id),
  qty: integer('qty').notNull().default(1),
  unitPriceEgp: egp('unit_price_egp').notNull(),
});

export const payments = pgTable('payments', {
  id: id(),
  orderId: uuid('order_id').notNull().references(() => orders.id),
  provider: e.paymentProviderEnum('provider').notNull(),
  providerRef: text('provider_ref'),
  amountEgp: egp('amount_egp').notNull(),
  status: e.orderStatusEnum('status').notNull().default('pending'),
  raw: jsonb('raw'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('payments_provider_ref_uq').on(t.provider, t.providerRef)]);

/** Paid (or admin-granted) visibility boosts. The map and list read active rows. */
export const promotions = pgTable('promotions', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  kind: e.promotionKindEnum('kind').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  status: e.promotionStatusEnum('status').notNull().default('scheduled'),
  orderItemId: uuid('order_item_id').references(() => orderItems.id),
  grantedByAdminId: uuid('granted_by_admin_id').references(() => users.id),
  ...timestamps,
}, (t) => [index('promotions_active_idx').on(t.listingId, t.kind).where(sql`${t.status} = 'active'`)]);

export const subscriptions = pgTable('subscriptions', {
  id: id(),
  organizationId: uuid('organization_id').references(() => organizations.id),
  userId: uuid('user_id').references(() => users.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  listingQuota: integer('listing_quota').notNull(),
  used: integer('used').notNull().default(0),
  ...timestamps,
});
