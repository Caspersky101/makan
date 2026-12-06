/**
 * SAMPLE market model used to generate realistic demo listings (2026 EGP levels, rough).
 * Not reference data: these numbers are only for testing the product.
 */
export type ZoneKind = 'urban' | 'new_city' | 'coast' | 'delta';

export interface Zone {
  /** slug of a reference location (district or city) */
  slug: string;
  kind: ZoneKind;
  weight: number;
  /** spread of points around the centre, metres */
  spread: number;
  /** sale price per m² for a standard apartment, EGP */
  ppm: [number, number];
  /** shift the scatter inland for coastal towns: [dLat, dLng] in degrees */
  inland?: [number, number];
}

export const ZONES: Zone[] = [
  // Cairo
  { slug: 'nasr-city', kind: 'urban', weight: 120, spread: 2200, ppm: [28_000, 45_000] },
  { slug: 'heliopolis', kind: 'urban', weight: 80, spread: 1800, ppm: [35_000, 55_000] },
  { slug: 'maadi', kind: 'urban', weight: 90, spread: 1600, ppm: [40_000, 75_000] },
  { slug: 'zamalek', kind: 'urban', weight: 35, spread: 500, ppm: [90_000, 160_000] },
  { slug: 'mokattam', kind: 'urban', weight: 45, spread: 1500, ppm: [25_000, 40_000] },
  { slug: 'downtown', kind: 'urban', weight: 25, spread: 800, ppm: [30_000, 50_000] },
  { slug: 'garden-city', kind: 'urban', weight: 12, spread: 400, ppm: [60_000, 100_000] },
  { slug: 'fifth-settlement', kind: 'new_city', weight: 220, spread: 3500, ppm: [45_000, 75_000] },
  { slug: 'first-settlement', kind: 'new_city', weight: 45, spread: 1500, ppm: [35_000, 55_000] },
  { slug: 'rehab', kind: 'new_city', weight: 50, spread: 1200, ppm: [40_000, 60_000] },
  { slug: 'madinaty', kind: 'new_city', weight: 60, spread: 2500, ppm: [45_000, 70_000] },
  { slug: 'shorouk', kind: 'new_city', weight: 40, spread: 2000, ppm: [30_000, 50_000] },
  { slug: 'new-capital', kind: 'new_city', weight: 90, spread: 3500, ppm: [45_000, 75_000] },
  // Giza
  { slug: 'dokki', kind: 'urban', weight: 50, spread: 900, ppm: [38_000, 60_000] },
  { slug: 'mohandessin', kind: 'urban', weight: 60, spread: 1100, ppm: [40_000, 65_000] },
  { slug: 'haram', kind: 'urban', weight: 40, spread: 1600, ppm: [15_000, 25_000] },
  { slug: 'faisal', kind: 'urban', weight: 40, spread: 1500, ppm: [14_000, 23_000] },
  { slug: 'sheikh-zayed', kind: 'new_city', weight: 130, spread: 3000, ppm: [45_000, 80_000] },
  { slug: '6th-october', kind: 'new_city', weight: 100, spread: 4000, ppm: [30_000, 55_000] },
  // Alexandria
  { slug: 'smouha', kind: 'urban', weight: 50, spread: 1000, ppm: [35_000, 55_000] },
  { slug: 'stanley', kind: 'urban', weight: 30, spread: 600, ppm: [45_000, 70_000], inland: [-0.004, 0] },
  { slug: 'miami', kind: 'urban', weight: 35, spread: 800, ppm: [25_000, 40_000], inland: [-0.005, 0] },
  { slug: 'sidi-bishr', kind: 'urban', weight: 30, spread: 800, ppm: [22_000, 35_000], inland: [-0.005, 0] },
  { slug: 'agami', kind: 'urban', weight: 20, spread: 1200, ppm: [18_000, 30_000], inland: [-0.008, 0] },
  // Coast & holiday
  { slug: 'el-alamein', kind: 'coast', weight: 60, spread: 2500, ppm: [80_000, 130_000], inland: [-0.012, 0] },
  { slug: 'marina', kind: 'coast', weight: 30, spread: 1500, ppm: [90_000, 150_000], inland: [-0.01, 0] },
  { slug: 'sidi-abdel-rahman', kind: 'coast', weight: 50, spread: 2000, ppm: [110_000, 180_000], inland: [-0.012, 0] },
  { slug: 'ras-el-hekma', kind: 'coast', weight: 40, spread: 2500, ppm: [120_000, 200_000], inland: [-0.015, 0] },
  { slug: 'ain-sokhna', kind: 'coast', weight: 50, spread: 3000, ppm: [60_000, 100_000], inland: [0, -0.015] },
  { slug: 'hurghada', kind: 'coast', weight: 60, spread: 3000, ppm: [30_000, 60_000], inland: [0, -0.015] },
  { slug: 'el-gouna', kind: 'coast', weight: 30, spread: 1500, ppm: [80_000, 140_000], inland: [0, -0.008] },
  { slug: 'sahl-hasheesh', kind: 'coast', weight: 15, spread: 1500, ppm: [50_000, 90_000], inland: [0, -0.01] },
  { slug: 'sharm-el-sheikh', kind: 'coast', weight: 30, spread: 3000, ppm: [30_000, 55_000], inland: [0.01, -0.01] },
  { slug: 'dahab', kind: 'coast', weight: 15, spread: 1200, ppm: [25_000, 45_000], inland: [0, -0.008] },
  // Delta
  { slug: 'mansoura', kind: 'delta', weight: 25, spread: 2000, ppm: [20_000, 35_000] },
  { slug: 'zagazig', kind: 'delta', weight: 10, spread: 1500, ppm: [12_000, 20_000] },
  { slug: 'tanta', kind: 'delta', weight: 15, spread: 1500, ppm: [15_000, 25_000] },
  { slug: 'new-damietta', kind: 'delta', weight: 15, spread: 1500, ppm: [15_000, 25_000] },
];

