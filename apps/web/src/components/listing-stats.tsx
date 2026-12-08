'use client';

import { useEffect, useState } from 'react';
import type { ListingStats, Locale } from '@makan/shared';
import { useAuth } from '@/lib/auth';
import { getNearDict } from '@/lib/i18n-near';
import { getEngagementDict } from '@/lib/i18n-engagement';
import { Spinner } from './ui';

/** Bar colour for the single "views" series (validated against the white card surface). */
const BAR = '#a8324a';

/** Owner statistics for one listing: totals, a comparison with similar listings, and daily views. */
export function ListingStatsPanel({ listingId, locale }: { listingId: string; locale: Locale }) {
  const t = getEngagementDict(locale);
  const tn = getNearDict(locale);
  const { authFetch } = useAuth();
  const [s, setS] = useState<ListingStats | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { void authFetch<ListingStats>(`/v1/me/listings/${listingId}/stats?days=30`).then(setS).catch(() => {}); }, [authFetch, listingId]);
  if (!s) return <div className="py-4"><Spinner /></div>;

  const fmt = (n: number) => n.toLocaleString('en-US');
  const max = Math.max(1, ...s.days.map((d) => d.views));
  const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' });
  const tiles: Array<[string, string, string?]> = [
    [t.views, fmt(s.totals.views), `${s.viewsPerDay} ${t.perDay}`],
    [t.leads, fmt(s.totals.leads), `${t.calls} ${fmt(s.totals.calls)} · ${t.whatsapp} ${fmt(s.totals.whatsapp)}`],
    [t.saves, fmt(s.totals.favorites), s.totals.signScans ? `${tn.signScans} ${fmt(s.totals.signScans)}` : undefined],
  ];
  const H = 120;
  const active = hover != null ? s.days[hover] : null;

  return (
    <div className="space-y-4 px-3 pb-4 pt-2">
      <p className="text-[13px] font-medium text-muted">{t.last30}</p>
      <div className="grid grid-cols-3 gap-2">
        {tiles.map(([k, v, sub]) => (
          <div key={k} className="rounded-2xl bg-sand-50 p-3">
            <p className="text-[12px] text-muted">{k}</p>
            <p className="text-xl font-semibold tabular-nums">{v}</p>
            {sub && <p className="text-[11.5px] text-muted">{sub}</p>}
          </div>
        ))}
      </div>

      {/* daily views: one series, so no legend; hover or focus a day for its numbers */}
      <figure>
        <figcaption className="mb-1 flex h-5 items-center justify-between text-[12.5px]">
          <span className="text-muted">{t.views}</span>
          {active && <span className="tabular-nums">{dayLabel(active.day)} · {fmt(active.views)} {t.views} · {fmt(active.leads)} {t.leads}</span>}
        </figcaption>
        <div className="relative" style={{ height: H }} onMouseLeave={() => setHover(null)}>
          <span className="absolute -top-0.5 end-0 text-[11px] tabular-nums text-muted">{fmt(max)}</span>
          <div className="absolute inset-x-0 bottom-0 border-b border-sand-200" />
          <div className="absolute inset-0 flex items-end gap-[2px]" dir="ltr">
            {s.days.map((d, i) => (
              <button key={d.day} type="button" aria-label={`${dayLabel(d.day)}: ${d.views} ${t.views}, ${d.leads} ${t.leads}`}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                className="flex h-full flex-1 items-end justify-center focus:outline-none">
                <span className="block w-full max-w-[24px] rounded-t-[4px] transition-opacity"
                  style={{ height: d.views ? `${Math.max(3, (d.views / max) * (H - 18))}px` : '0px', background: BAR, opacity: hover == null || hover === i ? 1 : 0.45 }} />
              </button>
            ))}
          </div>
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-muted" dir="ltr">
          <span>{dayLabel(s.days[0]!.day)}</span><span>{dayLabel(s.days.at(-1)!.day)}</span>
        </div>
        <table className="sr-only">
          <caption>{t.views}</caption>
          <tbody>{s.days.map((d) => <tr key={d.day}><th scope="row">{d.day}</th><td>{d.views}</td><td>{d.leads}</td><td>{d.favorites}</td></tr>)}</tbody>
        </table>
      </figure>

      {s.similarMedianViewsPerDay != null && <p className="rounded-2xl bg-sand-50 px-3 py-2.5 text-[13px] leading-6">{t.compare(s.viewsPerDay, s.similarMedianViewsPerDay)}</p>}
      <p className="text-[12px] text-muted">{t.allTime(s.allTime.views, s.allTime.leads, s.allTime.favorites)}{s.allTime.signScans > 0 && ` · ${tn.signScansNote(s.allTime.signScans)}`}</p>
    </div>
  );
}
