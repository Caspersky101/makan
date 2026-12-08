'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { APIProvider, APILoadingStatus, Map, useApiLoadingStatus } from '@vis.gl/react-google-maps';
import {
  EGYPT_BOUNDS, LIST_SORTS, NEAR_RADII, PURPOSES, type BBox, type BoundaryFeatureCollection, type CategoryDto, type ListResponse,
  type ListingCard as Card, type Locale, type MapResponse, type Purpose, label,
} from '@makan/shared';
import { api, bboxParam } from '@/lib/api';
import { getDict } from '@/lib/i18n';
import {
  activeFilterCount, DEFAULT_CAMERA, distanceM, toApiParams, toPageParams, type Filters, type Near, type SearchState,
} from '@/lib/search-state';
import { getNearDict } from '@/lib/i18n-near';
import { BoundaryLayer, MapBridge, MarkerLayer, NearLayer } from './map-layers';
import { SearchBox, type SearchPick } from './search-box';
import { FiltersSheet } from './filters-sheet';
import { ListingCard } from './listing-card';
import { Icon, Logo } from './icons';
import { AddUnitButton, UserMenu } from './user-menu';
import { SaveSearchDialog } from './account-pages';
import { useAuth } from '@/lib/auth';
import { getEngagementDict } from '@/lib/i18n-engagement';

const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
const SALE_ONLY: Array<keyof Filters> = ['paymentMethod', 'downPaymentMax', 'installmentYearsMin', 'completion', 'deliveryByYear', 'saleSource'];
const ZOOM_FOR_LEVEL: Record<string, number> = { governorate: 10, city: 12, district: 14, compound: 15, sub_area: 15 };

const contains = (outer: BBox, inner: BBox) =>
  inner.west >= outer.west - 1e-6 && inner.east <= outer.east + 1e-6 && inner.south >= outer.south - 1e-6 && inner.north <= outer.north + 1e-6;

/** Street level for a small circle, a little wider for bigger ones. */
const zoomForRadius = (r: number) => (r <= 300 ? 17 : r <= 500 ? 16 : r <= 1000 ? 15 : 14);
const inEgypt = (lat: number, lng: number) =>
  lat >= EGYPT_BOUNDS.south && lat <= EGYPT_BOUNDS.north && lng >= EGYPT_BOUNDS.west && lng <= EGYPT_BOUNDS.east;

const purposeIcon: Record<Purpose, string> = { sale: 'villa', rent: 'building', daily: 'umbrella' };

export function MapExplorer(props: { locale: Locale; initial: SearchState; categories: CategoryDto[] }) {
  return (
    <APIProvider apiKey={MAPS_KEY} language={props.locale} region="EG" libraries={['marker', 'places']}>
      <Explorer {...props} />
    </APIProvider>
  );
}

