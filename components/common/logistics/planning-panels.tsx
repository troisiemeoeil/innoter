'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import {
   DEPARTURE_MAX,
   DEPARTURE_MIN,
   DEPARTURE_STEP,
   fmtDuration,
   fmtTime,
} from '@/lib/logistics/engine';
import type { PlanContext, RouteCandidate, RouteEvaluation } from '@/lib/logistics/types';
import { cn } from '@/lib/utils';
import { grossWeightT, totalHeightM, TRAILER, type LoadProfile } from '@/mock-data/module-loads';
import {
   AlertTriangle,
   CheckCircle2,
   CloudSnow,
   Lock,
   RotateCcw,
   Wind,
   XCircle,
} from 'lucide-react';

const TONE = {
   ok: 'text-emerald-600 dark:text-emerald-400',
   warn: 'text-amber-600 dark:text-amber-400',
   bad: 'text-red-600 dark:text-red-400',
};
const TONE_BG = {
   ok: 'bg-emerald-500',
   warn: 'bg-amber-500',
   bad: 'bg-red-500',
};

export function PanelSection({
   title,
   aside,
   children,
}: {
   title: string;
   aside?: React.ReactNode;
   children: React.ReactNode;
}) {
   return (
      <section className="rounded-lg border bg-card p-3">
         <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
               {title}
            </h3>
            {aside}
         </div>
         {children}
      </section>
   );
}

// ─── Load profile ───────────────────────────────────────────────────────────

