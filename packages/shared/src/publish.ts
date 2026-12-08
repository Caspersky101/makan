import { z } from 'zod';
import {
  COMPLETION_STATUSES, FINISHING_LEVELS, FURNISHING_STATUSES, LEGAL_STATUSES, PAYMENT_METHODS, PURPOSES, SALE_SOURCES,
  type Purpose,
} from './enums';
import { EGYPT_BOUNDS } from './filters';

/* ------------------------------------------------------------------ phones */

/**
 * Normalise an Egyptian mobile number to E.164 (+201XXXXXXXXX).
 * Accepts 01x…, 1x…, +201x…, 00201x…, 201x…, with spaces/dashes and Arabic-Indic digits.
 * Returns null when it is not a valid Egyptian mobile (prefixes 010, 011, 012, 015).
 */
export function normalizeEgPhone(input: string): string | null {
  const digits = input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-().]/g, '');
  const m = /^(?:\+20|0020|20|0)?(1[0125]\d{8})$/.exec(digits);
  return m ? `+20${m[1]}` : null;
}

export const egPhoneSchema = z.string().max(24).transform((v, ctx) => {
  const p = normalizeEgPhone(v);
  if (!p) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid_phone' }); return z.NEVER; }
  return p;
});

/** +201012345678 → 010 1234 5678 */
export const formatEgPhone = (e164: string) => {
  const m = /^\+20(1\d)(\d{4})(\d{4})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
};

/* --------------------------------------------------------------- accounts */

/** What a user picks at onboarding. Agencies and developers also create an organization. */
export const PUBLIC_ACCOUNT_TYPES = ['owner', 'broker', 'agency', 'developer'] as const;
export type PublicAccountType = (typeof PUBLIC_ACCOUNT_TYPES)[number];

/**
 * Who can sign up today. Launch is owners-only ("from the owner, no middlemen"); brokers and
 * developers come later as paid listing packages. The other types stay in the model for that.
 */
export const OPEN_ACCOUNT_TYPES: readonly PublicAccountType[] = ['owner'];

/** An owner lists their own few units. More than this looks like a broker. */
export const MAX_LIVE_LISTINGS_PER_OWNER = 3;
/** Statuses that count towards that limit. */
export const LIVE_LISTING_STATUSES = ['pending_review', 'changes_requested', 'active', 'paused'] as const;

