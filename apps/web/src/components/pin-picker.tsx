'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider, Map, useMap } from '@vis.gl/react-google-maps';
import { EGYPT_BOUNDS, type Locale, type ResolvedLocation } from '@makan/shared';
import { API_URL } from '@/lib/api';
import { getPublishDict } from '@/lib/i18n-publish';
import { SearchBox, type SearchPick } from './search-box';
import { Icon } from './icons';
import { Button } from './ui';

const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
/** Close enough to tell buildings apart. */
export const MIN_PIN_ZOOM = 17;

export interface DevicePosition { lat: number; lng: number; accuracy: number; at: number }

export interface PinResult { lat: number; lng: number; device: DevicePosition | null }

/**
 * Pick the exact building. The pin stays in the middle of the screen and the map moves
 * under it, which is precise with a thumb on a phone. "I'm here" jumps to the device
 * position and keeps it, so the listing can be verified on site in the same tap.
 */
export function PinPicker(props: {
  locale: Locale;
  initial: { lat: number; lng: number; zoom: number };
  busy?: boolean;
  error?: string | null;
  onConfirm: (r: PinResult) => void;
}) {
  return (
    <APIProvider apiKey={MAPS_KEY} language={props.locale} region="EG" libraries={['places']}>
      <Picker {...props} />
    </APIProvider>
  );
}

