'use client';

import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { label, type Locale, type LocationSearchResult } from '@makan/shared';
import { api } from '@/lib/api';
import { getDict } from '@/lib/i18n';
import { Icon } from './icons';

export type SearchPick =
  | { kind: 'location'; location: LocationSearchResult }
  | { kind: 'google'; name: string; viewport?: google.maps.LatLngBounds; location?: google.maps.LatLng };

/**
 * Location search. Our own index (governorates → compounds) answers first; Google Places is
 * only queried as a fallback for streets/landmarks, with a session token and Egypt-only results.
 */
export function SearchBox({ locale, onPick, biasBounds }: {
  locale: Locale;
  onPick: (p: SearchPick) => void;
  biasBounds?: () => google.maps.LatLngBounds | undefined;
}) {
  const t = getDict(locale);
  const places = useMapsLibrary('places');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [ours, setOurs] = useState<LocationSearchResult[]>([]);
  const [google, setGoogle] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [active, setActive] = useState(0);
  const [areas, setAreas] = useState<LocationSearchResult[]>([]);
  useEffect(() => { api.launchAreas().then(setAreas).catch(() => {}); }, []);
  const token = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = q.trim();
    if (!query) { setOurs([]); setGoogle([]); return; }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchLocations(query, ctrl.signal);
        setOurs(res);
        setActive(0);
        if (places && res.length < 3 && query.length >= 3) {
          token.current ??= new places.AutocompleteSessionToken();
          const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: query, includedRegionCodes: ['eg'], language: locale, region: 'eg',
            sessionToken: token.current, locationBias: biasBounds?.(),
          });
          if (!ctrl.signal.aborted) setGoogle(suggestions.filter((s) => s.placePrediction).slice(0, 4));
        } else setGoogle([]);
      } catch { /* aborted or offline */ }
    }, 220);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [q, places, locale, biasBounds]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const showingAreas = !q.trim();
  const ourList = showingAreas ? areas : ours;
  const total = ourList.length + google.length;
  const choose = async (index: number) => {
    setOpen(false);
    if (index < ourList.length) {
      const loc = ourList[index]!;
      if (!loc.launched) return;
      setQ(locale === 'ar' ? loc.nameAr : loc.nameEn);
      onPick({ kind: 'location', location: loc });
      return;
    }
    const s = google[index - ourList.length]?.placePrediction;
    if (!s) return;
    const place = s.toPlace();
    await place.fetchFields({ fields: ['displayName', 'location', 'viewport'] });
    token.current = null; // the session ends with a details request
    setQ(place.displayName ?? s.text.text);
    onPick({ kind: 'google', name: place.displayName ?? s.text.text, viewport: place.viewport ?? undefined, location: place.location ?? undefined });
  };

  return (
    <div ref={boxRef} className="relative w-full">
      <label className="flex h-11 items-center gap-2 rounded-full border border-sand-200 bg-white px-4 shadow-sm focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
        <Icon name="search" className="shrink-0 text-muted" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, total - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && total) { e.preventDefault(); void choose(active); }
            if (e.key === 'Escape') setOpen(false);
          }}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchPlaceholder}
          role="combobox"
          aria-expanded={open && total > 0}
          className="w-full bg-transparent text-[15px] outline-none placeholder:text-muted"
        />
        {q && (
          <button type="button" onClick={() => { setQ(''); setOurs([]); setGoogle([]); }} aria-label={t.close} className="text-muted hover:text-ink">
            <Icon name="close" size={16} />
          </button>
        )}
      </label>

      {open && total > 0 && (
        <ul role="listbox" className="absolute inset-x-0 top-12 z-30 max-h-96 overflow-auto rounded-2xl border border-sand-200 bg-white py-1 shadow-xl">
          {showingAreas && <li className="px-4 pb-1 pt-2 text-[11px] font-medium text-muted">{t.launchAreas}</li>}
          {ourList.map((r, i) => (
            <li key={r.id} role="option" aria-selected={i === active} aria-disabled={!r.launched}>
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => void choose(i)} disabled={!r.launched}
                className={`flex w-full items-start gap-3 px-4 py-2.5 text-start disabled:cursor-default disabled:opacity-60 ${i === active && r.launched ? 'bg-brand-50' : ''}`}>
                <Icon name="pin" className="mt-0.5 shrink-0 text-brand-600" size={18} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{locale === 'ar' ? r.nameAr : r.nameEn}</span>
                  <span className="block truncate text-xs text-muted">
                    {[label('level', r.level, locale), (locale === 'ar' ? r.contextAr : r.contextEn).split(locale === 'ar' ? '، ' : ', ').slice(1).join(locale === 'ar' ? '، ' : ', ')].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {!r.launched
                  ? <span className="shrink-0 rounded-full bg-sand-100 px-2 py-0.5 text-xs text-muted">{t.comingSoon}</span>
                  : r.listingCount > 0 && <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">{r.listingCount}</span>}
              </button>
            </li>
          ))}
          {google.length > 0 && (
            <li className="border-t border-sand-100 px-4 pb-1 pt-2 text-[11px] font-medium text-muted">{t.googleFallback}</li>
          )}
          {google.map((s, j) => {
            const i = ourList.length + j;
            return (
              <li key={s.placePrediction!.placeId} role="option" aria-selected={i === active}>
                <button type="button" onMouseEnter={() => setActive(i)} onClick={() => void choose(i)}
                  className={`flex w-full items-start gap-3 px-4 py-2 text-start ${i === active ? 'bg-brand-50' : ''}`}>
                  <Icon name="map" className="mt-0.5 shrink-0 text-muted" size={18} />
                  <span className="min-w-0">
                    <span className="block truncate">{s.placePrediction!.mainText?.text ?? s.placePrediction!.text.text}</span>
                    <span className="block truncate text-xs text-muted">{s.placePrediction!.secondaryText?.text}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
