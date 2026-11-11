'use client';

import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import { mapToken } from '@/components/common/map/env';
import Marker from '@/components/common/map/marker';
import SiteMarker from '@/components/common/map/site-marker';
import { SITE_COORDS } from '@/lib/logistics/engine';
import type { LngLat } from '@/lib/logistics/types';
import type { Team } from '@/mock-data/teams';

mapboxgl.accessToken = mapToken.mapbox.accessToken;

export interface MapRoute {
   id: string;
   label: string;
   coords: LngLat[];
   state: 'selected' | 'alternative' | 'avoided';
   /** Shown when the user clicks a route the planner did not choose. */
   reasons: string[];
}

export interface MapPin {
   id: string;
   coord: LngLat;
   tone: 'ok' | 'warn' | 'bad' | 'info';
   glyph: string;
   title: string;
   detail: string;
   action?: { label: string; onClick: () => void };
}

interface LogisticsMapProps {
   modules: Team[];
   selected: Team | null;
   onSelect: (module: Team | null) => void;
   routes: MapRoute[];
   pins: MapPin[];
   /** Allow dragging the selected route through another road. */
   draggable: boolean;
   via: LngLat | null;
   onDragRoute: (via: LngLat) => void;
   onPickRoute: (id: string) => void;
   truck: LngLat | null;
   driven: LngLat[] | null;
   /** Changes whenever the map should re-frame the routes. */
   fitKey: string;
   bottomPadding: number;
}

const SRC_ROUTES = 'lg-routes';
const SRC_DRIVEN = 'lg-driven';
const L_AVOIDED = 'lg-avoided';
const L_ALT = 'lg-alt';
const L_SELECTED_CASING = 'lg-selected-casing';
const L_SELECTED = 'lg-selected';
const L_HIT_OTHER = 'lg-hit-other';
const L_HIT_SELECTED = 'lg-hit-selected';
const L_DRIVEN = 'lg-driven-line';

const TONE: Record<MapPin['tone'], string> = {
   ok: '#16a34a',
   warn: '#d97706',
   bad: '#dc2626',
   info: '#2563eb',
};

const line = (coords: LngLat[], properties: Record<string, unknown> = {}): GeoJSON.Feature => ({
   type: 'Feature',
   properties,
   geometry: { type: 'LineString', coordinates: coords },
});

function el(tag: string, style: Partial<CSSStyleDeclaration>, text?: string) {
   const node = document.createElement(tag);
   Object.assign(node.style, style);
   if (text != null) node.textContent = text;
   return node;
}

function popupContent(
   title: string,
   lines: string[],
   action?: { label: string; onClick: () => void }
): HTMLElement {
   const root = el('div', {
      font: '12px/1.45 system-ui, sans-serif',
      color: '#111',
      maxWidth: '260px',
   });
   root.appendChild(el('div', { fontWeight: '600', fontSize: '13px', marginBottom: '4px' }, title));
   for (const l of lines) root.appendChild(el('div', { marginTop: '2px' }, l));
   if (action) {
      const btn = el(
         'button',
         {
            marginTop: '8px',
            padding: '5px 10px',
            borderRadius: '6px',
            background: '#111',
            color: '#fff',
            fontWeight: '500',
            cursor: 'pointer',
            border: '0',
         },
         action.label
      );
      btn.onclick = action.onClick;
      root.appendChild(btn);
   }
   return root;
}

