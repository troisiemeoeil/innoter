'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import * as turf from '@turf/turf';
import { ChevronsLeftRight } from 'lucide-react';
import { mapToken } from '@/components/common/map/env';
import {
   accessPathFeatures,
   distanceM,
   readMeasurement,
   type LocatedChange,
   type Measurement,
   type MeasureKind,
} from '@/lib/offload/survey';
import { flights, type ImageCorners, type LngLat } from '@/mock-data/drone-flights';

mapboxgl.accessToken = mapToken.mapbox.accessToken;

export type OffloadTool = 'select' | 'draw-area' | MeasureKind;

export interface MapArea {
   id: string;
   name: string;
   status: 'available' | 'occupied' | 'scheduled';
   geometry: GeoJSON.Feature<GeoJSON.Polygon>;
}

interface OffloadMapProps {
   corners: ImageCorners;
   onCornersChange: (corners: ImageCorners) => void;
   adjustMode: boolean;
   opacity: number;
   compare: boolean;
   changes: LocatedChange[];
   showChanges: boolean;
   selectedChangeId: string | null;
   areas: MapArea[];
   selectedAreaId: string | null;
   onSelectArea: (id: string | null) => void;
   tool: OffloadTool;
   onToolChange: (tool: OffloadTool) => void;
   onAreaDrawn: (feature: GeoJSON.Feature<GeoJSON.Polygon>) => void;
   /** Bump to drop the polygon being drawn (after it is saved or discarded). */
   clearDraftKey: number;
   measurements: Measurement[];
   onAddMeasurement: (m: Measurement) => void;
   requiredM: number | null;
   sunElevationDeg: number;
   /** Fly to this box when `key` changes. */
   focus: { key: number; ring: LngLat[] } | null;
}

const STYLE = 'mapbox://styles/mapbox/satellite-streets-v12';
const SITE_CENTER: LngLat = [23.146389309987672, 63.83318837748356];
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const CHANGE_COLOR: mapboxgl.ExpressionSpecification = [
   'match',
   ['get', 'kind'],
   'blocked_access',
   '#ef4444',
   'new_materials',
   '#f59e0b',
   'materials_removed',
   '#38bdf8',
   'excavation',
   '#a855f7',
   '#94a3b8',
];
const AREA_COLOR: mapboxgl.ExpressionSpecification = [
   'match',
   ['get', 'status'],
   'available',
   '#22c55e',
   'occupied',
   '#ef4444',
   '#3b82f6',
];
const TONE_COLOR: mapboxgl.ExpressionSpecification = [
   'match',
   ['get', 'tone'],
   'ok',
   '#22c55e',
   'bad',
   '#ef4444',
   '#facc15',
];

const label = (
   id: string,
   source: string,
   color = '#ffffff'
): mapboxgl.SymbolLayerSpecification => ({
   id,
   type: 'symbol',
   source,
   filter: ['has', 'label'],
   layout: {
      'text-field': ['get', 'label'],
      'text-size': 12,
      'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
      'text-offset': [0, -1.1],
      'text-allow-overlap': true,
   },
   paint: { 'text-color': color, 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.6 },
});