/** Category weights per zone kind. */
export const CATEGORY_MIX: Record<ZoneKind, Record<string, number>> = {
  urban: {
    apartment: 60, duplex: 6, penthouse: 4, studio: 4, roof: 2, villa: 2, shop: 6, office: 5, clinic: 4,
    pharmacy: 1, 'medical-center': 1, showroom: 1, 'restaurant-cafe': 1, 'residential-building': 1, lab: 1, room: 1,
  },
  new_city: {
    apartment: 40, duplex: 8, penthouse: 4, villa: 12, townhouse: 9, 'twin-house': 7, studio: 2, shop: 4, office: 5,
    clinic: 3, 'residential-land': 3, 'commercial-land': 1, warehouse: 1, 'admin-building': 1, coworking: 1,
  },
  coast: { chalet: 50, villa: 18, 'twin-house': 8, townhouse: 8, apartment: 12, 'residential-land': 2, 'hotel-apartment': 3 },
  delta: { apartment: 65, shop: 10, clinic: 6, office: 4, 'residential-land': 5, 'agricultural-land': 6, 'residential-building': 4 },
};

export const PURPOSE_MIX: Record<ZoneKind, Record<'sale' | 'rent' | 'daily', number>> = {
  urban: { sale: 60, rent: 37, daily: 3 },
  new_city: { sale: 68, rent: 30, daily: 2 },
  coast: { sale: 50, rent: 10, daily: 40 },
  delta: { sale: 70, rent: 30, daily: 0 },
};

/** Area range (m²) and a multiplier on the zone's apartment price per m². */
export const CATEGORY_PROFILE: Record<string, { area: [number, number]; ppmX: number; nightly?: [number, number] }> = {
  apartment: { area: [80, 240], ppmX: 1, nightly: [1_500, 5_000] },
  studio: { area: [35, 70], ppmX: 1.05, nightly: [1_000, 3_000] },
  duplex: { area: [200, 380], ppmX: 1.05 },
  penthouse: { area: [180, 340], ppmX: 1.15 },
  roof: { area: [100, 200], ppmX: 0.85 },
  villa: { area: [300, 700], ppmX: 1.2, nightly: [8_000, 40_000] },
  townhouse: { area: [200, 320], ppmX: 1.1, nightly: [6_000, 20_000] },
  'twin-house': { area: [250, 380], ppmX: 1.15, nightly: [7_000, 25_000] },
  chalet: { area: [70, 180], ppmX: 1, nightly: [2_500, 15_000] },
  room: { area: [15, 30], ppmX: 1, nightly: [500, 1_500] },
  'residential-building': { area: [600, 2400], ppmX: 0.7 },
  shop: { area: [25, 200], ppmX: 2.0 },
  showroom: { area: [100, 600], ppmX: 1.6 },
  'restaurant-cafe': { area: [80, 400], ppmX: 1.7 },
  warehouse: { area: [300, 3000], ppmX: 0.3 },
  office: { area: [40, 300], ppmX: 1.3 },
  'admin-building': { area: [1000, 5000], ppmX: 1.1 },
  coworking: { area: [100, 400], ppmX: 1.2, nightly: [300, 900] },
  clinic: { area: [40, 150], ppmX: 1.3 },
  pharmacy: { area: [40, 150], ppmX: 1.8 },
  'medical-center': { area: [150, 800], ppmX: 1.3 },
  lab: { area: [60, 200], ppmX: 1.3 },
  'residential-land': { area: [300, 1500], ppmX: 0.55 },
  'commercial-land': { area: [500, 5000], ppmX: 0.7 },
  'agricultural-land': { area: [4_200, 42_000], ppmX: 0.02 }, // 1–10 feddan
  'industrial-land': { area: [1000, 10_000], ppmX: 0.12 },
  'hotel-apartment': { area: [50, 150], ppmX: 1.1, nightly: [2_000, 8_000] },
};

/**
 * Fictional demo compounds (invented names) with generated outlines. They exist only in
 * development/staging databases and are never seeded into production.
 */
