/**
 * REAL reference data: Egypt's 27 governorates and the main cities and districts.
 *
 * Centres are approximate (city-centre level, within a few km). They are used for search
 * results and "fly to" only. Official boundaries come later from the OCHA/HDX Egypt
 * administrative-boundaries import, and compound outlines from OSM or the admin editor.
 *
 * Compounds are NOT listed here: real compounds are added by admins with verified data.
 */
export interface RefLocation {
  slug: string;
  nameAr: string;
  nameEn: string;
  center: [lat: number, lng: number];
  aliases?: string[];
  children?: RefLocation[];
}

/**
 * Launch areas: the only places open for browsing and publishing at launch.
 * Applied ONCE when a database is first seeded; after that, admins open or close areas
 * (locations.launched) and re-seeding never overrides their choice.
 */
export const INITIAL_LAUNCH_AREAS = ['new-cairo', 'sheikh-zayed', 'maadi', 'heliopolis', 'nasr-city', 'zamalek'] as const;

export const GOVERNORATES: RefLocation[] = [
  {
    slug: 'cairo', nameAr: 'القاهرة', nameEn: 'Cairo', center: [30.0444, 31.2357],
    children: [
      {
        slug: 'cairo-city', nameAr: 'القاهرة', nameEn: 'Cairo', center: [30.0444, 31.2357],
        children: [
          { slug: 'nasr-city', nameAr: 'مدينة نصر', nameEn: 'Nasr City', center: [30.0566, 31.33], aliases: ['نصر'] },
          { slug: 'heliopolis', nameAr: 'مصر الجديدة', nameEn: 'Heliopolis', center: [30.0911, 31.3226], aliases: ['هليوبوليس'] },
          { slug: 'maadi', nameAr: 'المعادي', nameEn: 'Maadi', center: [29.9602, 31.2569] },
          { slug: 'zamalek', nameAr: 'الزمالك', nameEn: 'Zamalek', center: [30.0626, 31.2197] },
          { slug: 'mokattam', nameAr: 'المقطم', nameEn: 'Mokattam', center: [30.0236, 31.2961] },
          { slug: 'downtown', nameAr: 'وسط البلد', nameEn: 'Downtown', center: [30.0478, 31.2394] },
          { slug: 'garden-city', nameAr: 'جاردن سيتي', nameEn: 'Garden City', center: [30.0365, 31.2307] },
        ],
      },
      {
        slug: 'new-cairo', nameAr: 'القاهرة الجديدة', nameEn: 'New Cairo', center: [30.03, 31.47], aliases: ['التجمع'],
        children: [
          { slug: 'fifth-settlement', nameAr: 'التجمع الخامس', nameEn: 'Fifth Settlement', center: [30.0074, 31.4913], aliases: ['التجمع', 'Tagamoa'] },
          { slug: 'first-settlement', nameAr: 'التجمع الأول', nameEn: 'First Settlement', center: [30.05, 31.43] },
          { slug: 'rehab', nameAr: 'الرحاب', nameEn: 'Al Rehab', center: [30.06, 31.494] },
        ],
      },
      { slug: 'madinaty', nameAr: 'مدينتي', nameEn: 'Madinaty', center: [30.093, 31.638] },
      { slug: 'shorouk', nameAr: 'الشروق', nameEn: 'El Shorouk', center: [30.1268, 31.6066] },
      { slug: 'new-capital', nameAr: 'العاصمة الإدارية الجديدة', nameEn: 'New Administrative Capital', center: [30.0196, 31.7639], aliases: ['العاصمة', 'New Capital'] },
    ],
  },
  {
    slug: 'giza', nameAr: 'الجيزة', nameEn: 'Giza', center: [30.0131, 31.2089],
    children: [
      {
        slug: 'giza-city', nameAr: 'الجيزة', nameEn: 'Giza', center: [30.0131, 31.2089],
        children: [
          { slug: 'dokki', nameAr: 'الدقي', nameEn: 'Dokki', center: [30.0384, 31.2109] },
          { slug: 'mohandessin', nameAr: 'المهندسين', nameEn: 'Mohandessin', center: [30.0566, 31.2003] },
          { slug: 'haram', nameAr: 'الهرم', nameEn: 'Haram', center: [29.993, 31.16] },
          { slug: 'faisal', nameAr: 'فيصل', nameEn: 'Faisal', center: [30.008, 31.17] },
        ],
      },
      { slug: 'sheikh-zayed', nameAr: 'الشيخ زايد', nameEn: 'Sheikh Zayed', center: [30.0394, 30.9837], aliases: ['زايد'] },
      { slug: '6th-october', nameAr: '6 أكتوبر', nameEn: '6th of October', center: [29.9381, 30.9147], aliases: ['السادس من أكتوبر', 'أكتوبر', 'October'] },
    ],
  },
  {
    slug: 'alexandria', nameAr: 'الإسكندرية', nameEn: 'Alexandria', center: [31.2001, 29.9187], aliases: ['اسكندرية'],
    children: [
      {
        slug: 'alexandria-city', nameAr: 'الإسكندرية', nameEn: 'Alexandria', center: [31.2001, 29.9187],
        children: [
          { slug: 'smouha', nameAr: 'سموحة', nameEn: 'Smouha', center: [31.2156, 29.9436] },
          { slug: 'stanley', nameAr: 'ستانلي', nameEn: 'Stanley', center: [31.2394, 29.9512] },
          { slug: 'miami', nameAr: 'ميامي', nameEn: 'Miami', center: [31.268, 30.007] },
          { slug: 'sidi-bishr', nameAr: 'سيدي بشر', nameEn: 'Sidi Bishr', center: [31.261, 29.99] },
          { slug: 'agami', nameAr: 'العجمي', nameEn: 'Agami', center: [31.1, 29.77] },
        ],
      },
    ],
  },
  { slug: 'qalyubia', nameAr: 'القليوبية', nameEn: 'Qalyubia', center: [30.466, 31.1848] },
  { slug: 'dakahlia', nameAr: 'الدقهلية', nameEn: 'Dakahlia', center: [31.0409, 31.3785],
    children: [{ slug: 'mansoura', nameAr: 'المنصورة', nameEn: 'Mansoura', center: [31.0409, 31.3785] }] },
  { slug: 'sharqia', nameAr: 'الشرقية', nameEn: 'Sharqia', center: [30.5877, 31.502],
    children: [{ slug: 'zagazig', nameAr: 'الزقازيق', nameEn: 'Zagazig', center: [30.5877, 31.502] }] },
  { slug: 'gharbia', nameAr: 'الغربية', nameEn: 'Gharbia', center: [30.7865, 31.0004],
    children: [{ slug: 'tanta', nameAr: 'طنطا', nameEn: 'Tanta', center: [30.7865, 31.0004] }] },
  { slug: 'monufia', nameAr: 'المنوفية', nameEn: 'Monufia', center: [30.559, 31.01] },
  { slug: 'beheira', nameAr: 'البحيرة', nameEn: 'Beheira', center: [31.0341, 30.4682] },
  { slug: 'kafr-el-sheikh', nameAr: 'كفر الشيخ', nameEn: 'Kafr El Sheikh', center: [31.1107, 30.9388] },
  { slug: 'damietta', nameAr: 'دمياط', nameEn: 'Damietta', center: [31.4165, 31.8133],
    children: [{ slug: 'new-damietta', nameAr: 'دمياط الجديدة', nameEn: 'New Damietta', center: [31.44, 31.68] }] },
  { slug: 'port-said', nameAr: 'بورسعيد', nameEn: 'Port Said', center: [31.2653, 32.3019] },
  { slug: 'ismailia', nameAr: 'الإسماعيلية', nameEn: 'Ismailia', center: [30.5965, 32.2715] },
  { slug: 'suez', nameAr: 'السويس', nameEn: 'Suez', center: [29.9668, 32.5498],
    children: [{ slug: 'ain-sokhna', nameAr: 'العين السخنة', nameEn: 'Ain Sokhna', center: [29.6, 32.32], aliases: ['السخنة', 'Sokhna'] }] },
  { slug: 'faiyum', nameAr: 'الفيوم', nameEn: 'Faiyum', center: [29.3084, 30.8428] },
  { slug: 'beni-suef', nameAr: 'بني سويف', nameEn: 'Beni Suef', center: [29.0661, 31.0994] },
  { slug: 'minya', nameAr: 'المنيا', nameEn: 'Minya', center: [28.1099, 30.7503] },
  { slug: 'asyut', nameAr: 'أسيوط', nameEn: 'Asyut', center: [27.1783, 31.1859] },
  { slug: 'sohag', nameAr: 'سوهاج', nameEn: 'Sohag', center: [26.5569, 31.6948] },
  { slug: 'qena', nameAr: 'قنا', nameEn: 'Qena', center: [26.1551, 32.716] },
  { slug: 'luxor', nameAr: 'الأقصر', nameEn: 'Luxor', center: [25.6872, 32.6396] },
  { slug: 'aswan', nameAr: 'أسوان', nameEn: 'Aswan', center: [24.0889, 32.8998] },
  {
    slug: 'red-sea', nameAr: 'البحر الأحمر', nameEn: 'Red Sea', center: [27.2579, 33.8116],
    children: [
      { slug: 'hurghada', nameAr: 'الغردقة', nameEn: 'Hurghada', center: [27.2579, 33.8116] },
      { slug: 'el-gouna', nameAr: 'الجونة', nameEn: 'El Gouna', center: [27.3946, 33.6782] },
      { slug: 'sahl-hasheesh', nameAr: 'سهل حشيش', nameEn: 'Sahl Hasheesh', center: [27.05, 33.89] },
    ],
  },
  { slug: 'new-valley', nameAr: 'الوادي الجديد', nameEn: 'New Valley', center: [25.439, 30.5586] },
  {
    slug: 'matrouh', nameAr: 'مطروح', nameEn: 'Matrouh', center: [31.3543, 27.2373], aliases: ['الساحل الشمالي', 'North Coast', 'Sahel'],
    children: [
      { slug: 'marsa-matrouh', nameAr: 'مرسى مطروح', nameEn: 'Marsa Matrouh', center: [31.3543, 27.2373] },
      { slug: 'el-alamein', nameAr: 'العلمين', nameEn: 'El Alamein', center: [30.83, 28.95], aliases: ['العلمين الجديدة', 'New Alamein', 'الساحل'],
        children: [{ slug: 'marina', nameAr: 'مارينا', nameEn: 'Marina', center: [30.83, 29.05] }] },
      { slug: 'sidi-abdel-rahman', nameAr: 'سيدي عبد الرحمن', nameEn: 'Sidi Abdel Rahman', center: [30.96, 28.74], aliases: ['الساحل'] },
      { slug: 'ras-el-hekma', nameAr: 'رأس الحكمة', nameEn: 'Ras El Hekma', center: [31.13, 27.86], aliases: ['الساحل'] },
      { slug: 'el-dabaa', nameAr: 'الضبعة', nameEn: 'El Dabaa', center: [31.03, 28.43] },
    ],
  },
  { slug: 'north-sinai', nameAr: 'شمال سيناء', nameEn: 'North Sinai', center: [31.1316, 33.7984] },
  {
    slug: 'south-sinai', nameAr: 'جنوب سيناء', nameEn: 'South Sinai', center: [28.2417, 33.6222],
    children: [
      { slug: 'sharm-el-sheikh', nameAr: 'شرم الشيخ', nameEn: 'Sharm El Sheikh', center: [27.9158, 34.3299] },
      { slug: 'dahab', nameAr: 'دهب', nameEn: 'Dahab', center: [28.5, 34.513] },
    ],
  },
];
