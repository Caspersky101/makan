import { describe, expect, it } from 'vitest';
import { formatArea, formatPriceFull, formatPriceShort } from './format';
import { bboxSchema, listingFiltersSchema } from './filters';

describe('formatPriceShort', () => {
  it('formats millions in Arabic and English', () => {
    expect(formatPriceShort(4_500_000, 'ar')).toBe('4.5 مليون');
    expect(formatPriceShort(12_000_000, 'en')).toBe('12M');
  });
  it('formats thousands and billions', () => {
    expect(formatPriceShort(18_000, 'ar')).toBe('18 ألف');
    expect(formatPriceShort(850_000, 'en')).toBe('850K');
    expect(formatPriceShort(1_250_000_000, 'ar')).toBe('1.25 مليار');
  });
  it('keeps small values as-is', () => {
    expect(formatPriceShort(950, 'ar')).toBe('950');
  });
});

describe('formatPriceFull / formatArea', () => {
  it('adds currency and period', () => {
    expect(formatPriceFull(25000, 'ar', 'monthly')).toBe('25,000 ج.م شهريًا');
    expect(formatPriceFull(3_200_000, 'en')).toBe('EGP 3,200,000');
    expect(formatArea(165, 'ar')).toBe('165 م²');
  });
});

describe('filters', () => {
  it('parses csv lists and defaults purpose', () => {
    const f = listingFiltersSchema.parse({ categories: 'apartment,villa', bedrooms: '2,3' });
    expect(f.purpose).toBe('sale');
    expect(f.categories).toEqual(['apartment', 'villa']);
    expect(f.bedrooms).toEqual([2, 3]);
  });
  it('clamps bbox to Egypt and rejects inverted boxes', () => {
    expect(bboxSchema.parse('20,20,40,35')).toEqual({ west: 24.5, south: 21.5, east: 37.2, north: 32 });
    expect(() => bboxSchema.parse('31,30,30,29')).toThrow();
  });
});
