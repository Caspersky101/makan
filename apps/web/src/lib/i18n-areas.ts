import type { Locale } from '@makan/shared';

const dict = {
  ar: {
    properties: 'عقارات',
    inArea: 'في',
    listingsFromOwners: (n: number) => `${n.toLocaleString('en-US')} إعلان من المالك مباشرة`,
    noListings: 'مفيش إعلانات هنا دلوقتي. جرّب منطقة قريبة أو غرض تاني.',
    updated: 'آخر تحديث',
    openOnMap: 'افتح على الخريطة',
    count: 'عدد الإعلانات',
    medianPrice: 'متوسط السعر',
    medianPricePerM2: 'متوسط سعر المتر',
    priceRange: 'الأسعار من',
    subAreas: 'مناطق جوّه',
    types: 'نوع العقار',
    allTypes: 'كل الأنواع',
    byBedrooms: 'متوسط السعر حسب عدد الغرف',
    bedrooms: (n: number) => (n >= 5 ? '5 غرف أو أكتر' : n === 0 ? 'استوديو' : `${n} ${n === 1 ? 'غرفة' : 'غرف'}`),
    latest: 'أحدث الإعلانات',
    prev: 'السابق',
    next: 'التالي',
    page: (n: number) => `صفحة ${n}`,
    about: (area: string, what: string, n: number, med: string | null, m2: string | null) =>
      `في ${area} فيه دلوقتي ${n.toLocaleString('en-US')} ${what} على مكان، كلها من الملّاك مباشرة ومن غير سماسرة. `
      + (med ? `متوسط السعر ${med}` : '') + (m2 ? `، ومتوسط سعر المتر ${m2}` : '') + (med ? '. ' : '')
      + 'كل إعلان متوثق من المكان، والدبوس على المبنى نفسه.',
    areasTitle: 'تصفّح حسب المنطقة',
    areasSub: 'المناطق المفتوحة دلوقتي، وعدد الإعلانات في كل غرض.',
    browseAreas: 'كل المناطق',
    addUnit: 'حط وحدتك',
    footerNote: 'مكان: عقارات من الملّاك مباشرة، بالدبوس على المبنى.',
  },
  en: {
    properties: 'Properties',
    inArea: 'in',
    listingsFromOwners: (n: number) => `${n.toLocaleString('en-US')} listings direct from owners`,
    noListings: 'No listings here right now. Try a nearby area or another purpose.',
    updated: 'Updated',
    openOnMap: 'Open on the map',
    count: 'Listings',
    medianPrice: 'Median price',
    medianPricePerM2: 'Median price per m²',
    priceRange: 'Prices from',
    subAreas: 'Areas inside',
    types: 'Property type',
    allTypes: 'All types',
    byBedrooms: 'Median price by bedrooms',
    bedrooms: (n: number) => (n >= 5 ? '5+ bedrooms' : n === 0 ? 'Studio' : `${n} bedroom${n === 1 ? '' : 's'}`),
    latest: 'Latest listings',
    prev: 'Previous',
    next: 'Next',
    page: (n: number) => `Page ${n}`,
    about: (area: string, what: string, n: number, med: string | null, m2: string | null) =>
      `${area} has ${n.toLocaleString('en-US')} ${what} on Makan right now, all listed by their owners with no brokers. `
      + (med ? `The median price is ${med}` : '') + (m2 ? `, or ${m2} per m²` : '') + (med ? '. ' : '')
      + 'Every listing is checked on site and pinned on the building itself.',
    areasTitle: 'Browse by area',
    areasSub: 'Areas open now, with the number of listings for each purpose.',
    browseAreas: 'All areas',
    addUnit: 'List your unit',
    footerNote: 'Makan: homes listed by their owners, pinned on the building.',
  },
};

export type AreasDict = (typeof dict)['ar'];
export const getAreasDict = (locale: Locale): AreasDict => dict[locale] as AreasDict;
