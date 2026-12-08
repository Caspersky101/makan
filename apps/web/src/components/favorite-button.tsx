'use client';

import { usePathname, useRouter } from 'next/navigation';
import type { Locale } from '@makan/shared';
import { useFavorites } from '@/lib/favorites';
import { Icon } from './icons';

/** Heart toggle. Inside a card link it stops the click from opening the listing. */
export function FavoriteButton({ refCode, locale, className = '', size = 18 }: { refCode: string; locale: Locale; className?: string; size?: number }) {
  const { has, toggle } = useFavorites();
  const router = useRouter();
  const path = usePathname();
  const on = has(refCode);
  const label = locale === 'ar' ? (on ? 'شيل من المفضلة' : 'احفظ في المفضلة') : (on ? 'Remove from saved' : 'Save');
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on}
      onClick={async (e) => {
        e.preventDefault(); e.stopPropagation();
        if (!(await toggle(refCode))) router.push(`/${locale}/login?next=${encodeURIComponent(path)}`);
      }}
      className={`grid place-items-center rounded-full bg-white/95 shadow-[0_2px_10px_rgba(0,0,0,0.12)] transition hover:scale-105 ${on ? 'text-accent' : 'text-ink'} ${className}`}>
      <Icon name="heart" size={size} fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}
