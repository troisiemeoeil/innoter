'use client';

import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import { toast } from 'sonner';
import { Download, Loader2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mapToken } from '@/components/common/map/env';
import { fmtDuration, fmtSigned, fmtTime } from '@/lib/logistics/engine';
import {
   exportRecordPdf,
   recordRows,
   slotVerdict,
   type MapImage,
} from '@/lib/logistics/record-pdf';
import type { DeliveryRecord } from '@/lib/logistics/types';
import { cn } from '@/lib/utils';
import { grossWeightT, totalHeightM } from '@/mock-data/module-loads';
import { useLogisticsStore } from '@/store/logistics-store';

function RecordMap({
   record,
   onReady,
}: {
   record: DeliveryRecord;
   onReady: (capture: () => MapImage | null) => void;
}) {
   const ref = useRef<HTMLDivElement>(null);

   useEffect(() => {
      if (!ref.current) return;
      const map = new mapboxgl.Map({
         accessToken: mapToken.mapbox.accessToken,
         container: ref.current,
         style: 'mapbox://styles/mapbox/light-v11',
         center: record.siteCoord,
         zoom: 6,
         // Needed so the map can be copied into the PDF.
         preserveDrawingBuffer: true,
      });

      map.on('load', () => {
         const lineFeature = (coords: [number, number][]): GeoJSON.Feature => ({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: coords },
         });
         const points = (
            items: { coord: [number, number]; kind: string }[]
         ): GeoJSON.FeatureCollection => ({
            type: 'FeatureCollection',
            features: items.map((i) => ({
               type: 'Feature',
               properties: { kind: i.kind },
               geometry: { type: 'Point', coordinates: i.coord },
            })),
         });

         map.addSource('planned', { type: 'geojson', data: lineFeature(record.planned.coords) });
         map.addSource('driven', { type: 'geojson', data: lineFeature(record.actual.coords) });
         map.addSource('points', {
            type: 'geojson',
            data: points([
               ...record.alerts.map((a) => ({ coord: a.coord, kind: 'alert' })),
               ...record.stops.map((s) => ({ coord: s.coord, kind: 'stop' })),
               { coord: record.originCoord, kind: 'origin' },
               { coord: record.siteCoord, kind: 'site' },
            ]),
         });
         const round = { 'line-join': 'round', 'line-cap': 'round' } as const;
         map.addLayer({
            id: 'driven',
            type: 'line',
            source: 'driven',
            layout: round,
            paint: { 'line-color': '#16a34a', 'line-width': 5 },
         });
         map.addLayer({
            id: 'planned',
            type: 'line',
            source: 'planned',
            layout: round,
            paint: { 'line-color': '#2563eb', 'line-width': 2.5, 'line-dasharray': [1.5, 1.5] },
         });
         map.addLayer({
            id: 'points',
            type: 'circle',
            source: 'points',
            paint: {
               'circle-radius': ['match', ['get', 'kind'], 'site', 8, 'origin', 7, 6],
               'circle-color': [
                  'match',
                  ['get', 'kind'],
                  'alert',
                  '#dc2626',
                  'stop',
                  '#f59e0b',
                  'site',
                  '#111827',
                  '#ffffff',
               ],
               'circle-stroke-width': 2.5,
               'circle-stroke-color': ['match', ['get', 'kind'], 'origin', '#111827', '#ffffff'],
            },
         });

         const bounds = new mapboxgl.LngLatBounds();
         for (const c of record.planned.coords) bounds.extend(c);
         for (const c of record.actual.coords) bounds.extend(c);
         map.fitBounds(bounds, { padding: 40, duration: 0 });

         onReady(() => {
            try {
               const canvas = map.getCanvas();
               return {
                  dataUrl: canvas.toDataURL('image/jpeg', 0.88),
                  width: canvas.width,
                  height: canvas.height,
               };
            } catch {
               return null;
            }
         });
      });

      return () => map.remove();
      // The record is immutable once written.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [record.id]);

   return <div ref={ref} className="h-[380px] w-full overflow-hidden rounded-lg border" />;
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
   return (
      <span className="flex items-center gap-1.5">
         <span
            className="inline-block h-0 w-5 border-t-[3px]"
            style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }}
         />
         {label}
      </span>
   );
}

