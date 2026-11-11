'use client';

import * as React from 'react';
import { useMemo } from 'react';
import { toast } from 'sonner';
import {
   TimelineProvider,
   Timeline,
   TimelineGrid,
   TimelineRow,
   TimelineRowData,
   TimelineSlot,
   TimelineSlotData,
   TimelineSlotLabel,
   TimelineSlotContent,
   TimelineHeader,
   TimelineCurrentTime,
} from '@/components/common/project-timeline-v2/project-timeline-v2';
import { Clock, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtTime } from '@/lib/logistics/engine';
import { selectSiteSlots, useSiteModules } from '@/lib/modules/site-modules';
import { getModuleTransport } from '@/mock-data/module-loads';
import { useModulesStore, type ModuleStatus } from '@/store/modules-store';

const START_HOUR = 8;
const END_HOUR = 21;

// The rows are the site resources each truck passes through, in order.
const rows: TimelineRowData[] = [
   { id: 'bay-a', label: 'Offload bay A' },
   { id: 'bay-b', label: 'Offload bay B' },
   { id: 'crane', label: 'Crane lift-in' },
   { id: 'qc', label: 'Quality check' },
];

const STATUS: Record<ModuleStatus, { label: string; bar: string; text: string }> = {
   ready_for_transportation: { label: 'Ready', bar: 'bg-amber-500', text: 'text-amber-500' },
   on_route: { label: 'On route', bar: 'bg-blue-500', text: 'text-blue-500' },
   delayed: { label: 'Delayed', bar: 'bg-red-500', text: 'text-red-500' },
   offloaded: { label: 'Offloaded', bar: 'bg-purple-500', text: 'text-purple-500' },
   delivered: { label: 'Delivered', bar: 'bg-emerald-500', text: 'text-emerald-500' },
};

const toMinutes = (time: string) => {
   const [h, m] = time.split(':').map(Number);
   return h * 60 + m;
};
const toTime = (min: number) =>
   `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min) % 60).padStart(2, '0')}`;

export default function TimelineOverview() {
   const modules = useSiteModules();
   const setSlotStart = useModulesStore((s) => s.setSlotStart);

   // Same trucks, ETAs and statuses as Module Logistics and the checklist.
   const slots = useMemo<TimelineSlotData[]>(
      () =>
         selectSiteSlots(modules)
            .filter((s) => s.startMin >= START_HOUR * 60 && s.startMin < END_HOUR * 60)
            .map((s) => ({
               id: s.id,
               rowId: s.rowId,
               type: s.status,
               title: s.title,
               attendees: 0,
               startTime: toTime(s.startMin),
               duration: s.duration,
               detail: s.detail,
               kind: s.kind,
            })),
      [modules]
   );

   const config = {
      startHour: START_HOUR,
      endHour: END_HOUR,
      snapIntervalMinutes: 15,
      columnWidth: 160,
   };

   const moduleOf = (slotId: string) => modules.find((m) => m.id === slotId.split(':')[0]);

   // Only a truck's unloading slot can be moved, and only until its route is locked.
   const validateDrop = (slotId: string, _newTime: string, newRowId: string) => {
      const m = moduleOf(slotId);
      if (!m || !slotId.endsWith(':offload')) return false;
      if (m.plan || m.arrival || m.inTransit) return false;
      return newRowId === 'bay-a' || newRowId === 'bay-b';
   };

   const handlePositionChange = async (slotId: string, newTime: string, newRowId: string) => {
      const m = moduleOf(slotId);
      if (!m) return false;
      if (!validateDrop(slotId, newTime, newRowId)) {
         toast.info(
            slotId.endsWith(':offload')
               ? `${m.name} has a locked route. Unlock it in Module Logistics to move its slot.`
               : 'Lift and check times follow the truck arrivals. Move the unloading slot instead.'
         );
         return false;
      }
      // Keep the truck's offset to its slot, and move the slot itself.
      const drift = getModuleTransport(m.id).driftMin;
      const slotStart = toMinutes(newTime) - drift;
      setSlotStart(m.id, slotStart);
      toast.success(`Site slot for ${m.name} moved to ${fmtTime(slotStart)}`, {
         description: 'Module Logistics now plans the departure against this slot.',
      });
      return true;
   };

   return (
      <div className="flex flex-col h-3/4 ">
         <div className="flex gap-4 flex-col text-sm h-full ">
            <div className="flex flex-wrap gap-4">
               {(Object.keys(STATUS) as ModuleStatus[]).map((key) => (
                  <div key={key} className="flex items-center gap-2">
                     <div className={cn('w-2 h-2 rounded-full', STATUS[key].bar)}></div>
                     <span>{STATUS[key].label}</span>
                  </div>
               ))}
               <span className="text-muted-foreground">
                  Drag an unloading slot to move a truck&apos;s site slot.
               </span>
            </div>
            <TimelineProvider
               config={config}
               percentageInView={100}
               onSlotPositionChange={handlePositionChange}
               onValidateDrop={validateDrop}
               className="w-full h-full no-scrollbar "
            >
               <Timeline slots={slots} className="overflow-x-hidden" rows={rows}>
                  <TimelineGrid>
                     <TimelineHeader columnLabel="Site resource" className="bg-background" />
                     {rows.map((row) => (
                        <TimelineRow
                           key={row.id}
                           row={row}
                           slots={slots}
                           className="text-lg bg-background h-[6rem]"
                           renderRowHeader={(row: TimelineRowData) => (
                              <div className="flex flex-col gap-0.5 items-start pl-3">
                                 <p className="text-xs font-medium">{row.label}</p>
                                 <p className="text-[11px] text-muted-foreground">
                                    {slots.filter((s) => s.rowId === row.id).length} today
                                 </p>
                              </div>
                           )}
                        >
                           {(slot: TimelineSlotData) => {
                              const tone = STATUS[slot.type as ModuleStatus] ?? STATUS.on_route;
                              return (
                                 <TimelineSlot
                                    slot={slot}
                                    className={cn(
                                       'gap-0 flex flex-col items-start justify-center px-2 bg-background dark:bg-zinc-900'
                                    )}
                                 >
                                    <div
                                       className={cn(tone.bar, 'w-1 h-full absolute top-0 left-0')}
                                    />
                                    <div className="p-1 h-full flex flex-col justify-between">
                                       <TimelineSlotLabel className={cn(tone.text)}>
                                          {slot.title}
                                       </TimelineSlotLabel>
                                       <TimelineSlotContent className="text-foreground flex gap-1">
                                          <span className="flex items-center gap-1">
                                             {slot.kind === 'offload' ? (
                                                <Truck className="w-3 h-3" />
                                             ) : (
                                                <Clock className="w-3 h-3" />
                                             )}
                                             {slot.startTime}
                                          </span>
                                          <span className="text-muted-foreground truncate">
                                             {String(slot.detail)}
                                          </span>
                                       </TimelineSlotContent>
                                    </div>
                                 </TimelineSlot>
                              );
                           }}
                        </TimelineRow>
                     ))}
                     <TimelineCurrentTime />
                  </TimelineGrid>
               </Timeline>
            </TimelineProvider>
         </div>
      </div>
   );
}