export const DEMO_COMPOUNDS: Array<{
  parent: string; slug: string; nameAr: string; nameEn: string; center: [number, number];
  radius: number; stretch?: [number, number]; developer: number; share: number;
}> = [
  { parent: 'fifth-settlement', slug: 'reehan-gardens', nameAr: 'ريحان جاردنز', nameEn: 'Reehan Gardens', center: [30.016, 31.462], radius: 900, developer: 0, share: 0.18 },
  { parent: 'fifth-settlement', slug: 'saraya-residence', nameAr: 'سرايا ريزيدنس', nameEn: 'Saraya Residence', center: [29.993, 31.518], radius: 800, developer: 1, share: 0.15 },
  { parent: 'new-capital', slug: 'ofoq-capital', nameAr: 'أفق العاصمة', nameEn: 'Ofoq Capital', center: [30.008, 31.742], radius: 1000, developer: 2, share: 0.35 },
  { parent: 'shorouk', slug: 'nada-oasis', nameAr: 'واحة الندى', nameEn: 'Nada Oasis', center: [30.137, 31.618], radius: 700, developer: 3, share: 0.3 },
  { parent: 'sheikh-zayed', slug: 'zayed-hills', nameAr: 'تلال زايد', nameEn: 'Zayed Hills', center: [30.058, 30.992], radius: 900, developer: 0, share: 0.2 },
  { parent: 'sheikh-zayed', slug: 'oliva-park', nameAr: 'أوليفا بارك', nameEn: 'Oliva Park', center: [30.024, 30.962], radius: 750, developer: 1, share: 0.15 },
  { parent: '6th-october', slug: 'october-palms', nameAr: 'نخيل أكتوبر', nameEn: 'October Palms', center: [29.957, 30.942], radius: 900, developer: 3, share: 0.2 },
  { parent: 'smouha', slug: 'smouha-grand', nameAr: 'سموحة جراند', nameEn: 'Smouha Grand', center: [31.208, 29.958], radius: 400, developer: 2, share: 0.25 },
  { parent: 'sidi-abdel-rahman', slug: 'lazurdi-bay', nameAr: 'لازوردي باي', nameEn: 'Lazurdi Bay', center: [30.948, 28.752], radius: 900, stretch: [1.8, 0.6], developer: 1, share: 0.5 },
  { parent: 'ras-el-hekma', slug: 'mawg-hekma', nameAr: 'موج الحكمة', nameEn: 'Mawg Hekma', center: [31.115, 27.875], radius: 1000, stretch: [1.8, 0.6], developer: 2, share: 0.5 },
  { parent: 'el-alamein', slug: 'pearl-shore', nameAr: 'شاطئ اللؤلؤ', nameEn: 'Pearl Shore', center: [30.818, 28.93], radius: 900, stretch: [1.8, 0.6], developer: 0, share: 0.4 },
  { parent: 'ain-sokhna', slug: 'sokhna-marsa', nameAr: 'مرسى السخنة', nameEn: 'Sokhna Marsa', center: [29.585, 32.318], radius: 900, stretch: [0.6, 1.8], developer: 3, share: 0.45 },
  { parent: 'hurghada', slug: 'hurghada-reef', nameAr: 'ريف الغردقة', nameEn: 'Hurghada Reef', center: [27.19, 33.815], radius: 700, stretch: [0.6, 1.6], developer: 2, share: 0.3 },
];

export const DEMO_AGENCIES = [
  { slug: 'demo-nile-homes', nameAr: 'نايل هومز للتسويق العقاري', nameEn: 'Nile Homes Realty' },
  { slug: 'demo-delta-properties', nameAr: 'دلتا بروبرتيز', nameEn: 'Delta Properties' },
  { slug: 'demo-capital-brokers', nameAr: 'كابيتال بروكرز', nameEn: 'Capital Brokers' },
  { slug: 'demo-sahel-estates', nameAr: 'الساحل للعقارات', nameEn: 'Sahel Estates' },
];
export const DEMO_DEVELOPERS = [
  { slug: 'demo-reehan-developments', nameAr: 'ريحان للتطوير العقاري', nameEn: 'Reehan Developments' },
  { slug: 'demo-saraya-group', nameAr: 'مجموعة سرايا', nameEn: 'Saraya Group' },
  { slug: 'demo-ofoq-developments', nameAr: 'أفق للتطوير', nameEn: 'Ofoq Developments' },
  { slug: 'demo-nada-developers', nameAr: 'الندى للتعمير', nameEn: 'Nada Developers' },
];

export const FIRST_NAMES = ['أحمد', 'محمد', 'محمود', 'مصطفى', 'عمر', 'يوسف', 'كريم', 'هاني', 'سارة', 'منى', 'نورهان', 'ياسمين', 'دينا', 'ريم', 'هبة', 'إسلام', 'طارق', 'شريف', 'رانيا', 'مها'];
export const LAST_NAMES = ['عبد الله', 'حسن', 'إبراهيم', 'السيد', 'فؤاد', 'منصور', 'الشريف', 'عادل', 'سليمان', 'رمضان', 'جمال', 'نبيل', 'فاروق', 'كمال'];
