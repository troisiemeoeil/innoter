'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, ExternalLink, FileText, Loader2, Play, Truck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import ListofModules from '@/components/common/map/list-of-modules/list-modules';
import { AddLogisticsNodeButton } from '@/components/common/map/list-of-modules/add-module';
import {
   buildPlanContext,
   co2FromFuel,
   evaluateRoute,
   fetchViaRoute,
   fmtDuration,
   fmtSigned,
   fmtTime,
   fuelLitresPer100Km,
   simplifyCoords,
   SITE_COORDS,
   whyNot,
} from '@/lib/logistics/engine';
import type {
   DeliveryRecord,
   LngLat,
   LockedPlan,
   PlanContext,
   RouteCandidate,
   RouteEvaluation,
} from '@/lib/logistics/types';
import { cn } from '@/lib/utils';
import type { Team } from '@/mock-data/teams';
import { selectConvoy, useSiteModules } from '@/lib/modules/site-modules';
import { useModulesStore } from '@/store/modules-store';
import { useLogisticsStore } from '@/store/logistics-store';
import LogisticsMap, { type MapPin, type MapRoute } from './logistics-map';
import { DeparturePanel, LoadProfilePanel, PanelSection, RouteCompare } from './planning-panels';
import { ConvoyTimeline, TrackingPanel, type ConvoyTruck } from './transport-panels';
import { useTransportSim } from './use-transport-sim';

interface Session {
   ctx: PlanContext | null;
   loading: boolean;
   error: string | null;
   custom: RouteCandidate | null;
   rerouting: boolean;
   routeId: string;
   departureMin: number;
   recordId: string | null;
}

const EMPTY_SESSION: Session = {
   ctx: null,
   loading: false,
   error: null,
   custom: null,
   rerouting: false,
   routeId: '',
   departureMin: 0,
   recordId: null,
};

const RESTRICTION_GLYPH = {
   bridge_clearance: 'H',
   width_limit: 'W',
   thaw_weight: 't',
   closure: '×',
} as const;