export function LoadProfilePanel({
   load,
   route,
   evaluation,
}: {
   load: LoadProfile;
   route: RouteCandidate | null;
   evaluation: RouteEvaluation | null;
}) {
   const height = totalHeightM(load);
   const gross = grossWeightT(load);

   // Side view, drawn to scale: 12 px per metre.
   const S = 12;
   const ground = 104;
   const deckY = ground - TRAILER.deckHeightM * S;
   const trailerX = 26;
   const trailerW = TRAILER.lengthM * S * 0.82;
   const modW = Math.min(load.lengthM * S * 0.82, trailerW - 8);
   const modH = load.heightM * S;
   const modX = trailerX + 4;
   const cabX = trailerX + trailerW + 2;
   const rearX = 288;
   const rearW = load.widthM * S;

   const hits = evaluation?.hits ?? [];
   const worst = hits.some((h) => h.blocking) ? 'bad' : hits.some((h) => h.tight) ? 'warn' : 'ok';

   return (
      <PanelSection
         title="Load profile"
         aside={
            <span className="text-[11px] text-muted-foreground">
               {load.lengthM} × {load.widthM} × {load.heightM} m, {load.weightT} t
            </span>
         }
      >
         <svg
            viewBox="0 0 330 118"
            className="w-full"
            role="img"
            aria-label="Truck and module side view"
         >
            {/* ground */}
            <line
               x1="0"
               y1={ground}
               x2="330"
               y2={ground}
               className="stroke-border"
               strokeWidth="1"
            />
            {/* trailer deck + wheels */}
            <rect
               x={trailerX}
               y={deckY}
               width={trailerW}
               height="4"
               className="fill-muted-foreground"
            />
            {[0.12, 0.2, 0.28].map((f) => (
               <circle
                  key={f}
                  cx={trailerX + trailerW * f}
                  cy={ground - 4}
                  r="4"
                  className="fill-foreground"
               />
            ))}
            {/* tractor */}
            <rect
               x={cabX - 22}
               y={deckY - 2}
               width="22"
               height="6"
               className="fill-muted-foreground"
            />
            <path
               d={`M${cabX} ${ground - 5} v-30 h16 l9 12 v18 z`}
               className="fill-muted-foreground"
            />
            <circle cx={cabX + 6} cy={ground - 4} r="4" className="fill-foreground" />
            <circle cx={cabX - 12} cy={ground - 4} r="4" className="fill-foreground" />
            {/* module */}
            <rect
               x={modX}
               y={deckY - modH}
               width={modW}
               height={modH}
               rx="1.5"
               className="fill-blue-500/25 stroke-blue-500"
               strokeWidth="1.5"
            />
            {/* total height dimension */}
            <line x1="12" y1={deckY - modH} x2="12" y2={ground} className="stroke-foreground" />
            <line
               x1="8"
               y1={deckY - modH}
               x2="16"
               y2={deckY - modH}
               className="stroke-foreground"
            />
            <line x1="8" y1={ground} x2="16" y2={ground} className="stroke-foreground" />
            <text
               x="20"
               y={deckY - modH - 5}
               className="fill-foreground"
               fontSize="10"
               fontWeight="600"
            >
               {height.toFixed(1)} m total height
            </text>
            {/* rear view with width */}
            <rect
               x={rearX - rearW / 2}
               y={deckY - modH}
               width={rearW}
               height={modH}
               rx="1.5"
               className="fill-blue-500/25 stroke-blue-500"
               strokeWidth="1.5"
            />
            <rect
               x={rearX - 15}
               y={deckY}
               width="30"
               height="4"
               className="fill-muted-foreground"
            />
            <rect x={rearX - 15} y={ground - 8} width="6" height="8" className="fill-foreground" />
            <rect x={rearX + 9} y={ground - 8} width="6" height="8" className="fill-foreground" />
            <text
               x={rearX}
               y={deckY - modH - 5}
               textAnchor="middle"
               className="fill-foreground"
               fontSize="10"
               fontWeight="600"
            >
               {load.widthM.toFixed(1)} m wide
            </text>
            <text
               x={rearX}
               y="116"
               textAnchor="middle"
               className="fill-muted-foreground"
               fontSize="8"
            >
               rear
            </text>
            <text x={trailerX} y="116" className="fill-muted-foreground" fontSize="8">
               side · gross {gross.toFixed(1)} t on {TRAILER.name.toLowerCase()}
            </text>
         </svg>

         {route && evaluation && (
            <div className="mt-3">
               <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Clearance along {route.label}</span>
                  <span className={TONE[worst]}>
                     {worst === 'bad'
                        ? `${evaluation.blocking.length} conflict${evaluation.blocking.length > 1 ? 's' : ''}`
                        : worst === 'warn'
                          ? 'Tight clearance'
                          : 'All clear'}
                  </span>
               </div>
               <div className="relative h-2 rounded-full bg-muted">
                  {hits.map((h) => (
                     <span
                        key={h.restriction.id}
                        title={`km ${Math.round(h.km)}: ${h.text}`}
                        className={cn(
                           'absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background',
                           TONE_BG[h.blocking ? 'bad' : h.tight ? 'warn' : 'ok']
                        )}
                        style={{ left: `${(h.km / Math.max(route.distanceKm, 1)) * 100}%` }}
                     />
                  ))}
               </div>
               <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                  <span>0 km</span>
                  <span>{Math.round(route.distanceKm)} km</span>
               </div>
               <ul className="mt-2 space-y-1">
                  {hits.map((h) => (
                     <li key={h.restriction.id} className="flex items-start gap-1.5 text-xs">
                        {h.blocking ? (
                           <XCircle className={cn('mt-0.5 size-3.5 shrink-0', TONE.bad)} />
                        ) : h.tight ? (
                           <AlertTriangle className={cn('mt-0.5 size-3.5 shrink-0', TONE.warn)} />
                        ) : (
                           <CheckCircle2 className={cn('mt-0.5 size-3.5 shrink-0', TONE.ok)} />
                        )}
                        <span>
                           <span className="tabular-nums text-muted-foreground">
                              km {Math.round(h.km)}
                           </span>{' '}
                           {h.text}
                        </span>
                     </li>
                  ))}
                  {hits.length === 0 && (
                     <li className="text-xs text-muted-foreground">
                        No posted restrictions on this route.
                     </li>
                  )}
               </ul>
            </div>
         )}
      </PanelSection>
   );
}

// ─── Departure time ─────────────────────────────────────────────────────────

