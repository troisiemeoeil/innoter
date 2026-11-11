'use client';

import { Button } from '@/components/ui/button';
import { fmtDuration, fmtSigned, fmtTime } from '@/lib/logistics/engine';
import { cn } from '@/lib/utils';
import { SLOT_LENGTH_MIN, UNLOAD_MIN } from '@/mock-data/module-loads';
import {
   AlertTriangle,
   BellRing,
   CloudSnow,
   Coffee,
   Construction,
   Pause,
   Play,
   Route,
   Square,
} from 'lucide-react';
import { PanelSection } from './planning-panels';
import type { SimSnapshot } from './use-transport-sim';

const SPEEDS = [60, 300, 900];
const THRESHOLDS = [10, 15, 30, 45];

// ─── Live tracking ──────────────────────────────────────────────────────────

export function TrackingPanel({
   snap,
   speed,
   onSpeed,
   onPause,
   onResume,
   onStop,
   onNotify,
   onReplan,
   threshold,
   onThreshold,
}: {
   snap: SimSnapshot;
   speed: number;
   onSpeed: (s: number) => void;
   onPause: () => void;
   onResume: () => void;
   onStop: () => void;
   onNotify: () => void;
   onReplan: () => void;
   threshold: number;
   onThreshold: (t: number) => void;
}) {
   const arrived = snap.status === 'arrived';
   const total = snap.drivenKm + snap.remainingKm;
   const delay = Math.round(snap.delayMin);
   const delayTone =
      delay >= threshold
         ? 'text-red-600 dark:text-red-400'
         : delay > 3
           ? 'text-amber-600 dark:text-amber-400'
           : 'text-emerald-600 dark:text-emerald-400';
   const activeAlerts = snap.alerts.filter((a) => a.status === 'active');

   return (
      <>
         <PanelSection
            title="Live tracking"
            aside={
               <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                  Simulation
               </span>
            }
         >
            <div className="flex items-end justify-between">
               <div>
                  <div className="text-3xl font-semibold tabular-nums leading-none">
                     {fmtTime(snap.etaMin)}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                     {arrived ? 'Arrived at site' : 'Live ETA'} · plan {fmtTime(snap.plannedEtaMin)}
                  </div>
               </div>
               <div className="text-right">
                  <div className={cn('text-lg font-semibold tabular-nums leading-none', delayTone)}>
                     {fmtSigned(delay)}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">against plan</div>
               </div>
            </div>

            <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
               <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${(snap.drivenKm / Math.max(total, 0.001)) * 100}%` }}
               />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground tabular-nums">
               <span>{Math.round(snap.drivenKm)} km driven</span>
               <span>
                  {snap.onBreak
                     ? 'Driver on rest break'
                     : snap.status === 'replanning'
                       ? 'Re-planning…'
                       : `Clock ${fmtTime(snap.clockMin)}`}
               </span>
               <span>{Math.round(snap.remainingKm)} km to go</span>
            </div>

            {!arrived && (
               <div className="mt-3 flex items-center gap-2">
                  {snap.status === 'paused' ? (
                     <Button size="sm" variant="outline" onClick={onResume}>
                        <Play /> Resume
                     </Button>
                  ) : (
                     <Button
                        size="sm"
                        variant="outline"
                        onClick={onPause}
                        disabled={snap.status !== 'running'}
                     >
                        <Pause /> Pause
                     </Button>
                  )}
                  <div
                     className="flex overflow-hidden rounded-md border"
                     role="group"
                     aria-label="Simulation speed"
                  >
                     {SPEEDS.map((s) => (
                        <button
                           key={s}
                           type="button"
                           onClick={() => onSpeed(s)}
                           className={cn(
                              'px-2 py-1 text-xs tabular-nums',
                              speed === s ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
                           )}
                        >
                           {s}×
                        </button>
                     ))}
                  </div>
                  <Button
                     size="sm"
                     variant="ghost"
                     className="ml-auto"
                     onClick={onStop}
                     title="Stop the simulation and return to the locked plan"
                  >
                     <Square /> Stop
                  </Button>
               </div>
            )}
         </PanelSection>

         <PanelSection title="Site notifications">
            <div className="flex items-center gap-2">
               <Button size="sm" onClick={onNotify} disabled={arrived}>
                  <BellRing /> Notify site
               </Button>
               <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  Auto-alert over
                  <select
                     value={threshold}
                     onChange={(e) => onThreshold(Number(e.target.value))}
                     className="rounded-md border bg-background px-1.5 py-1 text-xs text-foreground"
                  >
                     {THRESHOLDS.map((t) => (
                        <option key={t} value={t}>
                           {t} min
                        </option>
                     ))}
                  </select>
               </label>
            </div>
            <ul className="mt-2 space-y-1.5">
               {snap.notifications
                  .slice()
                  .reverse()
                  .map((n, i) => (
                     <li key={i} className="flex gap-2 text-xs">
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                           {fmtTime(n.atMin)}
                        </span>
                        <span className={n.kind === 'auto' ? 'text-red-600 dark:text-red-400' : ''}>
                           {n.text}
                        </span>
                     </li>
                  ))}
               {snap.notifications.length === 0 && (
                  <li className="text-xs text-muted-foreground">
                     Nothing sent yet. The site is alerted automatically when the delay passes{' '}
                     {threshold} min.
                  </li>
               )}
            </ul>
         </PanelSection>

         <PanelSection
            title="Alerts along the route"
            aside={
               <span className="text-[11px] text-muted-foreground">
                  {activeAlerts.length} active
               </span>
            }
         >
            <ul className="space-y-2">
               {snap.alerts
                  .slice()
                  .reverse()
                  .map((a) => {
                     const Icon =
                        a.kind === 'weather'
                           ? CloudSnow
                           : a.kind === 'closure'
                             ? Construction
                             : AlertTriangle;
                     const active = a.status === 'active';
                     return (
                        <li
                           key={a.id}
                           className={cn('rounded-md border p-2', !active && 'opacity-60')}
                        >
                           <div className="flex items-center gap-1.5 text-xs font-medium">
                              <Icon
                                 className={cn(
                                    'size-3.5',
                                    a.kind === 'weather' ? 'text-amber-500' : 'text-red-500'
                                 )}
                              />
                              {a.title}
                              <span className="ml-auto text-[10px] font-normal text-muted-foreground">
                                 {active
                                    ? `reported ${fmtTime(a.spawnedAtMin)}`
                                    : a.status === 'avoided'
                                      ? 'avoided by re-plan'
                                      : 'passed'}
                              </span>
                           </div>
                           <p className="mt-1 text-[11px] text-muted-foreground">{a.detail}</p>
                           {active && a.kind !== 'weather' && (
                              <Button
                                 size="xs"
                                 className="mt-2"
                                 onClick={onReplan}
                                 disabled={snap.status === 'replanning' || arrived}
                              >
                                 <Route /> Re-plan from here
                              </Button>
                           )}
                           {active && a.kind === 'weather' && (
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                 Area-wide warning: a different road will not avoid it.
                              </p>
                           )}
                        </li>
                     );
                  })}
               {snap.alerts.length === 0 && (
                  <li className="text-xs text-muted-foreground">
                     No closures, accidents or weather warnings on the planned route.
                  </li>
               )}
            </ul>
            {snap.stops.length > 0 && (
               <ul className="mt-2 space-y-1 border-t pt-2">
                  {snap.stops.map((s, i) => (
                     <li
                        key={i}
                        className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                     >
                        <Coffee className="size-3" />
                        {fmtTime(s.atMin)} · {s.label} ({fmtDuration(s.durationMin)})
                     </li>
                  ))}
               </ul>
            )}
         </PanelSection>
      </>
   );
}

// ─── Convoy and sequence ────────────────────────────────────────────────────

export interface ConvoyTruck {
   id: string;
   name: string;
   sequence: number;
   slotStartMin: number;
   etaMin: number;
   active: boolean;
}

export function ConvoyTimeline({
   trucks,
   nowMin,
}: {
   trucks: ConvoyTruck[];
   nowMin: number | null;
}) {
   const rows = trucks.slice().sort((a, b) => a.sequence - b.sequence);
   const byEta = trucks.slice().sort((a, b) => a.etaMin - b.etaMin);

   const clustered = new Set<string>();
   const gaps: { from: number; to: number }[] = [];
   for (let i = 0; i < byEta.length - 1; i++) {
      const end = byEta[i].etaMin + UNLOAD_MIN;
      const next = byEta[i + 1].etaMin;
      if (next < end) {
         clustered.add(byEta[i].id);
         clustered.add(byEta[i + 1].id);
      } else if (next - end >= 60) {
         gaps.push({ from: end, to: next });
      }
   }
   const outOfOrder = new Set(
      rows
         .filter((t) => rows.some((o) => o.sequence > t.sequence && o.etaMin < t.etaMin))
         .map((t) => t.id)
   );

   const times = trucks.flatMap((t) => [t.slotStartMin, t.etaMin]);
   const start = Math.floor((Math.min(...times) - 20) / 60) * 60;
   const end = Math.ceil((Math.max(...times) + UNLOAD_MIN + 20) / 60) * 60;
   const span = Math.max(end - start, 60);
   const pct = (min: number) => `${((min - start) / span) * 100}%`;
   const width = (min: number) => `${(min / span) * 100}%`;
   const hours: number[] = [];
   for (let h = start; h <= end; h += 60) hours.push(h);

   return (
      <div>
         <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">
               {trucks.length} trucks to site today, in installation order
            </span>
            <span className="flex items-center gap-1">
               <span className="h-2.5 w-4 rounded-sm border border-dashed border-muted-foreground" />{' '}
               site slot
            </span>
            <span className="flex items-center gap-1">
               <span className="h-2.5 w-4 rounded-sm bg-emerald-500" /> unloading
            </span>
            <span className="flex items-center gap-1">
               <span className="h-2.5 w-4 rounded-sm bg-red-500" /> clustering ({clustered.size})
            </span>
            <span className="flex items-center gap-1">
               <span className="h-2.5 w-4 rounded-sm bg-amber-500" /> out of sequence (
               {outOfOrder.size})
            </span>
            <span className="flex items-center gap-1">
               <span className="h-2.5 w-4 rounded-sm bg-muted-foreground/25" /> crane idle (
               {gaps.length})
            </span>
         </div>

         <div className="max-h-56 overflow-y-auto pr-1">
            <div className="grid grid-cols-[150px_1fr] text-[11px]">
               <div />
               <div className="relative h-4">
                  {hours.map((h) => (
                     <span
                        key={h}
                        className="absolute -translate-x-1/2 tabular-nums text-muted-foreground"
                        style={{ left: pct(h) }}
                     >
                        {fmtTime(h)}
                     </span>
                  ))}
               </div>

               {rows.map((t) => {
                  const tone = clustered.has(t.id)
                     ? 'bg-red-500'
                     : outOfOrder.has(t.id)
                       ? 'bg-amber-500'
                       : 'bg-emerald-500';
                  const arrived = nowMin != null && nowMin >= t.etaMin;
                  return (
                     <div key={t.id} className="contents">
                        <div
                           className={cn(
                              'flex h-6 items-center gap-1.5 truncate pr-2',
                              t.active && 'font-semibold text-blue-600 dark:text-blue-400'
                           )}
                           title={t.name}
                        >
                           <span className="w-4 shrink-0 text-right tabular-nums text-muted-foreground">
                              {t.sequence}
                           </span>
                           <span className="truncate">{t.name}</span>
                        </div>
                        <div className="relative h-6 border-l border-border/60">
                           {hours.map((h) => (
                              <span
                                 key={h}
                                 className="absolute top-0 h-full border-l border-border/40"
                                 style={{ left: pct(h) }}
                              />
                           ))}
                           {gaps.map((g) => (
                              <span
                                 key={g.from}
                                 className="absolute top-0 h-full bg-muted-foreground/15"
                                 style={{ left: pct(g.from), width: width(g.to - g.from) }}
                                 title={`Crane idle ${fmtDuration(g.to - g.from)}`}
                              />
                           ))}
                           <span
                              className="absolute top-1 h-4 rounded-sm border border-dashed border-muted-foreground"
                              style={{ left: pct(t.slotStartMin), width: width(SLOT_LENGTH_MIN) }}
                           />
                           <span
                              className={cn(
                                 'absolute top-1.5 h-3 rounded-sm',
                                 tone,
                                 arrived && 'opacity-50',
                                 t.active &&
                                    'ring-2 ring-blue-500 ring-offset-1 ring-offset-background'
                              )}
                              style={{ left: pct(t.etaMin), width: width(UNLOAD_MIN) }}
                              title={`${t.name}: ETA ${fmtTime(t.etaMin)} (${fmtSigned(t.etaMin - t.slotStartMin)} to slot start)${
                                 clustered.has(t.id) ? ', overlaps another truck' : ''
                              }${outOfOrder.has(t.id) ? ', arrives after a later module' : ''}`}
                           />
                           {nowMin != null && nowMin >= start && nowMin <= end && (
                              <span
                                 className="absolute top-0 h-full w-px bg-blue-500"
                                 style={{ left: pct(nowMin) }}
                              />
                           )}
                        </div>
                     </div>
                  );
               })}
            </div>
         </div>
      </div>
   );
}
