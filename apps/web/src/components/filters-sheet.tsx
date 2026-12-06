'use client';

import { useEffect, useState } from 'react';
import {
  COMPLETION_STATUSES, FINISHING_LEVELS, FURNISHING_STATUSES, formatPriceShort, label, type Locale, type Purpose,
} from '@makan/shared';
import { getDict } from '@/lib/i18n';
import type { Filters, FilterKey } from '@/lib/search-state';
import { Icon } from './icons';

const csv = (v?: string) => (v ? v.split(',').filter(Boolean) : []);

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`h-9 rounded-full border px-3.5 text-sm transition ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-sand-200 bg-white hover:border-brand-500'}`}>
      {children}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-sand-100 py-4">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function RangeInputs({ locale, minKey, maxKey, f, set, money }: {
  locale: Locale; minKey: FilterKey; maxKey: FilterKey; f: Filters; set: (k: FilterKey, v?: string) => void; money?: boolean;
}) {
  const t = getDict(locale);
  const field = (k: FilterKey, ph: string) => (
    <label className="flex-1">
      <input inputMode="numeric" value={f[k] ?? ''} placeholder={ph}
        onChange={(e) => set(k, e.target.value.replace(/[^\d]/g, '') || undefined)}
        className="h-11 w-full rounded-xl border border-sand-200 bg-white px-3 outline-none focus:border-brand-500" />
      {money && f[k] && <span className="mt-1 block text-xs text-muted">{formatPriceShort(Number(f[k]), locale)} {locale === 'ar' ? 'ج.م' : 'EGP'}</span>}
    </label>
  );
  return <div className="flex gap-3">{field(minKey, t.min)}{field(maxKey, t.max)}</div>;
}