export function DeparturePanel({
   ctx,
   evaluation,
   departureMin,
   onChange,
   disabled,
}: {
   ctx: PlanContext;
   evaluation: RouteEvaluation;
   departureMin: number;
   onChange: (min: number) => void;
   disabled?: boolean;
}) {
   const slot =
      evaluation.slotStatus === 'on_slot'
         ? { tone: 'ok' as const, text: 'Hits the site slot' }
         : evaluation.slotStatus === 'early'
           ? {
                tone: 'warn' as const,
                text: `${fmtDuration(-evaluation.slotOffsetMin)} early, waits at gate`,
             }
           : {
                tone: 'bad' as const,
                text: `${fmtDuration(evaluation.slotOffsetMin)} after the slot closes`,
             };
   const trafficTone =
      evaluation.trafficLevel === 'Light'
         ? 'ok'
         : evaluation.trafficLevel === 'Moderate'
           ? 'warn'
           : 'bad';

   return (
      <PanelSection
         title="Departure time"
         aside={
            !disabled &&
            departureMin !== ctx.defaultDepartureMin && (
               <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => onChange(ctx.defaultDepartureMin)}
                  title="Back to the suggested departure"
               >
                  <RotateCcw /> Suggested
               </Button>
            )
         }
      >
         <div className="flex items-end justify-between">
            <div>
               <div className="text-2xl font-semibold tabular-nums leading-none">
                  {fmtTime(departureMin)}
               </div>
               <div className="mt-1 text-[11px] text-muted-foreground">Depart</div>
            </div>
            <div className="text-right">
               <div className="text-2xl font-semibold tabular-nums leading-none">
                  {fmtTime(evaluation.etaMin)}
               </div>
               <div className="mt-1 text-[11px] text-muted-foreground">
                  Arrive · {fmtDuration(evaluation.etaMin - departureMin)}
               </div>
            </div>
         </div>

         <Slider
            className="mt-3"
            min={DEPARTURE_MIN}
            max={DEPARTURE_MAX}
            step={DEPARTURE_STEP}
            value={[departureMin]}
            disabled={disabled}
            onValueChange={(v) => onChange(v[0])}
            aria-label="Departure time"
         />
         <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>{fmtTime(DEPARTURE_MIN)}</span>
            <span>
               Site slot {fmtTime(ctx.slotStartMin)}–{fmtTime(ctx.slotEndMin)}
            </span>
            <span>{fmtTime(DEPARTURE_MAX)}</span>
         </div>

         <ul className="mt-3 space-y-1.5 text-xs">
            <li className="flex items-center gap-1.5">
               <span className={cn('size-2 rounded-full', TONE_BG[slot.tone])} />
               <span className={TONE[slot.tone]}>{slot.text}</span>
            </li>
            <li className="flex items-center gap-1.5">
               <span className={cn('size-2 rounded-full', TONE_BG[trafficTone])} />
               {evaluation.trafficLevel} traffic
               <span className="text-muted-foreground">
                  +{Math.round(evaluation.trafficDelayMin)} min
               </span>
            </li>
            {evaluation.breakMin > 0 && (
               <li className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="size-2 rounded-full bg-muted-foreground" />
                  Includes a {evaluation.breakMin} min driver rest break
               </li>
            )}
            {evaluation.weather.map((w) => (
               <li
                  key={w.window.id}
                  className={cn('flex items-start gap-1.5', TONE[w.severe ? 'bad' : 'warn'])}
               >
                  {w.window.kind === 'snow' ? (
                     <CloudSnow className="mt-0.5 size-3.5 shrink-0" />
                  ) : (
                     <Wind className="mt-0.5 size-3.5 shrink-0" />
                  )}
                  {w.text}
               </li>
            ))}
            {evaluation.weather.length === 0 && (
               <li className="flex items-center gap-1.5 text-muted-foreground">
                  <span className={cn('size-2 rounded-full', TONE_BG.ok)} />
                  No weather warnings for this departure
               </li>
            )}
         </ul>
      </PanelSection>
   );
}

// ─── Compare routes ─────────────────────────────────────────────────────────

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
   return (
      <div>
         <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
         <div className="text-sm font-semibold tabular-nums leading-tight">{value}</div>
         {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
      </div>
   );
}