/** The same overlay stack goes on the live map and on the comparison map. */
function installLayers(
   map: mapboxgl.Map,
   imageUrl: string,
   corners: ImageCorners,
   opacity: number
) {
   map.addSource('flight', { type: 'image', url: imageUrl, coordinates: corners });
   for (const id of ['paths', 'changes', 'areas', 'measure']) {
      map.addSource(id, { type: 'geojson', data: EMPTY });
   }
   map.addLayer({
      id: 'flight',
      type: 'raster',
      source: 'flight',
      paint: { 'raster-fade-duration': 0, 'raster-opacity': opacity },
   });
   map.addLayer({
      id: 'paths-line',
      type: 'line',
      source: 'paths',
      paint: {
         'line-color': '#ffffff',
         'line-width': 2,
         'line-dasharray': [2, 2],
         'line-opacity': 0.9,
      },
   });
   map.addLayer(label('paths-label', 'paths'));

   map.addLayer({
      id: 'areas-fill',
      type: 'fill',
      source: 'areas',
      paint: {
         'fill-color': AREA_COLOR,
         'fill-opacity': ['case', ['get', 'selected'], 0.45, 0.25],
      },
   });
   map.addLayer({
      id: 'areas-line',
      type: 'line',
      source: 'areas',
      paint: { 'line-color': AREA_COLOR, 'line-width': ['case', ['get', 'selected'], 3.5, 2] },
   });
   map.addLayer(label('areas-label', 'areas'));

   map.addLayer({
      id: 'changes-fill',
      type: 'fill',
      source: 'changes',
      paint: {
         'fill-color': CHANGE_COLOR,
         'fill-opacity': ['case', ['get', 'selected'], 0.4, 0.18],
      },
   });
   map.addLayer({
      id: 'changes-line',
      type: 'line',
      source: 'changes',
      paint: { 'line-color': CHANGE_COLOR, 'line-width': ['case', ['get', 'selected'], 4, 2.5] },
   });
   map.addLayer(label('changes-label', 'changes'));

   map.addLayer({
      id: 'measure-fill',
      type: 'fill',
      source: 'measure',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': '#facc15', 'fill-opacity': 0.2 },
   });
   map.addLayer({
      id: 'measure-line',
      type: 'line',
      source: 'measure',
      filter: ['!=', ['geometry-type'], 'Point'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': TONE_COLOR, 'line-width': 3 },
   });
   map.addLayer({
      id: 'measure-point',
      type: 'circle',
      source: 'measure',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'label']]],
      paint: {
         'circle-radius': 4,
         'circle-color': '#ffffff',
         'circle-stroke-color': '#111827',
         'circle-stroke-width': 1.5,
      },
   });
   map.addLayer(label('measure-label', 'measure'));
}

