import { describe, expect, it } from 'vitest';
import { normalizeEgPhone, publishIssues, type SubmittableDraft } from './publish';

describe('normalizeEgPhone', () => {
  it.each([
    ['01012345678', '+201012345678'],
    ['010 1234 5678', '+201012345678'],
    ['+20 115-123-4567', '+201151234567'],
    ['00201212345678', '+201212345678'],
    ['201512345678', '+201512345678'],
    ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
  ])('%s → %s', (input, out) => expect(normalizeEgPhone(input)).toBe(out));

  it.each(['0131234567', '01312345678', '0221234567', '+966501234567', '010123', ''])('rejects %s', (input) =>
    expect(normalizeEgPhone(input)).toBeNull());
});

const apartment: SubmittableDraft = {
  purpose: 'sale', categoryFields: { bedrooms: true, bathrooms: true, floor: true, finishing: true, furnishing: true, installments: true },
  categoryAllowedPurposes: ['sale', 'rent', 'daily'], launched: true,
  description: 'شقة واسعة على شارع رئيسي قريبة من الخدمات والمواصلات', price: 4_500_000, paymentMethod: 'cash',
  downPayment: null, installmentYears: null, completionStatus: 'ready', deliveryDate: null, finishing: 'fully_finished',
  furnishing: null, areaM2: 160, landAreaM2: null, bedrooms: 3, bathrooms: 2, floor: 4, photoCount: 5, contactPhone: '+201012345678',
  streetName: 'شارع التسعين', buildingNo: '14', verifiedOnSite: true,
};

describe('publishIssues', () => {
  it('accepts a complete apartment', () => expect(publishIssues(apartment)).toEqual([]));

  it('asks for installment terms and a delivery date', () => {
    const issues = publishIssues({ ...apartment, paymentMethod: 'installments', completionStatus: 'under_construction' });
    expect(issues.map((i) => i.field).sort()).toEqual(['deliveryDate', 'downPayment', 'installmentYears']);
    expect(new Set(issues.map((i) => i.step))).toEqual(new Set(['price']));
  });

  it('land needs a land area but no rooms or finishing', () => {
    const land: SubmittableDraft = { ...apartment, categoryFields: { landArea: true, installments: true }, bedrooms: null, bathrooms: null, floor: null, finishing: null, areaM2: null, landAreaM2: null, completionStatus: null };
    expect(publishIssues(land).map((i) => i.field)).toEqual(['landAreaM2']);
    expect(publishIssues({ ...land, landAreaM2: 600 })).toEqual([]);
  });

  it('flags too few photos, a missing phone and areas outside the launch zones', () => {
    const fields = publishIssues({ ...apartment, photoCount: 2, contactPhone: null, launched: false }).map((i) => i.field);
    expect(fields).toEqual(expect.arrayContaining(['photos', 'contactPhone', 'location']));
  });

  it('needs the building number, the street and an on-site check', () => {
    const issues = publishIssues({ ...apartment, buildingNo: ' ', streetName: null, verifiedOnSite: null });
    expect(issues).toEqual([
      { field: 'buildingNo', code: 'required', step: 'details' },
      { field: 'streetName', code: 'required', step: 'details' },
      { field: 'verifiedOnSite', code: 'not_verified', step: 'contact' },
    ]);
  });

  it('rents need furnishing, not payment terms', () => {
    const rent = { ...apartment, purpose: 'rent' as const, price: 25_000, paymentMethod: null, completionStatus: null };
    expect(publishIssues(rent).map((i) => i.field)).toEqual(['furnishing']);
  });
});
