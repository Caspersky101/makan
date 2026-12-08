'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatEgPhone, label, type Locale } from '@makan/shared';
import { useAuth } from '@/lib/auth';
import { getPublishDict } from '@/lib/i18n-publish';
import { getDict } from '@/lib/i18n';
import { Icon } from './icons';
import { useNotifications } from '@/lib/notifications';
import { getEngagementDict } from '@/lib/i18n-engagement';

/** "Add your unit" call to action. Signed-out users go through sign-in first. */
export function AddUnitButton({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  const t = getDict(locale);
  const { status } = useAuth();
  const href = status === 'user' ? `/${locale}/add` : `/${locale}/login?next=${encodeURIComponent(`/${locale}/add`)}`;
  return (
    <Link href={href} className={`inline-flex h-10 items-center gap-1.5 rounded-full bg-ink font-semibold text-white shadow-sm transition hover:bg-brand-600 ${compact ? 'w-10 justify-center' : 'px-4 text-sm'}`} aria-label={t.addListing}>
      <Icon name="plus" size={18} />{!compact && t.addListing}
    </Link>
  );
}

export function UserMenu({ locale }: { locale: Locale }) {
  const t = getPublishDict(locale);
  const { status, me, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const router = useRouter();
  const unread = useNotifications().data?.unread ?? 0;
  const te = getEngagementDict(locale);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (status === 'loading') return <span className="h-10 w-10 animate-pulse rounded-full bg-sand-100" />;
  if (status === 'anon' || !me) {
    return (
      <Link href={`/${locale}/login?next=${encodeURIComponent(path)}`} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-sand-200 bg-white px-3.5 text-sm font-medium hover:border-brand-500">
        <Icon name="user" size={18} /><span className="hidden sm:inline">{t.signIn}</span>
      </Link>
    );
  }
  const initial = (me.name || '؟').trim().charAt(0);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t.account}
        className="relative grid h-10 w-10 place-items-center rounded-full bg-ink text-[15px] font-semibold text-white ring-2 ring-white hover:ring-sand-300">
        {initial}
        {unread > 0 && <span className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] text-white ring-2 ring-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute end-0 top-12 z-40 w-64 overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-xl">
          <div className="border-b border-sand-100 px-4 py-3">
            <p className="truncate font-semibold">{me.name || formatEgPhone(me.phone)}</p>
            <p className="truncate text-xs text-muted">
              {me.accountType ? label('accountType', me.accountType, locale) : ''}{me.organization ? ` · ${me.organization.name}` : ''}
            </p>
            <p className="mt-0.5 text-xs text-muted" dir="ltr">{formatEgPhone(me.phone)}</p>
          </div>
          <Link href={`/${locale}/account/notifications`} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[14px] hover:bg-sand-50">
            <Icon name="bell" size={18} />{te.notifications}
            {unread > 0 && <span className="ms-auto rounded-full bg-accent px-2 text-[11px] text-white">{unread}</span>}
          </Link>
          <Link href={`/${locale}/account/listings`} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[14px] hover:bg-sand-50">
            <Icon name="list" size={18} />{t.myListings}
          </Link>
          <Link href={`/${locale}/account/favorites`} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[14px] hover:bg-sand-50">
            <Icon name="heart" size={18} />{te.favorites}
          </Link>
          <Link href={`/${locale}/account/searches`} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[14px] hover:bg-sand-50">
            <Icon name="bookmark" size={18} />{te.searches}
          </Link>
          {['moderator', 'admin', 'super_admin'].includes(me.role) && (
            <Link href={`/${locale}/admin`} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[14px] hover:bg-sand-50">
              <Icon name="verified" size={18} />{locale === 'ar' ? 'لوحة الإدارة' : 'Admin'}
            </Link>
          )}
          <Link href={`/${locale}/add`} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[14px] hover:bg-sand-50">
            <Icon name="plus" size={18} />{getDict(locale).addListing}
          </Link>
          <button type="button" onClick={async () => { setOpen(false); await signOut(); router.refresh(); }}
            className="flex w-full items-center gap-2.5 border-t border-sand-100 px-4 py-3 text-[14px] text-red-600 hover:bg-red-50">
            <Icon name="logout" size={18} />{t.signOut}
          </button>
        </div>
      )}
    </div>
  );
}