export default function LogisticsWorkspace() {
   const params = useParams<{ orgId: string }>();
   const orgId = params?.orgId ?? 'innoter';
   const modules = useSiteModules();
   const [pickedId, setPickedId] = useState<string | null>(null);
   const selected = useMemo(
      () => modules.find((m) => m.id === pickedId) ?? null,
      [modules, pickedId]
   );
   const plans = useModulesStore((s) => s.plans);
   const store = useModulesStore.getState;
   const locked: LockedPlan | null = selected ? (plans[selected.id] ?? null) : null;
   const [query, setQuery] = useState('');
   const [sessions, setSessions] = useState<Record<string, Session>>({});
   const [threshold, setThreshold] = useState(15);
   const [simModuleId, setSimModuleId] = useState<string | null>(null);
   const [bottomTab, setBottomTab] = useState<'routes' | 'convoy'>('routes');
   const [bottomOpen, setBottomOpen] = useState(true);
   const [mounted, setMounted] = useState(false);
   useEffect(() => setMounted(true), []);

   const records = useLogisticsStore((s) => s.records);
   const addRecord = useLogisticsStore((s) => s.addRecord);

   const sessionsRef = useRef(sessions);
   sessionsRef.current = sessions;
   const session = selected ? (sessions[selected.id] ?? EMPTY_SESSION) : EMPTY_SESSION;
   const patch = useCallback((moduleId: string, part: Partial<Session>) => {
      setSessions((s) => ({ ...s, [moduleId]: { ...(s[moduleId] ?? EMPTY_SESSION), ...part } }));
   }, []);

   const sim = useTransportSim(locked, threshold);
   const { snap } = sim;
   const simActive = snap.status !== 'idle';
   const simRunning = simActive && snap.status !== 'arrived';
   const inTransit = simActive && !!selected && simModuleId === selected.id;

   // ─── Selecting a module ──────────────────────────────────────────────────
   const simRef = useRef({ simRunning, simModuleId, status: snap.status, reset: sim.reset });
   simRef.current = { simRunning, simModuleId, status: snap.status, reset: sim.reset };

   const handleSelect = useCallback((module: Team | null) => {
      const s = simRef.current;
      if (s.simRunning && module?.id !== s.simModuleId) {
         toast.info('A transport simulation is running', {
            description: 'Stop it or let the truck arrive before switching module.',
         });
         return;
      }
      if (s.status === 'arrived' && module?.id !== s.simModuleId) {
         s.reset();
         setSimModuleId(null);
      }
      setPickedId(module?.id ?? null);
   }, []);

   // ─── Load candidate routes for the selected module ───────────────────────
   const selectedId = selected?.id;
   const needsLoad = !!selected && !session.ctx && !session.loading && !session.error;
   useEffect(() => {
      if (!selected || !needsLoad) return;
      const id = selected.id;
      patch(id, { loading: true, error: null });
      buildPlanContext(id, selected.geometry.coordinates, selected.transport.slotStartMin)
         .then((ctx) => {
            // A route locked earlier (before leaving this page) is restored.
            const plan = store().plans[id];
            patch(id, {
               ctx,
               loading: false,
               custom: plan?.route.custom ? plan.route : null,
               routeId: plan?.route.id ?? ctx.recommendedId,
               departureMin: plan?.evaluation.departureMin ?? ctx.defaultDepartureMin,
            });
         })
         .catch((err: Error) => patch(id, { loading: false, error: err.message }));
      // `selected` is keyed by id; `needsLoad` guards against refetching.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [selectedId, needsLoad, patch]);

   const { ctx } = session;
   const routes = useMemo(
      () => (ctx ? [...ctx.candidates, ...(session.custom ? [session.custom] : [])] : []),
      [ctx, session.custom]
   );
   const evaluations = useMemo(() => {
      const map = new Map<string, RouteEvaluation>();
      if (ctx) for (const r of routes) map.set(r.id, evaluateRoute(ctx, r, session.departureMin));
      return map;
   }, [ctx, routes, session.departureMin]);
   const activeRoute = routes.find((r) => r.id === session.routeId) ?? routes[0] ?? null;
   const activeEval = activeRoute ? (evaluations.get(activeRoute.id) ?? null) : null;

   // ─── Planning actions ────────────────────────────────────────────────────
   const handleDragRoute = useCallback(
      (via: LngLat) => {
         if (!selected) return;
         const id = selected.id;
         patch(id, { rerouting: true });
         fetchViaRoute(selected.geometry.coordinates, via)
            .then((custom) => {
               patch(id, { custom, routeId: 'custom', rerouting: false });
               const s = sessionsRef.current[id];
               if (!s?.ctx) return;
               const ev = evaluateRoute(s.ctx, custom, s.departureMin);
               if (ev.pass) {
                  toast.success('Custom route passes every check', {
                     description: `${Math.round(custom.distanceKm)} km, arrives ${fmtTime(ev.etaMin)}.`,
                  });
               } else {
                  toast.error(
                     `Custom route breaks ${ev.blocking.length} constraint${ev.blocking.length > 1 ? 's' : ''}`,
                     { description: ev.blocking.map((b) => b.text).join('; ') }
                  );
               }
            })
            .catch(() => {
               patch(id, { rerouting: false });
               toast.error('Could not route through that point');
            });
      },
      [selected, patch]
   );

   const handlePickRoute = useCallback(
      (routeId: string) => {
         if (selected) patch(selected.id, { routeId });
      },
      [selected, patch]
   );

   const handleLock = () => {
      if (!selected || !activeRoute || !activeEval?.pass) return;
      store().lockPlan({
         moduleId: selected.id,
         route: activeRoute,
         evaluation: activeEval,
         lockedAtIso: new Date().toISOString(),
      });
      toast.success(`${activeRoute.label} locked for ${selected.name}`, {
         description: `Depart ${fmtTime(activeEval.departureMin)}, arrive ${fmtTime(activeEval.etaMin)}.`,
      });
   };

   const handleStart = () => {
      if (!selected || !locked) return;
      setSimModuleId(selected.id);
      patch(selected.id, { recordId: null });
      store().startTransit(selected.id);
      setBottomTab('convoy');
      sim.start();
   };

   const handleStop = () => {
      if (simModuleId && snap.status !== 'arrived') store().abortTransit(simModuleId);
      sim.reset();
      setSimModuleId(null);
      setBottomTab('routes');
   };

   // ─── Arrival: write the delivery record ──────────────────────────────────
   const recordedRef = useRef(false);
   useEffect(() => {
      if (snap.status !== 'arrived') {
         recordedRef.current = false;
         return;
      }
      if (recordedRef.current || !selected || !locked || !ctx) return;
      recordedRef.current = true;
      const plan = locked;
      const fuelL = (snap.drivenKm / 100) * fuelLitresPer100Km(ctx.load) + (snap.queueMin / 60) * 3;
      const record: DeliveryRecord = {
         id: `${selected.id.toLowerCase()}-${Date.now().toString(36)}`,
         createdAtIso: new Date().toISOString(),
         moduleId: selected.id,
         moduleName: selected.name,
         supplier: selected.properties.supplier,
         transporter: selected.properties.transporter,
         origin: `${selected.properties.address}, ${selected.properties.city}`,
         originCoord: selected.geometry.coordinates,
         siteCoord: SITE_COORDS,
         scheduledDate: selected.properties.scheduledDate,
         load: ctx.load,
         slotStartMin: ctx.slotStartMin,
         slotEndMin: ctx.slotEndMin,
         planned: {
            label: plan.route.label,
            summary: plan.route.summary,
            coords: simplifyCoords(plan.route.coords),
            distanceKm: plan.route.distanceKm,
            departureMin: plan.evaluation.departureMin,
            etaMin: plan.evaluation.etaMin,
            fuelL: plan.evaluation.fuelL,
            co2Kg: plan.evaluation.co2Kg,
         },
         actual: {
            coords: simplifyCoords(snap.drivenCoords),
            distanceKm: snap.drivenKm,
            departureMin: plan.evaluation.departureMin,
            arrivalMin: snap.clockMin,
            fuelL,
            co2Kg: co2FromFuel(fuelL),
            replans: snap.replans,
         },
         stops: snap.stops,
         alerts: snap.alerts.map(({ kind, title, detail, coord, spawnedAtMin, status }) => ({
            kind,
            title,
            detail,
            coord,
            spawnedAtMin,
            status,
         })),
         notifications: snap.notifications,
      };
      addRecord(record);
      store().recordArrival(selected.id, {
         arrivalMin: snap.clockMin,
         plannedEtaMin: plan.evaluation.etaMin,
         distanceKm: snap.drivenKm,
         co2Kg: record.actual.co2Kg,
         recordId: record.id,
      });
      patch(selected.id, { recordId: record.id });
      toast.success(`${selected.name} arrived and offloaded at ${fmtTime(snap.clockMin)}`, {
         description: 'The delivery record is ready.',
         action: {
            label: 'Open record',
            onClick: () => window.open(`/${orgId}/delivery-record/${record.id}`, '_blank'),
         },
      });
   }, [snap, selected, locked, ctx, addRecord, patch, orgId]);

   // ─── Map content ─────────────────────────────────────────────────────────
   const lockedId = locked?.route.id ?? null;
   const mapRoutes = useMemo<MapRoute[]>(() => {
      if (inTransit) {
         const out: MapRoute[] = [];
         if (snap.replans > 0 && locked) {
            out.push({
               id: 'original',
               label: 'the original plan',
               coords: locked.route.coords,
               state: 'alternative',
               reasons: ['Left behind when the route was re-planned around an incident.'],
            });
         }
         out.push({
            id: 'active',
            label: 'Active route',
            coords: snap.activeCoords,
            state: 'selected',
            reasons: [],
         });
         return out;
      }
      if (!activeRoute || !activeEval) return [];
      return routes.map((r) => {
         const ev = evaluations.get(r.id)!;
         return {
            id: r.id,
            label: r.label,
            coords: r.coords,
            state: r.id === activeRoute.id ? 'selected' : ev.pass ? 'alternative' : 'avoided',
            reasons: r.id === activeRoute.id ? [] : whyNot(r, ev, activeRoute, activeEval),
         };
      });
      // snap.activeCoords keeps its identity between re-plans.
   }, [
      inTransit,
      snap.replans,
      snap.activeCoords,
      locked,
      routes,
      evaluations,
      activeRoute,
      activeEval,
   ]);

   const alertKey = snap.alerts.map((a) => `${a.id}:${a.status}`).join('|');
   const replan = sim.replan;
   const mapPins = useMemo<MapPin[]>(() => {
      if (inTransit) {
         return snap.alerts.map((a) => ({
            id: a.id,
            coord: a.coord,
            tone: a.status !== 'active' ? 'info' : a.kind === 'weather' ? 'warn' : 'bad',
            glyph: a.kind === 'weather' ? '❄' : a.kind === 'closure' ? '×' : '!',
            title:
               a.status === 'active'
                  ? a.title
                  : `${a.title} (${a.status === 'avoided' ? 'avoided by re-plan' : 'passed'})`,
            detail: `${a.detail} Reported ${fmtTime(a.spawnedAtMin)} (simulated Digitraffic feed).`,
            action:
               a.status === 'active' && a.kind !== 'weather'
                  ? { label: 'Re-plan from here', onClick: () => void replan() }
                  : undefined,
         }));
      }
      if (!ctx || !activeRoute || !activeEval) return [];
      const pins: MapPin[] = [];
      const seen = new Set<string>();
      for (const h of activeEval.hits) {
         seen.add(h.restriction.id);
         pins.push({
            id: h.restriction.id,
            coord: h.restriction.coord,
            tone: h.blocking ? 'bad' : h.tight ? 'warn' : 'ok',
            glyph: RESTRICTION_GLYPH[h.restriction.kind],
            title: h.blocking
               ? 'Constraint broken'
               : h.tight
                 ? 'Tight clearance'
                 : 'Restriction cleared',
            detail: `${activeRoute.label}, km ${Math.round(h.km)}: ${h.text}`,
         });
      }
      for (const r of routes) {
         if (r.id === activeRoute.id) continue;
         for (const h of evaluations.get(r.id)?.blocking ?? []) {
            if (seen.has(h.restriction.id)) continue;
            seen.add(h.restriction.id);
            pins.push({
               id: h.restriction.id,
               coord: h.restriction.coord,
               tone: 'bad',
               glyph: RESTRICTION_GLYPH[h.restriction.kind],
               title: `${r.label} is not reccomended`,
               detail: h.text,
            });
         }
      }
      const path = activeRoute.coords;
      for (const w of activeEval.weather) {
         pins.push({
            id: w.window.id,
            coord: path[Math.floor((path.length - 1) * w.window.fraction)],
            tone: w.severe ? 'bad' : 'warn',
            glyph: w.window.kind === 'snow' ? '❄' : '≋',
            title: 'Weather warning',
            detail: w.text,
         });
      }
      return pins;
      // alertKey stands in for snap.alerts, which is a fresh array on every tick.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [inTransit, alertKey, replan, ctx, activeRoute, activeEval, routes, evaluations]);

   const truck = inTransit ? snap.pos : null;
   const driven = inTransit ? snap.drivenCoords : null;
   const fitKey = `${selected?.id ?? ''}|${ctx ? 'ready' : ''}|${inTransit ? snap.replans : 'plan'}`;

   // ─── Convoy ──────────────────────────────────────────────────────────────
   const convoy = useMemo<ConvoyTruck[]>(() => {
      const today = selectConvoy(modules);
      const list = modules.filter((m) => m.id === selected?.id || today.includes(m));
      return list.map((t) => {
         const tr = t.transport;
         const active = t.id === selected?.id;
         let etaMin = t.etaMin;
         if (active) {
            if (inTransit) etaMin = snap.etaMin;
            else if (locked) etaMin = locked.evaluation.etaMin;
            else if (activeEval) etaMin = activeEval.etaMin;
         }
         return {
            id: t.id,
            name: t.name,
            sequence: tr.sequence,
            slotStartMin: tr.slotStartMin,
            etaMin,
            active,
         };
      });
   }, [modules, selected?.id, inTransit, snap.etaMin, locked, activeEval]);

   const filtered = useMemo(() => {
      const q = query.trim().toLowerCase();
      if (!q) return modules;
      return modules.filter((t) =>
         [t.name, t.id, t.properties.city, t.properties.supplier].some((v) =>
            v.toLowerCase().includes(q)
         )
      );
   }, [query, modules]);

   const recordId = session.recordId ?? selected?.arrival?.recordId ?? null;

   // The shared status follows the truck: delayed once the delay passes the threshold.
   const late = inTransit && simRunning && snap.delayMin >= threshold;
   useEffect(() => {
      if (simModuleId && simRunning) store().setTransitDelayed(simModuleId, late);
   }, [late, simModuleId, simRunning, store]);

   // Leaving the page mid-transport puts the module back to where it was.
   useEffect(
      () => () => {
         const s = simRef.current;
         if (s.simRunning && s.simModuleId) useModulesStore.getState().abortTransit(s.simModuleId);
      },
      []
   );

   const showBottom = !!selected && !!ctx;
   const phase = inTransit
      ? snap.status === 'arrived'
         ? 'Delivered'
         : 'In transit'
      : locked
        ? 'Route locked'
        : 'Planning';
   const recordHref = (id: string) => `/${orgId}/delivery-record/${id}`;

   return (
      <div className="flex h-[calc(100svh-64px)] w-full">
         <ResizablePanelGroup direction="horizontal">
            <ResizablePanel defaultSize={30} minSize={22} className="relative">
               {!selected ? (
                  <div className="flex h-full flex-col p-3">
                     <div className="flex w-full gap-1">
                        <Input
                           placeholder="Search a module..."
                           value={query}
                           onChange={(e) => setQuery(e.target.value)}
                        />
                        <AddLogisticsNodeButton onSubmit={() => undefined} />
                     </div>
                     {mounted && records.length > 0 && (
                        <div className="mt-3">
                           <PanelSection title={`Delivery records (${records.length})`}>
                              <ul className="max-h-32 space-y-1 overflow-y-auto">
                                 {records.map((r) => (
                                    <li key={r.id}>
                                       <a
                                          href={recordHref(r.id)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="flex items-center gap-2 rounded px-1 py-1 text-xs hover:bg-accent"
                                       >
                                          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                                          <span className="truncate">{r.moduleName}</span>
                                          <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">
                                             arrived {fmtTime(r.actual.arrivalMin)}
                                          </span>
                                          <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                                       </a>
                                    </li>
                                 ))}
                              </ul>
                           </PanelSection>
                        </div>
                     )}
                     <div className="min-h-0 flex-1">
                        <ListofModules
                           selectedStore={selected}
                           setSelectedStore={handleSelect}
                           modules={filtered}
                        />
                     </div>
                  </div>
               ) : (
                  <div className="flex h-full flex-col">
                     <div className="flex items-center gap-2 border-b p-3">
                        <Button
                           variant="ghost"
                           size="icon-sm"
                           onClick={() => handleSelect(null)}
                           aria-label="Back to all modules"
                        >
                           <ArrowLeft />
                        </Button>
                        <div className="min-w-0">
                           <p className="truncate text-sm font-medium leading-tight">
                              {selected.name}
                           </p>
                           <p className="truncate text-[11px] text-muted-foreground">
                              {selected.properties.city} to site · {selected.properties.transporter}
                           </p>
                        </div>
                        <Badge variant="outline" className="ml-auto px-2 py-0.5 text-[11px]">
                           {phase}
                        </Badge>
                     </div>

                     <div className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                        {session.loading && (
                           <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
                              <Loader2 className="size-4 animate-spin" /> Finding candidate routes…
                           </div>
                        )}
                        {session.error && (
                           <div className="rounded-lg border border-red-500/40 p-3 text-sm">
                              <p className="font-medium text-red-600 dark:text-red-400">
                                 Could not load routes
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">{session.error}</p>
                              <Button
                                 size="sm"
                                 variant="outline"
                                 className="mt-2"
                                 onClick={() => patch(selected.id, { error: null })}
                              >
                                 Try again
                              </Button>
                           </div>
                        )}

                        {ctx && inTransit && (
                           <>
                              {snap.status === 'arrived' && recordId && (
                                 <PanelSection title="Delivery complete">
                                    <p className="text-sm">
                                       Arrived {fmtTime(snap.clockMin)},{' '}
                                       {fmtSigned(snap.clockMin - snap.plannedEtaMin)} against plan,
                                       after {Math.round(snap.drivenKm)} km.
                                    </p>
                                    <div className="mt-2 flex gap-2">
                                       <Button size="sm" asChild>
                                          <a
                                             href={recordHref(recordId)}
                                             target="_blank"
                                             rel="noopener noreferrer"
                                          >
                                             <FileText /> Open delivery record <ExternalLink />
                                          </a>
                                       </Button>
                                       <Button size="sm" variant="outline" onClick={handleStop}>
                                          Back to plan
                                       </Button>
                                    </div>
                                 </PanelSection>
                              )}
                              <TrackingPanel
                                 snap={snap}
                                 speed={sim.speed}
                                 onSpeed={sim.setSpeed}
                                 onPause={sim.pause}
                                 onResume={sim.resume}
                                 onStop={handleStop}
                                 onNotify={sim.notifySite}
                                 onReplan={() => void sim.replan()}
                                 threshold={threshold}
                                 onThreshold={setThreshold}
                              />
                           </>
                        )}

                        {ctx && !inTransit && activeRoute && activeEval && (
                           <>
                              {locked && (
                                 <PanelSection title="Locked plan">
                                    <p className="text-sm">
                                       {locked.route.label} via {locked.route.summary}. Depart{' '}
                                       {fmtTime(locked.evaluation.departureMin)}, arrive{' '}
                                       {fmtTime(locked.evaluation.etaMin)} (
                                       {fmtDuration(
                                          locked.evaluation.etaMin - locked.evaluation.departureMin
                                       )}
                                       ).
                                    </p>
                                    <div className="mt-2 flex gap-2">
                                       <Button
                                          size="sm"
                                          onClick={handleStart}
                                          disabled={simRunning}
                                       >
                                          <Play /> Start transport simulation
                                       </Button>
                                       <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => store().unlockPlan(selected.id)}
                                       >
                                          Unlock
                                       </Button>
                                    </div>
                                    {recordId && (
                                       <a
                                          href={recordHref(recordId)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="mt-2 inline-flex items-center gap-1 text-xs underline underline-offset-2"
                                       >
                                          <FileText className="size-3.5" /> Last delivery record
                                          <ExternalLink className="size-3" />
                                       </a>
                                    )}
                                 </PanelSection>
                              )}
                              <DeparturePanel
                                 ctx={ctx}
                                 evaluation={locked?.evaluation ?? activeEval}
                                 departureMin={session.departureMin}
                                 onChange={(departureMin) => patch(selected.id, { departureMin })}
                                 disabled={!!locked}
                              />
                              <LoadProfilePanel
                                 load={ctx.load}
                                 route={activeRoute}
                                 evaluation={activeEval}
                              />
                           </>
                        )}
                     </div>
                  </div>
               )}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={70} className="relative h-full">
               <LogisticsMap
                  modules={modules}
                  selected={selected}
                  onSelect={handleSelect}
                  routes={mapRoutes}
                  pins={mapPins}
                  draggable={!!ctx && !inTransit && !locked}
                  via={!inTransit && activeRoute?.custom ? (activeRoute.via ?? null) : null}
                  onDragRoute={handleDragRoute}
                  onPickRoute={handlePickRoute}
                  truck={truck}
                  driven={driven}
                  fitKey={fitKey}
                  bottomPadding={showBottom && bottomOpen ? 250 : 40}
               />

               {session.rerouting && (
                  <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-xs shadow">
                     <Loader2 className="size-3.5 animate-spin" /> Re-checking the dragged route…
                  </div>
               )}

               {showBottom && (
                  <div className="absolute inset-x-3 bottom-3 z-10 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
                     <div className={cn('flex items-center gap-1', bottomOpen && 'mb-2')}>
                        {!inTransit && (
                           <TabButton
                              active={bottomTab === 'routes'}
                              onClick={() => {
                                 setBottomTab('routes');
                                 setBottomOpen(true);
                              }}
                           >
                              Compare routes
                           </TabButton>
                        )}
                        <TabButton
                           active={inTransit || bottomTab === 'convoy'}
                           onClick={() => {
                              setBottomTab('convoy');
                              setBottomOpen(true);
                           }}
                        >
                           <Truck className="size-3.5" /> Convoy and sequence
                        </TabButton>
                        {(inTransit || bottomTab === 'convoy') && (
                           <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              Simulation
                           </span>
                        )}
                        <Button
                           variant="ghost"
                           size="xs"
                           className="ml-auto"
                           onClick={() => setBottomOpen((o) => !o)}
                        >
                           {bottomOpen ? 'Hide' : 'Show'}
                        </Button>
                     </div>
                     {bottomOpen &&
                        (inTransit || bottomTab === 'convoy' ? (
                           <ConvoyTimeline
                              trucks={convoy}
                              nowMin={inTransit ? snap.clockMin : null}
                           />
                        ) : (
                           <RouteCompare
                              routes={routes}
                              evaluations={evaluations}
                              selectedId={activeRoute?.id ?? ''}
                              recommendedId={ctx!.recommendedId}
                              lockedId={lockedId}
                              onSelect={handlePickRoute}
                              onLock={handleLock}
                              onUnlock={() => selected && store().unlockPlan(selected.id)}
                              onRemoveCustom={() =>
                                 selected &&
                                 patch(selected.id, { custom: null, routeId: ctx!.recommendedId })
                              }
                           />
                        ))}
                  </div>
               )}
            </ResizablePanel>
         </ResizablePanelGroup>
      </div>
   );
}

function TabButton({
   active,
   onClick,
   children,
}: {
   active: boolean;
   onClick: () => void;
   children: React.ReactNode;
}) {
   return (
      <button
         type="button"
         onClick={onClick}
         className={cn(
            'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium',
            active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'
         )}
      >
         {children}
      </button>
   );
}
