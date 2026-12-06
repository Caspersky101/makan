import { boolean, index, jsonb, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { geographyPoint, id, softDelete, timestamps } from './types';
import * as e from './enums';

export const users = pgTable('users', {
  id: id(),
  phone: text('phone').notNull(), // E.164, e.g. +2010xxxxxxxx
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  email: text('email'),
  /** Empty until the user finishes onboarding (name + account type). */
  name: text('name').notNull().default(''),
  onboardedAt: timestamp('onboarded_at', { withTimezone: true }),
  avatarKey: text('avatar_key'),
  accountType: e.accountTypeEnum('account_type').notNull().default('individual'),
  role: e.userRoleEnum('role').notNull().default('user'),
  status: e.userStatusEnum('status').notNull().default('active'),
  locale: text('locale').notNull().default('ar'),
  isDemo: boolean('is_demo').notNull().default(false),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('users_phone_uq').on(t.phone),
  uniqueIndex('users_email_uq').on(t.email),
]);

export const organizations = pgTable('organizations', {
  id: id(),
  type: e.organizationTypeEnum('type').notNull(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en'),
  slug: text('slug').notNull(),
  logoKey: text('logo_key'),
  coverKey: text('cover_key'),
  description: text('description'),
  commercialRegisterNo: text('commercial_register_no'),
  taxCardNo: text('tax_card_no'),
  phone: text('phone'),
  whatsapp: text('whatsapp'),
  website: text('website'),
  hqLocation: geographyPoint('hq_location'),
  verificationStatus: e.verificationStatusEnum('verification_status').notNull().default('unverified'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  isDemo: boolean('is_demo').notNull().default(false),
  ...timestamps,
  ...softDelete,
}, (t) => [uniqueIndex('organizations_slug_uq').on(t.slug)]);

export const organizationMembers = pgTable('organization_members', {
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: e.orgMemberRoleEnum('role').notNull().default('agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), index('org_members_user_idx').on(t.userId)]);

export const brokerProfiles = pgTable('broker_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  licenseNo: text('license_no'),
  yearsExperience: smallint('years_experience'),
  serviceAreaIds: uuid('service_area_ids').array().notNull().default([]),
  bio: text('bio'),
  verificationStatus: e.verificationStatusEnum('verification_status').notNull().default('unverified'),
  ...timestamps,
});

export const verificationRequests = pgTable('verification_requests', {
  id: id(),
  subjectType: e.verificationSubjectEnum('subject_type').notNull(),
  subjectId: uuid('subject_id').notNull(),
  documents: jsonb('documents').notNull().default([]),
  status: e.verificationStatusEnum('status').notNull().default('pending'),
  reviewerId: uuid('reviewer_id').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  notes: text('notes'),
  ...timestamps,
}, (t) => [index('verification_requests_status_idx').on(t.status)]);

export const authOtp = pgTable('auth_otp', {
  id: id(),
  phone: text('phone').notNull(),
  codeHash: text('code_hash').notNull(),
  purpose: text('purpose').notNull().default('login'),
  attempts: smallint('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('auth_otp_phone_idx').on(t.phone, t.createdAt)]);

export const authSessions = pgTable('auth_sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  deviceId: text('device_id'),
  platform: e.platformEnum('platform').notNull(),
  userAgent: text('user_agent'),
  ip: text('ip'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  /** Set when revoked by normal rotation (vs. logout / theft), for the two-tab grace window. */
  rotatedAt: timestamp('rotated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('auth_sessions_user_idx').on(t.userId), uniqueIndex('auth_sessions_token_uq').on(t.refreshTokenHash)]);

export const devices = pgTable('devices', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  platform: e.platformEnum('platform').notNull(),
  pushToken: text('push_token').notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('devices_token_uq').on(t.pushToken)]);

/** Personal-data consent records (Egypt PDPL 151/2020). */
export const consents = pgTable('consents', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // terms, privacy, marketing
  version: text('version').notNull(),
  granted: boolean('granted').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
