'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  COMPLETION_STATUSES, FINISHING_LEVELS, formatEgPhone, formatPriceFull, FURNISHING_STATUSES, label, LEGAL_STATUSES, MAX_PHOTOS,
  MIN_DESCRIPTION, MIN_PHOTOS, normalizeEgPhone, PAYMENT_METHODS, SALE_SOURCES,
  type AmenityDto, type CategoryDto, type DraftPatch, type Locale, type MediaItem, type MyListingDraft, type PublishStep, type Purpose,
} from '@makan/shared';
import { API_URL } from '@/lib/api';
import { ApiProblem, useAuth } from '@/lib/auth';
import { errorText, getPublishDict, type PublishDict } from '@/lib/i18n-publish';
import { DEFAULT_CAMERA } from '@/lib/search-state';
import { categoryIcon, Icon } from './icons';
import { PinPicker, type PinResult } from './pin-picker';
import { Button, Chips, Field, inputCls, MultiChips, NumberInput, Spinner, Toggle, TopBar } from './ui';

const STEPS: PublishStep[] = ['basics', 'location', 'details', 'price', 'photos', 'contact'];
type Val = MyListingDraft & { contactPhoneText?: string; contactWhatsappText?: string };

/** "حط وحدتك": type → exact building → details → price → photos → review & submit. */
export function AddWizard({ locale, draftId }: { locale: Locale; draftId?: string }) {
  const t = getPublishDict(locale);
  const router = useRouter();
  const { status, me, authFetch } = useAuth();
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [amenities, setAmenities] = useState<AmenityDto[]>([]);
  const [draft, setDraft] = useState<MyListingDraft | null>(null);
  const [loading, setLoading] = useState(!!draftId);
  const [step, setStep] = useState<PublishStep>('basics');
  const [pending, setPending] = useState<DraftPatch>({});
  const [basics, setBasics] = useState<{ purpose: Purpose; categorySlug: string | null }>({ purpose: 'sale', categorySlug: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [declared, setDeclared] = useState(false);

  // Gate: signed in and onboarded.
  useEffect(() => {
    if (status === 'anon') router.replace(`/${locale}/login?next=${encodeURIComponent(`/${locale}/add${draftId ? `?id=${draftId}` : ''}`)}`);
    if (status === 'user' && me && !me.onboarded) router.replace(`/${locale}/login?next=${encodeURIComponent(`/${locale}/add`)}`);
  }, [status, me, locale, draftId, router]);

  useEffect(() => {
    fetch(`${API_URL}/v1/categories`).then((r) => r.json()).then(setCategories).catch(() => {});
    fetch(`${API_URL}/v1/amenities`).then((r) => r.json()).then(setAmenities).catch(() => {});
  }, []);

  // Resume an existing draft.
  useEffect(() => {
    if (!draftId || status !== 'user') return;
    authFetch<MyListingDraft>(`/v1/me/listings/${draftId}`)
      .then((d) => {
        setDraft(d);
        setBasics({ purpose: d.purpose, categorySlug: d.categorySlug });
        // Jump to the first step with something missing.
        setStep(d.issues[0]?.step && d.issues[0].step !== 'basics' ? d.issues[0].step : 'details');
      })
      .catch(() => router.replace(`/${locale}/account/listings`))
      .finally(() => setLoading(false));
  }, [draftId, status, authFetch, locale, router]);

  const val: Val | null = useMemo(() => (draft ? ({ ...draft, ...pending } as Val) : null), [draft, pending]);
  const set = useCallback((p: DraftPatch) => setPending((x) => ({ ...x, ...p })), []);

  const fail = (e: unknown) => setError(errorText(t, e instanceof ApiProblem ? e.body.error ?? undefined : undefined));

  /** Persist pending edits (plus `extra`). Returns the saved draft or null on error. */
  async function save(extra: DraftPatch = {}): Promise<MyListingDraft | null> {
    if (!draft) return null;
    const body = { ...pending, ...extra };
    if (!Object.keys(body).length) return draft;
    setBusy(true); setError(null);
    try {
      const d = await authFetch<MyListingDraft>(`/v1/me/listings/${draft.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setDraft(d); setPending({});
      return d;
    } catch (e) { fail(e); return null; } finally { setBusy(false); }
  }

  async function go(to: PublishStep) {
    if (draft && !(await save())) return;
    setError(null);
    setStep(to);
    window.scrollTo({ top: 0 });
  }

  async function confirmPin(r: PinResult) {
    setBusy(true); setError(null);
    try {
      let d: MyListingDraft;
      if (!draft) {
        d = await authFetch<MyListingDraft>('/v1/me/listings', {
          method: 'POST', body: JSON.stringify({ purpose: basics.purpose, categorySlug: basics.categorySlug, lat: r.lat, lng: r.lng }),
        });
        window.history.replaceState(null, '', `/${locale}/add?id=${d.id}`);
      } else {
        d = await authFetch<MyListingDraft>(`/v1/me/listings/${draft.id}`, {
          method: 'PATCH', body: JSON.stringify({ ...pending, purpose: basics.purpose, categorySlug: basics.categorySlug, lat: r.lat, lng: r.lng }),
        });
        setPending({});
      }
      // "I'm here" + pin on the same building: verify on site in the same step.
      if (r.device) {
        const v = await authFetch<{ verified: boolean }>(`/v1/me/listings/${d.id}/verify-location`, {
          method: 'POST', body: JSON.stringify({ lat: r.device.lat, lng: r.device.lng, accuracy: r.device.accuracy }),
        }).catch(() => null);
        if (v?.verified) d = await authFetch<MyListingDraft>(`/v1/me/listings/${d.id}`);
      }
      setDraft(d);
      setStep('details');
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function submit() {
    if (!draft || !(await save())) return;
    setBusy(true); setError(null);
    try {
      const d = await authFetch<MyListingDraft>(`/v1/me/listings/${draft.id}/submit`, { method: 'POST', body: JSON.stringify({ ownerDeclaration: true }) });
      setDraft(d); setSubmitted(true);
    } catch (e) {
      if (e instanceof ApiProblem && e.status === 422 && Array.isArray(e.body.issues)) setDraft({ ...draft, issues: e.body.issues as MyListingDraft['issues'] });
      else fail(e);
    } finally { setBusy(false); }
  }

  if (status !== 'user' || !me?.onboarded || loading) return <Spinner />;

  if (submitted && draft) {
    return (
      <div className="min-h-dvh bg-sand-50">
        <TopBar locale={locale} />
        <main className="mx-auto max-w-md px-5 py-16 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-verified/10 text-verified"><Icon name="check" size={32} /></div>
          <h1 className="mt-5 text-2xl font-bold">{t.submittedTitle}</h1>
          <p className="mt-2 text-muted">{t.submittedSub}</p>
          <p className="mt-3 text-sm text-muted" dir="ltr">{draft.ref}</p>
          <div className="mt-8 grid gap-2">
            <Link href={`/${locale}/account/listings`} className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-700 font-semibold text-white">{t.goMyListings}</Link>
            <a href={`/${locale}/add`} className="inline-flex h-12 items-center justify-center rounded-xl border border-sand-200 bg-white font-semibold">{t.addAnother}</a>
          </div>
        </main>
      </div>
    );
  }

  if (draft && !draft.editable) {
    return (
      <div className="min-h-dvh bg-sand-50">
        <TopBar locale={locale} back={`/${locale}/account/listings`} title={draft.titleAr || draft.ref} />
        <main className="mx-auto max-w-md px-5 py-16 text-center">
          <p className="text-lg font-semibold">{label('listingStatus', draft.status, locale)}</p>
          <p className="mt-2 text-muted">{t.errors.not_editable}</p>
          <Link href={`/${locale}/account/listings`} className="mt-6 inline-flex h-12 items-center rounded-xl bg-brand-700 px-6 font-semibold text-white">{t.goMyListings}</Link>
        </main>
      </div>
    );
  }

  const idx = STEPS.indexOf(step);
  const purposeCats = categories.filter((c) => c.purposes.includes(basics.purpose));
  const cat = categories.find((c) => c.slug === basics.categorySlug);

  return (
    <div className={`flex min-h-dvh flex-col bg-sand-50 ${step === 'location' ? 'h-dvh' : ''}`}>
      <TopBar locale={locale} back={`/${locale}`} title={t.addTitle}
        right={draft && <span className="text-xs text-muted">{busy ? t.saving : Object.keys(pending).length ? '' : t.saved}</span>} />

      {/* stepper */}
      <nav className="border-b border-sand-200 bg-white" aria-label="steps">
        <ol className="no-scrollbar mx-auto flex max-w-3xl gap-1 overflow-x-auto px-3 py-2">
          {STEPS.map((s, i) => {
            const reachable = i <= idx || (!!draft && s !== 'basics') || (s === 'location' && !!basics.categorySlug);
            const hasIssue = draft?.issues.some((x) => x.step === s);
            return (
              <li key={s} className="shrink-0">
                <button type="button" disabled={!reachable || busy} onClick={() => void go(s)} aria-current={s === step ? 'step' : undefined}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] transition disabled:opacity-40 ${s === step ? 'bg-brand-700 font-semibold text-white' : 'hover:bg-sand-100'}`}>
                  <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${s === step ? 'bg-white/25' : i < idx ? 'bg-verified text-white' : 'bg-sand-100'}`}>
                    {i < idx && s !== step ? '✓' : i + 1}
                  </span>
                  {t.stepNames[s]}
                  {hasIssue && draft && i < idx && <span className="h-1.5 w-1.5 rounded-full bg-promo" />}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {step === 'location' ? (
        <div className="relative min-h-0 flex-1">
          <PinPicker locale={locale} busy={busy} error={error} onConfirm={(r) => void confirmPin(r)}
            initial={draft ? { lat: draft.lat, lng: draft.lng, zoom: 18 } : DEFAULT_CAMERA} />
        </div>
      ) : (
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-32 pt-6">
          {step === 'basics' && (
            <BasicsStep t={t} locale={locale} value={basics} categories={purposeCats}
              onChange={(b) => setBasics(b)} />
          )}
          {step === 'details' && val && <DetailsStep t={t} locale={locale} v={val} set={set} amenities={amenities} />}
          {step === 'price' && val && <PriceStep t={t} locale={locale} v={val} set={set} />}
          {step === 'photos' && val && draft && <PhotosStep t={t} draft={draft} onChange={setDraft} authFetch={authFetch} />}
          {step === 'contact' && val && draft && (
            <>
              <ReviewStep t={t} locale={locale} v={val} set={set} draft={draft} onDraft={setDraft} authFetch={authFetch} goStep={(s) => void go(s)} />
              <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-3xl bg-white p-5 ring-1 ring-sand-200">
                <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-brand-700" />
                <span className="text-[14px] leading-6">{t.ownerDeclaration}</span>
              </label>
            </>
          )}
          {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </main>
      )}

      {step !== 'location' && (
        <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-sand-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
            {idx > 0 && <Button variant="secondary" onClick={() => void go(STEPS[idx - 1]!)} disabled={busy}>{t.back}</Button>}
            {step === 'contact' ? (
              <Button className="flex-1" loading={busy} onClick={() => void submit()} disabled={!declared || !draft?.verifiedOnSite || (!!draft?.issues.length && !Object.keys(pending).length)}>
                {t.submit}
              </Button>
            ) : (
              <Button className="flex-1" loading={busy} disabled={step === 'basics' && !basics.categorySlug}
                onClick={() => {
                  if (step === 'basics' && draft && cat && (draft.purpose !== basics.purpose || draft.categorySlug !== basics.categorySlug)) {
                    set({ purpose: basics.purpose, categorySlug: basics.categorySlug! });
                    void save({ purpose: basics.purpose, categorySlug: basics.categorySlug! }).then((d) => d && setStep('details'));
                    return;
                  }
                  void go(step === 'basics' && draft ? 'details' : STEPS[idx + 1]!);
                }}>
                {t.next}
              </Button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}

/* ================================================================= steps */

/** Issue text for a field. Issues come from the last save, so a "required" one hides as soon as the field is filled. */
function issueFor(t: PublishDict, v: Val, field: string): string | null {
  const i = v.issues.find((x) => x.field === field);
  if (!i) return null;
  const value = (v as unknown as Record<string, unknown>)[field];
  if (i.code === 'required' && value != null && value !== '') return null;
  return t.issueText[i.code] ?? null;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-3xl bg-white p-5 ring-1 ring-sand-200">
      <h2 className="text-[17px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

function BasicsStep({ t, locale, value, categories, onChange }: {
  t: PublishDict; locale: Locale; value: { purpose: Purpose; categorySlug: string | null }; categories: CategoryDto[];
  onChange: (v: { purpose: Purpose; categorySlug: string | null }) => void;
}) {
  const groups = [...new Set(categories.map((c) => c.group))];
  const purposes: Array<{ p: Purpose; label: string; icon: string; soon?: boolean }> = [
    { p: 'sale', label: t.purposeSale, icon: 'tag' },
    { p: 'rent', label: t.purposeRent, icon: 'building' },
    { p: 'daily', label: t.purposeDaily, icon: 'umbrella', soon: true },
  ];
  return (
    <div className="space-y-5">
      <Section title={t.whatPurpose}>
        <div className="grid grid-cols-3 gap-2">
          {purposes.map(({ p, label: l, icon, soon }) => {
            const on = value.purpose === p;
            return (
              <button key={p} type="button" disabled={soon} aria-pressed={on}
                onClick={() => onChange({ purpose: p, categorySlug: categories.some((c) => c.slug === value.categorySlug && c.purposes.includes(p)) ? value.categorySlug : null })}
                className={`relative flex flex-col items-center gap-1.5 rounded-2xl border py-4 text-[14.5px] font-semibold transition disabled:opacity-50 ${on ? 'border-brand-700 bg-brand-50 text-brand-700 ring-1 ring-brand-700' : 'border-sand-200 bg-white hover:border-brand-500'}`}>
                <Icon name={icon} size={24} />{l}
                {soon && <span className="absolute -top-2 rounded-full bg-sand-100 px-2 text-[10px] font-medium text-muted">{getDictSoon(locale)}</span>}
              </button>
            );
          })}
        </div>
      </Section>
      <Section title={t.whatType}>
        {groups.map((g) => (
          <div key={g}>
            <p className="mb-2 text-[12.5px] font-medium text-muted">{t.groups[g] ?? g}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {categories.filter((c) => c.group === g).map((c) => {
                const on = value.categorySlug === c.slug;
                return (
                  <button key={c.slug} type="button" aria-pressed={on} onClick={() => onChange({ ...value, categorySlug: c.slug })}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-start text-[14px] transition ${on ? 'border-brand-700 bg-brand-50 font-semibold text-brand-700' : 'border-sand-200 bg-white hover:border-brand-500'}`}>
                    <Icon name={categoryIcon(c.group, c.slug)} size={18} className="shrink-0" />
                    <span className="truncate">{locale === 'ar' ? c.nameAr : c.nameEn}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </Section>
    </div>
  );
}
const getDictSoon = (locale: Locale) => (locale === 'ar' ? 'قريبًا' : 'Soon');

function DetailsStep({ t, locale, v, set, amenities }: { t: PublishDict; locale: Locale; v: Val; set: (p: DraftPatch) => void; amenities: AmenityDto[] }) {
  const f = v.categoryFields;
  const built = !!(f.finishing || f.bedrooms || f.bathrooms || f.floor);
  const err = (field: string) => issueFor(t, v, field);
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const descLen = v.description.trim().length;
  return (
    <div className="space-y-5">
      <Section title={t.addressTitle}>
        <p className="-mt-2 text-[13px] leading-6 text-muted">{t.addressSub}</p>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Field label={t.buildingNo} hint={t.buildingNoHint} error={err('buildingNo')}>
            <input value={v.buildingNo ?? ''} onChange={(e) => set({ buildingNo: e.target.value || null })} maxLength={20} className={inputCls} />
          </Field>
          <Field label={t.street} error={err('streetName')}>
            <input value={v.streetName ?? ''} onChange={(e) => set({ streetName: e.target.value || null })} maxLength={120}
              placeholder={t.streetPlaceholder} autoComplete="address-line1" className={inputCls} />
          </Field>
        </div>
        {built && (
          <Field label={t.unitNo} optional={t.optional} hint={<span className="inline-flex items-center gap-1"><Icon name="eye" size={13} />{t.unitNoNote}</span>}>
            <input value={v.unitNo ?? ''} onChange={(e) => set({ unitNo: e.target.value || null })} maxLength={20} className={inputCls} />
          </Field>
        )}
      </Section>
      <Section title={t.stepNames.details}>
        <div className="grid gap-4 sm:grid-cols-2">
          {(built || !f.landArea) && (
            <Field label={t.areaM2} error={err('areaM2')}>
              <NumberInput value={v.areaM2} onChange={(n) => set({ areaM2: n })} suffix="م²" />
            </Field>
          )}
          {f.landArea && (
            <Field label={t.landAreaM2} optional={built ? t.optional : undefined} error={err('landAreaM2')}>
              <NumberInput value={v.landAreaM2} onChange={(n) => set({ landAreaM2: n })} suffix="م²" />
            </Field>
          )}
          {f.garden && (
            <Field label={t.gardenM2} optional={t.optional}>
              <NumberInput value={v.gardenM2} onChange={(n) => set({ gardenM2: n })} suffix="م²" />
            </Field>
          )}
        </div>
        {f.bedrooms && (
          <Field group label={t.bedrooms} error={err('bedrooms')}>
            <Chips value={v.bedrooms} onChange={(n) => set({ bedrooms: n })}
              options={[...(v.categorySlug === 'studio' ? [0] : []), ...range(1, 8)].map((n) => ({ value: n, label: n === 0 ? (locale === 'ar' ? 'استوديو' : 'Studio') : n === 8 ? '8+' : String(n) }))} />
          </Field>
        )}
        {f.bathrooms && (
          <Field group label={t.bathrooms} error={err('bathrooms')}>
            <Chips value={v.bathrooms} onChange={(n) => set({ bathrooms: n })} options={range(1, 6).map((n) => ({ value: n, label: n === 6 ? '6+' : String(n) }))} />
          </Field>
        )}
        {f.floor && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t.floor} error={err('floor')} hint={`0 = ${t.groundFloor}`}>
                <NumberInput value={v.floor} onChange={(n) => set({ floor: n == null ? null : Math.round(n) })} />
              </Field>
              <Field label={t.totalFloors} optional={t.optional}>
                <NumberInput value={v.totalFloors} onChange={(n) => set({ totalFloors: n == null ? null : Math.round(n) })} />
              </Field>
            </div>
            <Toggle checked={!v.showFloor} onChange={(hide) => set({ showFloor: !hide })} label={t.hideFloor} />
          </>
        )}
        {f.finishing && (
          <Field group label={t.finishing} optional={v.purpose !== 'sale' ? t.optional : undefined} error={err('finishing')}>
            <Chips allowNone value={v.finishing} onChange={(x) => set({ finishing: x as DraftPatch['finishing'] })}
              options={FINISHING_LEVELS.map((x) => ({ value: x, label: label('finishing', x, locale) }))} />
          </Field>
        )}
        {f.furnishing && (
          <Field group label={t.furnishing} optional={v.purpose === 'sale' ? t.optional : undefined} error={err('furnishing')}>
            <Chips allowNone value={v.furnishing} onChange={(x) => set({ furnishing: x as DraftPatch['furnishing'] })}
              options={FURNISHING_STATUSES.map((x) => ({ value: x, label: label('furnishing', x, locale) }))} />
          </Field>
        )}
      </Section>

      {amenities.length > 0 && (
        <Section title={t.amenities}>
          <MultiChips value={v.amenities} onChange={(a) => set({ amenities: a })}
            options={amenities.map((a) => ({ value: a.slug, label: locale === 'ar' ? a.nameAr : a.nameEn }))} />
        </Section>
      )}

      <Section title={t.description}>
        <Field label={t.description} hint={t.descriptionHint(descLen, MIN_DESCRIPTION)} error={descLen === 0 && err('description') ? t.issueText.required : null}>
          <textarea value={v.description} onChange={(e) => set({ description: e.target.value })} rows={6} maxLength={5000}
            placeholder={t.descriptionPlaceholder} className={`${inputCls} h-auto py-3 leading-7`} />
        </Field>
      </Section>
    </div>
  );
}

