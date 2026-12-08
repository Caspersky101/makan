import {
  bigint, boolean, date, index, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, time, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { daterange, geographyPoint, id, softDelete, timestamps } from './types';
import * as e from './enums';
import { organizations, users } from './accounts';
import { amenities, propertyCategories } from './catalog';
import { locations } from './locations';
import { projects } from './projects';

const egp = (name: string) => bigint(name, { mode: 'number' });

export const listings = pgTable('listings', {
  id: id(),
  refCode: text('ref_code').notNull(),
  isDemo: boolean('is_demo').notNull().default(false),

  ownerUserId: uuid('owner_user_id').notNull().references(() => users.id),
  organizationId: uuid('organization_id').references(() => organizations.id),
  projectId: uuid('project_id').references(() => projects.id),

  purpose: e.purposeEnum('purpose').notNull(),
  categoryId: uuid('category_id').notNull().references(() => propertyCategories.id),
  status: e.listingStatusEnum('status').notNull().default('draft'),
  titleAr: text('title_ar').notNull().default(''),
  titleEn: text('title_en'),
  description: text('description').notNull().default(''),

  // ---- price ----
  /** Required once the listing leaves `draft` (CHECK constraint). */
  priceEgp: egp('price_egp'),
  pricePeriod: e.pricePeriodEnum('price_period').notNull(),
  priceNegotiable: boolean('price_negotiable').notNull().default(false),

  // ---- Egyptian specs ----
  paymentMethod: e.paymentMethodEnum('payment_method'),
  downPaymentEgp: egp('down_payment_egp'),
  downPaymentPct: numeric('down_payment_pct', { precision: 5, scale: 2, mode: 'number' }),
  installmentYears: numeric('installment_years', { precision: 4, scale: 1, mode: 'number' }),
  monthlyInstallmentEgp: egp('monthly_installment_egp'),
  completionStatus: e.completionStatusEnum('completion_status'),
  deliveryDate: date('delivery_date'),
  saleSource: e.saleSourceEnum('sale_source'),
  finishing: e.finishingEnum('finishing'),
  furnishing: e.furnishingEnum('furnishing'),
  maintenanceFeeEgp: egp('maintenance_fee_egp'),
  clubMembershipIncluded: boolean('club_membership_included'),
  legalStatus: e.legalStatusEnum('legal_status'),
  utilities: jsonb('utilities').$type<Record<string, boolean>>().notNull().default({}),

  // ---- dimensions ----
  areaM2: numeric('area_m2', { precision: 10, scale: 2, mode: 'number' }),
  landAreaM2: numeric('land_area_m2', { precision: 12, scale: 2, mode: 'number' }),
  gardenM2: numeric('garden_m2', { precision: 10, scale: 2, mode: 'number' }),
  roofM2: numeric('roof_m2', { precision: 10, scale: 2, mode: 'number' }),
  bedrooms: smallint('bedrooms'),
  bathrooms: smallint('bathrooms'),
  floor: smallint('floor'),
  /** Owners can keep the floor private; the unit number is never public. */
  showFloor: boolean('show_floor').notNull().default(true),
  totalFloors: smallint('total_floors'),
  view: e.viewTypeEnum('view'),
  /** Category-specific values, validated against category_attributes. */
  attributes: jsonb('attributes').$type<Record<string, unknown>>().notNull().default({}),

  // ---- location (ids denormalised from the hierarchy for fast filtering) ----
  governorateId: uuid('governorate_id').notNull().references(() => locations.id),
  cityId: uuid('city_id').notNull().references(() => locations.id),
  districtId: uuid('district_id').references(() => locations.id),
  compoundId: uuid('compound_id').references(() => locations.id),
  streetName: text('street_name'),
  buildingNo: text('building_no'),
  unitNo: text('unit_no'), // never public
  /** PRIVATE: the exact pin the advertiser placed. Never returned by public endpoints. */
  location: geographyPoint('location').notNull(),
  /** PUBLIC: equals `location` when exact, a stored one-time offset when approximate. */
  displayLocation: geographyPoint('display_location').notNull(),
  locationPrecision: e.locationPrecisionEnum('location_precision').notNull().default('exact'),
  /** "Verified on site": the advertiser's device was at the pin when they confirmed it. */
  locationVerifiedAt: timestamp('location_verified_at', { withTimezone: true }),
  locationVerifyDistanceM: integer('location_verify_distance_m'),
  locationVerifyAccuracyM: integer('location_verify_accuracy_m'),

  // ---- contact & stats ----
  contactPhone: text('contact_phone'),
  contactWhatsapp: text('contact_whatsapp'),
  allowChat: boolean('allow_chat').notNull().default(true),
  viewsCount: integer('views_count').notNull().default(0),
  leadsCount: integer('leads_count').notNull().default(0),
  favoritesCount: integer('favorites_count').notNull().default(0),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  lastBumpedAt: timestamp('last_bumped_at', { withTimezone: true }),
  rankScore: numeric('rank_score', { precision: 10, scale: 4, mode: 'number' }).notNull().default(0),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('listings_ref_code_uq').on(t.refCode),
  index('listings_display_location_active_gist').using('gist', t.displayLocation).where(sql`${t.status} = 'active'`),
  index('listings_active_search_idx').on(t.purpose, t.categoryId, t.priceEgp).where(sql`${t.status} = 'active'`),
  index('listings_compound_idx').on(t.compoundId),
  index('listings_district_idx').on(t.districtId),
  index('listings_city_idx').on(t.cityId),
  index('listings_governorate_idx').on(t.governorateId),
  index('listings_owner_idx').on(t.ownerUserId),
  index('listings_org_idx').on(t.organizationId),
  index('listings_project_idx').on(t.projectId),
  index('listings_status_idx').on(t.status, t.createdAt),
  index('listings_attributes_gin').using('gin', t.attributes),
]);

export const listingMedia = pgTable('listing_media', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  kind: e.mediaKindEnum('kind').notNull().default('photo'),
  storageKey: text('storage_key').notNull(),
  width: integer('width'),
  height: integer('height'),
  blurhash: text('blurhash'),
  /** 64-bit difference hash (16 hex chars), to spot the same photo reused on other listings. */
  phash: text('phash'),
  sort: smallint('sort').notNull().default(0),
  status: e.mediaStatusEnum('status').notNull().default('processing'),
  ...timestamps,
}, (t) => [index('listing_media_listing_idx').on(t.listingId, t.sort)]);