export const submitSchema = z.object({
  /** The advertiser confirms they own the unit (owners-only launch). */
  ownerDeclaration: z.literal(true),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().toLowerCase().email().max(120).nullable().optional(),
  accountType: z.enum(PUBLIC_ACCOUNT_TYPES).optional(),
  /** Required the first time accountType is agency or developer. */
  organizationName: z.string().trim().min(2).max(120).optional(),
  locale: z.enum(['ar', 'en']).optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/* --------------------------------------------------------------- listings */

export const latSchema = z.number().min(EGYPT_BOUNDS.south).max(EGYPT_BOUNDS.north);
export const lngSchema = z.number().min(EGYPT_BOUNDS.west).max(EGYPT_BOUNDS.east);

export const createDraftSchema = z.object({
  purpose: z.enum(PURPOSES),
  categorySlug: z.string().min(2).max(40),
  lat: latSchema,
  lng: lngSchema,
});

const money = z.number().int().positive().max(10_000_000_000);
const m2 = z.number().positive().max(10_000_000);
const optText = (max: number) => z.string().trim().max(max).nullable().optional();

/** Partial update of a draft. Every field optional; null clears it. */
export const draftPatchSchema = z.object({
  purpose: z.enum(PURPOSES).optional(),
  categorySlug: z.string().min(2).max(40).optional(),
  lat: latSchema.optional(),
  lng: lngSchema.optional(),

  titleAr: z.string().trim().max(120).optional(),
  description: z.string().trim().max(5000).optional(),

  price: money.nullable().optional(),
  priceNegotiable: z.boolean().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
  downPayment: money.nullable().optional(),
  installmentYears: z.number().min(0.5).max(20).nullable().optional(),
  monthlyInstallment: money.nullable().optional(),
  completionStatus: z.enum(COMPLETION_STATUSES).nullable().optional(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).nullable().optional(),
  saleSource: z.enum(SALE_SOURCES).nullable().optional(),
  finishing: z.enum(FINISHING_LEVELS).nullable().optional(),
  furnishing: z.enum(FURNISHING_STATUSES).nullable().optional(),
  maintenanceFee: money.nullable().optional(),
  legalStatus: z.enum(LEGAL_STATUSES).nullable().optional(),

  areaM2: m2.nullable().optional(),
  landAreaM2: m2.nullable().optional(),
  gardenM2: m2.nullable().optional(),
  bedrooms: z.number().int().min(0).max(30).nullable().optional(),
  bathrooms: z.number().int().min(0).max(30).nullable().optional(),
  floor: z.number().int().min(-3).max(150).nullable().optional(),
  totalFloors: z.number().int().min(1).max(150).nullable().optional(),
  showFloor: z.boolean().optional(),

  streetName: optText(120),
  buildingNo: optText(20),
  unitNo: optText(20),

  amenities: z.array(z.string().max(40)).max(40).optional(),
  contactPhone: egPhoneSchema.nullable().optional(),
  contactWhatsapp: egPhoneSchema.nullable().optional(),
  allowChat: z.boolean().optional(),
});
export type DraftPatch = z.infer<typeof draftPatchSchema>;

export const verifyLocationSchema = z.object({
  lat: latSchema,
  lng: lngSchema,
  /** Reported GPS accuracy radius in metres. */
  accuracy: z.number().positive().max(10_000),
});

/** On-site check: the device must be this close (or within its own accuracy, up to the cap). */
export const ON_SITE = { minRadiusM: 50, maxAccuracyM: 100 } as const;

export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 25;
export const MIN_DESCRIPTION = 30;

export const PRICE_FLOOR: Record<Purpose, number> = { sale: 50_000, rent: 500, daily: 100 };

/** Which core fields a category uses (stored per category; drives form and validation). */
export interface CategoryFields {
  bedrooms?: boolean; bathrooms?: boolean; floor?: boolean; finishing?: boolean;
  furnishing?: boolean; landArea?: boolean; garden?: boolean; installments?: boolean;
}

/** The fields validation needs. Draft API responses satisfy it. */
export interface SubmittableDraft {
  purpose: Purpose;
  categoryFields: CategoryFields;
  categoryAllowedPurposes: Purpose[];
  launched: boolean;
  description: string;
  price: number | null;
  paymentMethod: string | null;
  downPayment: number | null;
  installmentYears: number | null;
  completionStatus: string | null;
  deliveryDate: string | null;
  finishing: string | null;
  furnishing: string | null;
  areaM2: number | null;
  landAreaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floor: number | null;
  photoCount: number;
  contactPhone: string | null;
  streetName: string | null;
  buildingNo: string | null;
  /** Any truthy value: the on-site check passed for the current pin. */
  verifiedOnSite: object | boolean | null;
}

/** The wizard step a problem belongs to, so the app can send the user straight there. */
export type PublishStep = 'basics' | 'location' | 'details' | 'price' | 'photos' | 'contact';

export interface PublishIssue { field: string; code: string; step: PublishStep }

/**
 * Everything that blocks a listing from being submitted for review. Same rules on every
 * client and on the server (the server is authoritative).
 */
export function publishIssues(d: SubmittableDraft): PublishIssue[] {
  const out: PublishIssue[] = [];
  const add = (field: string, code: string, step: PublishStep) => out.push({ field, code, step });
  const f = d.categoryFields;
  const built = !!(f.finishing || f.bedrooms || f.bathrooms || f.floor);

  if (!d.categoryAllowedPurposes.includes(d.purpose)) add('categorySlug', 'purpose_not_allowed', 'basics');
  if (!d.launched) add('location', 'outside_launch_area', 'location');

  // address: building (or plot) number and street are required, so the review team can match the pin
  if (!d.buildingNo?.trim()) add('buildingNo', 'required', 'details');
  if ((d.streetName?.trim().length ?? 0) < 2) add('streetName', 'required', 'details');

  // details
  const area = f.landArea && !built ? d.landAreaM2 ?? d.areaM2 : d.areaM2;
  if (!area) add(f.landArea && !built ? 'landAreaM2' : 'areaM2', 'required', 'details');
  if (f.bedrooms && d.bedrooms == null) add('bedrooms', 'required', 'details');
  if (f.bathrooms && d.bathrooms == null) add('bathrooms', 'required', 'details');
  if (f.floor && d.floor == null) add('floor', 'required', 'details');
  if (f.finishing && !d.finishing && d.purpose === 'sale') add('finishing', 'required', 'details');
  if (f.furnishing && !d.furnishing && d.purpose !== 'sale') add('furnishing', 'required', 'details');
  if (d.description.trim().length < MIN_DESCRIPTION) add('description', 'too_short', 'details');

  // price & payment
  if (d.price == null) add('price', 'required', 'price');
  else if (d.price < PRICE_FLOOR[d.purpose]) add('price', 'too_low', 'price');
  if (d.purpose === 'sale') {
    if (!d.paymentMethod) add('paymentMethod', 'required', 'price');
    if (d.paymentMethod && d.paymentMethod !== 'cash') {
      if (d.downPayment == null) add('downPayment', 'required', 'price');
      if (d.installmentYears == null) add('installmentYears', 'required', 'price');
      if (d.downPayment != null && d.price != null && d.downPayment >= d.price) add('downPayment', 'exceeds_price', 'price');
    }
    if (built && !d.completionStatus) add('completionStatus', 'required', 'price');
    if (d.completionStatus && d.completionStatus !== 'ready' && !d.deliveryDate) add('deliveryDate', 'required', 'price');
  }

  if (d.photoCount < MIN_PHOTOS) add('photos', 'too_few', 'photos');
  if (!d.contactPhone) add('contactPhone', 'required', 'contact');
  // Owners must list from the unit itself: the device has to be at the pin (see ON_SITE).
  if (!d.verifiedOnSite) add('verifiedOnSite', 'not_verified', 'contact');
  return out;
}

/* ------------------------------------------------------------ API shapes */

export interface MeResponse {
  id: string;
  phone: string;
  name: string;
  email: string | null;
  /** null until onboarding is complete. */
  accountType: PublicAccountType | null;
  onboarded: boolean;
  role: string;
  locale: string;
  organization: { id: string; type: 'agency' | 'developer'; name: string; verificationStatus: string } | null;
}

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  /** Mobile only. Web receives it as an httpOnly cookie instead. */
  refreshToken?: string;
  user: MeResponse;
  isNewUser: boolean;
}

export interface MediaItem { id: string; url: string; thumbUrl: string; width: number | null; height: number | null }

export interface ResolvedLocation {
  launched: boolean;
  governorate: { id: string; nameAr: string; nameEn: string } | null;
  city: { id: string; nameAr: string; nameEn: string } | null;
  district: { id: string; nameAr: string; nameEn: string } | null;
  compound: { id: string; nameAr: string; nameEn: string } | null;
}

export interface MyListingSummary {
  id: string;
  ref: string;
  status: string;
  purpose: Purpose;
  title: string;
  price: number | null;
  pricePeriod: string;
  category: { slug: string; nameAr: string; nameEn: string; group: string };
  areaAr: string;
  areaEn: string;
  coverUrl: string | null;
  photoCount: number;
  verifiedOnSite: boolean;
  viewsCount: number;
  leadsCount: number;
  updatedAt: string;
  submittedAt: string | null;
  publishedAt: string | null;
  /** Moderator note when changes were requested or the listing was rejected. */
  reviewNote: string | null;
}

export interface MyListingDraft extends SubmittableDraft {
  id: string;
  ref: string;
  status: string;
  categorySlug: string;
  category: { slug: string; nameAr: string; nameEn: string; group: string };
  lat: number;
  lng: number;
  location: ResolvedLocation;
  titleAr: string;
  priceNegotiable: boolean;
  pricePeriod: string;
  monthlyInstallment: number | null;
  saleSource: string | null;
  maintenanceFee: number | null;
  legalStatus: string | null;
  gardenM2: number | null;
  totalFloors: number | null;
  showFloor: boolean;
  streetName: string | null;
  buildingNo: string | null;
  unitNo: string | null;
  amenities: string[];
  contactWhatsapp: string | null;
  allowChat: boolean;
  media: MediaItem[];
  verifiedOnSite: { at: string; distanceM: number } | null;
  issues: PublishIssue[];
  editable: boolean;
  reviewNote: string | null;
}
