'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { format, subDays } from 'date-fns';
import {
   ArrowUpFromLine,
   Construction,
   GitCompare,
   Layers,
   Loader2,
   LocateFixed,
   Minus,
   MousePointer2,
   Move,
   Package,
   PackageMinus,
   PenTool,
   Plus,
   Ruler,
   ScanSearch,
   Square,
   Trash2,
   TriangleAlert,
   type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
   detectChanges,
   locateChanges,
   readMeasurement,
   type ChangeKind,
   type DetectedChange,
   type Measurement,
} from '@/lib/offload/survey';
import { cn } from '@/lib/utils';
import {
   flights,
   INITIAL_IMAGE_CORNERS,
   type ImageCorners,
   type LngLat,
} from '@/mock-data/drone-flights';
import { useOffloadingAreaStore } from '@/store/offload-area-info-store';
import { useUiStore } from '@/store/offload-form-trigger-store';
import { OffloadForm } from './form';
import OffloadMap, { type OffloadTool } from './offload-map';

const CHANGE_META: Record<ChangeKind, { icon: LucideIcon; className: string }> = {
   blocked_access: { icon: TriangleAlert, className: 'text-red-500' },
   new_materials: { icon: Package, className: 'text-amber-500' },
   materials_removed: { icon: PackageMinus, className: 'text-sky-500' },
   excavation: { icon: Construction, className: 'text-purple-500' },
   other: { icon: ScanSearch, className: 'text-slate-400' },
};

const AREA_STATUS: Record<string, string> = {
   available: 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
   occupied: 'border-red-500/40 text-red-600 dark:text-red-400',
   scheduled: 'border-blue-500/40 text-blue-600 dark:text-blue-400',
};

const MEASURE_LABEL = { distance: 'Distance', area: 'Area', height: 'Height' } as const;

function ToolButton({
   icon: Icon,
   label,
   pressed,
   onPressedChange,
}: {
   icon: LucideIcon;
   label: string;
   pressed: boolean;
   onPressedChange: (on: boolean) => void;
}) {
   return (
      <Tooltip>
         <TooltipTrigger asChild>
            <Toggle
               size="sm"
               aria-label={label}
               pressed={pressed}
               onPressedChange={onPressedChange}
               className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
               <Icon />
            </Toggle>
         </TooltipTrigger>
         <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
   );
}

function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
   return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
         <Icon className="size-5" />
         {children}
      </div>
   );
}

