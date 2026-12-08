'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { REPORT_REASON_LABELS, type Locale } from '@makan/shared';
import { ApiProblem, useAuth } from '@/lib/auth';
import { Icon } from './icons';

type Reason = keyof typeof REPORT_REASON_LABELS;

const text = {
  ar: {
    open: 'بلّغ عن الإعلان', title: 'إيه المشكلة في الإعلان؟', sub: 'البلاغ بيوصل لفريق المراجعة بس، والمعلن مش بيعرف مين بلّغ.',
    details: 'تفاصيل تساعدنا (اختياري)', send: 'ابعت البلاغ', cancel: 'إلغاء', done: 'شكرًا، البلاغ وصل وهنراجعه.',
    already_reported: 'إنت بلّغت عن الإعلان ده قبل كده، وبلاغك لسه بيتراجع.', own_listing: 'مينفعش تبلّغ عن إعلانك.',
    rate_limited: 'بلاغات كتير في وقت قصير. جرّب بعد شوية.', error: 'حصلت مشكلة. جرّب تاني.',
  },
  en: {
    open: 'Report this listing', title: 'What is wrong with this listing?', sub: 'Reports go to the review team only. The advertiser does not see who reported.',
    details: 'Details that help us (optional)', send: 'Send report', cancel: 'Cancel', done: 'Thanks, we got your report and will look into it.',
    already_reported: 'You already reported this listing and it is still being reviewed.', own_listing: 'You cannot report your own listing.',
    rate_limited: 'Too many reports in a short time. Try again later.', error: 'Something went wrong. Try again.',
  },
};

/** Report form for a public listing. Signed-out visitors sign in first. */
export function ReportButton({ refCode, locale }: { refCode: string; locale: Locale }) {
  const t = text[locale];
  const { status, authFetch } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const start = () => {
    if (status !== 'user') return router.push(`/${locale}/login?next=${encodeURIComponent(path)}`);
    setMsg(null); setOpen(true);
  };
  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await authFetch(`/v1/listings/${refCode}/report`, {
        method: 'POST', body: JSON.stringify({ reason, details: details.trim() || undefined }),
      });
      setMsg({ ok: true, text: t.done }); setOpen(false);
    } catch (e) {
      const code = e instanceof ApiProblem ? (e.status === 429 ? 'rate_limited' : e.body.error) : undefined;
      setMsg({ ok: false, text: (code && (t as Record<string, string>)[code]) || t.error });
      if (code === 'already_reported' || code === 'own_listing') setOpen(false);
    } finally { setBusy(false); }
  };

  return (
    <div>
      <button type="button" onClick={start} className="inline-flex items-center gap-1.5 text-[13px] text-muted underline-offset-4 hover:text-ink hover:underline">
        <Icon name="alert" size={15} />{t.open}
      </button>
      {msg && <p role="status" className={`mt-2 rounded-xl px-3 py-2 text-[13px] ${msg.ok ? 'bg-sand-100 text-ink' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="report-title" onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[2rem] bg-white p-5 shadow-2xl sm:rounded-[2rem]">
            <h2 id="report-title" className="text-lg font-semibold">{t.title}</h2>
            <p className="mt-1 text-[13px] text-muted">{t.sub}</p>
            <div className="mt-4 grid gap-1.5" role="radiogroup">
              {(Object.keys(REPORT_REASON_LABELS) as Reason[]).map((r) => (
                <button key={r} type="button" role="radio" aria-checked={reason === r} onClick={() => setReason(r)}
                  className={`flex h-11 items-center justify-between rounded-2xl border px-4 text-start text-[14px] ${reason === r ? 'border-ink bg-ink text-white' : 'border-sand-200 hover:border-sand-300'}`}>
                  {REPORT_REASON_LABELS[r][locale]}
                  {reason === r && <Icon name="check" size={16} />}
                </button>
              ))}
            </div>
            <label className="mt-3 block text-[13px] text-muted">
              {t.details}
              <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={2}
                className="mt-1 w-full rounded-2xl border border-sand-200 px-3.5 py-2.5 text-[14px] text-ink outline-none focus:border-ink" />
            </label>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={send} disabled={!reason || busy}
                className="h-12 flex-1 rounded-full bg-ink font-semibold text-white disabled:opacity-40">{t.send}</button>
              <button type="button" onClick={() => setOpen(false)} className="h-12 rounded-full border border-sand-300 px-5">{t.cancel}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
