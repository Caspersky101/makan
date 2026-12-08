import { z } from 'zod';
import { REPORT_REASONS } from './enums';

/** Ready-made reasons a moderator picks when asking for changes or rejecting. Shown to the owner. */
export const REVIEW_REASONS = {
  photos_quality: { ar: 'الصور مش واضحة أو قليلة الجودة', en: 'Photos are unclear or low quality' },
  photos_not_real: { ar: 'الصور مش للوحدة نفسها (منقولة أو تصميم)', en: 'Photos are not of this unit (copied or renders)' },
  wrong_location: { ar: 'الدبوس مش على المبنى الصحيح', en: 'The pin is not on the right building' },
  price_unrealistic: { ar: 'السعر مش منطقي', en: 'The price looks unrealistic' },
  contact_in_text: { ar: 'فيه أرقام تليفون أو لينكات في الوصف أو العنوان', en: 'Phone numbers or links in the title or description' },
  duplicate: { ar: 'الإعلان مكرر', en: 'Duplicate listing' },
  is_broker: { ar: 'الإعلان من سمسار أو شركة، ومكان للملاك بس', en: 'Posted by a broker or company; Makan is for owners only' },
  wrong_category: { ar: 'نوع الوحدة أو الغرض غلط', en: 'Wrong unit type or purpose' },
  incomplete_info: { ar: 'بيانات ناقصة أو غير دقيقة', en: 'Missing or inaccurate details' },
  other: { ar: 'سبب تاني (موضح في الملاحظة)', en: 'Other (see note)' },
} as const;
export type ReviewReason = keyof typeof REVIEW_REASONS;
export const REVIEW_REASON_CODES = Object.keys(REVIEW_REASONS) as [ReviewReason, ...ReviewReason[]];

export const reviewDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), note: z.string().trim().max(1000).optional() }),
  z.object({
    action: z.enum(['request_changes', 'reject']),
    reasons: z.array(z.enum(REVIEW_REASON_CODES)).min(1).max(6),
    note: z.string().trim().max(1000).optional(),
  }),
]);
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;

export const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional(),
});

export const REPORT_REASON_LABELS: Record<(typeof REPORT_REASONS)[number], { ar: string; en: string }> = {
  broker: { ar: 'المعلن سمسار مش مالك', en: 'The advertiser is a broker, not the owner' },
  fake: { ar: 'الإعلان وهمي', en: 'Fake listing' },
  wrong_price: { ar: 'السعر غلط', en: 'Wrong price' },
  wrong_location: { ar: 'المكان غلط', en: 'Wrong location' },
  sold: { ar: 'الوحدة اتباعت أو اتأجرت', en: 'Already sold or rented' },
  duplicate: { ar: 'إعلان مكرر', en: 'Duplicate' },
  scam: { ar: 'نصب أو طلب فلوس مقدمًا', en: 'Scam or upfront payment request' },
  other: { ar: 'سبب تاني', en: 'Other' },
};

/** Phone numbers or links typed into free text (contact must go through the platform). */
export function findContactInText(text: string): string[] {
  const t = text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const hits: string[] = [];
  for (const m of t.matchAll(/(?:\+?20|0)?1[0125][\s.-]?\d{3,4}[\s.-]?\d{4}/g)) hits.push(m[0]);
  for (const m of t.matchAll(/(?:https?:\/\/|www\.)\S+|\b\S+\.(?:com|net|org|eg)\b|wa\.me\/\S+|@[a-z0-9_.]{3,}/gi)) hits.push(m[0]);
  return hits;
}

/** Arabic letter forms folded together (أ/إ/آ→ا, ة→ه, ى→ي), lower case. */
const foldAr = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ًٌٍَُِّْـ]/g, '');

/** Owners write these to keep brokers away; they must not count as broker wording. */
const OWNER_WORD = String.raw`(?:و)?(?:لل|ال)?(?:تعامل مع\s+(?:ال)?)?(?:عموله|عمولات|سمسره|سماسره|سمسار|وسطاء|وسيط|مكاتب)`;
const OWNER_PHRASES = new RegExp(
  String.raw`(?:بدون|بلا|من غير|مفيش|لا|ممنوع|غير مسموح|نعتذر عن|يرجي عدم|مش عايز|مش عاوز|ماعدا)\s+${OWNER_WORD}(?:\s+${OWNER_WORD}){0,3}`, 'g');
const BROKER_PATTERNS: Array<[string, RegExp]> = [
  ['commission', /عموله|عمولات|commission/],
  ['broker', /سمسار|سماسره|سمسره|بروكر|broker|realtor/],
  ['we_have', /(^|\s)(و)?لدينا|متوفر لدينا|يوجد لدينا|عندنا (وحدات|شقق|اختيارات)/],
  ['office', /(ال)?مكتب(نا)?\s+(ال)?(عقار|للتسويق|تسويق)|للتسويق العقاري|تسويق عقاري|شركه\s+\S*\s*(عقار|للتسويق)|agency/],
  ['more_units', /(وحدات|عروض|اختيارات|مساحات|شقق)\s+(اخري|تانيه|كتير)/],
];

/**
 * Wording brokers use and owners rarely do ("we have", "commission", "our office", "other units").
 * A hint for moderators, never a block: "no brokers / no commission" (an owner's phrase) is ignored.
 */
export function findBrokerWording(text: string): string[] {
  const t = foldAr(text).replace(OWNER_PHRASES, ' ');
  return BROKER_PATTERNS.filter(([, re]) => re.test(t)).map(([code]) => code);
}

export type ModerationSignalCode =
  | 'contact_in_text' | 'phone_on_other_accounts' | 'photo_used_elsewhere' | 'many_listings'
  | 'new_account' | 'not_verified_on_site' | 'price_outlier' | 'reported'
  | 'broker_wording' | 'shared_network' | 'contacts_say_broker' | 'contacts_confirm_owner' | 'broker_account';

export interface ModerationSignal {
  code: ModerationSignalCode;
  level: 'info' | 'warn' | 'high';
  /** Short machine-readable detail (counts, matches). */
  detail?: Record<string, unknown>;
}

export interface AdminQueueItem {
  id: string;
  ref: string;
  status: string;
  purpose: string;
  title: string;
  price: number | null;
  pricePeriod: string;
  categoryNameAr: string;
  areaAr: string;
  coverUrl: string | null;
  submittedAt: string | null;
  owner: { id: string; name: string; phone: string };
  verifiedOnSite: boolean;
  signalCount: number;
  highSignals: number;
  openReports: number;
}

export interface AdminStats {
  pendingReview: number;
  oldestPendingHours: number | null;
  openReports: number;
  activeListings: number;
  newUsers7d: number;
  newListings7d: number;
  approved7d: number;
  rejected7d: number;
}

export interface NotificationItem {
  id: string;
  /** listing_active · listing_changes_requested · listing_rejected · listing_expired */
  type: string;
  payload: { listingId?: string; ref?: string; title?: string; reasons?: ReviewReason[]; note?: string | null } & Record<string, unknown>;
  read: boolean;
  createdAt: string;
}