export function FiltersSheet({ open, locale, purpose, value, onClose, onApply }: {
  open: boolean; locale: Locale; purpose: Purpose; value: Filters;
  onClose: () => void; onApply: (f: Filters) => void;
}) {
  const t = getDict(locale);
  const [f, setF] = useState<Filters>(value);
  useEffect(() => { if (open) setF(value); }, [open, value]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;

  const set = (k: FilterKey, v?: string) => setF((p) => { const n = { ...p }; if (v) n[k] = v; else delete n[k]; return n; });
  const toggle = (k: FilterKey, item: string) => {
    const cur = csv(f[k]);
    set(k, (cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item]).join(',') || undefined);
  };
  const single = (k: FilterKey, item: string) => set(k, f[k] === item ? undefined : item);
  const year = new Date().getFullYear();

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={t.filters} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-sand-50 shadow-2xl sm:max-w-xl sm:rounded-3xl">
        <header className="flex items-center justify-between border-b border-sand-200 px-5 py-4">
          <h2 className="text-lg font-semibold">{t.filters}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="rounded-full p-1.5 hover:bg-sand-100"><Icon name="close" /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-5">
          <Section title={`${t.price} (${locale === 'ar' ? 'ج.م' : 'EGP'})`}>
            <RangeInputs locale={locale} minKey="priceMin" maxKey="priceMax" f={f} set={set} money />
          </Section>
          <Section title={t.area}><RangeInputs locale={locale} minKey="areaMin" maxKey="areaMax" f={f} set={set} /></Section>
          <Section title={t.bedrooms}>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <Chip key={n} on={csv(f.bedrooms).includes(String(n))} onClick={() => toggle('bedrooms', String(n))}>
                  {n === 5 ? '+5' : n === 0 ? t.beds(0) : n}
                </Chip>
              ))}
            </div>
          </Section>
          <Section title={t.bathrooms}>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4].map((n) => <Chip key={n} on={f.bathroomsMin === String(n)} onClick={() => single('bathroomsMin', String(n))}>+{n}</Chip>)}
            </div>
          </Section>

          {purpose === 'sale' && (
            <>
              <Section title={t.payment}>
                <div className="flex flex-wrap gap-2">
                  <Chip on={f.paymentMethod === 'cash'} onClick={() => single('paymentMethod', 'cash')}>{t.cash}</Chip>
                  <Chip on={f.paymentMethod === 'installments'} onClick={() => single('paymentMethod', 'installments')}>{t.installments}</Chip>
                </div>
                {f.paymentMethod === 'installments' && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="text-sm">
                      <span className="mb-1 block text-muted">{t.downPaymentMax}</span>
                      <input inputMode="numeric" value={f.downPaymentMax ?? ''} onChange={(e) => set('downPaymentMax', e.target.value.replace(/[^\d]/g, '') || undefined)}
                        className="h-11 w-full rounded-xl border border-sand-200 bg-white px-3 outline-none focus:border-brand-500" />
                      {f.downPaymentMax && <span className="mt-1 block text-xs text-muted">{formatPriceShort(Number(f.downPaymentMax), locale)}</span>}
                    </label>
                    <label className="text-sm">
                      <span className="mb-1 block text-muted">{t.installmentYearsMin}</span>
                      <select value={f.installmentYearsMin ?? ''} onChange={(e) => set('installmentYearsMin', e.target.value || undefined)}
                        className="h-11 w-full rounded-xl border border-sand-200 bg-white px-3 outline-none focus:border-brand-500">
                        <option value="">{t.any}</option>
                        {[3, 5, 6, 7, 8, 10].map((y) => <option key={y} value={y}>{t.years(y)}+</option>)}
                      </select>
                    </label>
                  </div>
                )}
              </Section>
              <Section title={t.completion}>
                <div className="flex flex-wrap gap-2">
                  {COMPLETION_STATUSES.map((c) => <Chip key={c} on={csv(f.completion).includes(c)} onClick={() => toggle('completion', c)}>{label('completion', c, locale)}</Chip>)}
                </div>
                <label className="mt-4 block text-sm">
                  <span className="mb-1 block text-muted">{t.deliveryBy}</span>
                  <select value={f.deliveryByYear ?? ''} onChange={(e) => set('deliveryByYear', e.target.value || undefined)}
                    className="h-11 w-full rounded-xl border border-sand-200 bg-white px-3 outline-none focus:border-brand-500 sm:w-1/2">
                    <option value="">{t.any}</option>
                    {[0, 1, 2, 3, 4].map((d) => <option key={d} value={year + d}>{year + d}</option>)}
                  </select>
                </label>
              </Section>
              <Section title={t.saleSource}>
                <div className="flex flex-wrap gap-2">
                  {(['resale', 'developer'] as const).map((s) => <Chip key={s} on={f.saleSource === s} onClick={() => single('saleSource', s)}>{label('saleSource', s, locale)}</Chip>)}
                </div>
              </Section>
            </>
          )}

          <Section title={t.finishing}>
            <div className="flex flex-wrap gap-2">
              {FINISHING_LEVELS.filter((x) => x !== 'furnished_hotel').map((x) => (
                <Chip key={x} on={csv(f.finishing).includes(x)} onClick={() => toggle('finishing', x)}>{label('finishing', x, locale)}</Chip>
              ))}
            </div>
          </Section>
          {purpose !== 'daily' && (
            <Section title={t.furnishing}>
              <div className="flex flex-wrap gap-2">
                {FURNISHING_STATUSES.map((x) => <Chip key={x} on={csv(f.furnishing).includes(x)} onClick={() => toggle('furnishing', x)}>{label('furnishing', x, locale)}</Chip>)}
              </div>
            </Section>
          )}
        </div>

        <footer className="flex gap-3 border-t border-sand-200 px-5 py-4">
          <button type="button" onClick={() => setF({})} className="h-12 rounded-full px-5 font-medium text-brand-700 hover:bg-brand-50">{t.reset}</button>
          <button type="button" onClick={() => onApply(f)} className="h-12 flex-1 rounded-full bg-brand-700 font-semibold text-white hover:bg-brand-900">{t.apply}</button>
        </footer>
      </div>
    </div>
  );
}