export default function DeliveryRecordView({ recordId }: { recordId: string }) {
   const [mounted, setMounted] = useState(false);
   useEffect(() => setMounted(true), []);
   const record = useLogisticsStore((s) => s.records.find((r) => r.id === recordId));
   const captureRef = useRef<(() => MapImage | null) | null>(null);
   const [exporting, setExporting] = useState(false);

   if (!mounted) {
      return (
         <div className="flex h-svh items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" /> Loading delivery record…
         </div>
      );
   }
   if (!record) {
      return (
         <div className="flex h-svh flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-lg font-medium">Delivery record not found</p>
            <p className="max-w-md text-sm text-muted-foreground">
               Records are kept in this browser. Open the record from the Module Logistics page in
               the browser where the route was driven.
            </p>
         </div>
      );
   }

   const arrivalDelta = record.actual.arrivalMin - record.planned.etaMin;
   const rows = recordRows(record);

   const handleExport = async () => {
      setExporting(true);
      try {
         await exportRecordPdf(record, captureRef.current?.() ?? null);
      } catch (err) {
         toast.error('Could not create the PDF', { description: (err as Error).message });
      } finally {
         setExporting(false);
      }
   };

   return (
      <div className="h-svh overflow-y-auto bg-background print:h-auto print:overflow-visible">
         <div className="mx-auto max-w-4xl space-y-6 p-6">
            <header className="flex flex-wrap items-start justify-between gap-4">
               <div>
                  <p className="text-xs uppercase tracking-widest text-muted-foreground">
                     Delivery record · {record.id}
                  </p>
                  <h1 className="mt-1 text-2xl font-semibold">{record.moduleName}</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                     {record.origin} to construction site, Kokkola · {record.transporter} ·{' '}
                     {record.scheduledDate}
                  </p>
               </div>
               <div className="flex gap-2 print:hidden">
                  <Button variant="outline" onClick={() => window.print()}>
                     <Printer /> Print
                  </Button>
                  <Button onClick={handleExport} disabled={exporting}>
                     {exporting ? <Loader2 className="animate-spin" /> : <Download />} Export PDF
                  </Button>
               </div>
            </header>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
               <Tile
                  label="Arrival"
                  value={fmtTime(record.actual.arrivalMin)}
                  sub={`${fmtSigned(arrivalDelta)} against plan`}
                  tone={arrivalDelta > 15 ? 'bad' : arrivalDelta > 3 ? 'warn' : 'ok'}
               />
               <Tile
                  label="Distance driven"
                  value={`${record.actual.distanceKm.toFixed(0)} km`}
                  sub={`planned ${record.planned.distanceKm.toFixed(0)} km`}
               />
               <Tile
                  label="Stops"
                  value={String(record.stops.length)}
                  sub={fmtDuration(record.stops.reduce((s, x) => s + x.durationMin, 0))}
               />
               <Tile
                  label="CO₂"
                  value={`${Math.round(record.actual.co2Kg)} kg`}
                  sub={`planned ${Math.round(record.planned.co2Kg)} kg`}
               />
            </div>

            <section>
               <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">Route driven against plan</h2>
                  <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                     <Legend color="#16a34a" label="Driven" />
                     <Legend color="#2563eb" label="Planned" dashed />
                     <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full bg-amber-500" /> Stop
                     </span>
                     <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full bg-red-600" /> Incident
                     </span>
                  </div>
               </div>
               <RecordMap record={record} onReady={(capture) => (captureRef.current = capture)} />
               <p className="mt-2 text-xs text-muted-foreground">
                  Planned: {record.planned.label} via {record.planned.summary}.{' '}
                  {record.actual.replans > 0
                     ? `Re-planned ${record.actual.replans} time${record.actual.replans > 1 ? 's' : ''} en route.`
                     : 'Driven as planned.'}{' '}
                  Site slot {fmtTime(record.slotStartMin)}–{fmtTime(record.slotEndMin)}: arrived{' '}
                  {slotVerdict(record)}.
               </p>
            </section>

            <section>
               <h2 className="mb-2 text-sm font-medium">Plan against actual</h2>
               <Table head={['', 'Planned', 'Actual', 'Difference']} rows={rows} numeric />
            </section>

            <section>
               <h2 className="mb-2 text-sm font-medium">Stops</h2>
               {record.stops.length === 0 ? (
                  <Empty>No stops recorded.</Empty>
               ) : (
                  <Table
                     head={['Time', 'Stop', 'Duration']}
                     rows={record.stops.map((s) => [
                        fmtTime(s.atMin),
                        s.label,
                        fmtDuration(s.durationMin),
                     ])}
                  />
               )}
            </section>

            <section>
               <h2 className="mb-2 text-sm font-medium">Incidents along the route</h2>
               {record.alerts.length === 0 ? (
                  <Empty>No incidents reported.</Empty>
               ) : (
                  <Table
                     head={['Reported', 'Incident', 'Detail', 'Outcome']}
                     rows={record.alerts.map((a) => [
                        fmtTime(a.spawnedAtMin),
                        a.title,
                        a.detail,
                        a.status === 'avoided'
                           ? 'Avoided'
                           : a.status === 'passed'
                             ? 'Driven through'
                             : 'Open',
                     ])}
                  />
               )}
            </section>

            <section>
               <h2 className="mb-2 text-sm font-medium">Site notifications</h2>
               {record.notifications.length === 0 ? (
                  <Empty>No notifications sent.</Empty>
               ) : (
                  <Table
                     head={['Time', 'Type', 'Message']}
                     rows={record.notifications.map((n) => [
                        fmtTime(n.atMin),
                        n.kind === 'auto' ? 'Automatic' : 'Manual',
                        n.text,
                     ])}
                  />
               )}
            </section>

            <section>
               <h2 className="mb-2 text-sm font-medium">Load</h2>
               <p className="text-sm text-muted-foreground">
                  {record.load.lengthM} × {record.load.widthM} × {record.load.heightM} m,{' '}
                  {record.load.weightT} t. Total height on trailer{' '}
                  {totalHeightM(record.load).toFixed(1)} m, gross weight{' '}
                  {grossWeightT(record.load).toFixed(1)} t. Supplier {record.supplier}.
               </p>
            </section>

            <p className="border-t pt-3 text-xs text-muted-foreground">
               Transport data in this record comes from the Innoter logistics simulation.
            </p>
         </div>
      </div>
   );
}