export const listingAmenities = pgTable('listing_amenities', {
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  amenityId: uuid('amenity_id').notNull().references(() => amenities.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.listingId, t.amenityId] })]);

export const listingStatusHistory = pgTable('listing_status_history', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  fromStatus: e.listingStatusEnum('from_status'),
  toStatus: e.listingStatusEnum('to_status').notNull(),
  actorId: uuid('actor_id').references(() => users.id),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('listing_status_history_listing_idx').on(t.listingId, t.createdAt)]);

// ---- Daily / holiday rentals (feature in phase 7; tables ready now) ----
export const dailyRentalDetails = pgTable('daily_rental_details', {
  listingId: uuid('listing_id').primaryKey().references(() => listings.id, { onDelete: 'cascade' }),
  maxGuests: smallint('max_guests').notNull(),
  minNights: smallint('min_nights').notNull().default(1),
  checkInTime: time('check_in_time'),
  checkOutTime: time('check_out_time'),
  houseRules: text('house_rules'),
  weekendPriceEgp: egp('weekend_price_egp'),
  cleaningFeeEgp: egp('cleaning_fee_egp'),
  ...timestamps,
});

/** Non-overlap per listing is enforced by an EXCLUDE constraint in a custom migration. */
export const listingAvailability = pgTable('listing_availability', {
  id: id(),
  listingId: uuid('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
  dateRange: daterange('date_range').notNull(),
  status: e.availabilityStatusEnum('status').notNull(),
  priceOverrideEgp: egp('price_override_egp'),
  ...timestamps,
});
