import type { Locale } from './i18n';

type L = Record<Locale, string>;
const l = (ar: string, en: string): L => ({ ar, en });

export const LABELS = {
  purpose: { sale: l('للبيع', 'For sale'), rent: l('للإيجار', 'For rent'), daily: l('مصيفي ويومي', 'Holiday & daily') },
  pricePeriod: {
    total: l('', ''), monthly: l('شهريًا', '/month'), yearly: l('سنويًا', '/year'),
    daily: l('لليلة', '/night'), weekly: l('أسبوعيًا', '/week'),
  },
  paymentMethod: { cash: l('كاش', 'Cash'), installments: l('تقسيط', 'Installments'), cash_or_installments: l('كاش أو تقسيط', 'Cash or installments') },
  completion: { ready: l('استلام فوري', 'Ready to move'), under_construction: l('تحت الإنشاء', 'Under construction'), off_plan: l('على الخريطة', 'Off-plan') },
  saleSource: { resale: l('إعادة بيع', 'Resale'), developer: l('من المطور', 'From developer') },
  finishing: {
    core_shell: l('على الطوب', 'Core & shell'), semi_finished: l('نصف تشطيب', 'Semi-finished'),
    fully_finished: l('تشطيب كامل', 'Fully finished'), super_lux: l('سوبر لوكس', 'Super lux'),
    ultra_super_lux: l('ألترا سوبر لوكس', 'Ultra super lux'), furnished_hotel: l('فندقي', 'Hotel finishing'),
  },
  furnishing: { unfurnished: l('غير مفروش', 'Unfurnished'), semi_furnished: l('نصف مفروش', 'Semi-furnished'), furnished: l('مفروش', 'Furnished') },
  precision: { exact: l('الموقع الدقيق', 'Exact location'), approximate: l('موقع تقريبي', 'Approximate location') },
  legalStatus: { registered: l('مسجل (شهر عقاري)', 'Registered'), contract_only: l('عقد ابتدائي', 'Contract only'), under_registration: l('جارٍ التسجيل', 'Under registration') },
  accountType: {
    owner: l('مالك', 'Owner'), broker: l('وسيط عقاري', 'Broker'), agency: l('شركة عقارية', 'Real estate company'), developer: l('مطور عقاري', 'Developer'),
  },
  listingStatus: {
    draft: l('مسودة', 'Draft'), pending_review: l('قيد المراجعة', 'In review'), changes_requested: l('مطلوب تعديلات', 'Changes requested'),
    active: l('منشور', 'Live'), rejected: l('مرفوض', 'Rejected'), paused: l('متوقف مؤقتًا', 'Paused'), expired: l('منتهي', 'Expired'),
    sold: l('اتباع', 'Sold'), rented: l('اتأجر', 'Rented'), archived: l('مؤرشف', 'Archived'),
  },
  level: {
    governorate: l('محافظة', 'Governorate'), city: l('مدينة', 'City'), district: l('حي', 'District'),
    compound: l('كمبوند', 'Compound'), sub_area: l('منطقة', 'Area'),
  },
} as const;

export function label<K extends keyof typeof LABELS>(group: K, key: string, locale: Locale): string {
  const g = LABELS[group] as Record<string, L>;
  return g[key]?.[locale] ?? key;
}