function PriceStep({ t, locale, v, set }: { t: PublishDict; locale: Locale; v: Val; set: (p: DraftPatch) => void }) {
  const f = v.categoryFields;
  const built = !!(f.finishing || f.bedrooms || f.bathrooms || f.floor);
  const err = (field: string) => issueFor(t, v, field);
  const sale = v.purpose === 'sale';
  const installments = sale && v.paymentMethod && v.paymentMethod !== 'cash';
  const suggestion = installments && v.price && v.downPayment != null && v.installmentYears
    ? Math.round((v.price - v.downPayment) / (v.installmentYears * 12) / 100) * 100 : null;
  const priceLabel = sale ? t.price : v.purpose === 'rent' ? t.rentPrice : t.dailyPrice;
  return (
    <div className="space-y-5">
      <Section title={t.stepNames.price}>
        <Field label={priceLabel} error={err('price')} hint={v.price ? formatPriceFull(v.price, locale, v.pricePeriod as never) : undefined}>
          <NumberInput grouping value={v.price} onChange={(n) => set({ price: n == null ? null : Math.round(n) })} suffix={locale === 'ar' ? 'ج.م' : 'EGP'} />
        </Field>
        <Toggle checked={v.priceNegotiable} onChange={(x) => set({ priceNegotiable: x })} label={t.negotiable} />
      </Section>

      {sale && (
        <Section title={t.paymentMethod}>
          <Field group label={t.paymentMethod} error={err('paymentMethod')}>
            <Chips value={v.paymentMethod} onChange={(x) => set({ paymentMethod: x as DraftPatch['paymentMethod'] })}
              options={PAYMENT_METHODS.map((x) => ({ value: x, label: label('paymentMethod', x, locale) }))} />
          </Field>
          {installments && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t.downPayment} error={err('downPayment')} hint={v.downPayment && v.price ? `${Math.round((v.downPayment / v.price) * 100)}%` : undefined}>
                  <NumberInput grouping value={v.downPayment} onChange={(n) => set({ downPayment: n == null ? null : Math.round(n) })} />
                </Field>
                <Field label={t.installmentYears} error={err('installmentYears')}>
                  <NumberInput value={v.installmentYears} onChange={(n) => set({ installmentYears: n })} />
                </Field>
              </div>
              <Field label={t.monthlyInstallment} optional={t.optional} hint={suggestion ? t.monthlySuggest(formatPriceFull(suggestion, locale)) : undefined}>
                <NumberInput grouping value={v.monthlyInstallment} onChange={(n) => set({ monthlyInstallment: n == null ? null : Math.round(n) })} />
              </Field>
            </>
          )}
        </Section>
      )}

      {sale && (
        <Section title={t.completion}>
          {built && (
            <Field group label={t.completion} error={err('completionStatus')}>
              <Chips value={v.completionStatus} onChange={(x) => set({ completionStatus: x as DraftPatch['completionStatus'] })}
                options={COMPLETION_STATUSES.map((x) => ({ value: x, label: label('completion', x, locale) }))} />
            </Field>
          )}
          {v.completionStatus && v.completionStatus !== 'ready' && (
            <Field label={t.delivery} error={err('deliveryDate')}>
              <input type="month" value={v.deliveryDate?.slice(0, 7) ?? ''} onChange={(e) => set({ deliveryDate: e.target.value || null })} className={inputCls} dir="ltr" />
            </Field>
          )}
          <Field group label={t.saleSource} optional={t.optional}>
            <Chips allowNone value={v.saleSource} onChange={(x) => set({ saleSource: x as DraftPatch['saleSource'] })}
              options={SALE_SOURCES.map((x) => ({ value: x, label: label('saleSource', x, locale) }))} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.maintenance} optional={t.optional}>
              <NumberInput grouping value={v.maintenanceFee} onChange={(n) => set({ maintenanceFee: n == null ? null : Math.round(n) })} />
            </Field>
          </div>
          <Field group label={t.legal} optional={t.optional}>
            <Chips allowNone value={v.legalStatus} onChange={(x) => set({ legalStatus: x as DraftPatch['legalStatus'] })}
              options={LEGAL_STATUSES.map((x) => ({ value: x, label: label('legalStatus', x, locale) }))} />
          </Field>
        </Section>
      )}
    </div>
  );
}

