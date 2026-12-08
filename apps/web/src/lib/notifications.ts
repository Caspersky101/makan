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
    listing_broker_review: 'إعلانك رجع للمراجعة',
    account_marked_broker: 'حسابك اتسجل كوسيط عقاري',
    account_broker_cleared: 'حسابك رجع حساب مالك',
  },
  en: {
    listing_active: 'Your listing is live', listing_changes_requested: 'Your listing needs changes',
    listing_rejected: 'Your listing was rejected', listing_expired: 'Your listing expired (90 days)',
    saved_search_matches: 'New listings for your search',
    listing_broker_review: 'Your listing is back in review',
    account_marked_broker: 'Your account was registered as a broker',
    account_broker_cleared: 'Your account is an owner account again',
  },
} as Record<Locale, Record<string, string>>;

/** Heading and body lines for a notification. */
export function describeNotification(n: NotificationItem, locale: Locale) {
  const title = titles[locale][n.type] ?? n.type;
  if (n.type === 'saved_search_matches') {
    const c = Number(n.payload.count ?? 0);
    return { title, lines: [locale === 'ar' ? `${c} إعلان جديد في «${n.payload.title}»` : `${c} new in “${n.payload.title}”`] };
  }
  if (n.type === 'listing_broker_review') {
    return { title, lines: [locale === 'ar'
      ? `أكتر من شخص كلّموا على «${n.payload.title ?? n.payload.ref}» وقالوا إن اللي ردّ سمسار. فريق المراجعة هيبص عليه ويرجعلك.`
      : `Several people who contacted about “${n.payload.title ?? n.payload.ref}” said a broker answered. Our team will review it and get back to you.`] };
  }
  if (n.type === 'account_marked_broker') {
    return { title, lines: [locale === 'ar'
      ? 'مكان دلوقتي للملاك بس، فإعلاناتك اتشالت ومش هتقدر تنشر لحد ما باقات الوسطاء تفتح. لو ده غلط وإنت المالك، كلّمنا.'
      : 'Makan is owners-only for now, so your listings were taken down and you cannot publish until broker packages open. If you are the owner, contact us.'] };
  }
  if (n.type === 'account_broker_cleared') {
    return { title, lines: [locale === 'ar' ? 'تقدر تنشر إعلاناتك تاني.' : 'You can publish your listings again.'] };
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
