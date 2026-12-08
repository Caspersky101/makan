'use client';

import { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { MarkerClusterer, SuperClusterAlgorithm } from '@googlemaps/markerclusterer';
import { formatPriceShort, type BBox, type BoundaryFeatureCollection, type Locale, type MapCluster, type MapPoint, type Purpose } from '@makan/shared';

type Adv = google.maps.marker.AdvancedMarkerElement;

/** Keeps a handle on the map instance and reports camera events to the explorer. */
export function MapBridge({ onMap, onIdle, onUserGesture }: {
  onMap: (m: google.maps.Map) => void;
  onIdle: () => void;
  onUserGesture: () => void;
}) {
  const map = useMap();
  const handlers = useRef({ onIdle, onUserGesture });
  handlers.current = { onIdle, onUserGesture };
  useEffect(() => {
    if (!map) return;
    onMap(map);
    const l = [
      map.addListener('idle', () => handlers.current.onIdle()),
      map.addListener('dragstart', () => handlers.current.onUserGesture()),
    ];
    return () => l.forEach((x) => x.remove());
  }, [map, onMap]);
  return null;
}

function pinElement(p: MapPoint, purpose: Purpose, locale: Locale) {
  const el = document.createElement('div');
  el.className = 'price-pin';
  el.dataset.purpose = purpose;
  el.dataset.promoted = String(p.promoted);
  el.dataset.verified = String(p.verified);
  el.textContent = formatPriceShort(p.price, locale);
  return el;
}

function clusterElement(count: number, minPrice: number | null, locale: Locale) {
  const el = document.createElement('div');
  el.className = 'cluster-pin';
  el.dataset.size = count >= 100 ? 'l' : count >= 20 ? 'm' : 's';
  el.textContent = count >= 1000 ? `${Math.round(count / 100) / 10}k` : String(count);
  if (minPrice != null) el.title = (locale === 'ar' ? 'يبدأ من ' : 'From ') + formatPriceShort(minPrice, locale);
  return el;
}

/**
 * Renders price markers. Points are merged on the client with MarkerClusterer when they
 * overlap; server clusters (returned when a viewport holds too many listings) are drawn
 * as count bubbles that zoom in on tap.
 */
export function MarkerLayer({ items, purpose, locale, selectedRef, onSelect, onClusterClick }: {
  items: Array<MapPoint | MapCluster>;
  purpose: Purpose;
  locale: Locale;
  selectedRef: string | null;
  onSelect: (ref: string) => void;
  onClusterClick: (bounds: BBox) => void;
}) {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');
  const clusterer = useRef<MarkerClusterer | null>(null);
  const points = useRef(new Map<string, { marker: Adv; el: HTMLElement; price: number }>());
  const serverClusters = useRef<Adv[]>([]);
  const cb = useRef({ onSelect, onClusterClick });
  cb.current = { onSelect, onClusterClick };

  // One clusterer for the lifetime of the map.
  useEffect(() => {
    if (!map || !markerLib) return;
    const priceOf = (m: unknown) => (m as { __price?: number }).__price ?? Infinity;
    clusterer.current = new MarkerClusterer({
      map,
      algorithm: new SuperClusterAlgorithm({ radius: 72, maxZoom: 16 }),
      renderer: {
        render: ({ count, position, markers }) => {
          const min = Math.min(...markers.map(priceOf));
          return new markerLib.AdvancedMarkerElement({
            position, content: clusterElement(count, Number.isFinite(min) ? min : null, locale), zIndex: 1000 + count,
          });
        },
      },
    });
    return () => { clusterer.current?.clearMarkers(); clusterer.current?.setMap(null); clusterer.current = null; };
  }, [map, markerLib, locale]);

  // Sync markers with the latest results (diffed by listing id).
  useEffect(() => {
    if (!map || !markerLib || !clusterer.current) return;
    const nextPoints = items.filter((i): i is MapPoint => i.type === 'point');
    const nextIds = new Set(nextPoints.map((p) => p.id));

    for (const [id, m] of points.current) if (!nextIds.has(id)) points.current.delete(id);
    for (const p of nextPoints) {
      const existing = points.current.get(p.id);
      if (existing) { existing.el.dataset.purpose = purpose; continue; }
      const el = pinElement(p, purpose, locale);
      const marker = new markerLib.AdvancedMarkerElement({
        position: { lat: p.lat, lng: p.lng }, content: el, zIndex: p.promoted ? 500 : undefined,
        title: formatPriceShort(p.price, locale),
      });
      (marker as unknown as { __price: number }).__price = p.price;
      marker.addListener('click', () => cb.current.onSelect(p.ref));
      el.dataset.ref = p.ref;
      points.current.set(p.id, { marker, el, price: p.price });
    }
    clusterer.current.clearMarkers(true);
    clusterer.current.addMarkers([...points.current.values()].map((v) => v.marker));

    serverClusters.current.forEach((m) => (m.map = null));
    serverClusters.current = items
      .filter((i): i is MapCluster => i.type === 'cluster')
      .map((c) => {
        const marker = new markerLib.AdvancedMarkerElement({
          map, position: { lat: c.lat, lng: c.lng }, content: clusterElement(c.count, c.minPrice, locale), zIndex: 1000 + c.count,
        });
        marker.addListener('click', () => cb.current.onClusterClick(c.bounds));
        return marker;
      });
  }, [items, map, markerLib, purpose, locale]);

  useEffect(() => () => { serverClusters.current.forEach((m) => (m.map = null)); }, []);

  // Highlight the selected listing.
  useEffect(() => {
    for (const { el } of points.current.values()) el.dataset.selected = String(el.dataset.ref === selectedRef);
  }, [selectedRef, items]);

  return null;
}

/** Compound outlines (GeoJSON) drawn on the map's data layer. Tap one to filter by it. */
export function BoundaryLayer({ data, activeId, onPick }: {
  data: BoundaryFeatureCollection | null;
  activeId?: string;
  onPick: (f: { id: string; nameAr: string; nameEn: string }) => void;
}) {
  const map = useMap();
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!map) return;
    const l = map.data.addListener('click', (e: google.maps.Data.MouseEvent) => {
      pick.current({ id: String(e.feature.getProperty('id')), nameAr: String(e.feature.getProperty('nameAr')), nameEn: String(e.feature.getProperty('nameEn')) });
    });
    return () => l.remove();
  }, [map]);

  useEffect(() => {
    if (!map) return;
    map.data.setStyle((f) => {
      const active = f.getProperty('id') === activeId;
      return {
        fillColor: '#4b3bff', fillOpacity: active ? 0.16 : 0.06,
        strokeColor: '#4b3bff', strokeOpacity: 0.85, strokeWeight: active ? 2.5 : 1.5, zIndex: 0, clickable: true,
      };
    });
  }, [map, activeId]);

  useEffect(() => {
    if (!map) return;
    map.data.forEach((f) => map.data.remove(f));
    if (data?.features.length) map.data.addGeoJson(data);
  }, [map, data]);

  return null;
}

/** "Near me": the searched circle and a dot where the visitor stands. */
export function NearLayer({ near }: { near: { lat: number; lng: number; radius: number } | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !near) return;
    const center = { lat: near.lat, lng: near.lng };
    const circle = new google.maps.Circle({
      map, center, radius: near.radius, clickable: false,
      strokeColor: '#111111', strokeOpacity: 0.55, strokeWeight: 1.5, fillColor: '#111111', fillOpacity: 0.05,
    });
    // A fixed-size dot where the visitor stands.
    const me = new google.maps.Marker({
      map, position: center, clickable: false, zIndex: 999,
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 7, fillColor: '#a8324a', fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 3 },
    });
    return () => { circle.setMap(null); me.setMap(null); };
  }, [map, near]);
  return null;
}