export default function OffloadSite() {
   const [tab, setTab] = useState('areas');
   const [tool, setTool] = useState<OffloadTool>('select');
   const [corners, setCorners] = useState<ImageCorners>(INITIAL_IMAGE_CORNERS);
   const [adjustMode, setAdjustMode] = useState(false);
   const [opacity, setOpacity] = useState(0.9);

   const [compare, setCompare] = useState(false);
   const [showChanges, setShowChanges] = useState(true);
   const [detected, setDetected] = useState<DetectedChange[] | null>(null);
   const [detectError, setDetectError] = useState<string | null>(null);
   const [selectedChangeId, setSelectedChangeId] = useState<string | null>(null);

   const [measurements, setMeasurements] = useState<Measurement[]>([]);
   const [checkOn, setCheckOn] = useState(true);
   const [requiredText, setRequiredText] = useState('14');
   const [sunText, setSunText] = useState(String(flights.today.sunElevationDeg));

   const [focus, setFocus] = useState<{ key: number; ring: LngLat[] } | null>(null);
   const [clearDraftKey, setClearDraftKey] = useState(0);

   const { areas, selectedAreaId, selectArea, removeArea } = useOffloadingAreaStore();
   const isDrawerOpen = useUiStore((s) => s.isDrawerOpen);
   const openDrawer = useUiStore((s) => s.openDrawer);
   const setPendingGeometry = useUiStore((s) => s.setPendingGeometry);

   const requiredM = checkOn && Number(requiredText) > 0 ? Number(requiredText) : null;
   const sunElevationDeg = Math.min(
      89,
      Math.max(1, Number(sunText) || flights.today.sunElevationDeg)
   );

   // Compare the two flights the first time the comparison is opened.
   useEffect(() => {
      if (!compare || detected || detectError) return;
      let cancelled = false;
      detectChanges(flights.yesterday.url, flights.today.url)
         .then((found) => !cancelled && setDetected(found))
         .catch((err: Error) => !cancelled && setDetectError(err.message));
      return () => {
         cancelled = true;
      };
   }, [compare, detected, detectError]);

   const changes = useMemo(
      () => (detected ? locateChanges(detected, corners) : []),
      [detected, corners]
   );

   // Once the area dialog closes (saved or cancelled) the drawn outline is dropped:
   // a saved area is drawn from the store instead.
   const [wasOpen, setWasOpen] = useState(false);
   useEffect(() => {
      if (wasOpen && !isDrawerOpen) setClearDraftKey((k) => k + 1);
      setWasOpen(isDrawerOpen);
   }, [isDrawerOpen, wasOpen]);

   const pickTool = (next: OffloadTool) => (on: boolean) => {
      setTool(on ? next : 'select');
      if (on && next !== 'select' && next !== 'draw-area') setTab('measure');
      if (on && next === 'draw-area') setTab('areas');
   };
   const toggleCompare = (on: boolean) => {
      setCompare(on);
      if (on) setTab('compare');
   };
   const scaleCapture = (factor: number) => {
      const cx = corners.reduce((s, p) => s + p[0], 0) / 4;
      const cy = corners.reduce((s, p) => s + p[1], 0) / 4;
      setCorners(
         corners.map(([x, y]) => [cx + (x - cx) * factor, cy + (y - cy) * factor]) as ImageCorners
      );
   };
   const flyTo = (ring: LngLat[]) => setFocus((f) => ({ key: (f?.key ?? 0) + 1, ring }));

   const dateOf = (daysAgo: number) => format(subDays(new Date(), daysAgo), 'd MMM');
   const opts = { requiredM, sunElevationDeg };

   return (
      <div className="flex h-[calc(100svh-64px)] w-full">
         {/* ─── Side panel ─────────────────────────────────────────────── */}
         <aside className="flex w-[340px] shrink-0 flex-col border-r">
            <div className="p-4 pb-3">
               <h1 className="text-base font-semibold leading-tight">Module offload</h1>
               <p className="mt-0.5 text-xs text-muted-foreground">
                  Drone survey {dateOf(flights.today.daysAgo)} at {flights.today.time}
               </p>
            </div>
            <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
               <div className="px-4">
                  <TabsList className="grid w-full grid-cols-3">
                     <TabsTrigger value="areas">Areas</TabsTrigger>
                     <TabsTrigger value="compare">Compare</TabsTrigger>
                     <TabsTrigger value="measure">Measure</TabsTrigger>
                  </TabsList>
               </div>

               {/* Areas */}
               <TabsContent value="areas" className="min-h-0 flex-1">
                  <ScrollArea className="h-full">
                     <div className="space-y-3 p-4">
                        <Button
                           className="w-full"
                           variant={tool === 'draw-area' ? 'secondary' : 'default'}
                           onClick={() => setTool(tool === 'draw-area' ? 'select' : 'draw-area')}
                        >
                           <PenTool />{' '}
                           {tool === 'draw-area' ? 'Cancel drawing' : 'Draw offloading area'}
                        </Button>
                        {areas.length === 0 && (
                           <EmptyState icon={Square}>
                              No offloading areas yet. Draw one on the drone image to schedule a
                              drop.
                           </EmptyState>
                        )}
                        {areas.map((a) => (
                           <div
                              key={a.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                 selectArea(a.id);
                                 flyTo(a.geometry.geometry.coordinates[0] as LngLat[]);
                              }}
                              onKeyDown={(e) => e.key === 'Enter' && selectArea(a.id)}
                              className={cn(
                                 'cursor-pointer rounded-lg border bg-card p-3 transition-colors hover:bg-accent/50',
                                 selectedAreaId === a.id && 'ring-1 ring-primary'
                              )}
                           >
                              <div className="flex items-center gap-2">
                                 <span className="text-sm font-medium">{a.name}</span>
                                 <Badge
                                    variant="outline"
                                    className={cn(
                                       'px-1.5 py-0 text-[10px] capitalize',
                                       AREA_STATUS[a.status]
                                    )}
                                 >
                                    {a.status}
                                 </Badge>
                                 <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    className="ml-auto"
                                    aria-label={`Delete ${a.name}`}
                                    onClick={(e) => {
                                       e.stopPropagation();
                                       removeArea(a.id);
                                    }}
                                 >
                                    <Trash2 />
                                 </Button>
                              </div>
                              {a.truck && (
                                 <p className="mt-1 text-xs text-muted-foreground">{a.truck}</p>
                              )}
                              {a.scheduledDrops.map((d) => (
                                 <p
                                    key={d.id}
                                    className="mt-1 text-xs tabular-nums text-muted-foreground"
                                 >
                                    Drop {d.time}
                                 </p>
                              ))}
                              {a.notes && <p className="mt-1 text-xs">{a.notes}</p>}
                           </div>
                        ))}
                     </div>
                  </ScrollArea>
               </TabsContent>

               {/* Compare */}
               <TabsContent value="compare" className="min-h-0 flex-1">
                  <ScrollArea className="h-full">
                     <div className="space-y-3 p-4">
                        <div className="flex items-center justify-between rounded-lg border bg-card p-3">
                           <div>
                              <Label htmlFor="compare-switch" className="text-sm">
                                 Compare two flights
                              </Label>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                 {dateOf(flights.yesterday.daysAgo)} {flights.yesterday.time}{' '}
                                 against {dateOf(flights.today.daysAgo)} {flights.today.time}
                              </p>
                           </div>
                           <Switch
                              id="compare-switch"
                              checked={compare}
                              onCheckedChange={toggleCompare}
                           />
                        </div>

                        {compare && (
                           <>
                              <div className="flex items-center justify-between px-1">
                                 <Label htmlFor="changes-switch" className="text-xs font-normal">
                                    Highlight what changed
                                 </Label>
                                 <Switch
                                    id="changes-switch"
                                    checked={showChanges}
                                    onCheckedChange={setShowChanges}
                                 />
                              </div>
                              <Separator />
                              {!detected && !detectError && (
                                 <p className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Loader2 className="size-3.5 animate-spin" /> Comparing the two
                                    surveys…
                                 </p>
                              )}
                              {detectError && (
                                 <p className="text-xs text-red-600 dark:text-red-400">
                                    {detectError}
                                 </p>
                              )}
                              {detected && (
                                 <p className="text-xs text-muted-foreground">
                                    {changes.length === 0
                                       ? 'No changes found between the two flights.'
                                       : `${changes.length} change${changes.length > 1 ? 's' : ''} since yesterday. Drag the handle on the map to swipe.`}
                                 </p>
                              )}
                              {changes.map((c) => {
                                 const meta = CHANGE_META[c.kind];
                                 return (
                                    <button
                                       key={c.id}
                                       type="button"
                                       onClick={() => {
                                          setSelectedChangeId(c.id);
                                          flyTo(c.ring);
                                       }}
                                       className={cn(
                                          'w-full rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50',
                                          selectedChangeId === c.id && 'ring-1 ring-primary'
                                       )}
                                    >
                                       <div className="flex items-center gap-2 text-sm font-medium">
                                          <meta.icon className={cn('size-4', meta.className)} />
                                          {c.title}
                                          <LocateFixed className="ml-auto size-3.5 text-muted-foreground" />
                                       </div>
                                       <p className="mt-1 text-xs text-muted-foreground">
                                          {c.detail}
                                       </p>
                                    </button>
                                 );
                              })}
                           </>
                        )}
                        {!compare && (
                           <EmptyState icon={GitCompare}>
                              Turn on the comparison to swipe between yesterday&apos;s and
                              today&apos;s survey and see what changed.
                           </EmptyState>
                        )}
                     </div>
                  </ScrollArea>
               </TabsContent>

               {/* Measure */}
               <TabsContent value="measure" className="min-h-0 flex-1">
                  <ScrollArea className="h-full">
                     <div className="space-y-3 p-4">
                        <div className="grid grid-cols-3 gap-2">
                           {(
                              [
                                 ['distance', Ruler],
                                 ['area', Square],
                                 ['height', ArrowUpFromLine],
                              ] as const
                           ).map(([kind, Icon]) => (
                              <Button
                                 key={kind}
                                 variant={tool === kind ? 'default' : 'outline'}
                                 size="sm"
                                 onClick={() => setTool(tool === kind ? 'select' : kind)}
                              >
                                 <Icon /> {MEASURE_LABEL[kind]}
                              </Button>
                           ))}
                        </div>

                        <div className="space-y-3 rounded-lg border bg-card p-3">
                           <div className="flex items-center justify-between gap-2">
                              <Label htmlFor="required" className="text-xs font-normal">
                                 Check distances against
                              </Label>
                              <div className="flex items-center gap-2">
                                 <Input
                                    id="required"
                                    type="number"
                                    min={0}
                                    step={0.5}
                                    value={requiredText}
                                    disabled={!checkOn}
                                    onChange={(e) => setRequiredText(e.target.value)}
                                    className="h-8 w-16 text-right"
                                 />
                                 <span className="text-xs text-muted-foreground">m</span>
                                 <Switch
                                    aria-label="Check distances against a required length"
                                    checked={checkOn}
                                    onCheckedChange={setCheckOn}
                                 />
                              </div>
                           </div>
                           <div className="flex items-center justify-between gap-2">
                              <Label htmlFor="sun" className="text-xs font-normal">
                                 Sun elevation for heights
                              </Label>
                              <div className="flex items-center gap-2">
                                 <Input
                                    id="sun"
                                    type="number"
                                    min={1}
                                    max={89}
                                    value={sunText}
                                    onChange={(e) => setSunText(e.target.value)}
                                    className="h-8 w-16 text-right"
                                 />
                                 <span className="text-xs text-muted-foreground">°</span>
                              </div>
                           </div>
                           <p className="text-[11px] leading-4 text-muted-foreground">
                              Height is estimated from the shadow: draw from the base of an object
                              to the tip of its shadow. It assumes flat ground.
                           </p>
                        </div>

                        {measurements.length === 0 ? (
                           <EmptyState icon={Ruler}>
                              Pick a tool and click on the drone image, for example to check a truck
                              has 14 m of turning space.
                           </EmptyState>
                        ) : (
                           <>
                              <div className="flex items-center justify-between">
                                 <span className="text-xs text-muted-foreground">
                                    {measurements.length} measurement
                                    {measurements.length > 1 ? 's' : ''}
                                 </span>
                                 <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setMeasurements([])}
                                 >
                                    Clear all
                                 </Button>
                              </div>
                              {measurements.map((m) => {
                                 const r = readMeasurement(m, opts);
                                 return (
                                    <div
                                       key={m.id}
                                       role="button"
                                       tabIndex={0}
                                       onClick={() => flyTo(m.points)}
                                       onKeyDown={(e) => e.key === 'Enter' && flyTo(m.points)}
                                       className="cursor-pointer rounded-lg border bg-card p-3 transition-colors hover:bg-accent/50"
                                    >
                                       <div className="flex items-center gap-2">
                                          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                             {MEASURE_LABEL[m.kind]}
                                          </span>
                                          {r.tone !== 'neutral' && (
                                             <Badge
                                                variant="outline"
                                                className={cn(
                                                   'px-1.5 py-0 text-[10px]',
                                                   r.tone === 'ok'
                                                      ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                                                      : 'border-red-500/40 text-red-600 dark:text-red-400'
                                                )}
                                             >
                                                {r.tone === 'ok' ? 'Fits' : 'Too short'}
                                             </Badge>
                                          )}
                                          <Button
                                             variant="ghost"
                                             size="icon-xs"
                                             className="ml-auto"
                                             aria-label="Delete measurement"
                                             onClick={(e) => {
                                                e.stopPropagation();
                                                setMeasurements((all) =>
                                                   all.filter((x) => x.id !== m.id)
                                                );
                                             }}
                                          >
                                             <Trash2 />
                                          </Button>
                                       </div>
                                       <div className="mt-1 text-lg font-semibold tabular-nums leading-tight">
                                          {r.value}
                                       </div>
                                       {r.note && (
                                          <p className="text-xs text-muted-foreground">{r.note}</p>
                                       )}
                                    </div>
                                 );
                              })}
                           </>
                        )}
                     </div>
                  </ScrollArea>
               </TabsContent>
            </Tabs>
         </aside>

         {/* ─── Map ────────────────────────────────────────────────────── */}
         <div className="relative min-w-0 flex-1">
            <OffloadMap
               corners={corners}
               onCornersChange={setCorners}
               adjustMode={adjustMode}
               opacity={opacity}
               compare={compare}
               changes={changes}
               showChanges={showChanges}
               selectedChangeId={selectedChangeId}
               areas={areas}
               selectedAreaId={selectedAreaId}
               onSelectArea={selectArea}
               tool={tool}
               onToolChange={setTool}
               onAreaDrawn={(feature) => {
                  setPendingGeometry(feature);
                  openDrawer();
               }}
               clearDraftKey={clearDraftKey}
               measurements={measurements}
               onAddMeasurement={(m) => setMeasurements((all) => [...all, m])}
               requiredM={requiredM}
               sunElevationDeg={sunElevationDeg}
               focus={focus}
            />

            {/* Floating toolbar */}
            <div className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border bg-background/95 p-1 shadow-lg backdrop-blur">
               <ToolButton
                  icon={MousePointer2}
                  label="Select"
                  pressed={tool === 'select'}
                  onPressedChange={() => setTool('select')}
               />
               <ToolButton
                  icon={PenTool}
                  label="Draw offloading area"
                  pressed={tool === 'draw-area'}
                  onPressedChange={pickTool('draw-area')}
               />
               <Separator orientation="vertical" className="mx-1 h-6" />
               <ToolButton
                  icon={Ruler}
                  label="Measure distance"
                  pressed={tool === 'distance'}
                  onPressedChange={pickTool('distance')}
               />
               <ToolButton
                  icon={Square}
                  label="Measure area"
                  pressed={tool === 'area'}
                  onPressedChange={pickTool('area')}
               />
               <ToolButton
                  icon={ArrowUpFromLine}
                  label="Estimate height from a shadow"
                  pressed={tool === 'height'}
                  onPressedChange={pickTool('height')}
               />
               <Separator orientation="vertical" className="mx-1 h-6" />
               <ToolButton
                  icon={GitCompare}
                  label="Compare with yesterday's flight"
                  pressed={compare}
                  onPressedChange={toggleCompare}
               />
               <Popover>
                  <Tooltip>
                     <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                           <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Drone capture settings"
                           >
                              <Layers />
                           </Button>
                        </PopoverTrigger>
                     </TooltipTrigger>
                     <TooltipContent side="bottom">Drone capture settings</TooltipContent>
                  </Tooltip>
                  <PopoverContent align="end" className="w-64 space-y-4">
                     <div className="space-y-2">
                        <div className="flex items-center justify-between">
                           <Label className="text-xs">Capture opacity</Label>
                           <span className="text-xs tabular-nums text-muted-foreground">
                              {Math.round(opacity * 100)}%
                           </span>
                        </div>
                        <Slider
                           min={0}
                           max={1}
                           step={0.01}
                           value={[opacity]}
                           onValueChange={(v) => setOpacity(v[0])}
                           aria-label="Capture opacity"
                        />
                     </div>
                     <Separator />
                     <div className="flex items-center justify-between">
                        <Label htmlFor="adjust" className="flex items-center gap-1.5 text-xs">
                           <Move className="size-3.5" /> Adjust capture position
                        </Label>
                        <Switch id="adjust" checked={adjustMode} onCheckedChange={setAdjustMode} />
                     </div>
                     {adjustMode && (
                        <div className="flex items-center gap-2">
                           <Button variant="outline" size="sm" onClick={() => scaleCapture(0.97)}>
                              <Minus /> Smaller
                           </Button>
                           <Button variant="outline" size="sm" onClick={() => scaleCapture(1.03)}>
                              <Plus /> Larger
                           </Button>
                        </div>
                     )}
                     <p className="text-[11px] leading-4 text-muted-foreground">
                        Drag the blue corners or the orange centre handle on the map to line the
                        capture up with the ground.
                     </p>
                  </PopoverContent>
               </Popover>
            </div>
         </div>

         <OffloadForm />
      </div>
   );
}
