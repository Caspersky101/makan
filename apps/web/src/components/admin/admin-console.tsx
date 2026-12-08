'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { AdminStats, Locale } from '@makan/shared';
import { useAuth } from '@/lib/auth';
import { getAdminDict } from '@/lib/i18n-admin';
import { Spinner, TopBar } from '../ui';
import { UserMenu } from '../user-menu';
import { ReviewTab } from './review-tab';
import { AreasTab, ReportsTab, UsersTab } from './people-tabs';

const STAFF = ['moderator', 'admin', 'super_admin'];
const TABS = ['dashboard', 'review', 'reports', 'users', 'areas'] as const;
type Tab = (typeof TABS)[number];

export function AdminConsole({ locale }: { locale: Locale }) {
  const t = getAdminDict(locale);
  const router = useRouter();
  const params = useSearchParams();
  const { status, me } = useAuth();
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'dashboard';
  // A listing opened from elsewhere (a report, a link): ?tab=review&listing=<id>
  const listing = params.get('listing');

  useEffect(() => {
    if (status === 'anon') router.replace(`/${locale}/login?next=${encodeURIComponent(`/${locale}/admin`)}`);
  }, [status, locale, router]);

  const go = (next: Tab, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ tab: next, ...extra });
    router.push(`/${locale}/admin?${q}`, { scroll: false });
  };

  if (status !== 'user' || !me) return <><TopBar locale={locale} title={t.title} /><Spinner /></>;
  if (!STAFF.includes(me.role)) {
    return (
      <div className="min-h-dvh bg-sand-50">
        <TopBar locale={locale} title={t.title} right={<UserMenu locale={locale} />} />
        <main className="mx-auto max-w-md px-5 pt-16 text-center">
          <p className="text-lg font-semibold">{t.notAllowed}</p>
          <Link href={`/${locale}`} className="mt-4 inline-block text-brand-700">{t.backHome}</Link>
        </main>
      </div>
    );
  }
  const isAdmin = me.role === 'admin' || me.role === 'super_admin';

  return (
    <div className="min-h-dvh bg-sand-50">
      <TopBar locale={locale} title={t.title} right={<UserMenu locale={locale} />} />
      <nav className="sticky top-14 z-20 border-b border-sand-200 bg-white" aria-label={t.title}>
        <div className="no-scrollbar mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4">
          {TABS.map((k) => (
            <button key={k} type="button" onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}
              className={`h-11 shrink-0 border-b-2 px-3.5 text-[14px] font-medium ${tab === k ? 'border-brand-700 text-brand-800' : 'border-transparent text-muted hover:text-ink'}`}>
              {t.tabs[k]}
            </button>
          ))}
        </div>
      </nav>
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-5">
        {tab === 'dashboard' && <Dashboard locale={locale} onReview={() => go('review')} onReports={() => go('reports')} />}
        {tab === 'review' && <ReviewTab locale={locale} initialId={listing} />}
        {tab === 'reports' && <ReportsTab locale={locale} openListing={(id) => go('review', { listing: id })} />}
        {tab === 'users' && <UsersTab locale={locale} isAdmin={isAdmin} myRole={me.role} />}
        {tab === 'areas' && <AreasTab locale={locale} isAdmin={isAdmin} />}
      </main>
    </div>
  );
}

function Dashboard({ locale, onReview, onReports }: { locale: Locale; onReview: () => void; onReports: () => void }) {
  const t = getAdminDict(locale);
  const { authFetch } = useAuth();
  const [s, setS] = useState<AdminStats | null>(null);
  useEffect(() => { void authFetch<AdminStats>('/v1/admin/stats').then(setS).catch(() => {}); }, [authFetch]);
  if (!s) return <Spinner />;
  const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US'));
  const tiles: Array<[keyof AdminStats, (() => void)?, boolean?]> = [
    ['pendingReview', onReview, s.pendingReview > 0], ['oldestPendingHours', onReview, (s.oldestPendingHours ?? 0) > 24],
    ['openReports', onReports, s.openReports > 0], ['activeListings'],
    ['newListings7d'], ['approved7d'], ['rejected7d'], ['newUsers7d'],
  ];
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([k, onClick, hot]) => {
          const body = (
            <>
              <span className="block text-[13px] text-muted">{t.stats[k]}</span>
              <span className={`mt-1 block text-3xl font-bold tabular-nums ${hot ? 'text-brand-700' : ''}`}>{fmt(s[k] as number | null)}</span>
            </>
          );
          return onClick
            ? <button key={k} type="button" onClick={onClick} className="rounded-2xl bg-white p-4 text-start ring-1 ring-sand-200 transition hover:ring-brand-300">{body}</button>
            : <div key={k} className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">{body}</div>;
        })}
      </div>
      {s.pendingReview > 0 && (
        <button type="button" onClick={onReview} className="mt-5 inline-flex h-11 items-center rounded-full bg-brand-700 px-6 font-semibold text-white hover:bg-brand-600">
          {t.goReview} ({fmt(s.pendingReview)})
        </button>
      )}
    </div>
  );
}
