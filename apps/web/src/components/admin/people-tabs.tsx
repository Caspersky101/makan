'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatEgPhone, label, REPORT_REASON_LABELS, type Locale } from '@makan/shared';
import { ApiProblem, useAuth } from '@/lib/auth';
import { adminError, getAdminDict } from '@/lib/i18n-admin';
import { inputCls, Spinner } from '../ui';
import { ago } from './review-tab';

interface ReportRow {
  id: string; reason: string; details: string | null; status: string; createdAt: string; handledAt: string | null;
  listing: { id: string; ref: string; title: string; status: string }; openOnListing: number; reporter: string | null; handler: string | null;
}

export function ReportsTab({ locale, openListing }: { locale: Locale; openListing: (id: string) => void }) {
  const t = getAdminDict(locale);
  const { authFetch } = useAuth();
  const [status, setStatus] = useState('open');
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => authFetch<{ items: ReportRow[] }>(`/v1/admin/reports?status=${status}&limit=100`).then((r) => setRows(r.items)).catch(() => setRows([])), [authFetch, status]);
  useEffect(() => { setRows(null); void load(); }, [load]);

  const close = async (r: ReportRow, action: 'resolve' | 'dismiss') => {
    setErr(null);
    try {
      await authFetch(`/v1/admin/reports/${r.id}`, { method: 'POST', body: JSON.stringify({ action, allOnListing: true }) });
      await load();
    } catch (e) { setErr(adminError(t, e instanceof ApiProblem ? e.body.error : undefined)); }
  };

  return (
    <div className="max-w-3xl">
      <div className="flex gap-2">
        {['open', 'resolved', 'dismissed'].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}
            className={`h-9 rounded-full border px-4 text-[13.5px] ${status === s ? 'border-brand-700 bg-brand-700 text-white' : 'border-sand-200 bg-white'}`}>{t.reportStatus[s]}</button>
        ))}
      </div>
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="mt-8 text-center text-muted">{t.empty}</p> : (
        <ul className="mt-4 space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-2xl bg-white p-4 ring-1 ring-sand-200">
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700">{REPORT_REASON_LABELS[r.reason as keyof typeof REPORT_REASON_LABELS]?.[locale] ?? r.reason}</span>
                <span>{ago(r.createdAt, locale)}</span>
                {r.reporter && <span>· {t.reportedBy} {r.reporter}</span>}
                {r.openOnListing > 1 && <span className="font-semibold text-red-700">· {t.onListing(r.openOnListing)}</span>}
              </div>
              {r.details && <p className="mt-2 text-[14px]">“{r.details}”</p>}
              <p className="mt-2 text-[13.5px]"><span dir="ltr" className="font-mono text-muted">{r.listing.ref}</span> · {r.listing.title} · <span className="text-muted">{label('listingStatus', r.listing.status, locale)}</span></p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => openListing(r.listing.id)} className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-white">{t.openListing}</button>
                {r.status === 'open' && <>
                  <button type="button" onClick={() => void close(r, 'resolve')} className="h-9 rounded-full border border-sand-300 bg-white px-4 text-[13px]">{t.resolve}</button>
                  <button type="button" onClick={() => void close(r, 'dismiss')} className="h-9 rounded-full border border-sand-200 bg-white px-4 text-[13px] text-muted">{t.dismiss}</button>
                </>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface UserRow {
  id: string; name: string; phone: string; role: string; status: string; isDemo: boolean; createdAt: string; accountType: string;
  listings: number; activeListings: number; reportsAgainst: number;
}

export function UsersTab({ locale, isAdmin, myRole }: { locale: Locale; isAdmin: boolean; myRole: string }) {
  const t = getAdminDict(locale);
  const { authFetch, me } = useAuth();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => authFetch<UserRow[]>(`/v1/admin/users?limit=50${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`).then(setRows).catch(() => setRows([])), [authFetch, q]);
  useEffect(() => { const h = setTimeout(() => void load(), 250); return () => clearTimeout(h); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try { await fn(); await load(); } catch (e) { setErr(adminError(t, e instanceof ApiProblem ? e.body.error : undefined)); }
  };
  const setStatus = (u: UserRow, status: string) => {
    const reason = window.prompt(t.reasonPrompt);
    if (!reason || reason.trim().length < 3) return;
    void run(() => authFetch(`/v1/admin/users/${u.id}/status`, { method: 'POST', body: JSON.stringify({ status, reason: reason.trim() }) }));
  };
  const setBroker = (u: UserRow, broker: boolean) => {
    const reason = window.prompt(broker ? t.brokerConfirm : t.reasonPrompt);
    if (!reason || reason.trim().length < 3) return;
    void run(() => authFetch(`/v1/admin/users/${u.id}/broker`, { method: 'POST', body: JSON.stringify({ broker, reason: reason.trim() }) }));
  };
  const setRole = (u: UserRow, role: string) => void run(() => authFetch(`/v1/admin/users/${u.id}/role`, { method: 'POST', body: JSON.stringify({ role }) }));
  const tone: Record<string, string> = { active: 'bg-verified/10 text-verified', suspended: 'bg-promo/20 text-ink', banned: 'bg-red-50 text-red-700' };

  return (
    <div className="max-w-3xl">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.usersSearch} aria-label={t.usersSearch} className={`${inputCls} h-10`} />
      {!isAdmin && <p className="mt-2 text-[12.5px] text-muted">{t.adminOnly}: {t.suspend} · {t.ban} · {t.makeModerator}</p>}
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="mt-8 text-center text-muted">{t.empty}</p> : (
        <ul className="mt-4 divide-y divide-sand-100 rounded-2xl bg-white ring-1 ring-sand-200">
          {rows.map((u) => {
            const self = u.id === me?.id;
            const staffTarget = u.role !== 'user';
            const canAct = isAdmin && !self && (!staffTarget || myRole === 'super_admin');
            return (
              <li key={u.id} className="flex flex-wrap items-center gap-3 p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{u.name || '—'}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${tone[u.status]}`}>{t.userStatus[u.status]}</span>
                    {u.role !== 'user' && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] text-brand-800">{t.role[u.role]}</span>}
                    {u.accountType === 'broker' && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">{t.brokerBadge}</span>}
                    {u.isDemo && <span className="rounded-full bg-sand-100 px-2 py-0.5 text-[11px]">demo</span>}
                  </p>
                  <p className="text-[12.5px] text-muted"><span dir="ltr">{formatEgPhone(u.phone)}</span> · {t.listingsCount(u.listings, u.activeListings)}{u.reportsAgainst ? ` · ${t.reportsAgainst(u.reportsAgainst)}` : ''}</p>
                </div>
                {!self && u.role === 'user' && (
                  // Moderators can do this too: it is the everyday call on a broker posing as an owner.
                  <button type="button" onClick={() => setBroker(u, u.accountType !== 'broker')}
                    className={`h-8 rounded-full border px-3 text-[12.5px] ${u.accountType === 'broker' ? 'border-sand-300' : 'border-red-200 text-red-700'}`}>
                    {u.accountType === 'broker' ? t.clearBroker : t.markBroker}
                  </button>
                )}
                {canAct && (
                  <div className="flex flex-wrap gap-1.5">
                    {u.status === 'active' ? <>
                      <button type="button" onClick={() => setStatus(u, 'suspended')} className="h-8 rounded-full border border-sand-300 px-3 text-[12.5px]">{t.suspend}</button>
                      <button type="button" onClick={() => setStatus(u, 'banned')} className="h-8 rounded-full border border-red-200 px-3 text-[12.5px] text-red-700">{t.ban}</button>
                    </> : <button type="button" onClick={() => setStatus(u, 'active')} className="h-8 rounded-full border border-sand-300 px-3 text-[12.5px]">{t.activate}</button>}
                    {u.role === 'user' && u.status === 'active' && <button type="button" onClick={() => setRole(u, 'moderator')} className="h-8 rounded-full border border-sand-200 px-3 text-[12.5px]">{t.makeModerator}</button>}
                    {u.role === 'moderator' && <button type="button" onClick={() => setRole(u, 'user')} className="h-8 rounded-full border border-sand-200 px-3 text-[12.5px]">{t.removeRole}</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface AreaRow { id: string; parentId: string | null; level: string; nameAr: string; nameEn: string; launched: boolean; launchedByParent: boolean; listingCount: number }

export function AreasTab({ locale, isAdmin }: { locale: Locale; isAdmin: boolean }) {
  const t = getAdminDict(locale);
  const { authFetch } = useAuth();
  const [rows, setRows] = useState<AreaRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(true);

  const load = useCallback(() => authFetch<AreaRow[]>('/v1/admin/areas').then(setRows).catch(() => setRows([])), [authFetch]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (a: AreaRow) => {
    setErr(null);
    try {
      await authFetch(`/v1/admin/areas/${a.id}`, { method: 'PATCH', body: JSON.stringify({ launched: !a.launched }) });
      await load();
    } catch (e) { setErr(adminError(t, e instanceof ApiProblem ? e.body.error : undefined)); }
  };

  // Governorates with their cities and districts; "open only" keeps branches that have something open.
  const tree = useMemo(() => {
    if (!rows) return [];
    const kids = new Map<string | null, AreaRow[]>();
    for (const r of rows) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r]);
    const ids = new Set(rows.map((r) => r.id));
    const roots = rows.filter((r) => !r.parentId || !ids.has(r.parentId));
    const out: Array<{ row: AreaRow; depth: number }> = [];
    const anyOpen = (r: AreaRow): boolean => r.launched || r.launchedByParent || (kids.get(r.id) ?? []).some(anyOpen);
    const walk = (r: AreaRow, depth: number) => {
      if (onlyOpen && !anyOpen(r)) return;
      out.push({ row: r, depth });
      for (const k of kids.get(r.id) ?? []) walk(k, depth + 1);
    };
    roots.forEach((r) => walk(r, 0));
    return out;
  }, [rows, onlyOpen]);

  return (
    <div className="max-w-3xl">
      <p className="text-[14px] text-muted">{t.areasSub}</p>
      <label className="mt-3 flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="accent-brand-700" />{t.launched}
      </label>
      {!isAdmin && <p className="mt-2 text-[12.5px] text-muted">{t.adminOnly}</p>}
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
      {!rows ? <Spinner /> : (
        <ul className="mt-3 divide-y divide-sand-100 rounded-2xl bg-white ring-1 ring-sand-200">
          {tree.map(({ row: a, depth }) => {
            const open = a.launched || a.launchedByParent;
            return (
              <li key={a.id} className="flex items-center gap-3 px-3.5 py-2.5" style={{ paddingInlineStart: `${14 + depth * 22}px` }}>
                <div className="min-w-0 flex-1">
                  <p className={depth === 0 ? 'font-semibold' : ''}>{locale === 'ar' ? a.nameAr : a.nameEn} <span className="text-[12px] text-muted">· {label('level', a.level, locale)}</span></p>
                  <p className="text-[12px] text-muted">
                    <span className={open ? 'text-verified' : ''}>{a.launched ? t.launched : a.launchedByParent ? t.viaParent : t.closed}</span>
                    {a.listingCount > 0 && ` · ${t.listings(a.listingCount)}`}
                  </p>
                </div>
                {isAdmin && !a.launchedByParent && (
                  <button type="button" onClick={() => void toggle(a)}
                    className={`h-8 rounded-full px-3.5 text-[12.5px] font-medium ${a.launched ? 'border border-red-200 text-red-700' : 'bg-brand-700 text-white'}`}>
                    {a.launched ? t.close : t.open}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
