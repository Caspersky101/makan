'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatEgPhone, formatPriceFull, label, LISTING_STATUSES, REPORT_REASON_LABELS, REVIEW_REASON_CODES, REVIEW_REASONS,
  type AdminQueueItem, type Locale, type ModerationSignal, type ReviewReason,
} from '@makan/shared';
import { ApiProblem, useAuth } from '@/lib/auth';
import { adminError, getAdminDict, type AdminDict } from '@/lib/i18n-admin';
import { Icon } from '../icons';
import { inputCls, Spinner } from '../ui';

type QueueItem = AdminQueueItem & { signals: ModerationSignal[] };

interface Detail {
  id: string; ref: string; status: string; isDemo: boolean; purpose: string;
  category: { slug: string; nameAr: string };
  title: string; description: string; price: number | null; pricePeriod: string; priceNegotiable: boolean;
  areaM2: number | null; landAreaM2: number | null; bedrooms: number | null; bathrooms: number | null;
  floor: number | null; showFloor: boolean; totalFloors: number | null;
  finishing: string | null; furnishing: string | null; paymentMethod: string | null; saleSource: string | null;
  completionStatus: string | null; legalStatus: string | null; amenities: string[];
  location: {
    lat: number; lng: number; precision: string; areaPath: string[]; streetName: string | null; buildingNo: string | null; unitNo: string | null;
    verifiedOnSite: { at: string; distanceM: number | null; accuracyM: number | null } | null;
  };
  contact: { phone: string | null; whatsapp: string | null };
  owner: { id: string; name: string; phone: string; status: string; role: string; createdAt: string; listingCount: number };
  media: Array<{ id: string; url: string; thumbUrl: string; width: number; height: number }>;
  signals: ModerationSignal[];
  submittedAt: string | null; publishedAt: string | null; expiresAt: string | null;
  reviews: Array<{ action: string; reasons: string[]; note: string | null; at: string; reviewer: string }>;
  history: Array<{ from: string | null; to: string; reason: string | null; at: string; actor: string | null }>;
  reports: Array<{ id: string; reason: string; details: string | null; status: string; at: string; reporter: string | null }>;
}

const levelTone = { high: 'bg-red-50 text-red-700 ring-red-200', warn: 'bg-promo/15 text-ink ring-promo/40', info: 'bg-sand-100 text-muted ring-sand-200' };
const FILTERS = ['pending_review', 'active', 'changes_requested', 'rejected', 'paused', 'expired'] as const;