/** Large phone photos are scaled down before upload (the server re-encodes anyway). */
async function shrink(file: File): Promise<Blob> {
  if (file.size < 2.5 * 1024 * 1024 || !('createImageBitmap' in window)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res) => canvas.toBlob((b) => res(b ?? file), 'image/jpeg', 0.9));
  } catch { return file; }
}

function PhotosStep({ t, draft, onChange, authFetch }: {
  t: PublishDict; draft: MyListingDraft; onChange: (d: MyListingDraft) => void; authFetch: ReturnType<typeof useAuth>['authFetch'];
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const media = draft.media;

  const reload = async () => onChange(await authFetch<MyListingDraft>(`/v1/me/listings/${draft.id}`));

  async function upload(files: FileList) {
    const list = [...files].slice(0, MAX_PHOTOS - media.length);
    setErrors([]);
    setProgress({ done: 0, total: list.length });
    const errs: string[] = [];
    for (const [i, file] of list.entries()) {
      const form = new FormData();
      form.append('file', await shrink(file), file.name);
      try {
        await authFetch<MediaItem>(`/v1/me/listings/${draft.id}/media`, { method: 'POST', body: form });
      } catch (e) {
        errs.push(`${file.name}: ${errorText(t, e instanceof ApiProblem ? e.body.error ?? undefined : undefined)}`);
      }
      setProgress({ done: i + 1, total: list.length });
    }
    setErrors(errs);
    setProgress(null);
    await reload();
  }

  async function remove(id: string) {
    await authFetch(`/v1/me/listings/${draft.id}/media/${id}`, { method: 'DELETE' }).catch(() => {});
    await reload();
  }

  async function makeCover(id: string) {
    const ids = [id, ...media.map((m) => m.id).filter((x) => x !== id)];
    onChange({ ...draft, media: ids.map((x) => media.find((m) => m.id === x)!) });
    await authFetch(`/v1/me/listings/${draft.id}/media/order`, { method: 'PUT', body: JSON.stringify({ ids }) }).catch(() => {});
  }

  return (
    <Section title={t.photosTitle}>
      <p className="text-[13.5px] text-muted">{t.photosSub(MIN_PHOTOS)}</p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden
        onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ''; }} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {media.map((m, i) => (
          <figure key={m.id} className="group relative aspect-[4/3] overflow-hidden rounded-2xl bg-sand-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.thumbUrl} alt="" className="h-full w-full object-cover" />
            {i === 0 && <span className="absolute start-2 top-2 rounded-full bg-brand-900/85 px-2 py-0.5 text-[11px] font-semibold text-white">{t.cover}</span>}
            <div className="absolute inset-x-2 bottom-2 flex justify-between gap-1">
              {i > 0 ? (
                <button type="button" onClick={() => void makeCover(m.id)} className="rounded-full bg-white/90 px-2.5 py-1 text-[11.5px] font-medium shadow">{t.makeCover}</button>
              ) : <span />}
              <button type="button" onClick={() => void remove(m.id)} aria-label={t.remove} className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-red-600 shadow">
                <Icon name="trash" size={15} />
              </button>
            </div>
          </figure>
        ))}
        {media.length < MAX_PHOTOS && (
          <button type="button" onClick={() => input.current?.click()} disabled={!!progress}
            className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/50 text-brand-700 hover:border-brand-500">
            <Icon name="camera" size={26} />
            <span className="text-[13.5px] font-semibold">{progress ? t.uploading(progress.done + 1 > progress.total ? progress.total : progress.done + 1, progress.total) : t.addPhotos}</span>
            <span className="text-[11.5px] text-muted">{media.length}/{MIN_PHOTOS}+</span>
          </button>
        )}
      </div>
      {errors.length > 0 && <ul className="space-y-1 text-[12.5px] text-red-600">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </Section>
  );
}

