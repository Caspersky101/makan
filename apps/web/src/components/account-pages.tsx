'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { FavoritesResponse, Locale, NotificationItem, SavedSearch } from '@makan/shared';
import { ApiProblem, useAuth } from '@/lib/auth';
import { getEngagementDict } from '@/lib/i18n-engagement';
import { describeNotification, notificationHref, useNotifications } from '@/lib/notifications';
import { filtersToPageParams } from '@/lib/search-state';
import { ListingCard } from './listing-card';
import { Icon } from './icons';
import { Spinner, TopBar } from './ui';
import { AddUnitButton, UserMenu } from './user-menu';

/** Signed-in page frame: sends visitors to sign in and back. */
function AccountFrame({ locale, path, title, sub, children }: { locale: Locale; path: string; title: string; sub?: string; children: React.ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'anon') router.replace(`/${locale}/login?next=${encodeURIComponent(`/${locale}/account/${path}`)}`);
  }, [status, locale, path, router]);
  return (
    <div className="min-h-dvh">
      <TopBar locale={locale} right={<><AddUnitButton locale={locale} compact /><UserMenu locale={locale} /></>} />
      <main className="mx-auto max-w-5xl px-4 pb-16 pt-6">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {sub && <p className="mt-1 text-muted">{sub}</p>}
        {status === 'user' ? children : <Spinner />}
      </main>
    </div>
  );
}

const Empty = ({ icon, text }: { icon: string; text: string }) => (
  <div className="mt-8 rounded-3xl bg-white p-10 text-center shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
    <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-sand-100"><Icon name={icon} size={26} /></div>
    <p className="mx-auto mt-4 max-w-sm text-[15px]">{text}</p>
  </div>
);

export function FavoritesPage({ locale }: { locale: Locale }) {
  const t = getEngagementDict(locale);
  const { status, authFetch } = useAuth();
  const [data, setData] = useState<FavoritesResponse | null>(null);
  useEffect(() => {
    if (status === 'user') void authFetch<FavoritesResponse>(`/v1/me/favorites?locale=${locale}`).then(setData).catch(() => setData({ items: [], unavailable: 0 }));
  }, [status, authFetch, locale]);
  return (
    <AccountFrame locale={locale} path="favorites" title={t.favorites} sub={t.favoritesSub}>
      {!data ? <Spinner /> : (
        <>
          {data.unavailable > 0 && <p className="mt-4 rounded-2xl bg-sand-100 px-4 py-2.5 text-[13.5px]">{t.unavailable(data.unavailable)}</p>}
          {data.items.length === 0 ? <Empty icon="heart" text={t.favoritesEmpty} /> : (
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {data.items.map((c) => <ListingCard key={c.ref} card={c} locale={locale} />)}
            </div>
          )}
        </>
      )}
    </AccountFrame>
  );
}