function Explorer({ locale, initial, categories }: { locale: Locale; initial: SearchState; categories: CategoryDto[] }) {
  const t = getDict(locale);
  const [state, setState] = useState<SearchState>(initial);
  const [committed, setCommitted] = useState<{ bbox: BBox; zoom: number } | null>(null);
  const [areaChanged, setAreaChanged] = useState(false);
  const [mapData, setMapData] = useState<MapResponse | null>(null);
  const [list, setList] = useState<ListResponse | null>(null);
  const [listPage, setListPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [boundaries, setBoundaries] = useState<BoundaryFeatureCollection | null>(null);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [hoverRef, setHoverRef] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [locationName, setLocationName] = useState<string | null>(null);
  const tn = getNearDict(locale);
  const [locating, setLocating] = useState(false);
  const [nearErr, setNearErr] = useState<string | null>(null);
  const [nearPlace, setNearPlace] = useState<string | null>(null);

  const mapRef = useRef<google.maps.Map | null>(null);
  const programmatic = useRef(false);
  const status = useApiLoadingStatus();
  const mapFailed = status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;

  const purposeCats = useMemo(() => categories.filter((c) => c.purposes.includes(state.purpose)), [categories, state.purpose]);
  const apiQs = useMemo(() => toApiParams(state).toString(), [state]);

  // ---- URL sync (shareable, back-button friendly) ----
  useEffect(() => {
    const qs = toPageParams(state).toString();
    const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', url);
  }, [state]);

  // Resolve the name of a location filter that came from the URL.
  useEffect(() => {
    if (!state.locationId) { setLocationName(null); return; }
    if (locationName) return;
    api.location(state.locationId).then((l) => setLocationName(locale === 'ar' ? l.nameAr : l.nameEn)).catch(() => {});
  }, [state.locationId, locale, locationName]);

  // ---- camera → committed search area ----
  const onMap = useCallback((m: google.maps.Map) => { mapRef.current = m; }, []);
  const onUserGesture = useCallback(() => { programmatic.current = false; }, []);
  const committedRef = useRef(committed);
  const commit = useCallback((c: { bbox: BBox; zoom: number }) => {
    committedRef.current = c;
    setCommitted(c);
    setAreaChanged(false);
  }, []);
  const onIdle = useCallback(() => {
    const m = mapRef.current;
    const b = m?.getBounds();
    if (!m || !b) return;
    const ne = b.getNorthEast(), sw = b.getSouthWest(), c = m.getCenter()!, zoom = m.getZoom() ?? 11;
    const vp: BBox = { west: sw.lng(), south: sw.lat(), east: ne.lng(), north: ne.lat() };
    setState((s) => ({ ...s, camera: { lat: c.lat(), lng: c.lng(), zoom } }));
    const prev = committedRef.current;
    // Auto-refresh on first load, after our own camera moves, and when zooming in inside
    // the searched area. Panning away / zooming out offers "search this area" instead.
    if (!prev || programmatic.current || (contains(prev.bbox, vp) && zoom > prev.zoom)) {
      programmatic.current = false;
      commit({ bbox: vp, zoom });
    } else {
      setAreaChanged(true);
    }
  }, [commit]);

  const searchThisArea = () => {
    const m = mapRef.current, b = m?.getBounds();
    if (!m || !b) return;
    const ne = b.getNorthEast(), sw = b.getSouthWest();
    commit({ bbox: { west: sw.lng(), south: sw.lat(), east: ne.lng(), north: ne.lat() }, zoom: m.getZoom() ?? 11 });
  };

  const fitBounds = useCallback((b: BBox | google.maps.LatLngBounds, padding = 60) => {
    programmatic.current = true;
    mapRef.current?.fitBounds(b instanceof google.maps.LatLngBounds ? b : { west: b.west, south: b.south, east: b.east, north: b.north }, padding);
  }, []);
  const flyTo = useCallback((lat: number, lng: number, zoom: number) => {
    programmatic.current = true;
    mapRef.current?.moveCamera({ center: { lat, lng }, zoom });
  }, []);

  // ---- data loading ----
  useEffect(() => {
    if (!committed && !mapFailed) return;
    const ctrl = new AbortController();
    setLoading(true);
    const qs = new URLSearchParams(apiQs);
    if (committed) { qs.set('bbox', bboxParam(committed.bbox)); qs.set('zoom', String(Math.floor(committed.zoom))); }
    const mapReq = committed ? api.map(qs.toString(), ctrl.signal).then(setMapData) : Promise.resolve();
    qs.delete('zoom');
    // Near me: the list is everything in the circle, nearest first, wherever the map is.
    if (state.near) qs.delete('bbox');
    qs.set('sort', state.sort); qs.set('page', '1'); qs.set('pageSize', '20'); qs.set('locale', locale);
    const listReq = api.list(qs.toString(), ctrl.signal).then((r) => { setList(r); setListPage(1); });
    Promise.all([mapReq, listReq]).catch(() => {}).finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [committed, apiQs, state.sort, state.near, locale, mapFailed]);

  useEffect(() => {
    if (!committed || committed.zoom < 11) { setBoundaries(null); return; }
    const ctrl = new AbortController();
    api.boundaries(committed.bbox, committed.zoom, ctrl.signal).then(setBoundaries).catch(() => {});
    return () => ctrl.abort();
  }, [committed]);

  const loadMore = async () => {
    const qs = new URLSearchParams(apiQs);
    if (committed && !state.near) qs.set('bbox', bboxParam(committed.bbox));
    qs.set('sort', state.sort); qs.set('page', String(listPage + 1)); qs.set('pageSize', '20'); qs.set('locale', locale);
    const next = await api.list(qs.toString());
    setList((prev) => (prev ? { ...next, items: [...prev.items, ...next.items] } : next));
    setListPage((p) => p + 1);
  };

  // ---- state helpers ----
  const update = (patch: Partial<SearchState>) => { setSelectedRef(null); setState((s) => ({ ...s, ...patch })); };
  const setPurpose = (purpose: Purpose) => {
    const filters = { ...state.filters };
    if (purpose !== 'sale') SALE_ONLY.forEach((k) => delete filters[k]);
    const allowed = new Set(categories.filter((c) => c.purposes.includes(purpose)).map((c) => c.slug));
    update({ purpose, filters, categories: state.categories.filter((c) => allowed.has(c)) });
  };
  const toggleCategory = (slug: string | null) => update({ categories: slug && !state.categories.includes(slug) ? [slug] : [] });

  // ---- near me ----
  const showNearErr = (m: string) => { setNearErr(m); setTimeout(() => setNearErr(null), 7000); };
  const goNear = () => {
    if (!window.isSecureContext) { showNearErr(tn.insecure); return; }
    if (!('geolocation' in navigator)) { showNearErr(tn.unavailable); return; }
    setLocating(true); setNearErr(null);
    navigator.geolocation.getCurrentPosition((pos) => {
      setLocating(false);
      const { latitude: lat, longitude: lng } = pos.coords;
      if (!inEgypt(lat, lng)) { showNearErr(tn.outside); return; }
      const near: Near = { lat, lng, radius: state.near?.radius ?? NEAR_RADII[0] };
      setLocationName(null);
      update({ near, sort: 'nearest', locationId: undefined });
      flyTo(lat, lng, zoomForRadius(near.radius));
    }, (err) => { setLocating(false); showNearErr(err.code === err.PERMISSION_DENIED ? tn.denied : tn.unavailable); },
    { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 });
  };
  const setRadius = (radius: number) => {
    if (!state.near) return;
    update({ near: { ...state.near, radius } });
    flyTo(state.near.lat, state.near.lng, zoomForRadius(radius));
  };
  const clearNear = () => update({ near: undefined, sort: state.sort === 'nearest' ? 'recommended' : state.sort });

  // Name the spot (street, district) for the saved search: "around 9th Street, Maadi".
  useEffect(() => {
    setNearPlace(null);
    if (!state.near || mapFailed || typeof google === 'undefined' || !google.maps?.Geocoder) return;
    let live = true;
    new google.maps.Geocoder().geocode({ location: { lat: state.near.lat, lng: state.near.lng }, language: locale })
      .then(({ results }) => {
        const comps = results.flatMap((r) => r.address_components);
        const pick = (type: string) => comps.find((c) => c.types.includes(type))?.long_name;
        const place = [pick('route'), pick('sublocality') ?? pick('neighborhood') ?? pick('locality')].filter(Boolean).join(locale === 'ar' ? '، ' : ', ');
        if (live && place) setNearPlace(place);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [state.near, locale, mapFailed]);

  const onPick = (p: SearchPick) => {
    if (p.kind === 'location') {
      const l = p.location;
      setLocationName(locale === 'ar' ? l.nameAr : l.nameEn);
      update({ locationId: l.id, near: undefined, sort: state.sort === 'nearest' ? 'recommended' : state.sort });
      if (l.bounds) fitBounds(l.bounds); else flyTo(l.lat, l.lng, ZOOM_FOR_LEVEL[l.level] ?? 13);
    } else if (p.viewport) fitBounds(p.viewport, 20);
    else if (p.location) flyTo(p.location.lat(), p.location.lng(), 16);
  };

  const filterCount = activeFilterCount(state.filters);

  // Save the current search (filters, type and area; not the map viewport).
  const auth = useAuth();
  const te = getEngagementDict(locale);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const startSave = () => {
    if (auth.status !== 'user') { window.location.href = `/${locale}/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`; return; }
    setSaving(true);
  };
  const nextRadius = state.near ? [...NEAR_RADII].sort((a, b) => a - b).find((r) => r > state.near!.radius) : undefined;
  const searchName = [
    state.categories.length ? state.categories.map((slug) => { const c = categories.find((x) => x.slug === slug); return c ? (locale === 'ar' ? c.nameAr : c.nameEn) : slug; }).join(locale === 'ar' ? ' و' : ' & ') : (locale === 'ar' ? 'عقارات' : 'Properties'),
    label('purpose', state.purpose, locale),
    state.near ? tn.aroundName(nearPlace ?? tn.myLocation)
      : locationName ? `${locale === 'ar' ? 'في' : 'in'} ${locationName}` : '',
  ].filter(Boolean).join(' ');
  const savedFilters = Object.fromEntries(toApiParams(state).entries());
  const total = mapData?.total ?? list?.total;
  const isList = state.view === 'list';
  const otherLocale = locale === 'ar' ? 'en' : 'ar';
  const camera = initial.camera
    ?? (initial.near ? { lat: initial.near.lat, lng: initial.near.lng, zoom: zoomForRadius(initial.near.radius) } : DEFAULT_CAMERA);

  return (
    <div className="flex h-dvh flex-col">
      {/* ---------- header ---------- */}
      <header className="z-20 bg-[#f4f4f4]/90 backdrop-blur-md">
        <div className="flex items-center gap-3 px-3 py-2.5 sm:px-5">
          <Link href={`/${locale}`} className="flex shrink-0 items-center gap-1.5">
            <Logo size={34} />
            <span className="hidden text-xl font-semibold tracking-tight sm:block">{t.brand}</span>
          </Link>
          <div className="min-w-0 flex-1 lg:max-w-xl">
            <SearchBox locale={locale} onPick={onPick} biasBounds={() => mapRef.current?.getBounds() ?? undefined} />
          </div>
          <div className="ms-auto flex shrink-0 items-center gap-1">
            <Link href={`/${otherLocale}?${toPageParams(state).toString()}`} className="hidden h-10 items-center gap-1.5 rounded-full px-3 text-sm hover:bg-sand-100 sm:inline-flex">
              <Icon name="globe" size={18} />{t.language}
            </Link>
            <span className="hidden md:inline-flex"><AddUnitButton locale={locale} /></span>
            <span className="md:hidden"><AddUnitButton locale={locale} compact /></span>
            <UserMenu locale={locale} />
          </div>
        </div>

        {/* purpose tabs */}
        <nav className="flex gap-1.5 px-3 pb-1 sm:px-5" aria-label="purpose">
          {PURPOSES.map((p) => (
            <button key={p} type="button" onClick={() => setPurpose(p)} aria-pressed={state.purpose === p}
              className={`flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[13px] sm:text-[14px] font-medium transition sm:flex-none sm:px-5 ${state.purpose === p ? 'bg-ink text-white' : 'bg-white text-ink/70 hover:text-ink'}`}>
              <Icon name={purposeIcon[p]} size={18} />{label('purpose', p, locale)}
            </button>
          ))}
        </nav>

        {/* category chips + filters */}
        <div className="flex items-center gap-2 px-3 py-2 sm:px-5">
          {state.near ? (
            <div className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-ink ps-3 pe-1 text-sm font-medium text-white">
              <Icon name="locate" size={16} />{tn.nearMe}
              <select value={state.near.radius} onChange={(e) => setRadius(Number(e.target.value))} aria-label={tn.nearMe}
                className="h-7 cursor-pointer rounded-full bg-white/15 px-1.5 text-[13px] outline-none">
                {[...NEAR_RADII].sort((a, b) => a - b).map((r) => <option key={r} value={r} className="text-ink">{tn.radius(r)}</option>)}
              </select>
              <button type="button" onClick={clearNear} aria-label={tn.clearNear} className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/15">
                <Icon name="close" size={14} />
              </button>
            </div>
          ) : (
            <button type="button" onClick={goNear} disabled={locating}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-medium disabled:opacity-60">
              <Icon name="locate" size={17} />{locating ? tn.locating : tn.nearMe}
            </button>
          )}
          <button type="button" onClick={() => setFiltersOpen(true)}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium ${filterCount ? 'border-ink bg-ink text-white' : 'border-transparent bg-white'}`}>
            <Icon name="sliders" size={17} />{t.filters}
            {filterCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] text-white">{filterCount}</span>}
          </button>
          {state.locationId && locationName && (
            <button type="button" onClick={() => { setLocationName(null); update({ locationId: undefined }); }}
              className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-brand-700 ps-3.5 pe-2.5 text-sm text-white">
              {t.inLocation} {locationName}<Icon name="close" size={15} />
            </button>
          )}
          <div className="no-scrollbar flex min-w-0 gap-2 overflow-x-auto">
            <button type="button" onClick={() => toggleCategory(null)}
              className={`h-9 shrink-0 rounded-full border px-4 text-sm ${state.categories.length === 0 ? 'border-brand-700 bg-brand-700 text-white' : 'border-transparent bg-white hover:border-sand-300'}`}>{t.all}</button>
            {purposeCats.map((c) => (
              <button key={c.slug} type="button" onClick={() => toggleCategory(c.slug)} aria-pressed={state.categories.includes(c.slug)}
                className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-4 text-sm ${state.categories.includes(c.slug) ? 'border-brand-700 bg-brand-700 text-white' : 'border-transparent bg-white hover:border-sand-300'}`}>
                {locale === 'ar' ? c.nameAr : c.nameEn}
              </button>
            ))}
          </div>
        </div>
      </header>

      {nearErr && (
        <p role="alert" className="fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-2xl bg-ink px-4 py-3 text-center text-[14px] text-white shadow-xl">{nearErr}</p>
      )}
      {saving && <SaveSearchDialog locale={locale} defaultName={searchName} filters={savedFilters} defaultNotify={state.near ? 'instant' : 'daily'}
        onClose={(ok) => { setSaving(false); if (ok) { setSavedNote(true); setTimeout(() => setSavedNote(false), 4000); } }} />}
      {savedNote && (
        <p role="status" className="fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-2xl bg-ink px-4 py-3 text-center text-[14px] text-white shadow-xl">
          {te.saved} <Link href={`/${locale}/account/searches`} className="underline">{te.searches}</Link>
        </p>
      )}
      {/* ---------- body: list panel + map ---------- */}
      <main className="relative flex min-h-0 flex-1">
        <aside className={`${isList ? 'flex' : 'hidden lg:flex'} min-h-0 w-full flex-col bg-transparent ${isList ? '' : 'lg:w-[440px] lg:shrink-0'}`}>
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <p className="text-sm font-semibold" aria-live="polite">{total != null ? t.results(total) : t.loading}</p>
            <button type="button" onClick={startSave} className="ms-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-medium hover:bg-sand-50">
              <Icon name="bookmark" size={16} />{te.saveSearch}
            </button>
            <select value={state.sort} onChange={(e) => update({ sort: e.target.value as SearchState['sort'] })} aria-label={t.sort}
              className="h-9 rounded-full border border-sand-200 bg-white px-3 text-sm outline-none">
              {LIST_SORTS.filter((s) => s !== 'nearest' || state.near).map((s) => <option key={s} value={s}>{t.sorts[s]}</option>)}
            </select>
          </div>
          <div className={`min-h-0 flex-1 overflow-y-auto px-3 pb-24 lg:pb-4 ${loading ? 'opacity-60' : ''}`}>
            {list?.items.length === 0 && (state.near ? (
              <div className="mx-auto max-w-md rounded-3xl bg-white p-5 text-center shadow-[0_6px_20px_rgba(0,0,0,0.05)]">
                <p className="text-[16px] font-semibold">{tn.emptyTitle}</p>
                <p className="mt-1 text-[13.5px] text-muted">{tn.emptyBody}</p>
                <button type="button" onClick={startSave}
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-semibold text-white">
                  <Icon name="bell" size={17} />{tn.alertMe}
                </button>
                {nextRadius && (
                  <button type="button" onClick={() => setRadius(nextRadius)} className="mt-2 block w-full text-[13px] text-muted underline-offset-4 hover:text-ink hover:underline">
                    {tn.widen(nextRadius)}
                  </button>
                )}
              </div>
            ) : <p className="px-2 py-10 text-center text-muted">{t.noResults}</p>)}
            {isList && <p className="px-2 pb-2 text-[13px]"><Link href={`/${locale}/areas`} className="text-muted underline-offset-4 hover:text-ink hover:underline">{locale === 'ar' ? 'تصفّح حسب المنطقة' : 'Browse by area'}</Link></p>}
            <div className={`grid gap-2.5 ${isList ? 'mx-auto max-w-6xl lg:grid-cols-2 xl:grid-cols-3' : ''}`}>
              {list?.items.map((c) => <ListingCard key={c.id} card={c} locale={locale} active={c.ref === selectedRef} onHover={setHoverRef}
                awayLabel={state.near ? tn.away(distanceM(state.near, c)) : undefined} />)}
            </div>
            {list && list.items.length < list.total && (
              <button type="button" onClick={loadMore} className="mx-auto mt-4 block h-10 rounded-full border border-sand-200 bg-white px-6 text-sm font-medium hover:border-brand-500">
                {t.loadMore}
              </button>
            )}
          </div>
        </aside>

        <section className={`${isList ? 'invisible absolute inset-0 -z-10' : 'relative flex-1'}`} aria-label={t.map}>
          {mapFailed ? (
            <div className="grid h-full place-items-center bg-sand-100 p-6 text-center text-muted">{t.mapUnavailable}</div>
          ) : (
            <Map
              mapId={MAP_ID}
              defaultCenter={{ lat: camera.lat, lng: camera.lng }}
              defaultZoom={camera.zoom}
              minZoom={5}
              gestureHandling="greedy"
              disableDefaultUI
              zoomControl
              clickableIcons={false}
              restriction={{ latLngBounds: { west: EGYPT_BOUNDS.west - 3, south: EGYPT_BOUNDS.south - 3, east: EGYPT_BOUNDS.east + 3, north: EGYPT_BOUNDS.north + 3 }, strictBounds: false }}
              onClick={() => setSelectedRef(null)}
              className="h-full w-full"
            >
              <MapBridge onMap={onMap} onIdle={onIdle} onUserGesture={onUserGesture} />
              <MarkerLayer items={mapData?.items ?? []} purpose={state.purpose} locale={locale} selectedRef={selectedRef ?? hoverRef}
                onSelect={setSelectedRef} onClusterClick={(b) => fitBounds(b, 80)} />
              <NearLayer near={state.near} />
              <BoundaryLayer data={boundaries} activeId={state.locationId}
                onPick={(f) => { setLocationName(locale === 'ar' ? f.nameAr : f.nameEn); update({ locationId: f.id }); }} />
            </Map>
          )}

          {areaChanged && !mapFailed && (
            <button type="button" onClick={searchThisArea}
              className="absolute start-1/2 top-3 z-10 flex h-10 -translate-x-1/2 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-ink shadow-lg hover:bg-sand-50 rtl:translate-x-1/2">
              <Icon name="search" size={17} />{t.searchThisArea}
            </button>
          )}
          {!mapFailed && (
            <button type="button" onClick={goNear} disabled={locating} aria-label={tn.nearMe} title={tn.nearMe}
              className={`absolute end-3 top-3 z-10 grid h-11 w-11 place-items-center rounded-full shadow-lg disabled:opacity-60 ${state.near ? 'bg-ink text-white' : 'bg-white text-ink hover:bg-sand-50'}`}>
              <Icon name="locate" size={20} />
            </button>
          )}
          {loading && <div className="absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse bg-accent" />}
          {selectedRef && <PreviewCard refCode={selectedRef} locale={locale} onClose={() => setSelectedRef(null)} />}
        </section>

        {/* mobile map/list switch */}
        <button type="button" onClick={() => update({ view: isList ? 'map' : 'list' })}
          className="absolute bottom-5 start-1/2 z-20 flex h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white shadow-xl rtl:translate-x-1/2 lg:bottom-6">
          <Icon name={isList ? 'map' : 'list'} size={18} />{isList ? t.map : t.list}
        </button>
      </main>

      <FiltersSheet open={filtersOpen} locale={locale} purpose={state.purpose} value={state.filters}
        onClose={() => setFiltersOpen(false)} onApply={(filters) => { setFiltersOpen(false); update({ filters }); }} />
    </div>
  );
}

function PreviewCard({ refCode, locale, onClose }: { refCode: string; locale: Locale; onClose: () => void }) {
  const [card, setCard] = useState<Card | null>(null);
  const t = getDict(locale);
  useEffect(() => {
    let live = true;
    setCard(null);
    api.listing(refCode, locale).then((c) => live && setCard(c)).catch(() => {});
    return () => { live = false; };
  }, [refCode, locale]);
  return (
    <div className="absolute inset-x-3 bottom-20 z-20 mx-auto max-w-md">
      <div className="relative rounded-3xl bg-white p-1.5 shadow-2xl ring-1 ring-sand-200">
        {card ? <ListingCard card={card} locale={locale} /> : <div className="h-32 animate-pulse rounded-2xl bg-sand-100" />}
        <button type="button" onClick={onClose} aria-label={t.close}
          className="absolute -top-2.5 end-[-6px] grid h-7 w-7 place-items-center rounded-full bg-ink text-white shadow"><Icon name="close" size={14} /></button>
      </div>
    </div>
  );
}
