'use client';

import { useCallback, useEffect, useState } from 'react';
import { REVIEW_REASONS, type Locale, type NotificationItem } from '@makan/shared';
import { useAuth } from './auth';

export interface NotificationsState { unread: number; items: NotificationItem[] }

/** The signed-in user's latest notifications. `markRead()` with no ids marks all. */
export function useNotifications() {
  const { status, authFetch } = useAuth();
  const [data, setData] = useState<NotificationsState | null>(null);
  const load = useCallback(
    () => authFetch<NotificationsState>('/v1/me/notifications?limit=20').then(setData).catch(() => {}),
    [authFetch],
  );
  useEffect(() => { if (status === 'user') void load(); }, [status, load]);
  const markRead = useCallback(async (ids?: string[]) => {
    setData((d) => d && {
      unread: ids ? Math.max(0, d.unread - d.items.filter((i) => !i.read && ids.includes(i.id)).length) : 0,
      items: d.items.map((i) => (!ids || ids.includes(i.id) ? { ...i, read: true } : i)),
    });
    await authFetch('/v1/me/notifications/read', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) }).catch(() => {});
  }, [authFetch]);
  return { data, reload: load, markRead };
}

const titles = {
  ar: {
    listing_active: 'إعلانك اتنشر', listing_changes_requested: 'إعلانك محتاج تعديل',
    listing_rejected: 'إعلانك اترفض', listing_expired: 'إعلانك خلصت مدته (90 يوم)',
    saved_search_matches: 'إعلانات جديدة في بحثك',
  },
  en: {
    listing_active: 'Your listing is live', listing_changes_requested: 'Your listing needs changes',
    listing_rejected: 'Your listing was rejected', listing_expired: 'Your listing expired (90 days)',
    saved_search_matches: 'New listings for your search',
  },
} as Record<Locale, Record<string, string>>;

/** Heading and body lines for a notification. */
export function describeNotification(n: NotificationItem, locale: Locale) {
  const title = titles[locale][n.type] ?? n.type;
  if (n.type === 'saved_search_matches') {
    const c = Number(n.payload.count ?? 0);
    return { title, lines: [locale === 'ar' ? `${c} إعلان جديد في «${n.payload.title}»` : `${c} new in “${n.payload.title}”`] };
  }
  const lines: string[] = (n.payload.reasons ?? []).map((r) => REVIEW_REASONS[r]?.[locale] ?? String(r));
  if (n.payload.note) lines.push(n.payload.note);
  return { title, lines };
}

/** Where a notification leads. */
export function notificationHref(n: NotificationItem, locale: Locale) {
  if (n.type === 'saved_search_matches') return `/${locale}/account/searches`;
  if (n.type === 'listing_active' && n.payload.ref) return `/${locale}/listing/${n.payload.ref}`;
  return `/${locale}/account/listings`;
}
