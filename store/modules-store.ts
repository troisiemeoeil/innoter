import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LockedPlan } from '@/lib/logistics/types';
import type { ChecklistTaskStatus } from '@/mock-data/modulesChecklist';
import type { Team } from '@/mock-data/teams';

export type ModuleStatus = Team['properties']['status'];

export interface ModuleArrival {
   arrivalMin: number;
   plannedEtaMin: number;
   distanceKm: number;
   co2Kg: number;
   recordId: string;
}

/** Everything that can change about a module after the seed data. */
export interface ModuleRuntime {
   status?: ModuleStatus;
   /** Site unloading slot moved in the hourly timeline. */
   slotStartMin?: number;
   arrival?: ModuleArrival;
   /** Checklist task statuses set by hand, keyed by task id. */
   taskStatus?: Record<string, ChecklistTaskStatus>;
   /** Set while a transport is running; holds the status to fall back to. */
   transit?: { previousStatus: ModuleStatus | undefined };
}

type ModulesStore = {
   runtime: Record<string, ModuleRuntime>;
   /** Routes locked in Module Logistics (kept in memory: they carry full geometry). */
   plans: Record<string, LockedPlan>;
   setSlotStart: (moduleId: string, slotStartMin: number) => void;
   lockPlan: (plan: LockedPlan) => void;
   unlockPlan: (moduleId: string) => void;
   startTransit: (moduleId: string) => void;
   setTransitDelayed: (moduleId: string, delayed: boolean) => void;
   abortTransit: (moduleId: string) => void;
   recordArrival: (moduleId: string, arrival: ModuleArrival) => void;
   setTaskStatus: (
      moduleId: string,
      taskId: string,
      status: ChecklistTaskStatus,
      closesDelivery: boolean
   ) => void;
   reset: () => void;
};

export const useModulesStore = create<ModulesStore>()(
   persist(
      (set) => {
         const patch = (moduleId: string, fn: (r: ModuleRuntime) => ModuleRuntime) =>
            set((s) => ({ runtime: { ...s.runtime, [moduleId]: fn(s.runtime[moduleId] ?? {}) } }));
         return {
            runtime: {},
            plans: {},
            setSlotStart: (moduleId, slotStartMin) =>
               patch(moduleId, (r) => ({ ...r, slotStartMin })),
            lockPlan: (plan) => set((s) => ({ plans: { ...s.plans, [plan.moduleId]: plan } })),
            unlockPlan: (moduleId) =>
               set((s) => {
                  const plans = { ...s.plans };
                  delete plans[moduleId];
                  return { plans };
               }),
            startTransit: (moduleId) =>
               patch(moduleId, (r) => ({
                  ...r,
                  transit: r.transit ?? { previousStatus: r.status },
                  status: 'on_route',
                  arrival: undefined,
                  taskStatus: undefined,
               })),
            setTransitDelayed: (moduleId, delayed) =>
               patch(moduleId, (r) =>
                  r.transit ? { ...r, status: delayed ? 'delayed' : 'on_route' } : r
               ),
            abortTransit: (moduleId) =>
               patch(moduleId, (r) =>
                  r.transit ? { ...r, status: r.transit.previousStatus, transit: undefined } : r
               ),
            recordArrival: (moduleId, arrival) =>
               patch(moduleId, (r) => ({
                  ...r,
                  status: 'offloaded',
                  arrival,
                  transit: undefined,
               })),
            setTaskStatus: (moduleId, taskId, status, closesDelivery) =>
               patch(moduleId, (r) => ({
                  ...r,
                  taskStatus: { ...r.taskStatus, [taskId]: status },
                  // Finishing the checklist of an offloaded module closes the delivery.
                  status: closesDelivery ? 'delivered' : r.status,
               })),
            reset: () => set({ runtime: {}, plans: {} }),
         };
      },
      {
         name: 'innoter-modules',
         skipHydration: true,
         // A transport that was running when the page closed is not resumed.
         partialize: (s) => ({
            runtime: Object.fromEntries(
               Object.entries(s.runtime).map(([id, r]) => [
                  id,
                  r.transit ? { ...r, status: r.transit.previousStatus, transit: undefined } : r,
               ])
            ),
         }),
      }
   )
);
