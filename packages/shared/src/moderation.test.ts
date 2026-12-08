import { describe, expect, it } from 'vitest';
import { findBrokerWording } from './moderation';

describe('broker wording', () => {
  it('spots what brokers write', () => {
    expect(findBrokerWording('متوفر لدينا شقق أخرى في نفس الكمبوند')).toEqual(expect.arrayContaining(['we_have', 'more_units']));
    expect(findBrokerWording('عمولة المكتب 2.5% تدفع عند التعاقد')).toContain('commission');
    expect(findBrokerWording('للتواصل مع مكتب العقارات')).toContain('office');
    expect(findBrokerWording('ولدينا اختيارات كتير')).toEqual(expect.arrayContaining(['we_have', 'more_units']));
    expect(findBrokerWording('Broker fees apply')).toContain('broker');
  });

  it('ignores what owners write to keep brokers away', () => {
    expect(findBrokerWording('من المالك مباشرة بدون عمولة')).toEqual([]);
    expect(findBrokerWording('بدون عمولة سمسرة. ممنوع السماسرة')).toEqual([]);
    expect(findBrokerWording('لا للسماسرة والمكاتب، يرجى عدم التعامل مع الوسطاء')).toEqual([]);
    expect(findBrokerWording('شقة 3 غرف تشطيب سوبر لوكس قريبة من المترو')).toEqual([]);
  });
});