export default function OffloadMap(props: OffloadMapProps) {
   const {
      corners,
      onCornersChange,
      adjustMode,
      opacity,
      compare,
      changes,
      showChanges,
      selectedChangeId,
      areas,
      selectedAreaId,
      tool,
      clearDraftKey,
      measurements,
      requiredM,
      sunElevationDeg,
      focus,
   } = props;

   const wrapRef = useRef<HTMLDivElement>(null);
   const mainRef = useRef<HTMLDivElement>(null);
   const compareRef = useRef<HTMLDivElement>(null);
   const map = useRef<mapboxgl.Map | null>(null);
   const cmp = useRef<mapboxgl.Map | null>(null);
   const draw = useRef<MapboxDraw | null>(null);
   const [loaded, setLoaded] = useState(false);
   const [cmpLoaded, setCmpLoaded] = useState(false);
   const cmpReady = useRef(false);
   const [swipe, setSwipe] = useState(50);
   const [hint, setHint] = useState<string | null>(null);

   // Latest props for long-lived map handlers.
   const live = useRef(props);
   live.current = props;
   const draft = useRef<{ points: LngLat[]; cursor: LngLat | null }>({ points: [], cursor: null });

   // Style changes are refused while a style is still settling, so wait for it.
   const both = useCallback((fn: (m: mapboxgl.Map) => void) => {
      const run = (m: mapboxgl.Map) => {
         if (m.isStyleLoaded()) fn(m);
         else m.once('idle', () => fn(m));
      };
      if (map.current) run(map.current);
      if (cmp.current && cmpReady.current) run(cmp.current);
   }, []);
   const setData = useCallback(
      (source: string, features: GeoJSON.Feature[]) =>
         both((m) =>
            (m.getSource(source) as mapboxgl.GeoJSONSource | undefined)?.setData({
               type: 'FeatureCollection',
               features,
            })
         ),
      [both]
   );

   // ─── Measurement rendering (saved ones plus the one being drawn) ─────────
   const renderMeasure = useCallback(() => {
      const p = live.current;
      const opts = { requiredM: p.requiredM, sunElevationDeg: p.sunElevationDeg };
      const features: GeoJSON.Feature[] = [];
      const add = (kind: MeasureKind, points: LngLat[], closed: boolean) => {
         if (points.length === 0) return;
         for (const pt of points) {
            features.push({
               type: 'Feature',
               properties: {},
               geometry: { type: 'Point', coordinates: pt },
            });
         }
         if (points.length < 2) return;
         const read = readMeasurement({ kind, points }, opts);
         const text = read.note && kind !== 'area' ? `${read.value} · ${read.note}` : read.value;
         if (kind === 'area' && points.length >= 3 && closed) {
            const poly = turf.polygon([[...points, points[0]]]);
            features.push({ ...poly, properties: { tone: read.tone } });
            features.push({
               type: 'Feature',
               properties: { label: text },
               geometry: turf.centroid(poly).geometry,
            });
            return;
         }
         const line = turf.lineString(points);
         features.push({ ...line, properties: { tone: read.tone } });
         const mid = turf.along(line, turf.length(line) / 2);
         features.push({ type: 'Feature', properties: { label: text }, geometry: mid.geometry });
      };
      for (const m of p.measurements) add(m.kind, m.points, true);
      const d = draft.current;
      if (p.tool !== 'select' && p.tool !== 'draw-area' && d.points.length > 0) {
         const pts = d.cursor ? [...d.points, d.cursor] : d.points;
         add(p.tool, pts, pts.length >= 3);
      }
      setData('measure', features);
   }, [setData]);

   const finishDraft = useCallback(() => {
      const p = live.current;
      const d = draft.current;
      if (p.tool === 'select' || p.tool === 'draw-area') return;
      // A double-click adds its second click as a duplicate point.
      const pts = d.points.filter((pt, i) => i === 0 || distanceM([d.points[i - 1], pt]) > 0.05);
      const min = p.tool === 'area' ? 3 : 2;
      draft.current = { points: [], cursor: null };
      if (pts.length >= min) {
         p.onAddMeasurement({ id: `m-${Date.now().toString(36)}`, kind: p.tool, points: pts });
      }
      renderMeasure();
   }, [renderMeasure]);

   // ─── Main map ────────────────────────────────────────────────────────────
   useEffect(() => {
      if (!mainRef.current) return;
      const m = new mapboxgl.Map({
         accessToken: mapToken.mapbox.accessToken,
         container: mainRef.current,
         style: STYLE,
         center: SITE_CENTER,
         zoom: 16,
      });
      map.current = m;
      m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'bottom-right');
      m.addControl(new mapboxgl.ScaleControl({ unit: 'metric' }), 'bottom-left');

      m.on('load', () => {
         const p = live.current;
         installLayers(m, flights.today.url, p.corners, p.opacity);

         const d = new MapboxDraw({ displayControlsDefault: false, defaultMode: 'simple_select' });
         draw.current = d;
         m.addControl(d);
         m.on('draw.create', (e: { features: GeoJSON.Feature[] }) => {
            const feature = e.features[0];
            if (feature?.geometry.type !== 'Polygon') return;
            live.current.onAreaDrawn(feature as GeoJSON.Feature<GeoJSON.Polygon>);
            live.current.onToolChange('select');
         });

         m.on('click', (e) => {
            const t = live.current.tool;
            if (t === 'draw-area') return;
            if (t === 'select') {
               const hit = m.queryRenderedFeatures(e.point, { layers: ['areas-fill'] })[0];
               live.current.onSelectArea((hit?.properties?.id as string | undefined) ?? null);
               return;
            }
            draft.current.points.push([e.lngLat.lng, e.lngLat.lat]);
            // A height needs exactly two points: base of the object, tip of its shadow.
            if (t === 'height' && draft.current.points.length === 2) finishDraft();
            else renderMeasure();
         });
         m.on('mousemove', (e) => {
            const t = live.current.tool;
            if (t === 'select' || t === 'draw-area' || draft.current.points.length === 0) return;
            draft.current.cursor = [e.lngLat.lng, e.lngLat.lat];
            renderMeasure();
         });
         m.on('dblclick', (e) => {
            const t = live.current.tool;
            if (t === 'distance' || t === 'area') {
               e.preventDefault();
               finishDraft();
            }
         });
         m.on('move', () => {
            cmp.current?.jumpTo({
               center: m.getCenter(),
               zoom: m.getZoom(),
               bearing: m.getBearing(),
               pitch: m.getPitch(),
            });
         });
         setLoaded(true);
         m.resize();
      });

      let timer: ReturnType<typeof setTimeout>;
      const observer = new ResizeObserver(() => {
         clearTimeout(timer);
         timer = setTimeout(() => {
            m.resize();
            cmp.current?.resize();
         }, 100);
      });
      observer.observe(mainRef.current);
      return () => {
         clearTimeout(timer);
         observer.disconnect();
         m.remove();
         map.current = null;
      };
      // The map is created once; handlers read the latest props through `live`.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // ─── Comparison map (earlier flight), clipped to the left of the swipe ───
   useEffect(() => {
      const m = map.current;
      if (!compare || !loaded || !m || !compareRef.current) return;
      const c = new mapboxgl.Map({
         accessToken: mapToken.mapbox.accessToken,
         container: compareRef.current,
         style: STYLE,
         center: m.getCenter(),
         zoom: m.getZoom(),
         bearing: m.getBearing(),
         pitch: m.getPitch(),
         interactive: false,
         attributionControl: false,
      });
      cmp.current = c;
      c.on('load', () => {
         installLayers(c, flights.yesterday.url, live.current.corners, live.current.opacity);
         cmpReady.current = true;
         setCmpLoaded(true);
      });
      return () => {
         cmpReady.current = false;
         setCmpLoaded(false);
         cmp.current = null;
         c.remove();
      };
   }, [compare, loaded]);

   // ─── Push data to whichever maps exist ───────────────────────────────────
   useEffect(() => {
      if (!loaded) return;
      both((m) => {
         (m.getSource('flight') as mapboxgl.ImageSource | undefined)?.setCoordinates(corners);
         m.setPaintProperty('flight', 'raster-opacity', opacity);
      });
   }, [corners, opacity, loaded, cmpLoaded, both]);

   useEffect(() => {
      if (!loaded) return;
      const on = compare && showChanges;
      setData(
         'changes',
         on
            ? changes.map((c) => ({
                 type: 'Feature',
                 properties: { kind: c.kind, label: c.title, selected: c.id === selectedChangeId },
                 geometry: { type: 'Polygon', coordinates: [c.ring] },
              }))
            : []
      );
      setData('paths', on ? accessPathFeatures(corners) : []);
   }, [changes, showChanges, compare, selectedChangeId, corners, loaded, cmpLoaded, setData]);

   useEffect(() => {
      if (!loaded) return;
      setData(
         'areas',
         areas.map((a) => ({
            type: 'Feature',
            properties: {
               id: a.id,
               status: a.status,
               label: a.name,
               selected: a.id === selectedAreaId,
            },
            geometry: a.geometry.geometry,
         }))
      );
   }, [areas, selectedAreaId, loaded, cmpLoaded, setData]);

   useEffect(() => {
      if (loaded) renderMeasure();
   }, [measurements, requiredM, sunElevationDeg, loaded, cmpLoaded, renderMeasure]);

   // ─── Tool changes ────────────────────────────────────────────────────────
   useEffect(() => {
      const m = map.current;
      if (!m || !loaded) return;
      draft.current = { points: [], cursor: null };
      renderMeasure();
      const measuring = tool === 'distance' || tool === 'area' || tool === 'height';
      m.getCanvas().style.cursor = measuring ? 'crosshair' : '';
      if (measuring) m.doubleClickZoom.disable();
      else m.doubleClickZoom.enable();
      // The draw control is not ready for a moment after the map loads.
      try {
         if (tool === 'draw-area') draw.current?.changeMode('draw_polygon');
         else if (draw.current?.getMode() !== 'simple_select') {
            draw.current?.changeMode('simple_select');
         }
      } catch {
         // Nothing to switch yet.
      }
      setHint(
         tool === 'distance'
            ? 'Click to add points. Double-click or press Enter to finish, Esc to cancel.'
            : tool === 'area'
              ? 'Click around the area. Double-click or press Enter to close it, Esc to cancel.'
              : tool === 'height'
                ? 'Click the base of the object, then the tip of its shadow.'
                : tool === 'draw-area'
                  ? 'Click to outline the offloading area. Double-click to finish.'
                  : null
      );
   }, [tool, loaded, renderMeasure]);

   useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
         const t = live.current.tool;
         if (t === 'select') return;
         if (e.key === 'Escape') {
            draft.current = { points: [], cursor: null };
            renderMeasure();
            live.current.onToolChange('select');
         } else if (e.key === 'Enter' && t !== 'draw-area') {
            finishDraft();
         }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
   }, [finishDraft, renderMeasure]);

   useEffect(() => {
      if (clearDraftKey > 0) draw.current?.deleteAll();
   }, [clearDraftKey]);

   useEffect(() => {
      const m = map.current;
      if (!m || !focus) return;
      const bounds = new mapboxgl.LngLatBounds();
      for (const c of focus.ring) bounds.extend(c);
      m.fitBounds(bounds, { padding: 140, maxZoom: 18.5, duration: 700 });
      // Only the key matters: the same box can be focused twice.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [focus?.key]);

   // ─── Georeferencing handles for the drone capture ────────────────────────
   const cornersRef = useRef(corners);
   cornersRef.current = corners;
   useEffect(() => {
      const m = map.current;
      if (!m || !loaded || !adjustMode) return;
      const centroid = (c: ImageCorners): LngLat => [
         c.reduce((s, p) => s + p[0], 0) / 4,
         c.reduce((s, p) => s + p[1], 0) / 4,
      ];
      const handle = (size: number, radius: string, color: string, cursor: string) => {
         const node = document.createElement('div');
         Object.assign(node.style, {
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: radius,
            background: color,
            border: '2px solid white',
            boxShadow: '0 1px 4px rgba(0,0,0,.5)',
            cursor,
         });
         return node;
      };
      const cornerMarkers = cornersRef.current.map((corner, i) => {
         const marker = new mapboxgl.Marker({
            element: handle(14, '50%', '#2563eb', 'grab'),
            draggable: true,
         })
            .setLngLat(corner)
            .addTo(m);
         marker.on('drag', () => {
            const { lng, lat } = marker.getLngLat();
            const next = [...cornersRef.current] as ImageCorners;
            next[i] = [lng, lat];
            cornersRef.current = next;
            live.current.onCornersChange(next);
            center.setLngLat(centroid(next));
         });
         return marker;
      });
      const center = new mapboxgl.Marker({
         element: handle(18, '4px', '#f59e0b', 'move'),
         draggable: true,
      })
         .setLngLat(centroid(cornersRef.current))
         .addTo(m);
      let startCenter = centroid(cornersRef.current);
      let startCorners = cornersRef.current;
      center.on('dragstart', () => {
         startCenter = centroid(cornersRef.current);
         startCorners = cornersRef.current;
      });
      center.on('drag', () => {
         const { lng, lat } = center.getLngLat();
         const next = startCorners.map(([x, y]) => [
            x + lng - startCenter[0],
            y + lat - startCenter[1],
         ]) as ImageCorners;
         cornersRef.current = next;
         live.current.onCornersChange(next);
         cornerMarkers.forEach((mk, i) => mk.setLngLat(next[i]));
      });
      return () => {
         cornerMarkers.forEach((mk) => mk.remove());
         center.remove();
      };
   }, [adjustMode, loaded]);

   // ─── Swipe handle ────────────────────────────────────────────────────────
   const dragSwipe = (e: React.PointerEvent<HTMLDivElement>) => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      setSwipe(Math.min(97, Math.max(3, ((e.clientX - rect.left) / rect.width) * 100)));
   };

   return (
      <div ref={wrapRef} className="relative h-full w-full overflow-hidden">
         <div className="absolute inset-0">
            <div ref={mainRef} className="h-full w-full text-black" />
         </div>
         {compare && (
            <>
               <div
                  className="pointer-events-none absolute inset-0"
                  style={{ clipPath: `inset(0 ${100 - swipe}% 0 0)` }}
               >
                  <div ref={compareRef} className="h-full w-full" />
               </div>
               <div
                  role="slider"
                  aria-label="Swipe between yesterday's and today's flight"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(swipe)}
                  tabIndex={0}
                  className="absolute inset-y-0 z-10 w-8 -translate-x-1/2 cursor-ew-resize touch-none outline-none"
                  style={{ left: `${swipe}%` }}
                  onPointerDown={(e) => {
                     e.currentTarget.setPointerCapture(e.pointerId);
                     dragSwipe(e);
                  }}
                  onPointerMove={(e) => {
                     if (e.currentTarget.hasPointerCapture(e.pointerId)) dragSwipe(e);
                  }}
                  onKeyDown={(e) => {
                     if (e.key === 'ArrowLeft') setSwipe((s) => Math.max(3, s - 3));
                     if (e.key === 'ArrowRight') setSwipe((s) => Math.min(97, s + 3));
                  }}
               >
                  <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(0,0,0,.6)]" />
                  <div className="absolute left-1/2 top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border bg-background text-foreground shadow-lg">
                     <ChevronsLeftRight className="size-4" />
                  </div>
               </div>
               <span
                  className="pointer-events-none absolute top-16 z-10 -translate-x-full rounded-md bg-background/90 px-2 py-1 text-xs font-medium shadow"
                  style={{ left: `calc(${swipe}% - 12px)` }}
               >
                  {flights.yesterday.label} · {flights.yesterday.time}
               </span>
               <span
                  className="pointer-events-none absolute top-16 z-10 rounded-md bg-background/90 px-2 py-1 text-xs font-medium shadow"
                  style={{ left: `calc(${swipe}% + 12px)` }}
               >
                  {flights.today.label} · {flights.today.time}
               </span>
            </>
         )}
         {hint && (
            <div className="pointer-events-none absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-background/95 px-4 py-1.5 text-xs shadow-lg">
               {hint}
            </div>
         )}
      </div>
   );
}
