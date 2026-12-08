'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { ContactFeedbackState, ContactVerdict, Locale } from '@makan/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getDict } from '@/lib/i18n';
import { getTrustDict } from '@/lib/i18n-trust';
import { Icon } from './icons';

type Numbers = { phone: string | null; whatsapp: string | null };

/**
 * Numbers are fetched on demand (each reveal is recorded as a lead, linked to the visitor when
 * signed in). Afterwards, signed-in visitors are asked whether they reached the owner or a broker.
 */
export function ContactButtons({ refCode, locale, phone, whatsapp, title }: {
  refCode: string; locale: Locale; phone: boolean; whatsapp: boolean; title: string;
}) {
  const t = getDict(locale);
  const tt = getTrustDict(locale);
  const { status, authFetch } = useAuth();
  const [shown, setShown] = useState<string | null>(null);
  const [contacted, setContacted] = useState(false);
  const [feedback, setFeedback] = useState<ContactFeedbackState | null>(null);
  const [editing, setEditing] = useState(false);

  const contact = useCallback(async (channel: 'call' | 'whatsapp'): Promise<Numbers> => {
    const r = status === 'user'
      ? await authFetch<Numbers>(`/v1/listings/${encodeURIComponent(refCode)}/contact`, { method: 'POST', body: JSON.stringify({ channel }) })
      : await api.contact(refCode, channel);
    setContacted(true);
    if (status === 'user') setFeedback((f) => ({ eligible: true, verdict: f?.verdict ?? null }));
    return r;
  }, [status, authFetch, refCode]);

  // Someone who contacted before (another day) is asked too.
  useEffect(() => {
    if (status !== 'user') return;
    authFetch<ContactFeedbackState>(`/v1/me/contact-feedback/${encodeURIComponent(refCode)}`).then(setFeedback).catch(() => {});
  }, [status, authFetch, refCode]);

  const reveal = async () => setShown((await contact('call')).phone);
  const openWhatsapp = async () => {
    const r = await contact('whatsapp');
    if (!r.whatsapp) return;
    const text = encodeURIComponent(`${title} — ${window.location.href}`);
    window.open(`https://wa.me/${r.whatsapp.replace(/[^\d]/g, '')}?text=${text}`, '_blank', 'noopener');
  };
  const answer = async (verdict: ContactVerdict) => {
    setFeedback({ eligible: true, verdict });
    setEditing(false);
    await authFetch(`/v1/me/contact-feedback/${encodeURIComponent(refCode)}`, { method: 'PUT', body: JSON.stringify({ verdict }) }).catch(() => {});
  };

  const ask = feedback?.eligible && (!feedback.verdict || editing);
  return (
    <div className="grid gap-2">
      {phone && (shown ? (
        <a href={`tel:${shown}`} dir="ltr" className="flex h-12 items-center justify-center gap-2 rounded-full bg-brand-700 font-semibold text-white">
          <Icon name="phone" size={18} />{shown}
        </a>
      ) : (
        <button type="button" onClick={reveal} className="flex h-12 items-center justify-center gap-2 rounded-full bg-brand-700 font-semibold text-white hover:bg-brand-900">
          <Icon name="phone" size={18} />{t.showPhone}
        </button>
      ))}
      {whatsapp && (
        <button type="button" onClick={openWhatsapp} className="flex h-12 items-center justify-center gap-2 rounded-full border border-[#1f9d55] font-semibold text-[#17803f] hover:bg-[#effaf3]">
          <Icon name="whatsapp" size={18} />{t.whatsapp}
        </button>
      )}

      {ask && (
        <div role="group" aria-label={tt.askTitle} className="mt-2 rounded-2xl bg-sand-50 p-3.5 ring-1 ring-sand-200">
          <p className="text-[14px] font-semibold">{tt.askTitle}</p>
          <p className="mt-0.5 text-[12px] text-muted">{tt.askSub}</p>
          <div className="mt-2.5 grid gap-1.5">
            <button type="button" onClick={() => void answer('owner')} className="h-10 rounded-full bg-ink text-[13.5px] font-medium text-white">{tt.owner}</button>
            <button type="button" onClick={() => void answer('broker')} className="h-10 rounded-full border border-red-200 bg-white text-[13.5px] font-medium text-red-700">{tt.broker}</button>
            <button type="button" onClick={() => void answer('no_answer')} className="h-9 rounded-full text-[13px] text-muted hover:text-ink">{tt.noAnswer}</button>
          </div>
        </div>
      )}
      {feedback?.verdict && !editing && (
        <p role="status" className="mt-1 text-[12.5px] text-muted">
          {tt.thanks[feedback.verdict]}{' '}
          <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-2 hover:text-ink">{tt.change}</button>
        </p>
      )}
      {contacted && status === 'anon' && (
        <Link href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/listing/${refCode}`)}`} className="mt-1 text-[12.5px] text-muted underline underline-offset-2 hover:text-ink">
          {tt.signInToAnswer}
        </Link>
      )}
    </div>
  );
}
