'use client';

import { useEffect, useMemo } from 'react';
import type { LockedPlan } from '@/lib/logistics/types';
import {
   getModuleTransport,
   SLOT_LENGTH_MIN,
   UNLOAD_MIN,
   type LoadProfile,
} from '@/mock-data/module-loads';
import {
   deriveStatus,
   installationChecklists,
   type ChecklistTask,
} from '@/mock-data/modulesChecklist';
import type { Project } from '@/mock-data/projects-timeline';
import { teams, type Team } from '@/mock-data/teams';
import {
   useModulesStore,
   type ModuleArrival,
   type ModuleRuntime,
   type ModuleStatus,
} from '@/store/modules-store';

/**
 * A module as every tool sees it: the seed data merged with whatever has
 * happened since (route locked, transport run, slot moved, tasks ticked).
 */
export interface SiteModule extends Team {
   transport: {
      load: LoadProfile;
      sequence: number;
      slotStartMin: number;
      slotEndMin: number;
   };
   plan: LockedPlan | null;
   arrival: ModuleArrival | null;
   inTransit: boolean;
   /** Best known arrival at site: actual, else locked plan, else the slot estimate. */
   etaMin: number;
   etaSource: 'arrived' | 'planned' | 'estimate';
   tasks: ChecklistTask[];
   tasksDone: number;
}

const baseTasks = new Map(installationChecklists.map((c) => [c.moduleId, c.tasks]));

export function buildSiteModules(
   runtime: Record<string, ModuleRuntime>,
   plans: Record<string, LockedPlan>
): SiteModule[] {
   return teams.map((team) => {
      const r = runtime[team.id] ?? {};
      const status: ModuleStatus = r.status ?? team.properties.status;
      const t = getModuleTransport(team.id);
      const slotStartMin = r.slotStartMin ?? t.slotStartMin;
      const plan = plans[team.id] ?? null;
      const arrival = r.arrival ?? null;

      const base = baseTasks.get(team.id) ?? [];
      const tasks = base.map((task, i) => ({
         ...task,
         status: r.taskStatus?.[task.id] ?? deriveStatus(status, i, base.length),
      }));

      return {
         ...team,
         properties: { ...team.properties, status },
         transport: {
            load: t.load,
            sequence: t.sequence,
            slotStartMin,
            slotEndMin: slotStartMin + SLOT_LENGTH_MIN,
         },
         plan,
         arrival,
         inTransit: !!r.transit,
         etaMin: arrival
            ? arrival.arrivalMin
            : plan
              ? plan.evaluation.etaMin
              : slotStartMin + t.driftMin,
         etaSource: arrival ? 'arrived' : plan ? 'planned' : 'estimate',
         tasks,
         tasksDone: tasks.filter((x) => x.status === 'completed').length,
      };
   });
}

let hydrated = false;

/** The single source of module data for every tool. */
export function useSiteModules(): SiteModule[] {
   const runtime = useModulesStore((s) => s.runtime);
   const plans = useModulesStore((s) => s.plans);
   useEffect(() => {
      if (hydrated) return;
      hydrated = true;
      void useModulesStore.persist.rehydrate();
   }, []);
   return useMemo(() => buildSiteModules(runtime, plans), [runtime, plans]);
}

/** Trucks expected at the site today, shared by the convoy view and the hourly timeline. */
export function selectConvoy(modules: SiteModule[]): SiteModule[] {
   return modules.filter(
      (m) =>
         m.arrival != null ||
         (m.properties.status !== 'delivered' && m.properties.status !== 'offloaded')
   );
}

// ─── Weekly project timeline ────────────────────────────────────────────────

const day = (iso: string) => new Date(`${iso}T00:00:00`);

const STATUS_COLOR: Record<ModuleStatus, string> = {
   ready_for_transportation: 'yellow',
   on_route: 'blue',
   delayed: 'red',
   offloaded: 'purple',
   delivered: 'green',
};

