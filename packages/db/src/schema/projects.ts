import { bigint, boolean, date, index, integer, numeric, pgTable, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { geographyMultiPolygon, geographyPoint, id, softDelete, timestamps } from './types';
import * as e from './enums';
import { organizations } from './accounts';
import { locations } from './locations';
import { propertyCategories } from './catalog';
import { listings } from './listings';

const egp = (name: string) => bigint(name, { mode: 'number' });

export const projects = pgTable('projects', {
  id: id(),
  developerOrgId: uuid('developer_org_id').notNull().references(() => organizations.id),
  compoundId: uuid('compound_id').references(() => locations.id),
  cityId: uuid('city_id').notNull().references(() => locations.id),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en'),
  slug: text('slug').notNull(),
  description: text('description').notNull().default(''),
  location: geographyPoint('location').notNull(),
  boundary: geographyMultiPolygon('boundary'),
  status: e.projectStatusEnum('status').notNull().default('launching'),
  deliveryFrom: date('delivery_from'),
  deliveryTo: date('delivery_to'),
  minPriceEgp: egp('min_price_egp'),
  maxPriceEgp: egp('max_price_egp'),
  isPublished: boolean('is_published').notNull().default(false),
  isDemo: boolean('is_demo').notNull().default(false),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('projects_slug_uq').on(t.slug),
  index('projects_developer_idx').on(t.developerOrgId),
  index('projects_location_gist').using('gist', t.location),
]);

export const projectUnitTypes = pgTable('project_unit_types', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').notNull().references(() => propertyCategories.id),
  bedrooms: smallint('bedrooms'),
  areaFrom: numeric('area_from', { precision: 10, scale: 2, mode: 'number' }),
  areaTo: numeric('area_to', { precision: 10, scale: 2, mode: 'number' }),
  priceFromEgp: egp('price_from_egp'),
});

export const paymentPlans = pgTable('payment_plans', {
  id: id(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  listingId: uuid('listing_id').references(() => listings.id, { onDelete: 'cascade' }),
  downPaymentPct: numeric('down_payment_pct', { precision: 5, scale: 2, mode: 'number' }).notNull(),
  years: numeric('years', { precision: 4, scale: 1, mode: 'number' }).notNull(),
  frequency: e.installmentFrequencyEnum('frequency').notNull().default('monthly'),
  notes: text('notes'),
  sort: smallint('sort').notNull().default(0),
});

export const projectMedia = pgTable('project_media', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  kind: e.mediaKindEnum('kind').notNull().default('photo'),
  storageKey: text('storage_key').notNull(),
  width: integer('width'),
  height: integer('height'),
  sort: smallint('sort').notNull().default(0),
  status: e.mediaStatusEnum('status').notNull().default('processing'),
  ...timestamps,
});