function Tile({
   label,
   value,
   sub,
   tone,
}: {
   label: string;
   value: string;
   sub: string;
   tone?: 'ok' | 'warn' | 'bad';
}) {
   return (
      <div className="rounded-lg border bg-card p-3">
         <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
         <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
         <div
            className={cn(
               'mt-0.5 text-xs',
               tone === 'bad'
                  ? 'text-red-600 dark:text-red-400'
                  : tone === 'warn'
                    ? 'text-amber-600 dark:text-amber-400'
                    : tone === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-muted-foreground'
            )}
         >
            {sub}
         </div>
      </div>
   );
}

function Empty({ children }: { children: React.ReactNode }) {
   return <p className="text-sm text-muted-foreground">{children}</p>;
}

function Table({ head, rows, numeric }: { head: string[]; rows: string[][]; numeric?: boolean }) {
   return (
      <div className="overflow-x-auto rounded-lg border">
         <table className="w-full text-sm">
            <thead>
               <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                  {head.map((h, i) => (
                     <th key={i} className="px-3 py-2 font-medium">
                        {h}
                     </th>
                  ))}
               </tr>
            </thead>
            <tbody>
               {rows.map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                     {r.map((c, j) => (
                        <td
                           key={j}
                           className={cn(
                              'px-3 py-2 align-top',
                              numeric && j > 0 && 'tabular-nums',
                              j === 0 && 'whitespace-nowrap text-muted-foreground'
                           )}
                        >
                           {c}
                        </td>
                     ))}
                  </tr>
               ))}
            </tbody>
         </table>
      </div>
   );
}