export function ReviewTab({ locale, initialId }: { locale: Locale; initialId: string | null }) {
  const t = getAdminDict(locale);
  const { authFetch } = useAuth();
  const [status, setStatus] = useState<string>('pending_review');
  const [q, setQ] = useState('');
  const [reported, setReported] = useState(false);
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(initialId);
  const [flash, setFlash] = useState<string | null>(null);

  const query = useCallback((after?: string) => {
    const p = new URLSearchParams({ status, limit: '30' });
    if (q.trim()) p.set('q', q.trim());
    if (reported) p.set('reported', 'true');
    if (after) p.set('cursor', after);
    return authFetch<{ items: QueueItem[]; nextCursor: string | null }>(`/v1/admin/listings?${p}`);
  }, [authFetch, status, q, reported]);

  const load = useCallback(async () => {
    const r = await query().catch(() => ({ items: [], nextCursor: null }));
    setItems(r.items); setCursor(r.nextCursor);
  }, [query]);

  useEffect(() => { const h = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(h); }, [load, q]);

  const more = async () => {
    if (!cursor) return;
    const r = await query(cursor);
    setItems((x) => [...(x ?? []), ...r.items]); setCursor(r.nextCursor);
  };

  // After a decision: drop the item from the pending list and move on to the next one.
  const decided = (id: string, newStatus: string) => {
    setFlash(t.decided[newStatus] ?? newStatus);
    setTimeout(() => setFlash(null), 2500);
    if (!items) return;
    const i = items.findIndex((x) => x.id === id);
    const rest = items.filter((x) => x.id !== id);
    if (newStatus !== status) setItems(rest);
    setSelected(rest[Math.min(i, rest.length - 1)]?.id ?? null);
  };

  // J/K move through the list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || !items?.length) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      const i = items.findIndex((x) => x.id === selected);
      const n = e.key === 'j' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
      setSelected(items[n]!.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selected]);

  return (
    <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
      <section className={`${selected ? 'hidden lg:block' : ''}`} aria-label={t.tabs.review}>
        <div className="space-y-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className={`${inputCls} h-10`} aria-label={t.search} />
          <div className="flex items-center gap-2">
            <select value={status} onChange={(e) => { setStatus(e.target.value); setSelected(null); }} aria-label={t.statusFilter}
              className="h-9 rounded-lg border border-sand-200 bg-white px-2 text-[13.5px]">
              {FILTERS.filter((s) => (LISTING_STATUSES as readonly string[]).includes(s)).map((s) => <option key={s} value={s}>{label('listingStatus', s, locale)}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={reported} onChange={(e) => setReported(e.target.checked)} className="accent-brand-700" />{t.reportedOnly}
            </label>
          </div>
        </div>
        {flash && <p role="status" className="mt-3 rounded-xl bg-verified/10 px-3 py-2 text-sm font-medium text-verified">✓ {flash}</p>}
        {!items ? <Spinner /> : items.length === 0 ? (
          <p className="mt-8 text-center text-muted">{status === 'pending_review' ? t.queueDone : t.empty}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {items.map((i) => <QueueRow key={i.id} item={i} t={t} locale={locale} active={i.id === selected} onClick={() => setSelected(i.id)} />)}
          </ul>
        )}
        {cursor && <button type="button" onClick={more} className="mt-3 w-full rounded-xl border border-sand-200 bg-white py-2 text-sm">{t.loadMore}</button>}
      </section>

      <section className={`${selected ? '' : 'hidden lg:block'}`}>
        {selected
          ? <ListingReview key={selected} id={selected} locale={locale} onBack={() => setSelected(null)} onDecided={decided} />
          : <div className="grid h-64 place-items-center rounded-3xl border-2 border-dashed border-sand-200 text-muted">{t.pickOne}</div>}
      </section>
    </div>
  );
}

function QueueRow({ item: i, t, locale, active, onClick }: { item: QueueItem; t: AdminDict; locale: Locale; active: boolean; onClick: () => void }) {
  const since = i.submittedAt ? ago(i.submittedAt, locale) : '';
  return (
    <li>
      <button type="button" onClick={onClick} aria-current={active || undefined}
        className={`flex w-full gap-3 rounded-2xl bg-white p-2.5 text-start ring-1 transition ${active ? 'ring-2 ring-brand-600' : 'ring-sand-200 hover:ring-brand-300'}`}>
        <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-sand-100">
          {i.coverUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={i.coverUrl} alt="" className="h-full w-full object-cover" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[11.5px] text-muted"><span dir="ltr">{i.ref}</span>·<span>{since}</span></span>
          <span className="block truncate text-[14px] font-semibold">{i.title}</span>
          <span className="block truncate text-[12.5px] text-muted">{i.areaAr} · {i.price != null ? formatPriceFull(i.price, locale) : '—'}</span>
          <span className="mt-1 flex flex-wrap gap-1">
            {i.highSignals > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">{i.highSignals} ⚠</span>}
            {i.signals.filter((s) => s.level !== 'info').slice(0, 2).map((s) => (
              <span key={s.code} className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ${levelTone[s.level]}`}>{t.signal[s.code]}</span>
            ))}
            {i.verifiedOnSite && <span className="rounded-full bg-verified/10 px-2 py-0.5 text-[11px] text-verified">✓</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function ListingReview({ id, locale, onBack, onDecided }: { id: string; locale: Locale; onBack: () => void; onDecided: (id: string, status: string) => void }) {
  const t = getAdminDict(locale);
  const { authFetch } = useAuth();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<'request_changes' | 'reject' | null>(null);
  const [reasons, setReasons] = useState<ReviewReason[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    authFetch<Detail>(`/v1/admin/listings/${id}`).then((x) => {
      setD(x);
      // Pre-tick the reasons the signals point to.
      const pre: ReviewReason[] = [];
      for (const s of x.signals) {
        if (s.code === 'contact_in_text') pre.push('contact_in_text');
        if (s.code === 'photo_used_elsewhere' && s.level === 'high') pre.push('photos_not_real');
        if (s.code === 'price_outlier') pre.push('price_unrealistic');
      }
      setReasons(pre);
    }).catch((e) => setErr(adminError(t, e instanceof ApiProblem ? e.body.error : undefined)));
    top.current?.scrollIntoView({ block: 'start' });
  }, [id, authFetch, t]);

  const decide = useCallback(async (action: 'approve' | 'request_changes' | 'reject') => {
    if (action !== 'approve' && !reasons.length) return setErr(t.pickReason);
    setBusy(true); setErr(null);
    try {
      const body = action === 'approve' ? { action, ...(note.trim() ? { note: note.trim() } : {}) } : { action, reasons, ...(note.trim() ? { note: note.trim() } : {}) };
      const r = await authFetch<{ id: string; status: string }>(`/v1/admin/listings/${id}/review`, { method: 'POST', body: JSON.stringify(body) });
      onDecided(id, r.status);
    } catch (e) {
      setErr(adminError(t, e instanceof ApiProblem ? e.body.error : undefined));
    } finally { setBusy(false); }
  }, [authFetch, id, note, reasons, onDecided, t]);

  // A approves a pending listing (when no form is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'a' && d?.status === 'pending_review' && !mode && !busy) void decide('approve');
      if (e.key === 'Escape') setZoom(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [d, mode, busy, decide]);

  if (!d) return <div ref={top}>{err ? <p className="text-red-600">{err}</p> : <Spinner />}</div>;
  const live = d.status === 'active' || d.status === 'paused';
  const canDecide = d.status === 'pending_review' || live;
  const fact = (k: string, v: React.ReactNode) => v == null || v === '' ? null : <div key={k} className="flex justify-between gap-3 py-1.5"><dt className="text-muted">{k}</dt><dd className="text-end font-medium">{v}</dd></div>;
  const lbl = (g: Parameters<typeof label>[0], v: string | null) => (v ? label(g, v, locale) : null);

  return (
    <div ref={top} className="scroll-mt-28 space-y-4">
      <div className="flex items-start gap-3">
        <button type="button" onClick={onBack} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white ring-1 ring-sand-200 lg:hidden" aria-label={t.cancel}>
          <Icon name="chevron" className="ltr:rotate-180" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
            <span dir="ltr" className="font-mono">{d.ref}</span>
            <span className="rounded-full bg-sand-100 px-2 py-0.5 text-ink">{label('listingStatus', d.status, locale)}</span>
            {d.submittedAt && <span>{t.submitted} {ago(d.submittedAt, locale)}</span>}
            {d.isDemo && <span className="rounded-full bg-promo/20 px-2 py-0.5">demo</span>}
          </p>
          <h2 className="mt-1 text-xl font-bold">{d.title}</h2>
          <p className="text-[15px] font-semibold text-brand-800">
            {d.price != null ? formatPriceFull(d.price, locale) : '—'}{d.pricePeriod !== 'total' ? ` / ${label('pricePeriod', d.pricePeriod, locale)}` : ''}
          </p>
        </div>
      </div>

      {/* signals */}
      <section className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
        <h3 className="mb-2 text-[13px] font-semibold text-muted">{t.signals}</h3>
        {d.signals.length === 0 ? <p className="text-sm text-muted">{t.noSignals}</p> : (
          <ul className="space-y-1.5">
            {d.signals.map((s, i) => (
              <li key={i} className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[13.5px] ring-1 ${levelTone[s.level]}`}>
                <Icon name="alert" size={16} /><span className="font-medium">{t.signal[s.code]}</span>
                <SignalDetail s={s} t={t} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* photos */}
      <section>
        <h3 className="mb-2 text-[13px] font-semibold text-muted">{t.photos} ({d.media.length})</h3>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {d.media.map((m) => (
            <button key={m.id} type="button" onClick={() => setZoom(m.url)} className="aspect-[4/3] overflow-hidden rounded-xl bg-sand-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={m.thumbUrl} alt="" className="h-full w-full object-cover transition hover:scale-105" />
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
          <h3 className="mb-1 text-[13px] font-semibold text-muted">{t.details}</h3>
          <dl className="divide-y divide-sand-100 text-[13.5px]">
            {fact(locale === 'ar' ? 'النوع' : 'Type', `${d.category.nameAr} · ${label('purpose', d.purpose, locale)}`)}
            {fact(locale === 'ar' ? 'المساحة' : 'Area', d.areaM2 ? `${d.areaM2} م²` : null)}
            {fact(locale === 'ar' ? 'الغرف / الحمامات' : 'Beds / baths', d.bedrooms != null ? `${d.bedrooms} / ${d.bathrooms ?? '—'}` : null)}
            {fact(locale === 'ar' ? 'الدور' : 'Floor', d.floor != null ? `${d.floor}${d.totalFloors ? ` / ${d.totalFloors}` : ''}${d.showFloor ? '' : ` (${t.floorHidden})`}` : null)}
            {fact(locale === 'ar' ? 'التشطيب' : 'Finishing', lbl('finishing', d.finishing))}
            {fact(locale === 'ar' ? 'الفرش' : 'Furnishing', lbl('furnishing', d.furnishing))}
            {fact(locale === 'ar' ? 'الدفع' : 'Payment', lbl('paymentMethod', d.paymentMethod))}
            {fact(locale === 'ar' ? 'الحالة القانونية' : 'Legal', lbl('legalStatus', d.legalStatus))}
            {d.amenities.length > 0 && fact(locale === 'ar' ? 'المميزات' : 'Amenities', d.amenities.join('، '))}
          </dl>
          <h3 className="mb-1 mt-4 text-[13px] font-semibold text-muted">{t.description}</h3>
          <p className="whitespace-pre-line text-[14px] leading-7">{d.description}</p>
        </section>

        <div className="space-y-4">
          <section className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
            <h3 className="mb-1 text-[13px] font-semibold text-muted">{t.exactPin}</h3>
            <p className="text-[14px]">{d.location.areaPath.join(' › ')}</p>
            <dl className="mt-1 divide-y divide-sand-100 text-[13.5px]">
              {fact(t.street, d.location.streetName)}
              {fact(t.building, d.location.buildingNo)}
              {fact(t.unitNo, d.location.unitNo)}
            </dl>
            <p className={`mt-2 flex items-center gap-1.5 text-[13px] ${d.location.verifiedOnSite ? 'text-verified' : 'text-muted'}`}>
              <Icon name={d.location.verifiedOnSite ? 'verified' : 'alert'} size={16} />
              {d.location.verifiedOnSite ? t.verifiedOnSite(d.location.verifiedOnSite.distanceM) : t.notVerified}
            </p>
            <a href={`https://www.google.com/maps/search/?api=1&query=${d.location.lat},${d.location.lng}`} target="_blank" rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand-700">
              <Icon name="pin" size={16} />{t.openInMaps}<span dir="ltr" className="text-muted">({d.location.lat.toFixed(5)}, {d.location.lng.toFixed(5)})</span>
            </a>
          </section>

          <section className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
            <h3 className="mb-1 text-[13px] font-semibold text-muted">{t.owner}</h3>
            <p className="font-semibold">{d.owner.name || '—'}</p>
            <dl className="divide-y divide-sand-100 text-[13.5px]">
              {fact(locale === 'ar' ? 'الموبايل' : 'Phone', <span dir="ltr">{formatEgPhone(d.owner.phone)}</span>)}
              {d.contact.phone && d.contact.phone !== d.owner.phone && fact(t.contactPhone, <span dir="ltr">{formatEgPhone(d.contact.phone)}</span>)}
              {fact(t.memberSince, new Date(d.owner.createdAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB'))}
              {fact(locale === 'ar' ? 'الإعلانات' : 'Listings', t.ownerListings(d.owner.listingCount))}
            </dl>
          </section>
        </div>
      </div>

      {d.reports.length > 0 && (
        <section className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
          <h3 className="mb-2 text-[13px] font-semibold text-muted">{t.reportsTitle}</h3>
          <ul className="space-y-1.5 text-[13.5px]">
            {d.reports.map((r) => (
              <li key={r.id} className="flex flex-wrap gap-2"><b>{REPORT_REASON_LABELS[r.reason as keyof typeof REPORT_REASON_LABELS]?.[locale] ?? r.reason}</b>
                {r.details && <span className="text-muted">“{r.details}”</span>}<span className="text-muted">· {t.reportStatus[r.status]} · {ago(r.at, locale)}</span></li>
            ))}
          </ul>
        </section>
      )}

      {(d.reviews.length > 0 || d.history.length > 0) && (
        <details className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
          <summary className="cursor-pointer text-[13px] font-semibold text-muted">{t.history}</summary>
          <ul className="mt-2 space-y-1.5 text-[13px]">
            {d.history.map((h, i) => (
              <li key={i} className="flex flex-wrap gap-1.5">
                <span className="text-muted">{ago(h.at, locale)}</span>
                <span>{h.from ? `${label('listingStatus', h.from, locale)} ← ` : ''}{label('listingStatus', h.to, locale)}</span>
                {h.actor && <span className="text-muted">· {h.actor}</span>}
                {h.reason && <span className="w-full whitespace-pre-line text-muted">{h.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* decision */}
      {canDecide && (
        <section className="sticky bottom-0 z-10 -mx-4 border-t border-sand-200 bg-white/95 px-4 py-3 backdrop-blur lg:mx-0 lg:rounded-2xl lg:border lg:ring-0">
          {mode ? (
            <div className="space-y-3">
              <fieldset>
                <legend className="mb-2 text-[13.5px] font-semibold">{t.reasons}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {REVIEW_REASON_CODES.map((r) => {
                    const on = reasons.includes(r);
                    return (
                      <button key={r} type="button" aria-pressed={on} onClick={() => setReasons((x) => (on ? x.filter((y) => y !== r) : [...x, r]))}
                        className={`rounded-full border px-3 py-1.5 text-[13px] ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-sand-200 bg-white'}`}>
                        {REVIEW_REASONS[r][locale]}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder={t.note} aria-label={t.note}
                className="w-full rounded-xl border border-sand-200 p-3 text-[14px] outline-none focus:border-brand-600" />
              {err && <p className="text-sm text-red-600">{err}</p>}
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void decide(mode)}
                  className={`h-11 flex-1 rounded-full font-semibold text-white disabled:opacity-60 ${mode === 'reject' ? 'bg-red-600 hover:bg-red-700' : 'bg-ink hover:bg-ink/90'}`}>
                  {t.send} · {mode === 'reject' ? (live ? t.takeDown : t.reject) : t.requestChanges}
                </button>
                <button type="button" onClick={() => { setMode(null); setErr(null); }} className="h-11 rounded-full border border-sand-200 px-5">{t.cancel}</button>
              </div>
            </div>
          ) : (
            <div>
              {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
              <div className="flex flex-wrap gap-2">
                {d.status === 'pending_review' && (
                  <button type="button" disabled={busy} onClick={() => void decide('approve')}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-verified px-5 font-semibold text-white hover:opacity-90 disabled:opacity-60">
                    <Icon name="check" size={18} />{t.approve}
                  </button>
                )}
                <button type="button" onClick={() => setMode('request_changes')} className="h-11 rounded-full border border-sand-300 bg-white px-5 font-medium">{t.requestChanges}</button>
                <button type="button" onClick={() => setMode('reject')} className="h-11 rounded-full border border-red-200 bg-white px-5 font-medium text-red-700">{live ? t.takeDown : t.reject}</button>
              </div>
              <p className="mt-2 hidden text-[11.5px] text-muted lg:block">{t.shortcuts}</p>
            </div>
          )}
        </section>
      )}

      {zoom && (
        <div role="dialog" aria-modal className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </div>
  );
}

function SignalDetail({ s, t }: { s: ModerationSignal; t: AdminDict }) {
  const d = (s.detail ?? {}) as Record<string, any>;
  if (s.code === 'contact_in_text') return <span dir="ltr" className="font-mono text-[12px]">{(d.matches as string[]).join(' · ')}</span>;
  if (s.code === 'photo_used_elsewhere') return <span className="text-[12px]"><span dir="ltr">{(d.refs as string[]).join(', ')}</span>{d.sameOwner ? ` (${t.sameOwner})` : ''}</span>;
  if (s.code === 'price_outlier') return <span className="text-[12px]">{t.priceRatio(d.ratio)}</span>;
  if (s.code === 'phone_on_other_accounts') return <span className="text-[12px]">×{d.accounts}</span>;
  if (s.code === 'broker_wording') return <span className="text-[12px]">{(d.kinds as string[]).map((k) => t.brokerWording[k] ?? k).join('، ')}</span>;
  if (s.code === 'contacts_say_broker') return <span className="text-[12px]">{t.sayBroker(d.count, d.confirmedOwner ?? 0)}</span>;
  if (s.code === 'shared_network') return <span className="text-[12px]">×{d.accounts}</span>;
  if (s.code === 'contacts_confirm_owner') return <span className="text-[12px]">×{d.count}</span>;
  if (s.code === 'reported' || s.code === 'many_listings') return <span className="text-[12px]">×{d.count ?? d.last30d}</span>;
  return null;
}

function ago(iso: string, locale: Locale) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  const rtf = new Intl.RelativeTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', { numeric: 'auto', style: 'short' });
  if (mins < 60) return rtf.format(-mins, 'minute');
  if (mins < 48 * 60) return rtf.format(-Math.round(mins / 60), 'hour');
  return rtf.format(-Math.round(mins / 1440), 'day');
}
export { ago };