function ReviewStep({ t, locale, v, set, draft, onDraft, authFetch, goStep }: {
  t: PublishDict; locale: Locale; v: Val; set: (p: DraftPatch) => void; draft: MyListingDraft; onDraft: (d: MyListingDraft) => void;
  authFetch: ReturnType<typeof useAuth>['authFetch']; goStep: (s: PublishStep) => void;
}) {
  const [phone, setPhone] = useState(v.contactPhone ? formatEgPhone(v.contactPhone) : '');
  const [wa, setWa] = useState(v.contactWhatsapp ? formatEgPhone(v.contactWhatsapp) : '');
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const area = [draft.location.compound, draft.location.district, draft.location.city].filter(Boolean)
    .map((x) => (locale === 'ar' ? x!.nameAr : x!.nameEn)).filter((n, i, a) => a.indexOf(n) === i).join(locale === 'ar' ? '، ' : ', ');

  const verify = () => {
    if (!navigator.geolocation) return setVerifyMsg(t.geoDenied);
    setVerifying(true); setVerifyMsg(null);
    navigator.geolocation.getCurrentPosition(async (p) => {
      try {
        const r = await authFetch<{ verified: boolean; distanceM: number; reason: string | null }>(`/v1/me/listings/${draft.id}/verify-location`, {
          method: 'POST', body: JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        });
        if (r.verified) onDraft(await authFetch<MyListingDraft>(`/v1/me/listings/${draft.id}`));
        else setVerifyMsg(r.reason === 'low_accuracy' ? t.verifyLowAccuracy : t.verifyTooFar(r.distanceM));
      } catch { setVerifyMsg(t.errors.generic!); } finally { setVerifying(false); }
    }, () => { setVerifying(false); setVerifyMsg(t.geoDenied); }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  };

  const phoneErr = phone && !normalizeEgPhone(phone) ? t.errors.invalid_phone : null;
  const waErr = wa && !normalizeEgPhone(wa) ? t.errors.invalid_phone : null;

  return (
    <div className="space-y-5">
      {/* summary */}
      <section className="flex gap-3 rounded-3xl bg-white p-3 ring-1 ring-sand-200">
        <div className="h-24 w-28 shrink-0 overflow-hidden rounded-2xl bg-brand-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {draft.media[0] && <img src={draft.media[0].thumbUrl} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 py-1">
          <p className="text-[13px] text-muted">{locale === 'ar' ? draft.category.nameAr : draft.category.nameEn} · {label('purpose', draft.purpose, locale)}</p>
          <p className="mt-0.5 text-lg font-bold text-brand-900">{v.price ? formatPriceFull(v.price, locale, v.pricePeriod as never) : t.noPrice}</p>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-muted"><Icon name="pin" size={14} />{area}</p>
        </div>
      </section>

      {/* on-site verification */}
      <section id="verify" className={`rounded-3xl p-5 ring-1 ${draft.verifiedOnSite ? 'bg-verified/5 ring-verified/30' : 'bg-white ring-accent/40'}`}>
        <div className="flex items-start gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${draft.verifiedOnSite ? 'bg-verified text-white' : 'bg-verified/10 text-verified'}`}><Icon name="verified" size={22} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold">{t.verifyTitle}</h2>
            {draft.verifiedOnSite
              ? <p className="mt-1 text-[13.5px] font-medium text-verified">{t.verifiedOk(draft.verifiedOnSite.distanceM)}</p>
              : <>
                  <p className="mt-1 text-[13.5px] leading-6 text-muted">{t.verifyDesc}</p>
                  <Button variant="secondary" className="mt-3 h-11 border-verified/40 text-verified" loading={verifying} onClick={verify}>
                    <Icon name="locate" size={18} />{t.verifyBtn}
                  </Button>
                  {verifyMsg && <p className="mt-2 text-[13px] text-red-600">{verifyMsg}</p>}
                  <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-sand-100 px-3 py-2 text-[12.5px] leading-5 text-ink/80"><Icon name="phone" size={14} className="mt-0.5 shrink-0" />{t.verifyFromPhone}</p>
                </>}
          </div>
        </div>
      </section>

      <Section title={t.reviewTitle}>
        <Field label={t.titleLabel} optional={t.optional}>
          <input value={v.titleAr} onChange={(e) => set({ titleAr: e.target.value })} maxLength={120} placeholder={t.titlePlaceholder} className={inputCls} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.contactPhone} error={phoneErr}>
            <input value={phone} dir="ltr" inputMode="tel" className={`${inputCls} text-start`}
              onChange={(e) => { setPhone(e.target.value); const p = normalizeEgPhone(e.target.value); if (p) set({ contactPhone: p }); }} />
          </Field>
          <Field label={t.contactWhatsapp} optional={t.optional} error={waErr}>
            <input value={wa} dir="ltr" inputMode="tel" className={`${inputCls} text-start`}
              onChange={(e) => { setWa(e.target.value); const p = normalizeEgPhone(e.target.value); if (p || !e.target.value) set({ contactWhatsapp: p }); }} />
          </Field>
        </div>
      </Section>

      {draft.issues.length > 0 && (
        <section className="rounded-3xl bg-promo/10 p-5 ring-1 ring-promo/40">
          <p className="mb-2 flex items-center gap-1.5 font-semibold"><Icon name="alert" size={18} />{t.missing}</p>
          <ul className="space-y-1.5">
            {draft.issues.map((i) => (
              <li key={`${i.field}-${i.code}`} className="flex items-center justify-between gap-3 text-[14px]">
                <span>{t.fieldNames[i.field] ?? i.field} — <span className="text-muted">{t.issueText[i.code] ?? i.code}</span></span>
                {i.step !== 'contact' && <button type="button" onClick={() => goStep(i.step)} className="shrink-0 font-semibold text-brand-700">{t.fix}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