/** Two bars per module: the checklist run-up, then the delivery day. */
export function selectTimelineProjects(modules: SiteModule[]): Project[] {
   const out: Project[] = [];
   for (const m of modules) {
      const status = m.properties.status;
      const scheduled = day(m.properties.scheduledDate);
      if (m.tasks.length > 0) {
         const end = new Date(scheduled);
         end.setDate(end.getDate() - 1);
         const blocked = m.tasks.some((t) => t.status === 'blocked');
         const done = m.tasksDone === m.tasks.length;
         out.push({
            id: `${m.id}-checklist`,
            title: `${m.name} · checklist ${m.tasksDone}/${m.tasks.length}`,
            startDate: day(m.tasks[0].assignedDate),
            endDate: end,
            priority: blocked ? 'high' : done ? 'low' : 'medium',
            status: done ? 'completed' : m.tasksDone > 0 ? 'in-progress' : 'not-started',
            assignedUsers: [...new Set(m.tasks.map((t) => t.assignedTo.id))],
            color: STATUS_COLOR[status],
         });
      }
      out.push({
         id: `${m.id}-delivery`,
         title: `${m.name} · delivery`,
         startDate: scheduled,
         endDate: scheduled,
         priority: status === 'delayed' ? 'high' : status === 'on_route' ? 'medium' : 'low',
         status:
            status === 'delivered' || status === 'offloaded'
               ? 'completed'
               : status === 'ready_for_transportation'
                 ? 'not-started'
                 : 'in-progress',
         assignedUsers: m.members.map((u) => u.id),
         color: STATUS_COLOR[status],
      });
   }
   return out;
}

// ─── Hourly site schedule ───────────────────────────────────────────────────

export interface SiteSlot {
   id: string;
   moduleId: string;
   rowId: 'bay-a' | 'bay-b' | 'crane' | 'qc';
   kind: 'offload' | 'lift' | 'check';
   title: string;
   startMin: number;
   duration: number;
   status: ModuleStatus;
   detail: string;
}

export const LIFT_MIN = 30;
export const CHECK_MIN = 20;

/**
 * The site schedule for the day, derived from each truck's ETA: unloading at
 * the gate, then the crane lift and the quality check in installation order.
 * A late truck therefore pushes everything behind it.
 */
export function selectSiteSlots(modules: SiteModule[]): SiteSlot[] {
   const convoy = selectConvoy(modules);
   const slots: SiteSlot[] = [];
   const offloadEnd = new Map<string, number>();

   const bayFree = { 'bay-a': 0, 'bay-b': 0 };
   for (const m of convoy.slice().sort((a, b) => a.etaMin - b.etaMin)) {
      const rowId =
         bayFree['bay-a'] <= m.etaMin || bayFree['bay-a'] <= bayFree['bay-b'] ? 'bay-a' : 'bay-b';
      bayFree[rowId] = m.etaMin + UNLOAD_MIN;
      offloadEnd.set(m.id, m.etaMin + UNLOAD_MIN);
      slots.push({
         id: `${m.id}:offload`,
         moduleId: m.id,
         rowId,
         kind: 'offload',
         title: m.name,
         startMin: m.etaMin,
         duration: UNLOAD_MIN,
         status: m.properties.status,
         detail:
            m.etaSource === 'arrived'
               ? 'arrived'
               : m.etaSource === 'planned'
                 ? 'route locked'
                 : 'estimate',
      });
   }

   let craneFree = 0;
   let checkFree = 0;
   for (const m of convoy.slice().sort((a, b) => a.transport.sequence - b.transport.sequence)) {
      const lift = Math.max(offloadEnd.get(m.id) ?? m.etaMin, craneFree);
      craneFree = lift + LIFT_MIN;
      const check = Math.max(craneFree, checkFree);
      checkFree = check + CHECK_MIN;
      const common = { moduleId: m.id, title: m.name, status: m.properties.status };
      slots.push({
         ...common,
         id: `${m.id}:lift`,
         rowId: 'crane',
         kind: 'lift',
         startMin: lift,
         duration: LIFT_MIN,
         detail: `install no. ${m.transport.sequence}`,
      });
      slots.push({
         ...common,
         id: `${m.id}:check`,
         rowId: 'qc',
         kind: 'check',
         startMin: check,
         duration: CHECK_MIN,
         detail: `${m.tasksDone}/${m.tasks.length} tasks done`,
      });
   }
   return slots;
}
