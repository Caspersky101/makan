import type { SVGProps } from 'react';

const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const paths: Record<string, React.ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  sliders: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  map: <><path d="m9 4-5 2v14l5-2 6 2 5-2V4l-5 2-6-2Z" /><path d="M9 4v14M15 6v14" /></>,
  list: <><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  pin: <><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" /><circle cx="12" cy="9" r="2.5" /></>,
  bed: <><path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" /><circle cx="7" cy="11" r="1.5" /></>,
  bath: <><path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-3ZM6 12V6a2 2 0 0 1 4 0" /></>,
  area: <><path d="M4 4h6M4 4v6M20 20h-6M20 20v-6M4 4l16 16" /></>,
  building: <><path d="M5 21V4h10v17M15 9h4v12M9 8h2M9 12h2M9 16h2" /></>,
  villa: <><path d="M3 11 12 4l9 7M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></>,
  umbrella: <><path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9ZM12 12v7a2 2 0 0 1-4 0" /></>,
  store: <><path d="M4 9h16l-1-5H5L4 9ZM5 9v11h14V9M9 20v-6h6v6" /></>,
  briefcase: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5h6v2M3 13h18" /></>,
  stethoscope: <><path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v3a4 4 0 0 0 8 0v-2" /><circle cx="18" cy="12" r="2" /></>,
  land: <><path d="M3 18 9 8l4 6 3-4 5 8H3Z" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  whatsapp: <><path d="M4 20l1.3-4A8 8 0 1 1 8 19l-4 1Z" /><path d="M9 9.5c.5 2 2 3.5 4.5 4.5l1.2-1.2 1.8.8-.5 1.6c-3 .3-7-3.2-7.2-6.4l1.6-.5.8 1.8L9 9.5" /></>,
  check: <path d="m5 12 4 4 10-10" />,
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
};

export type IconName = keyof typeof paths;
export function Icon({ name, size = 20, ...rest }: { name: IconName | string; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg {...base} width={size} height={size} aria-hidden {...rest}>{paths[name] ?? paths.building}</svg>;
}

/** Category group → illustration icon for image placeholders. */
export function categoryIcon(group: string, slug: string): IconName {
  if (slug === 'chalet') return 'umbrella';
  if (['villa', 'townhouse', 'twin-house'].includes(slug)) return 'villa';
  return ({ commercial: 'store', administrative: 'briefcase', medical: 'stethoscope', land: 'land', hospitality: 'umbrella' } as Record<string, IconName>)[group] ?? 'building';
}

/** Makan brand mark: an arched doorway (Egyptian building entrance) with a gold pin dot above. */
export function Logo({ size = 32, dark = false }: { size?: number; dark?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden>
      <rect x="14" y="8" width="68" height="80" rx="34" fill="var(--color-brand-600)" />
      <path d="M34 88V52a14 14 0 0 1 28 0v36Z" fill={dark ? 'var(--color-ink)' : '#fff'} />
      <circle cx="48" cy="30" r="7" fill="var(--color-promo)" />
    </svg>
  );
}
