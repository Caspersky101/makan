/**
 * Domain enums shared by the database schema, API validation, web and mobile.
 * Values are stable identifiers: never rename a value once it is in production
 * (add a new one and migrate instead). Labels live in ./labels.ts.
 */
export const PURPOSES = ['sale', 'rent', 'daily'] as const;
export type Purpose = (typeof PURPOSES)[number];

export const CATEGORY_GROUPS = ['residential', 'commercial', 'administrative', 'medical', 'land', 'hospitality'] as const;
export type CategoryGroup = (typeof CATEGORY_GROUPS)[number];

export const LISTING_STATUSES = [
  'draft', 'pending_review', 'changes_requested', 'active', 'rejected',
  'paused', 'expired', 'sold', 'rented', 'archived',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const PRICE_PERIODS = ['total', 'monthly', 'yearly', 'daily', 'weekly'] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];

export const PAYMENT_METHODS = ['cash', 'installments', 'cash_or_installments'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const COMPLETION_STATUSES = ['ready', 'under_construction', 'off_plan'] as const;
export type CompletionStatus = (typeof COMPLETION_STATUSES)[number];

export const SALE_SOURCES = ['resale', 'developer'] as const;
export type SaleSource = (typeof SALE_SOURCES)[number];

export const FINISHING_LEVELS = [
  'core_shell', 'semi_finished', 'fully_finished', 'super_lux', 'ultra_super_lux', 'furnished_hotel',
] as const;
export type FinishingLevel = (typeof FINISHING_LEVELS)[number];

export const FURNISHING_STATUSES = ['unfurnished', 'semi_furnished', 'furnished'] as const;
export type FurnishingStatus = (typeof FURNISHING_STATUSES)[number];

export const LEGAL_STATUSES = ['registered', 'contract_only', 'under_registration'] as const;
export const VIEW_TYPES = ['garden', 'sea', 'lake', 'street', 'pool', 'landscape', 'main_street'] as const;

export const LOCATION_PRECISIONS = ['exact', 'approximate'] as const;
export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

export const LOCATION_LEVELS = ['governorate', 'city', 'district', 'compound', 'sub_area'] as const;
export type LocationLevel = (typeof LOCATION_LEVELS)[number];

export const BOUNDARY_SOURCES = ['osm', 'hdx', 'admin_drawn', 'developer', 'demo'] as const;

export const ACCOUNT_TYPES = ['individual', 'owner', 'broker', 'agency_member', 'developer_member'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const USER_ROLES = ['user', 'moderator', 'admin', 'super_admin'] as const;
export const USER_STATUSES = ['active', 'suspended', 'banned'] as const;
export const ORGANIZATION_TYPES = ['agency', 'developer'] as const;
export const ORG_MEMBER_ROLES = ['owner', 'admin', 'agent'] as const;
export const VERIFICATION_STATUSES = ['unverified', 'pending', 'verified', 'rejected'] as const;
export const PLATFORMS = ['web', 'android', 'ios'] as const;

export const MEDIA_KINDS = ['photo', 'video', 'floor_plan', 'tour_360'] as const;
export const MEDIA_STATUSES = ['processing', 'ready', 'rejected'] as const;

export const PROJECT_STATUSES = ['upcoming', 'launching', 'under_construction', 'delivering', 'delivered'] as const;
export const INSTALLMENT_FREQUENCIES = ['monthly', 'quarterly', 'semi_annual', 'annual'] as const;

export const REVIEW_ACTIONS = ['approve', 'reject', 'request_changes'] as const;
export const REPORT_REASONS = ['fake', 'wrong_price', 'sold', 'duplicate', 'scam', 'other', 'broker', 'wrong_location'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** What someone who contacted an advertiser says about them afterwards. */
export const CONTACT_VERDICTS = ['owner', 'broker', 'no_answer'] as const;
export type ContactVerdict = (typeof CONTACT_VERDICTS)[number];
export const REPORT_STATUSES = ['open', 'resolved', 'dismissed'] as const;

export const PRODUCT_KINDS = ['featured', 'promoted_marker', 'top_of_list', 'bump', 'subscription'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];
export const PROMOTION_KINDS = ['featured', 'promoted_marker', 'top_of_list', 'bump'] as const;
export const PROMOTION_STATUSES = ['scheduled', 'active', 'expired', 'cancelled'] as const;
export const ORDER_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'cancelled'] as const;
export const PAYMENT_PROVIDERS = ['paymob', 'fawry', 'manual'] as const;

export const LEAD_CHANNELS = ['call', 'whatsapp', 'chat', 'form'] as const;
export const NOTIFY_MODES = ['off', 'instant', 'daily'] as const;
export const AVAILABILITY_STATUSES = ['available', 'blocked', 'booked'] as const;

export const DB_ENVIRONMENTS = ['production', 'staging', 'development', 'test'] as const;
export type DbEnvironment = (typeof DB_ENVIRONMENTS)[number];

/** Default price period per purpose. Egyptian rents are quoted monthly. */
export const DEFAULT_PRICE_PERIOD: Record<Purpose, PricePeriod> = {
  sale: 'total',
  rent: 'monthly',
  daily: 'daily',
};
