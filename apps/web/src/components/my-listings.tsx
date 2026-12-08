'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatPriceFull, label, type Locale, type MyListingSummary, type NotificationItem } from '@makan/shared';
import { ApiProblem, useAuth } from '@/lib/auth';
import { errorText, getPublishDict } from '@/lib/i18n-publish';
import { describeNotification, useNotifications } from '@/lib/notifications';
import { Icon } from './icons';
import { ListingStatsPanel } from './listing-stats';
import { getNearDict } from '@/lib/i18n-near';
import { getEngagementDict } from '@/lib/i18n-engagement';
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
  active: 'bg-verified/10 text-verified', pending_review: 'bg-sand-100 text-ink', draft: 'bg-sand-100 text-ink/70',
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
  const notes = useNotifications();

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
      if (action === 'renew') void notes.reload();
    } catch (e) { setError(errorText(t, e instanceof ApiProblem ? e.body.error ?? undefined : undefined)); }
  }

  if (status !== 'user' || !items) return <><TopBar locale={locale} /><Spinner /></>;

  const counts = Object.fromEntries(Object.entries(TABS).map(([k, st]) => [k, st ? items.filter((i) => st.includes(i.status)).length : items.length]));
  const shown = TABS[tab] ? items.filter((i) => TABS[tab]!.includes(i.status)) : items;

  return (
    <div className="min-h-dvh">
      <TopBar locale={locale} right={<><AddUnitButton locale={locale} compact /><UserMenu locale={locale} /></>} />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
        <h1 className="text-2xl font-bold">{t.myListings}</h1>
        <p className="mt-1 text-muted">{t.myListingsSub}</p>

        <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4">
          {Object.keys(TABS).map((k) => (
            <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[13.5px] ${tab === k ? 'border-ink bg-ink text-white' : 'border-transparent bg-white'}`}>
              {t.tabs[k]}<span className={`rounded-full px-1.5 text-[11px] ${tab === k ? 'bg-white/20' : 'bg-sand-100'}`}>{counts[k]}</span>
            </button>
          ))}
        </div>

        {notes.data && notes.data.items.some((n) => !n.read && n.type.startsWith('listing_')) && (
          <Notifications locale={locale} items={notes.data.items.filter((n) => !n.read && n.type.startsWith('listing_'))} onRead={(ids) => void notes.markRead(ids)} onOpen={(id) => { const l = items.find((i) => i.id === id); if (l) setTab(TABS.review!.includes(l.status) ? 'review' : TABS.live!.includes(l.status) ? 'live' : 'inactive'); }} />
        )}

        {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {shown.length === 0 ? (
          <div className="mt-10 rounded-3xl bg-white p-10 text-center shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-sand-100 text-ink"><Icon name="pin" size={28} /></div>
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
  const te = getEngagementDict(locale);
  const tn = getNearDict(locale);
  const [stats, setStats] = useState(false);
  const hasStats = ['active', 'paused', 'sold', 'rented', 'expired'].includes(l.status);
  const editable = ['draft', 'changes_requested', 'rejected'].includes(l.status);
  const actions: Array<{ a: string; label: string; icon: string; danger?: boolean }> = [];
  if (l.status === 'active') actions.push({ a: 'pause', label: t.pause, icon: 'pause' }, { a: l.purpose === 'sale' ? 'mark_sold' : 'mark_rented', label: l.purpose === 'sale' ? t.markSold : t.markRented, icon: 'check' });
  if (l.status === 'paused') actions.push({ a: 'resume', label: t.resume, icon: 'play' }, { a: 'edit', label: t.edit, icon: 'edit' });
  if (l.status === 'expired') actions.push({ a: 'renew', label: t.renew, icon: 'play' }, { a: 'edit', label: t.edit, icon: 'edit' });
  if (l.status === 'pending_review') actions.push({ a: 'withdraw', label: t.withdraw, icon: 'edit' });
  if (l.status === 'draft') actions.push({ a: 'delete', label: t.delete, icon: 'trash', danger: true });
  else if (l.status !== 'archived') actions.push({ a: 'archive', label: t.archive, icon: 'archive' });

  return (
    <li className="overflow-hidden rounded-3xl bg-white shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
      <div className="flex gap-3 p-3">
        <div className="relative h-24 w-28 shrink-0 overflow-hidden rounded-2xl bg-sand-100 sm:h-28 sm:w-36">
          {l.coverUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={l.coverUrl} alt="" className="h-full w-full object-cover" />
            : <div className="grid h-full place-items-center text-ink/40"><Icon name="camera" size={30} strokeWidth={1.4} /></div>}
        </div>
        <div className="min-w-0 flex-1 py-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${statusTone[l.status] ?? 'bg-sand-100'}`}>{label('listingStatus', l.status, locale)}</span>
            {l.verifiedOnSite && <span className="inline-flex items-center gap-0.5 rounded-full bg-verified/10 px-2 py-0.5 text-[11px] font-medium text-verified"><Icon name="verified" size={12} />{t.verifiedBadge}</span>}
            <span className="text-[11.5px] text-muted" dir="ltr">{l.ref}</span>
          </div>
          <p className="mt-1.5 line-clamp-1 font-semibold">{l.title || `${locale === 'ar' ? l.category.nameAr : l.category.nameEn} · ${label('purpose', l.purpose, locale)}`}</p>
          <p className="text-[15px] font-bold">{l.price ? formatPriceFull(l.price, locale, l.pricePeriod as never) : <span className="font-normal text-muted">{t.noPrice}</span>}</p>
          <p className="mt-0.5 truncate text-[12.5px] text-muted">
            {locale === 'ar' ? l.areaAr : l.areaEn}{l.status === 'active' ? ` · ${t.stats(l.viewsCount, l.leadsCount)}` : ` · ${l.photoCount} 📷`}
          </p>
        </div>
      </div>
      {l.status === 'expired' && <p className="mx-3 mb-2 rounded-xl bg-sand-100 px-3 py-2 text-[13px]">{t.expiredHint}</p>}
      {l.reviewNote && ['changes_requested', 'rejected'].includes(l.status) && (
        <p className="mx-3 mb-2 rounded-xl bg-promo/15 px-3 py-2 text-[13px]"><b>{t.reviewNote}</b> {l.reviewNote}</p>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t border-sand-100 px-2 py-1.5">
        {editable && (
          <Link href={`/${locale}/add?id=${l.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-semibold text-white">
            <Icon name="edit" size={15} />{t.continueEditing}
          </Link>
        )}
        {hasStats && (
          <button type="button" onClick={() => setStats((x) => !x)} aria-expanded={stats}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ${stats ? 'bg-ink text-white' : 'hover:bg-sand-100'}`}>
            <Icon name="chart" size={15} />{stats ? te.hideStats : te.stats}
          </button>
        )}
        {l.status === 'active' && (
          <Link href={`/${locale}/account/listings/${l.id}/sign`} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium hover:bg-sand-100">
            <Icon name="qr" size={15} />{tn.sign}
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
      {stats && <div className="border-t border-sand-100"><ListingStatsPanel listingId={l.id} locale={locale} /></div>}
    </li>
  );
}

function Notifications({ locale, items, onRead, onOpen }: {
  locale: Locale; items: NotificationItem[]; onRead: (ids?: string[]) => void; onOpen: (listingId: string) => void;
}) {
  const t = getPublishDict(locale);
  const tone: Record<string, string> = { listing_active: 'bg-[#2f6b5a]', listing_changes_requested: 'bg-promo', listing_rejected: 'bg-accent', listing_expired: 'bg-muted' };
  return (
    <section className="mt-5 rounded-3xl bg-white p-4 shadow-[0_4px_18px_rgba(0,0,0,0.04)]" aria-label={t.notifications}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Icon name="alert" size={18} />{t.notifications}<span className="rounded-full bg-accent px-2 text-[12px] text-white">{items.length}</span></h2>
        <button type="button" onClick={() => onRead(items.map((n) => n.id))} className="text-[13px] text-muted hover:text-ink">{t.markAllRead}</button>
      </div>
      <ul className="mt-3 divide-y divide-sand-100">
        {items.map((n) => {
          const d = describeNotification(n, locale);
          return (
            <li key={n.id} className="flex gap-3 py-3">
              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${tone[n.type] ?? 'bg-ink'}`} />
              <div className="min-w-0 flex-1">
                <button type="button" className="text-start" onClick={() => { if (n.payload.listingId) onOpen(n.payload.listingId); onRead([n.id]); }}>
                  <p className="text-[14px] font-semibold">{d.title}</p>
                  {n.payload.title && <p className="truncate text-[13px] text-muted">{n.payload.title}{n.payload.ref ? ` · ${n.payload.ref}` : ''}</p>}
                </button>
                {d.lines.length > 0 && <ul className="mt-1 list-disc ps-5 text-[13px] text-ink/80">{d.lines.map((x) => <li key={x}>{x}</li>)}</ul>}
              </div>
              <button type="button" onClick={() => onRead([n.id])} aria-label={t.markAllRead} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-sand-100"><Icon name="close" size={14} /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
