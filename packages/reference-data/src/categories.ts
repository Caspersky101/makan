import type { CategoryGroup, Purpose } from '@makan/shared';

/** Which core listing fields apply to a category (drives the form and the filters). */
export interface CategoryFields {
  bedrooms?: boolean; bathrooms?: boolean; floor?: boolean; finishing?: boolean;
  furnishing?: boolean; landArea?: boolean; garden?: boolean; installments?: boolean;
}

export interface RefCategory {
  slug: string; group: CategoryGroup; nameAr: string; nameEn: string; icon: string;
  purposes: Purpose[]; fields: CategoryFields;
}

const home: CategoryFields = { bedrooms: true, bathrooms: true, floor: true, finishing: true, furnishing: true, installments: true };
const house: CategoryFields = { ...home, floor: false, landArea: true, garden: true };
const unit: CategoryFields = { bathrooms: true, floor: true, finishing: true, furnishing: false, installments: true };
const land: CategoryFields = { landArea: true, installments: true };
const S: Purpose[] = ['sale', 'rent'];
const SRD: Purpose[] = ['sale', 'rent', 'daily'];

export const CATEGORIES: RefCategory[] = [
  // Residential
  { slug: 'apartment', group: 'residential', nameAr: 'شقة', nameEn: 'Apartment', icon: 'building', purposes: SRD, fields: home },
  { slug: 'duplex', group: 'residential', nameAr: 'دوبلكس', nameEn: 'Duplex', icon: 'layers', purposes: S, fields: home },
  { slug: 'penthouse', group: 'residential', nameAr: 'بنتهاوس', nameEn: 'Penthouse', icon: 'sun', purposes: S, fields: home },
  { slug: 'villa', group: 'residential', nameAr: 'فيلا', nameEn: 'Villa', icon: 'villa', purposes: SRD, fields: house },
  { slug: 'townhouse', group: 'residential', nameAr: 'تاون هاوس', nameEn: 'Townhouse', icon: 'townhouse', purposes: SRD, fields: house },
  { slug: 'twin-house', group: 'residential', nameAr: 'توين هاوس', nameEn: 'Twin house', icon: 'twin', purposes: SRD, fields: house },
  { slug: 'chalet', group: 'residential', nameAr: 'شاليه', nameEn: 'Chalet', icon: 'umbrella', purposes: SRD, fields: { ...home, garden: true } },
  { slug: 'studio', group: 'residential', nameAr: 'استوديو', nameEn: 'Studio', icon: 'bed', purposes: SRD, fields: home },
  { slug: 'roof', group: 'residential', nameAr: 'روف', nameEn: 'Roof', icon: 'roof', purposes: S, fields: home },
  { slug: 'room', group: 'residential', nameAr: 'غرفة', nameEn: 'Room', icon: 'door', purposes: ['rent', 'daily'], fields: { bathrooms: true, furnishing: true } },
  { slug: 'residential-building', group: 'residential', nameAr: 'عمارة سكنية', nameEn: 'Residential building', icon: 'buildings', purposes: S, fields: { landArea: true, finishing: true } },
  // Commercial
  { slug: 'shop', group: 'commercial', nameAr: 'محل', nameEn: 'Shop', icon: 'store', purposes: S, fields: unit },
  { slug: 'showroom', group: 'commercial', nameAr: 'معرض', nameEn: 'Showroom', icon: 'storefront', purposes: S, fields: unit },
  { slug: 'restaurant-cafe', group: 'commercial', nameAr: 'مطعم / كافيه', nameEn: 'Restaurant / café', icon: 'coffee', purposes: S, fields: unit },
  { slug: 'warehouse', group: 'commercial', nameAr: 'مخزن', nameEn: 'Warehouse', icon: 'warehouse', purposes: S, fields: { landArea: true } },
  { slug: 'factory', group: 'commercial', nameAr: 'مصنع', nameEn: 'Factory', icon: 'factory', purposes: S, fields: { landArea: true } },
  // Administrative
  { slug: 'office', group: 'administrative', nameAr: 'مكتب إداري', nameEn: 'Office', icon: 'briefcase', purposes: S, fields: { ...unit, furnishing: true } },
  { slug: 'admin-building', group: 'administrative', nameAr: 'مبنى إداري', nameEn: 'Office building', icon: 'buildings', purposes: S, fields: { landArea: true, finishing: true } },
  { slug: 'coworking', group: 'administrative', nameAr: 'مساحة عمل مشتركة', nameEn: 'Coworking space', icon: 'users', purposes: ['rent', 'daily'], fields: { furnishing: true } },
  // Medical
  { slug: 'clinic', group: 'medical', nameAr: 'عيادة', nameEn: 'Clinic', icon: 'stethoscope', purposes: S, fields: unit },
  { slug: 'pharmacy', group: 'medical', nameAr: 'صيدلية', nameEn: 'Pharmacy', icon: 'pill', purposes: S, fields: unit },
  { slug: 'medical-center', group: 'medical', nameAr: 'مركز طبي', nameEn: 'Medical centre', icon: 'hospital', purposes: S, fields: unit },
  { slug: 'lab', group: 'medical', nameAr: 'معمل تحاليل', nameEn: 'Laboratory', icon: 'flask', purposes: S, fields: unit },
  // Land
  { slug: 'residential-land', group: 'land', nameAr: 'أرض سكنية', nameEn: 'Residential land', icon: 'map', purposes: ['sale'], fields: land },
  { slug: 'commercial-land', group: 'land', nameAr: 'أرض تجارية', nameEn: 'Commercial land', icon: 'map', purposes: ['sale', 'rent'], fields: land },
  { slug: 'agricultural-land', group: 'land', nameAr: 'أرض زراعية', nameEn: 'Agricultural land', icon: 'sprout', purposes: ['sale', 'rent'], fields: land },
  { slug: 'industrial-land', group: 'land', nameAr: 'أرض صناعية', nameEn: 'Industrial land', icon: 'map', purposes: ['sale', 'rent'], fields: land },
  // Hospitality
  { slug: 'hotel-apartment', group: 'hospitality', nameAr: 'شقة فندقية', nameEn: 'Hotel apartment', icon: 'concierge', purposes: ['rent', 'daily'], fields: { bedrooms: true, bathrooms: true, furnishing: true } },
];