function Picker({ locale, initial, busy, error, onConfirm }: Parameters<typeof PinPicker>[0]) {
  const t = getPublishDict(locale);
  const [center, setCenter] = useState({ lat: initial.lat, lng: initial.lng });
  const [zoom, setZoom] = useState(initial.zoom);
  const [moving, setMoving] = useState(false);
  const [resolved, setResolved] = useState<ResolvedLocation | null>(null);
  const [satellite, setSatellite] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState(false);
  const device = useRef<DevicePosition | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);

  // Which area is under the pin (debounced, once the map settles).
  useEffect(() => {
    if (moving) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`${API_URL}/v1/locations/resolve?lat=${center.lat.toFixed(6)}&lng=${center.lng.toFixed(6)}`, { signal: ctrl.signal })
        .then((r) => r.json()).then(setResolved).catch(() => {});
    }, 250);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [center, moving]);

  const locate = () => {
    if (!navigator.geolocation) return setGeoError(true);
    setLocating(true); setGeoError(false);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        device.current = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() };
        mapRef.current?.moveCamera({ center: { lat: p.coords.latitude, lng: p.coords.longitude }, zoom: 19 });
      },
      () => { setLocating(false); setGeoError(true); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  };

  const onPick = (p: SearchPick) => {
    const m = mapRef.current;
    if (!m) return;
    if (p.kind === 'location') {
      const b = p.location.bounds;
      if (b) m.fitBounds({ west: b.west, south: b.south, east: b.east, north: b.north });
      else m.moveCamera({ center: { lat: p.location.lat, lng: p.location.lng }, zoom: 15 });
    } else if (p.location) m.moveCamera({ center: p.location, zoom: 18 });
    else if (p.viewport) m.fitBounds(p.viewport);
  };

  const zoomedIn = zoom >= MIN_PIN_ZOOM;
  const launched = resolved?.launched ?? false;
  const area = resolved && [resolved.compound, resolved.district, resolved.city].filter(Boolean)
    .map((x) => (locale === 'ar' ? x!.nameAr : x!.nameEn)).filter((n, i, a) => a.indexOf(n) === i).join(locale === 'ar' ? '، ' : ', ');
  const canConfirm = zoomedIn && launched && !moving && !busy;

  return (
    <div className="relative h-full w-full">
      <Map
        mapId={MAP_ID}
        defaultCenter={initial}
        defaultZoom={initial.zoom}
        mapTypeId={satellite ? 'hybrid' : 'roadmap'}
        gestureHandling="greedy"
        disableDefaultUI
        zoomControl
        clickableIcons={false}
        tilt={0}
        restriction={{ latLngBounds: { west: EGYPT_BOUNDS.west, south: EGYPT_BOUNDS.south, east: EGYPT_BOUNDS.east, north: EGYPT_BOUNDS.north }, strictBounds: false }}
        onCameraChanged={(e) => { setMoving(true); setZoom(e.detail.zoom); }}
        onIdle={(e) => {
          const c = e.map.getCenter();
          if (c) setCenter({ lat: c.lat(), lng: c.lng() });
          setZoom(e.map.getZoom() ?? zoom);
          setMoving(false);
        }}
        className="h-full w-full"
      >
        <MapHandle onMap={(m) => { mapRef.current = m; }} />
      </Map>

      {/* fixed centre pin */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div className={`-translate-y-[22px] transition-transform ${moving ? '-translate-y-[30px]' : ''}`}>
          <svg width="44" height="54" viewBox="0 0 44 54" aria-hidden>
            <path d="M22 53s18-16.2 18-30.5C40 10.6 31.9 3 22 3S4 10.6 4 22.5C4 36.8 22 53 22 53Z" fill="#4B3BFF" stroke="#fff" strokeWidth="3" />
            <path d="M15 31V20a7 7 0 0 1 14 0v11" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
            <circle cx="22" cy="23.5" r="2.6" fill="#FFB547" />
          </svg>
        </div>
        <span className={`absolute h-2 w-2 rounded-full bg-ink/40 transition ${moving ? 'scale-150 opacity-60' : ''}`} />
      </div>

      {/* top: search + guidance */}
      <div className="absolute inset-x-3 top-3 space-y-2 sm:inset-x-auto sm:start-4 sm:w-[420px]">
        <SearchBox locale={locale} onPick={onPick} biasBounds={() => mapRef.current?.getBounds() ?? undefined} />
        <div className="rounded-2xl bg-white/95 p-3 text-[13px] leading-5 shadow-md backdrop-blur">
          <p className="font-semibold">{t.pinTitle}</p>
          <p className="mt-0.5 text-muted">{t.pinSub}</p>
        </div>
      </div>

      {/* map controls */}
      <div className="absolute end-3 top-44 flex flex-col gap-2 sm:top-3">
        <button type="button" onClick={() => setSatellite((s) => !s)} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-medium shadow-md">
          <Icon name="layers" size={17} />{satellite ? t.mapView : t.satellite}
        </button>
      </div>

      {/* bottom sheet */}
      <div className="absolute inset-x-0 bottom-0 p-3 sm:start-4 sm:end-auto sm:bottom-4 sm:w-[420px] sm:p-0">
        <div className="space-y-3 rounded-3xl bg-white p-4 shadow-2xl">
          <button type="button" onClick={locate} disabled={locating}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-verified/40 bg-verified/5 py-3 text-[14.5px] font-semibold text-verified">
            <Icon name="locate" size={19} />{locating ? t.locating : t.imHere}
          </button>
          {geoError && <p className="text-[12.5px] text-red-600">{t.geoDenied}</p>}
          <div className="flex min-h-6 items-center gap-2 text-[13.5px]">
            <Icon name="pin" size={17} className={launched ? 'text-brand-700' : 'text-muted'} />
            {!resolved || moving ? <span className="text-muted">…</span>
              : launched ? <span className="font-medium">{area}</span>
              : <span className="text-muted">{area ? `${area} · ` : ''}{t.areaNotLaunched}</span>}
          </div>
          {!zoomedIn && <p className="rounded-xl bg-promo/15 px-3 py-2 text-[13px]">{t.zoomCloser}</p>}
          {error && <p className="text-[13px] text-red-600">{error}</p>}
          <Button className="w-full" disabled={!canConfirm} loading={busy}
            onClick={() => {
              const d = device.current;
              // The device position only counts if the pin wasn't dragged far from it and it's recent.
              const fresh = d && Date.now() - d.at < 10 * 60_000 ? d : null;
              onConfirm({ ...center, device: fresh });
            }}>
            <Icon name="check" size={18} />{t.confirmPin}
          </Button>
        </div>
      </div>
    </div>
  );
}

function MapHandle({ onMap }: { onMap: (m: google.maps.Map) => void }) {
  const map = useMap();
  const cb = useCallback(onMap, [onMap]);
  useEffect(() => { if (map) cb(map); }, [map, cb]);
  return null;
}
