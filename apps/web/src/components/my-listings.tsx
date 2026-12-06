'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatPriceFull, label, type Locale, type MyListingSummary } from '@makan/shared';
import { ApiProblem, useAuth } from '@/lib/auth';
import { errorText, getPublishDict } from '@/lib/i18n-publish';
import { categoryIcon, Icon } from './icons';
import { Spinner, TopBar } from './ui';
import { AddUnitButton, UserMenu } from './user-menu';

const TABS: Record<string, string[] | null> = {
  all: null,
  live: ['active'],
  review: ['pending_review', 'changes_requested', 'rejected'],
  drafts: ['draft'],
  inactive: ['paused', 'expired', 'sold', 'rented', 'archived'],
};

const statusTone: Record<string, string> = {
  active: 'bg-verified/10 text-verified', pending_review: 'bg-brand-50 text-brand-700', draft: 'bg-sand-100 text-ink/70',
  changes_requested: 'bg-promo/20 text-ink', rejected: 'bg-red-50 text-red-700', paused: 'bg-sand-100 text-muted',
  sold: 'bg-ink text-white', rented: 'bg-ink text-white', expired: 'bg-sand-100 text-muted', archived: 'bg-sand-100 text-muted',
};

export function MyListings({ locale }: { locale: Locale }) {
  const t = getPublishDict(locale);
  const router = useRouter();
  const { status, authFetch } = useAuth();
  const [items, setItems] = useState<MyListingSummary[] | null>(null);
  const [tab, setTab] = useState('all');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'anon') router.replace(`/${locale}/login?next=${encodeURIComponent(`/${locale}/account/listings`)}`);
  }, [status, locale, router]);

  const load = useCallback(() => authFetch<MyListingSummary[]>(`/v1/me/listings?locale=${locale}`).then(setItems).catch(() => setItems([])), [authFetch, locale]);
  useEffect(() => { if (status === 'user') void load(); }, [status, load]);

  async function act(l: MyListingSummary, action: string) {
    setError(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t.confirmDelete)) return;
        await authFetch(`/v1/me/listings/${l.id}`, { method: 'DELETE' });
      } else {
        await authFetch(`/v1/me/listings/${l.id}/status`, { method: 'POST', body: JSON.stringify({ action }) });
        if (action === 'edit') return router.push(`/${locale}/add?id=${l.id}`);
      }
      await load();
    } catch (e) { setError(errorText(t, e instanceof ApiProblem ? e.body.error ?? undefined : undefined)); }
  }

  if (status !== 'user' || !items) return <><TopBar locale={locale} /><Spinner /></>;

  const counts = Object.fromEntries(Object.entries(TABS).map(([k, st]) => [k, st ? items.filter((i) => st.includes(i.status)).length : items.length]));
  const shown = TABS[tab] ? items.filter((i) => TABS[tab]!.includes(i.status)) : items;

  return (
    <div className="min-h-dvh bg-sand-50">
      <TopBar locale={locale} right={<><AddUnitButton locale={locale} compact /><UserMenu locale={locale} /></>} />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
        <h1 className="text-2xl font-bold">{t.myListings}</h1>
        <p className="mt-1 text-muted">{t.myListingsSub}</p>

        <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4">
          {Object.keys(TABS).map((k) => (
            <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[13.5px] ${tab === k ? 'border-brand-700 bg-brand-700 text-white' : 'border-sand-200 bg-white'}`}>
              {t.tabs[k]}<span className={`rounded-full px-1.5 text-[11px] ${tab === k ? 'bg-white/20' : 'bg-sand-100'}`}>{counts[k]}</span>
            </button>
          ))}
        </div>

        {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {shown.length === 0 ? (
          <div className="mt-10 rounded-3xl bg-white p-10 text-center ring-1 ring-sand-200">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Icon name="pin" size={28} /></div>
            <p className="mt-4 font-semibold">{t.empty}</p>
            <div className="mt-5 flex justify-center"><AddUnitButton locale={locale} /></div>
          </div>
        ) : (
          <ul className="mt-5 space-y-3">
            {shown.map((l) => <Row key={l.id} l={l} locale={locale} onAction={(a) => void act(l, a)} />)}
          </ul>
        )}
      </main>
    </div>
  );
}

function Row({ l, locale, onAction }: { l: MyListingSummary; locale: Locale; onAction: (a: string) => void }) {
  const t = getPublishDict(locale);
  const editable = ['draft', 'changes_requested', 'rejected'].includes(l.status);
  const actions: Array<{ a: string; label: string; icon: string; danger?: boolean }> = [];
  if (l.status === 'active') actions.push({ a: 'pause', label: t.pause, icon: 'pause' }, { a: l.purpose === 'sale' ? 'mark_sold' : 'mark_rented', label: l.purpose === 'sale' ? t.markSold : t.markRented, icon: 'check' });
  if (l.status === 'paused') actions.push({ a: 'resume', label: t.resume, icon: 'play' }, { a: 'edit', label: t.edit, icon: 'edit' });
  if (l.status === 'pending_review') actions.push({ a: 'withdraw', label: t.withdraw, icon: 'edit' });
  if (l.status === 'draft') actions.push({ a: 'delete', label: t.delete, icon: 'trash', danger: true });
  else if (l.status !== 'archived') actions.push({ a: 'archive', label: t.archive, icon: 'archive' });

  return (
    <li className="overflow-hidden rounded-3xl bg-white ring-1 ring-sand-200">
      <div className="flex gap-3 p-3">
        <div className="relative h-24 w-28 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-brand-100 to-brand-200 text-brand-700 sm:h-28 sm:w-36">
          {l.coverUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={l.coverUrl} alt="" className="h-full w-full object-cover" />
            : <div className="grid h-full place-items-center opacity-70"><Icon name={categoryIcon(l.category.group, l.category.slug)} size={34} strokeWidth={1.4} /></div>}
        </div>
        <div className="min-w-0 flex-1 py-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${statusTone[l.status] ?? 'bg-sand-100'}`}>{label('listingStatus', l.status, locale)}</span>
            {l.verifiedOnSite && <span className="inline-flex items-center gap-0.5 rounded-full bg-verified/10 px-2 py-0.5 text-[11px] font-medium text-verified"><Icon name="verified" size={12} />{t.verifiedBadge}</span>}
            <span className="text-[11.5px] text-muted" dir="ltr">{l.ref}</span>
          </div>
          <p className="mt-1.5 line-clamp-1 font-semibold">{l.title || `${locale === 'ar' ? l.category.nameAr : l.category.nameEn} · ${label('purpose', l.purpose, locale)}`}</p>
          <p className="text-[15px] font-bold text-brand-900">{l.price ? formatPriceFull(l.price, locale, l.pricePeriod as never) : <span className="font-normal text-muted">{t.noPrice}</span>}</p>
          <p className="mt-0.5 truncate text-[12.5px] text-muted">
            {locale === 'ar' ? l.areaAr : l.areaEn}{l.status === 'active' ? ` · ${t.stats(l.viewsCount, l.leadsCount)}` : ` · ${l.photoCount} 📷`}
          </p>
        </div>
      </div>
      {l.reviewNote && ['changes_requested', 'rejected'].includes(l.status) && (
        <p className="mx-3 mb-2 rounded-xl bg-promo/15 px-3 py-2 text-[13px]"><b>{t.reviewNote}</b> {l.reviewNote}</p>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t border-sand-100 px-2 py-1.5">
        {editable && (
          <Link href={`/${locale}/add?id=${l.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand-700 px-3.5 text-[13px] font-semibold text-white">
            <Icon name="edit" size={15} />{t.continueEditing}
          </Link>
        )}
        {['active', 'sold', 'rented'].includes(l.status) && (
          <Link href={`/${locale}/listing/${l.ref}`} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium hover:bg-sand-100">
            <Icon name="eye" size={15} />{t.view}
          </Link>
        )}
        {actions.map((x) => (
          <button key={x.a} type="button" onClick={() => onAction(x.a)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ${x.danger ? 'text-red-600 hover:bg-red-50' : 'hover:bg-sand-100'}`}>
            <Icon name={x.icon} size={15} />{x.label}
          </button>
        ))}
      </div>
    </li>
  );
}
