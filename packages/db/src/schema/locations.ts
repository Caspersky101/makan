import { boolean, index, integer, jsonb, numeric, pgTable, smallint, text, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { geographyMultiPolygon, geographyPoint, id, ltree, timestamps } from './types';
import * as e from './enums';
import { organizations } from './accounts';

/**
 * Egyptian location hierarchy in one table:
 * governorate → city → district → compound (→ sub_area).
 * A compound may sit directly under a city (common in New Cairo / Sheikh Zayed).
 * Street and building live on the listing, not here.
 */
export const locations = pgTable('locations', {
  id: id(),
  parentId: uuid('parent_id').references((): AnyPgColumn => locations.id),
  level: e.locationLevelEnum('level').notNull(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  slug: text('slug').notNull(),
  aliases: text('aliases').array().notNull().default([]),
  path: ltree('path').notNull(),
  center: geographyPoint('center').notNull(),
  boundary: geographyMultiPolygon('boundary'),
  boundarySource: e.boundarySourceEnum('boundary_source'),
  boundaryVerified: boolean('boundary_verified').notNull().default(false),
  listingCountCache: integer('listing_count_cache').notNull().default(0),
  sort: smallint('sort').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  /** Open for browsing and publishing. Applies to this location and everything inside it. */
  launched: boolean('launched').notNull().default(false),
  isDemo: boolean('is_demo').notNull().default(false),
  ...timestamps,
}, (t) => [
  uniqueIndex('locations_parent_slug_uq').on(sql`coalesce(${t.parentId}, '00000000-0000-0000-0000-000000000000'::uuid)`, t.slug),
  index('locations_parent_idx').on(t.parentId),
  index('locations_level_idx').on(t.level),
  index('locations_path_gist').using('gist', t.path),
  index('locations_center_gist').using('gist', t.center),
  index('locations_boundary_gist').using('gist', t.boundary),
  index('locations_name_ar_trgm').using('gin', sql`${t.nameAr} gin_trgm_ops`),
  index('locations_name_en_trgm').using('gin', sql`lower(${t.nameEn}) gin_trgm_ops`),
]);

export const compoundDetails = pgTable('compound_details', {
  locationId: uuid('location_id').primaryKey().references(() => locations.id, { onDelete: 'cascade' }),
  developerOrgId: uuid('developer_org_id').references(() => organizations.id),
  isGated: boolean('is_gated').notNull().default(true),
  amenities: jsonb('amenities').notNull().default([]),
  areaFeddan: numeric('area_feddan', { precision: 10, scale: 2 }),
  launchYear: smallint('launch_year'),
  website: text('website'),
  ...timestamps,
});