export function SearchesPage({ locale }: { locale: Locale }) {
  const t = getEngagementDict(locale);
  const { status, authFetch } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<SavedSearch[] | null>(null);
  const load = useCallback(() => authFetch<SavedSearch[]>('/v1/me/saved-searches').then(setItems).catch(() => setItems([])), [authFetch]);
  useEffect(() => { if (status === 'user') void load(); }, [status, load]);

  const patch = async (s: SavedSearch, body: Record<string, unknown>) => {
    const r = await authFetch<SavedSearch>(`/v1/me/saved-searches/${s.id}`, { method: 'PATCH', body: JSON.stringify(body) }).catch(() => null);
    if (r) setItems((xs) => xs?.map((x) => (x.id === s.id ? r : x)) ?? null);
  };
  const open = async (s: SavedSearch) => {
    if (s.newSince) await patch(s, { seen: true });
    router.push(`/${locale}?${filtersToPageParams(s.filters)}`);
  };
  const remove = async (s: SavedSearch) => {
    if (!window.confirm(t.confirmDelete)) return;
    await authFetch(`/v1/me/saved-searches/${s.id}`, { method: 'DELETE' }).catch(() => {});
    setItems((xs) => xs?.filter((x) => x.id !== s.id) ?? null);
  };

  return (
    <AccountFrame locale={locale} path="searches" title={t.searches} sub={t.searchesSub}>
      {!items ? <Spinner /> : items.length === 0 ? <Empty icon="bookmark" text={t.searchesEmpty} /> : (
        <ul className="mt-5 space-y-3">
          {items.map((s) => (
            <li key={s.id} className="rounded-3xl bg-white p-4 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void open(s)} className="me-auto text-start">
                  <span className="block font-semibold">{s.name}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-[13px] text-muted">
                    {t.matches(s.total)}
                    {s.newSince > 0 && <span className="rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-semibold text-white">{t.newCount(s.newSince)}</span>}
                  </span>
                </button>
                <label className="flex items-center gap-1.5 text-[13px] text-muted">
                  <Icon name="bell" size={16} />
                  <span className="sr-only">{t.notifyLabel}</span>
                  <select value={s.notify} onChange={(e) => void patch(s, { notify: e.target.value })}
                    className="h-9 rounded-full border border-sand-200 bg-white px-3 text-[13px] text-ink outline-none">
                    {Object.entries(t.notify).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <button type="button" onClick={() => void open(s)} className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-[13px] font-semibold text-white">{t.open}</button>
                <button type="button" onClick={() => void remove(s)} aria-label={t.delete} className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-sand-100 hover:text-red-600"><Icon name="trash" size={16} /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AccountFrame>
  );
}

export function NotificationsPage({ locale }: { locale: Locale }) {
  const t = getEngagementDict(locale);
  const { data, markRead } = useNotifications();
  const router = useRouter();
  const go = (n: NotificationItem) => { if (!n.read) void markRead([n.id]); router.push(notificationHref(n, locale)); };
  return (
    <AccountFrame locale={locale} path="notifications" title={t.notifications}>
      {!data ? <Spinner /> : data.items.length === 0 ? <Empty icon="bell" text={t.notificationsEmpty} /> : (
        <>
          {data.unread > 0 && (
            <div className="mt-3 flex justify-end"><button type="button" onClick={() => void markRead()} className="text-[13px] text-muted hover:text-ink">{t.markAllRead}</button></div>
          )}
          <ul className="mt-3 divide-y divide-sand-100 rounded-3xl bg-white shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
            {data.items.map((n) => {
              const d = describeNotification(n, locale);
              return (
                <li key={n.id}>
                  <button type="button" onClick={() => go(n)} className="flex w-full gap-3 px-4 py-3.5 text-start hover:bg-sand-50">
                    <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.read ? 'bg-sand-200' : 'bg-accent'}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[14.5px] ${n.read ? '' : 'font-semibold'}`}>{d.title}</span>
                      {n.payload.title && n.type !== 'saved_search_matches' && <span className="block truncate text-[13px] text-muted">{n.payload.title}{n.payload.ref ? ` · ${n.payload.ref}` : ''}</span>}
                      {d.lines.map((x) => <span key={x} className="block text-[13px] text-ink/80">{x}</span>)}
                      <span className="mt-0.5 block text-[12px] text-muted">{new Date(n.createdAt).toLocaleString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </AccountFrame>
  );
}

/** "Save search" from the map: name it, pick alert frequency. */
export function SaveSearchDialog({ locale, defaultName, filters, onClose, defaultNotify = 'daily' }: {
  locale: Locale; defaultName: string; filters: Record<string, unknown>; onClose: (saved: boolean) => void;
  defaultNotify?: 'instant' | 'daily' | 'off';
}) {
  const t = getEngagementDict(locale);
  const { authFetch } = useAuth();
  const [name, setName] = useState(defaultName);
  const [notify, setNotify] = useState<'instant' | 'daily' | 'off'>(defaultNotify);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await authFetch('/v1/me/saved-searches', { method: 'POST', body: JSON.stringify({ name: name.trim() || defaultName, filters, notify }) });
      onClose(true);
    } catch (e) {
      setErr(e instanceof ApiProblem && e.body.error === 'too_many_saved_searches' ? t.tooMany(Number(e.body.max ?? 20)) : t.error);
    } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center" onClick={() => onClose(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="save-search-title" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem]">
        <h2 id="save-search-title" className="text-lg font-semibold">{t.saveTitle}</h2>
        <p className="mt-1 text-[13px] text-muted">{t.saveSub}</p>
        <label className="mt-4 block text-[13px] text-muted">{t.name}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
            className="mt-1 h-12 w-full rounded-2xl border border-sand-200 px-3.5 text-[15px] text-ink outline-none focus:border-ink" />
        </label>
        <fieldset className="mt-4">
          <legend className="text-[13px] text-muted">{t.notifyLabel}</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {(['instant', 'daily', 'off'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={notify === k} onClick={() => setNotify(k)}
                className={`h-10 rounded-full border px-4 text-[13.5px] ${notify === k ? 'border-ink bg-ink text-white' : 'border-sand-200'}`}>{t.notify[k]}</button>
            ))}
          </div>
        </fieldset>
        {err && <p className="mt-3 text-[13px] text-red-600">{err}</p>}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={() => void save()} disabled={busy} className="h-12 flex-1 rounded-full bg-ink font-semibold text-white disabled:opacity-50">{t.save}</button>
          <button type="button" onClick={() => onClose(false)} className="h-12 rounded-full border border-sand-300 px-5">{t.cancel}</button>
        </div>
      </div>
    </div>
  );
}