export default function LogisticsMap({
   modules,
   selected,
   onSelect,
   routes,
   pins,
   draggable,
   via,
   onDragRoute,
   onPickRoute,
   truck,
   driven,
   fitKey,
   bottomPadding,
}: LogisticsMapProps) {
   const containerRef = useRef<HTMLDivElement>(null);
   const mapRef = useRef<mapboxgl.Map | null>(null);
   const [loaded, setLoaded] = useState(false);
   const popupRef = useRef<mapboxgl.Popup | null>(null);
   const pinMarkersRef = useRef<mapboxgl.Marker[]>([]);
   const truckRef = useRef<mapboxgl.Marker | null>(null);
   const viaRef = useRef<mapboxgl.Marker | null>(null);

   // Latest props for the long-lived map event handlers.
   const live = useRef({ routes, draggable, onDragRoute, onPickRoute });
   live.current = { routes, draggable, onDragRoute, onPickRoute };

   // ─── Map init ────────────────────────────────────────────────────────────
   useEffect(() => {
      if (!containerRef.current) return;
      const map = new mapboxgl.Map({
         accessToken: mapToken.mapbox.accessToken,
         container: containerRef.current,
         style: 'mapbox://styles/mapbox/standard-satellite',
         center: SITE_COORDS,
         zoom: 6,
      });
      mapRef.current = map;

      map.on('load', () => {
         const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
         map.addSource(SRC_ROUTES, { type: 'geojson', data: empty });
         map.addSource(SRC_DRIVEN, { type: 'geojson', data: empty });
         const round = { 'line-join': 'round', 'line-cap': 'round' } as const;

         map.addLayer({
            id: L_AVOIDED,
            type: 'line',
            source: SRC_ROUTES,
            filter: ['==', ['get', 'state'], 'avoided'],
            layout: round,
            paint: {
               'line-color': '#f87171',
               'line-width': 3.5,
               'line-dasharray': [1.2, 1.6],
               'line-emissive-strength': 1,
            },
         });
         map.addLayer({
            id: L_ALT,
            type: 'line',
            source: SRC_ROUTES,
            filter: ['==', ['get', 'state'], 'alternative'],
            layout: round,
            paint: {
               'line-color': '#cbd5e1',
               'line-width': 4,
               'line-opacity': 0.9,
               'line-emissive-strength': 1,
            },
         });
         map.addLayer({
            id: L_SELECTED_CASING,
            type: 'line',
            source: SRC_ROUTES,
            filter: ['==', ['get', 'state'], 'selected'],
            layout: round,
            paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-emissive-strength': 1 },
         });
         map.addLayer({
            id: L_SELECTED,
            type: 'line',
            source: SRC_ROUTES,
            filter: ['==', ['get', 'state'], 'selected'],
            layout: round,
            paint: { 'line-color': '#2563eb', 'line-width': 5, 'line-emissive-strength': 1 },
         });
         map.addLayer({
            id: L_DRIVEN,
            type: 'line',
            source: SRC_DRIVEN,
            layout: round,
            paint: { 'line-color': '#22c55e', 'line-width': 5, 'line-emissive-strength': 1 },
         });
         // Wide invisible lines so routes are easy to click and grab.
         map.addLayer({
            id: L_HIT_OTHER,
            type: 'line',
            source: SRC_ROUTES,
            filter: ['!=', ['get', 'state'], 'selected'],
            paint: { 'line-color': '#000', 'line-width': 18, 'line-opacity': 0.001 },
         });
         map.addLayer({
            id: L_HIT_SELECTED,
            type: 'line',
            source: SRC_ROUTES,
            filter: ['==', ['get', 'state'], 'selected'],
            paint: { 'line-color': '#000', 'line-width': 18, 'line-opacity': 0.001 },
         });

         // "Why not this road?"
         map.on('click', L_HIT_OTHER, (e) => {
            const id = e.features?.[0]?.properties?.id as string | undefined;
            const route = live.current.routes.find((r) => r.id === id);
            if (!route) return;
            popupRef.current?.remove();
            popupRef.current = new mapboxgl.Popup({ closeButton: true, maxWidth: '300px' })
               .setLngLat(e.lngLat)
               .setDOMContent(
                  popupContent(
                     `${route.label} is not reccomended because`,
                     route.reasons.map((r) => `• ${r}`),
                     live.current.draggable
                        ? {
                             label: `Use ${route.label} anyway`,
                             onClick: () => {
                                popupRef.current?.remove();
                                live.current.onPickRoute(route.id);
                             },
                          }
                        : undefined
                  )
               )
               .addTo(map);
         });
         map.on('mouseenter', L_HIT_OTHER, () => (map.getCanvas().style.cursor = 'help'));
         map.on('mouseleave', L_HIT_OTHER, () => (map.getCanvas().style.cursor = ''));

         // Drag the selected route through another road.
         map.on('mouseenter', L_HIT_SELECTED, () => {
            if (live.current.draggable) map.getCanvas().style.cursor = 'grab';
         });
         map.on('mouseleave', L_HIT_SELECTED, () => (map.getCanvas().style.cursor = ''));
         map.on('mousedown', L_HIT_SELECTED, (e) => {
            if (!live.current.draggable) return;
            e.preventDefault();
            map.getCanvas().style.cursor = 'grabbing';
            const ghost = new mapboxgl.Marker({ element: viaElement() })
               .setLngLat(e.lngLat)
               .addTo(map);
            const move = (m: mapboxgl.MapMouseEvent) => ghost.setLngLat(m.lngLat);
            map.on('mousemove', move);
            map.once('mouseup', (u) => {
               map.off('mousemove', move);
               ghost.remove();
               map.getCanvas().style.cursor = '';
               const moved = Math.hypot(u.point.x - e.point.x, u.point.y - e.point.y);
               if (moved > 6) live.current.onDragRoute([u.lngLat.lng, u.lngLat.lat]);
            });
         });

         setLoaded(true);
         map.resize();
      });

      let resizeTimeout: ReturnType<typeof setTimeout>;
      const observer = new ResizeObserver(() => {
         clearTimeout(resizeTimeout);
         resizeTimeout = setTimeout(() => map.resize(), 100);
      });
      observer.observe(containerRef.current);

      return () => {
         clearTimeout(resizeTimeout);
         observer.disconnect();
         map.remove();
         mapRef.current = null;
      };
   }, []);

   // ─── Routes ──────────────────────────────────────────────────────────────
   useEffect(() => {
      const map = mapRef.current;
      if (!map || !loaded) return;
      (map.getSource(SRC_ROUTES) as mapboxgl.GeoJSONSource | undefined)?.setData({
         type: 'FeatureCollection',
         features: routes.map((r) => line(r.coords, { id: r.id, state: r.state })),
      });
      popupRef.current?.remove();
   }, [routes, loaded]);

   useEffect(() => {
      const map = mapRef.current;
      if (!map || !loaded) return;
      (map.getSource(SRC_DRIVEN) as mapboxgl.GeoJSONSource | undefined)?.setData({
         type: 'FeatureCollection',
         features: driven && driven.length > 1 ? [line(driven)] : [],
      });
   }, [driven, loaded]);

   // ─── Framing ─────────────────────────────────────────────────────────────
   useEffect(() => {
      const map = mapRef.current;
      if (!map || !loaded) return;
      const padding = { top: 70, left: 60, right: 60, bottom: bottomPadding + 40 };
      if (routes.length > 0) {
         const bounds = new mapboxgl.LngLatBounds();
         for (const r of routes) for (const c of r.coords) bounds.extend(c);
         map.fitBounds(bounds, { padding, duration: 900, maxZoom: 11 });
      } else if (selected) {
         const bounds = new mapboxgl.LngLatBounds();
         bounds.extend(selected.geometry.coordinates);
         bounds.extend(SITE_COORDS);
         map.fitBounds(bounds, { padding, duration: 900, maxZoom: 9 });
      }
      // Re-frame only when the caller asks, not on every route restyle.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [fitKey, loaded]);

   // ─── Pins (restrictions, weather, live alerts) ───────────────────────────
   useEffect(() => {
      const map = mapRef.current;
      if (!map || !loaded) return;
      pinMarkersRef.current.forEach((m) => m.remove());
      pinMarkersRef.current = pins.map((pin) => {
         const node = el(
            'div',
            {
               width: '24px',
               height: '24px',
               borderRadius: '50%',
               background: TONE[pin.tone],
               border: '2px solid #fff',
               boxShadow: '0 1px 4px rgba(0,0,0,.5)',
               color: '#fff',
               font: '700 12px/20px system-ui, sans-serif',
               textAlign: 'center',
               cursor: 'pointer',
            },
            pin.glyph
         );
         node.title = pin.title;
         const popup = new mapboxgl.Popup({ offset: 16, maxWidth: '300px' }).setDOMContent(
            popupContent(
               pin.title,
               [pin.detail],
               pin.action && {
                  label: pin.action.label,
                  onClick: () => {
                     popup.remove();
                     pin.action!.onClick();
                  },
               }
            )
         );
         return new mapboxgl.Marker({ element: node })
            .setLngLat(pin.coord)
            .setPopup(popup)
            .addTo(map);
      });
      return () => {
         pinMarkersRef.current.forEach((m) => m.remove());
         pinMarkersRef.current = [];
      };
   }, [pins, loaded]);

   // ─── Via handle (kept after a drag so it can be dragged again) ───────────
   useEffect(() => {
      const map = mapRef.current;
      if (!map || !loaded) return;
      viaRef.current?.remove();
      viaRef.current = null;
      if (!via) return;
      const marker = new mapboxgl.Marker({ element: viaElement(), draggable })
         .setLngLat(via)
         .addTo(map);
      marker.on('dragend', () => {
         const p = marker.getLngLat();
         live.current.onDragRoute([p.lng, p.lat]);
      });
      viaRef.current = marker;
      return () => {
         marker.remove();
      };
   }, [via, draggable, loaded]);

   // ─── Truck ───────────────────────────────────────────────────────────────
   useEffect(() => {
      const map = mapRef.current;
      if (!map || !loaded) return;
      if (!truck) {
         truckRef.current?.remove();
         truckRef.current = null;
         return;
      }
      if (!truckRef.current) {
         const node = el('div', {
            width: '34px',
            height: '34px',
            borderRadius: '50%',
            background: '#111827',
            border: '3px solid #22c55e',
            boxShadow: '0 2px 8px rgba(0,0,0,.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
         });
         node.innerHTML =
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';
         node.title = 'Truck (simulated position)';
         truckRef.current = new mapboxgl.Marker({ element: node }).setLngLat(truck).addTo(map);
      } else {
         truckRef.current.setLngLat(truck);
      }
   }, [truck, loaded]);

   useEffect(
      () => () => {
         truckRef.current?.remove();
         truckRef.current = null;
      },
      []
   );

   return (
      <div className="w-full h-full overflow-hidden relative">
         <div className="h-full w-full text-black" ref={containerRef} />
         {loaded && <SiteMarker lat={SITE_COORDS[0]} long={SITE_COORDS[1]} map={mapRef.current!} />}
         {loaded &&
            modules.map((m) => (
               <Marker
                  key={m.id}
                  feature={m}
                  map={mapRef.current!}
                  selectedStore={selected}
                  setSelectedStore={onSelect}
               />
            ))}
      </div>
   );
}

function viaElement(): HTMLElement {
   const node = el('div', {
      width: '18px',
      height: '18px',
      borderRadius: '50%',
      background: '#fff',
      border: '4px solid #2563eb',
      boxShadow: '0 1px 4px rgba(0,0,0,.5)',
      cursor: 'grab',
   });
   node.title = 'Drag to reroute';
   return node;
}
