'use client';

import { useState } from 'react';
import type { Locale } from '@makan/shared';
import { api } from '@/lib/api';
import { getDict } from '@/lib/i18n';
import { Icon } from './icons';

/** Numbers are fetched on demand (each reveal is recorded as a lead). */
export function ContactButtons({ refCode, locale, phone, whatsapp, title }: {
  refCode: string; locale: Locale; phone: boolean; whatsapp: boolean; title: string;
}) {
  const t = getDict(locale);
  const [shown, setShown] = useState<string | null>(null);
  const reveal = async () => {
    const r = await api.contact(refCode, 'call');
    setShown(r.phone);
  };
  const openWhatsapp = async () => {
    const r = await api.contact(refCode, 'whatsapp');
    if (!r.whatsapp) return;
    const text = encodeURIComponent(`${title} — ${window.location.href}`);
    window.open(`https://wa.me/${r.whatsapp.replace(/[^\d]/g, '')}?text=${text}`, '_blank', 'noopener');
  };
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
    </div>
  );
}
