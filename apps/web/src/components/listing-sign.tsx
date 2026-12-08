'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { formatArea, formatPriceFull, type Locale, type MyListingDraft, type PricePeriod } from '@makan/shared';
import { useAuth } from '@/lib/auth';
import { getNearDict } from '@/lib/i18n-near';
import { SITE_URL } from '@/lib/site';
import { Icon, Logo } from './icons';
import { Spinner } from './ui';

const SIZES = { a4: { w: 210, h: 297, k: 1 }, a5: { w: 148, h: 210, k: 0.705 } } as const;
type Size = keyof typeof SIZES;

/** Short link printed in the code: /s/REF redirects to the listing and counts the scan. */
export const signUrl = (ref: string) => `${SITE_URL}/s/${ref}`;

/**
 * A printable "for rent / for sale" sign for the owner's balcony or building door. It carries a
 * QR code to the listing, never the owner's phone number. Always in Arabic, with an English line.
 */
export function ListingSign({ locale, id }: { locale: Locale; id: string }) {
  const t = getNearDict(locale);
  const ar = getNearDict('ar'), en = getNearDict('en');
  const { status, authFetch } = useAuth();
  const router = useRouter();
  const [l, setL] = useState<MyListingDraft | null>(null);
  const [missing, setMissing] = useState(false);
  const [qr, setQr] = useState('');
  const [size, setSize] = useState<Size>('a4');
  const [showPrice, setShowPrice] = useState(true);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (status === 'anon') router.replace(`/${locale}/login?next=${encodeURIComponent(`/${locale}/account/listings/${id}/sign`)}`);
    if (status !== 'user') return;
    authFetch<MyListingDraft>(`/v1/me/listings/${id}`).then(setL).catch(() => setMissing(true));
  }, [status, authFetch, id, locale, router]);

  useEffect(() => {
    if (!l) return;
    QRCode.toString(signUrl(l.ref), { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } })
      .then(setQr).catch(() => setQr(''));
  }, [l]);

  // Fit the paper-sized preview to the screen.
  useEffect(() => {
    const fit = () => setZoom(Math.min(1, (window.innerWidth - 32) / (SIZES[size].w * 3.78)));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [size]);

  const facts = useMemo(() => {
    if (!l) return { ar: '', en: '' };
    const beds = (n: number | null | undefined, lc: Locale) =>
      n == null ? '' : lc === 'ar' ? (n === 0 ? 'استوديو' : n === 2 ? 'غرفتين' : `${n} ${n >= 3 && n <= 10 ? 'غرف' : 'غرفة'}`) : (n === 0 ? 'Studio' : `${n} bed${n === 1 ? '' : 's'}`);
    const line = (lc: Locale) => [
      lc === 'ar' ? l.category.nameAr : l.category.nameEn,
      beds(l.bedrooms, lc),
      l.areaM2 ? formatArea(l.areaM2, lc) : '',
    ].filter(Boolean).join(' · ');
    return { ar: line('ar'), en: line('en') };
  }, [l]);

  if (missing) return <p className="p-10 text-center text-muted">404</p>;
  if (!l) return <div className="p-10"><Spinner /></div>;

  const { w, h, k } = SIZES[size];
  const mm = (n: number) => `${(n * k).toFixed(2)}mm`;
  const active = l.status === 'active';

  return (
    <div className="min-h-dvh pb-16">
      <style>{`
        @page { size: ${size.toUpperCase()} portrait; margin: 0; }
        @media print {
          html, body { background: #fff !important; }
          body * { visibility: hidden; }
          .sign-sheet, .sign-sheet * { visibility: visible; }
          .sign-wrap { zoom: 1 !important; }
          .sign-sheet { position: fixed; inset: 0; box-shadow: none !important; border-radius: 0 !important; }
        }
      `}</style>

      {/* controls (not printed) */}
      <div className="mx-auto max-w-3xl px-4 pt-5">
        <Link href={`/${locale}/account/listings`} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">
          <Icon name="chevron" size={15} className="ltr:rotate-180" />{t.back}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{t.signTitle}</h1>
        <p className="mt-1 text-[14px] text-muted">{t.signSub}</p>
        {!active && <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-[13.5px] text-amber-900">{t.signOnlyActive}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[13.5px]">
            {t.size}
            <select value={size} onChange={(e) => setSize(e.target.value as Size)} className="bg-transparent font-medium outline-none">
              {(Object.keys(SIZES) as Size[]).map((s) => <option key={s} value={s}>{t.sizes[s]}</option>)}
            </select>
          </label>
          {l.price != null && (
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-white px-4 text-[13.5px]">
              <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} className="accent-ink" />
              {locale === 'ar' ? 'اكتب السعر' : 'Show the price'}
            </label>
          )}
          <button type="button" onClick={() => window.print()} disabled={!active || !qr}
            className="ms-auto inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-semibold text-white disabled:opacity-40">
            <Icon name="print" size={17} />{t.print}
          </button>
        </div>
        <p className="mt-2 text-[12.5px] text-muted">{t.signNoPhone}</p>
      </div>

      {/* the sheet, at paper size */}
      <div className="sign-wrap mx-auto mt-6 w-fit" style={{ zoom }}>
        <div dir="rtl" className="sign-sheet relative flex flex-col items-center overflow-hidden bg-white text-[#111] shadow-[0_10px_40px_rgba(0,0,0,0.12)]"
          style={{ width: `${w}mm`, height: `${h}mm`, padding: mm(16), fontFamily: 'inherit' }}>
          <div className="w-full rounded-[3mm] bg-[#111] text-center text-white" style={{ padding: `${mm(8)} ${mm(6)}` }}>
            <p className="font-bold leading-none" style={{ fontSize: mm(30) }}>{ar.signFor[l.purpose]}</p>
            <p dir="ltr" className="font-semibold uppercase tracking-[0.2em] opacity-80" style={{ fontSize: mm(6.5), marginTop: mm(4) }}>{en.signFor[l.purpose]}</p>
          </div>

          <p className="text-center font-semibold" style={{ fontSize: mm(8), marginTop: mm(9) }}>{facts.ar}</p>
          <p dir="ltr" className="text-center text-[#555]" style={{ fontSize: mm(4.6), marginTop: mm(1.5) }}>{facts.en}</p>
          {showPrice && l.price != null && (
            <p className="text-center font-bold" style={{ fontSize: mm(9), marginTop: mm(4) }}>
              {formatPriceFull(l.price, 'ar', l.pricePeriod as PricePeriod)}
            </p>
          )}

          <div className="flex flex-1 flex-col items-center justify-center">
            <div className="rounded-[4mm] border-[0.6mm] border-[#111] bg-white" style={{ padding: mm(5) }}>
              {/* eslint-disable-next-line react/no-danger -- SVG generated locally by the qrcode library */}
              <div style={{ width: mm(92), height: mm(92) }} className="[&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
            </div>
            <p className="text-center font-bold" style={{ fontSize: mm(8), marginTop: mm(6) }}>{ar.signScan}</p>
            <p className="text-center" style={{ fontSize: mm(5.4), marginTop: mm(1.5) }}>{ar.signDirect}</p>
            <p dir="ltr" className="text-center text-[#555]" style={{ fontSize: mm(4.2), marginTop: mm(2) }}>{en.signScan} {en.signDirect}</p>
          </div>

          <div className="flex w-full items-center justify-between border-t-[0.4mm] border-[#111]" style={{ paddingTop: mm(5) }}>
            <span className="flex items-center" style={{ gap: mm(2.5) }}>
              <Logo size={Math.round(38 * k)} />
              <span className="font-bold" style={{ fontSize: mm(7.5) }}>مكان</span>
            </span>
            <span dir="ltr" className="font-mono text-[#333]" style={{ fontSize: mm(4.2) }}>
              {signUrl(l.ref).replace(/^https?:\/\//, '')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
