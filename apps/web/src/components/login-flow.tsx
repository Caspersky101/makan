'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatEgPhone, normalizeEgPhone, type Locale, type MeResponse } from '@makan/shared';
import { ApiProblem, authApi, useAuth } from '@/lib/auth';
import { errorText, getPublishDict } from '@/lib/i18n-publish';
import { Button, Field, inputCls, TopBar } from './ui';
import { Icon } from './icons';

type Step = 'phone' | 'code' | 'profile';

/** Phone → one-time code → (first time only) name and account type. */
export function LoginFlow({ locale, next }: { locale: Locale; next: string }) {
  const t = getPublishDict(locale);
  const router = useRouter();
  const { status, me, signedIn, setMe, authFetch } = useAuth();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [e164, setE164] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // Already signed in: finish onboarding if needed, otherwise go on.
  useEffect(() => {
    if (status !== 'user' || !me) return;
    if (me.onboarded) router.replace(next);
    else setStep('profile');
  }, [status, me, next, router]);

  useEffect(() => {
    if (step !== 'code') return;
    codeRef.current?.focus();
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [step]);

  const fail = (e: unknown) => setError(errorText(t, e instanceof ApiProblem ? e.body.error ?? undefined : undefined));

  async function send() {
    setError(null);
    const p = normalizeEgPhone(phone);
    if (!p) return setError(t.errors.invalid_phone!);
    setBusy(true);
    try {
      const r = await authApi.requestCode(p);
      setE164(p); setDevCode(r.devCode ?? null); setResendAt(Date.now() + r.resendIn * 1000); setCode(''); setStep('code');
    } catch (e) {
      // A code was sent a moment ago: go to the code step anyway.
      if (e instanceof ApiProblem && e.body.error === 'resend_too_soon') {
        setE164(p); setResendAt(Date.now() + Number(e.body.retryAfter ?? 30) * 1000); setStep('code');
      } else fail(e);
    } finally { setBusy(false); }
  }

  async function verify(c = code) {
    if (c.length !== 6) return;
    setError(null); setBusy(true);
    try {
      const r = await authApi.verify(e164, c);
      signedIn(r); // the effect above routes on
    } catch (e) { fail(e); setCode(''); } finally { setBusy(false); }
  }

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <div className="min-h-dvh bg-sand-50">
      <TopBar locale={locale} />
      <main className="mx-auto max-w-md px-5 pb-16 pt-10">
        {step === 'phone' && (
          <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold">{t.loginTitle}</h1>
              <p className="mt-2 text-muted">{t.loginSub}</p>
            </div>
            <Field label={t.phone} error={error}>
              <div className="flex gap-2" dir="ltr">
                <span className="grid h-12 place-items-center rounded-xl border border-sand-200 bg-white px-3 text-[15px] text-muted">🇪🇬 +20</span>
                <input autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel-national"
                  placeholder={t.phonePlaceholder} className={inputCls} aria-label={t.phone} />
              </div>
            </Field>
            <Button type="submit" loading={busy} className="w-full">{t.sendCode}</Button>
            <p className="text-center text-xs text-muted">{t.terms}</p>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={(e) => { e.preventDefault(); void verify(); }} className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold">{t.codeTitle}</h1>
              <p className="mt-2 text-muted">
                {t.codeSub('')}<span dir="ltr" className="font-medium text-ink">{formatEgPhone(e164)}</span>
                <button type="button" onClick={() => { setStep('phone'); setError(null); }} className="ms-2 text-brand-700 underline-offset-2 hover:underline">{t.changeNumber}</button>
              </p>
            </div>
            <Field label={t.codeTitle} error={error}>
              <input ref={codeRef} value={code} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={t.codeTitle}
                onChange={(e) => {
                  const v = e.target.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, '').slice(0, 6);
                  setCode(v);
                  if (v.length === 6) void verify(v);
                }}
                className={`${inputCls} h-14 text-center text-2xl font-semibold tracking-[0.5em]`} />
            </Field>
            {devCode && <p className="rounded-xl bg-promo/20 px-3 py-2 text-sm">{t.devCodeNote(devCode)}</p>}
            <Button type="submit" loading={busy} disabled={code.length !== 6} className="w-full">{t.verify}</Button>
            <div className="text-center text-sm">
              {wait > 0 ? <span className="text-muted">{t.resendIn(wait)}</span>
                : <button type="button" onClick={() => void send()} className="font-medium text-brand-700">{t.resend}</button>}
            </div>
          </form>
        )}

        {step === 'profile' && me && <ProfileStep locale={locale} me={me} onDone={(m) => { setMe(m); router.replace(next); }} authFetch={authFetch} />}
      </main>
    </div>
  );
}

function ProfileStep({ locale, me, onDone, authFetch }: {
  locale: Locale; me: MeResponse; onDone: (m: MeResponse) => void; authFetch: ReturnType<typeof useAuth>['authFetch'];
}) {
  const t = getPublishDict(locale);
  const [name, setName] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length >= 2;

  async function save() {
    setBusy(true); setError(null);
    try {
      const m = await authFetch<MeResponse>('/v1/me', {
        method: 'PATCH', body: JSON.stringify({ name: name.trim(), accountType: 'owner', locale }),
      });
      onDone(m);
    } catch (e) {
      setError(errorText(t, e instanceof ApiProblem ? e.body.error ?? undefined : undefined));
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready) void save(); }} className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t.profileTitle}</h1>
        <p className="mt-2 text-muted">{t.profileSub}</p>
      </div>
      <Field label={t.yourName}>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} className={inputCls} />
      </Field>
      <div className="flex items-start gap-3 rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-100">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-700 text-white"><Icon name="villa" size={19} /></span>
        <span><span className="block font-semibold">{t.ownersOnlyTitle}</span><span className="mt-0.5 block text-[12.5px] leading-5 text-muted">{t.ownersOnlyDesc}</span></span>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="submit" loading={busy} disabled={!ready} className="w-full">{t.continue}</Button>
    </form>
  );
}