export function RouteCompare({
   routes,
   evaluations,
   selectedId,
   recommendedId,
   lockedId,
   onSelect,
   onLock,
   onUnlock,
   onRemoveCustom,
}: {
   routes: RouteCandidate[];
   evaluations: Map<string, RouteEvaluation>;
   selectedId: string;
   recommendedId: string;
   lockedId: string | null;
   onSelect: (id: string) => void;
   onLock: () => void;
   onUnlock?: () => void;
   onRemoveCustom: () => void;
}) {
   const selectedEval = evaluations.get(selectedId);
   return (
      <div>
         <div
            className="grid gap-2"
            style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0, 1fr))` }}
         >
            {routes.map((r) => {
               const ev = evaluations.get(r.id);
               if (!ev) return null;
               const isSelected = r.id === selectedId;
               const isLocked = r.id === lockedId;
               return (
                  <button
                     key={r.id}
                     type="button"
                     disabled={!!lockedId}
                     onClick={() => onSelect(r.id)}
                     className={cn(
                        'rounded-lg border bg-card p-3 text-left transition-colors',
                        isSelected ? 'border-blue-500 ring-1 ring-blue-500' : 'hover:bg-accent/50',
                        lockedId && !isLocked && 'opacity-50'
                     )}
                  >
                     <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                           <span className="text-sm font-semibold">{r.label}</span>
                           {isLocked && <Lock className="size-3.5 text-blue-500" />}
                           {r.id === recommendedId && (
                              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                 Recommended
                              </Badge>
                           )}
                        </div>
                        <span
                           className={cn(
                              'flex shrink-0 items-center gap-1 text-xs font-medium',
                              TONE[ev.pass ? 'ok' : 'bad']
                           )}
                        >
                           {ev.pass ? (
                              <CheckCircle2 className="size-3.5" />
                           ) : (
                              <XCircle className="size-3.5" />
                           )}
                           {ev.pass ? 'Pass' : 'Fail'}
                        </span>
                     </div>
                     <div
                        className="mt-0.5 truncate text-[11px] text-muted-foreground"
                        title={r.summary}
                     >
                        via {r.summary}
                     </div>
                     <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                        <Stat label="Distance" value={`${Math.round(r.distanceKm)} km`} />
                        <Stat
                           label="ETA"
                           value={fmtTime(ev.etaMin)}
                           sub={fmtDuration(ev.etaMin - ev.departureMin)}
                        />
                        <Stat
                           label="Restrictions"
                           value={String(ev.hits.length)}
                           sub={
                              ev.blocking.length > 0
                                 ? `${ev.blocking.length} blocking`
                                 : 'none blocking'
                           }
                        />
                        <Stat
                           label="Fuel / CO₂"
                           value={`${Math.round(ev.fuelL)} L`}
                           sub={`${Math.round(ev.co2Kg)} kg CO₂`}
                        />
                     </div>
                     <div
                        className={cn(
                           'mt-2 line-clamp-2 min-h-8 text-[11px] leading-4',
                           ev.pass ? 'text-muted-foreground' : TONE.bad
                        )}
                     >
                        {ev.pass
                           ? 'Module size and weight clear every restriction.'
                           : ev.blocking.map((b) => b.text).join('; ')}
                     </div>
                  </button>
               );
            })}
         </div>

         <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-[11px] text-muted-foreground">
               {lockedId
                  ? 'Route locked. Unlock to change it.'
                  : 'Click a dashed road to see why it was avoided. Drag the blue route to reroute it.'}
            </p>
            <div className="flex shrink-0 gap-2">
               {!lockedId && routes.some((r) => r.custom) && (
                  <Button variant="outline" size="sm" onClick={onRemoveCustom}>
                     Remove custom
                  </Button>
               )}
               {lockedId ? (
                  onUnlock && (
                     <Button variant="outline" size="sm" onClick={onUnlock}>
                        Unlock
                     </Button>
                  )
               ) : (
                  <Button
                     size="sm"
                     onClick={onLock}
                     disabled={!selectedEval?.pass}
                     title={
                        selectedEval?.pass
                           ? undefined
                           : 'This route fails the size and weight check and cannot be locked'
                     }
                  >
                     <Lock /> Confirm {routes.find((r) => r.id === selectedId)?.label}
                  </Button>
               )}
            </div>
         </div>
      </div>
   );
}
