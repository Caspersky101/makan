import { boolean, jsonb, pgTable, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './types';
import * as e from './enums';

export const propertyCategories = pgTable('property_categories', {
  id: id(),
  group: e.categoryGroupEnum('group').notNull(),
  slug: text('slug').notNull(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  icon: text('icon').notNull().default('home'),
  allowedPurposes: e.purposeEnum('allowed_purposes').array().notNull(),
  /** Which core fields apply (e.g. land has no bedrooms). */
  fields: jsonb('fields').notNull().default({}),
  sort: smallint('sort').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
}, (t) => [uniqueIndex('property_categories_slug_uq').on(t.slug)]);

export const categoryAttributes = pgTable('category_attributes', {
  id: id(),
  categoryId: uuid('category_id').notNull().references(() => propertyCategories.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  labelAr: text('label_ar').notNull(),
  labelEn: text('label_en').notNull(),
  type: text('type', { enum: ['int', 'decimal', 'bool', 'enum', 'multi_enum', 'text', 'date'] }).notNull(),
  options: jsonb('options'),
  required: boolean('required').notNull().default(false),
  filterable: boolean('filterable').notNull().default(false),
  sort: smallint('sort').notNull().default(0),
}, (t) => [uniqueIndex('category_attributes_uq').on(t.categoryId, t.key)]);

export const amenities = pgTable('amenities', {
  id: id(),
  slug: text('slug').notNull(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  group: text('group').notNull().default('general'),
  icon: text('icon'),
  sort: smallint('sort').notNull().default(0),
}, (t) => [uniqueIndex('amenities_slug_uq').on(t.slug)]);
