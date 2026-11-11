'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import * as turf from '@turf/turf';
import { fetchRoutes, fmtSigned, fmtTime, PathIndex, SITE_COORDS } from '@/lib/logistics/engine';
import type {
   AlertKind,
   LngLat,
   LockedPlan,
   SimAlert,
   SimNotification,
   SimStop,
} from '@/lib/logistics/types';

const BREAK_AFTER_DRIVE_MIN = 270;
const BREAK_MIN = 45;
const TICK_MS = 40;

export type SimStatus = 'idle' | 'running' | 'paused' | 'replanning' | 'arrived';

export interface SimSnapshot {
   status: SimStatus;
   clockMin: number;
   pos: LngLat | null;
   drivenKm: number;
   remainingKm: number;
   plannedEtaMin: number;
   etaMin: number;
   delayMin: number;
   onBreak: boolean;
   queueMin: number;
   replans: number;
   alerts: SimAlert[];
   stops: SimStop[];
   notifications: SimNotification[];
   drivenCoords: LngLat[];
   /** The route currently being followed (changes after a re-plan). */
   activeCoords: LngLat[];
}

const IDLE: SimSnapshot = {
   status: 'idle',
   clockMin: 0,
   pos: null,
   drivenKm: 0,
   remainingKm: 0,
   plannedEtaMin: 0,
   etaMin: 0,
   delayMin: 0,
   onBreak: false,
   queueMin: 0,
   replans: 0,
   alerts: [],
   stops: [],
   notifications: [],
   drivenCoords: [],
   activeCoords: [],
};

interface ScriptItem {
   at: number;
   kind: AlertKind;
   aheadKm: number;
   lengthKm: number;
   factor: number;
   title: string;
   detail: string;
}

// Events that appear ahead of the truck as the drive progresses. They mimic
// the Digitraffic traffic-message and road-weather feeds.
const SCRIPT: ScriptItem[] = [
   {
      at: 0.12,
      kind: 'weather',
      aheadKm: 10,
      lengthKm: 22,
      factor: 0.72,
      title: 'Sleet and poor visibility',
      detail: 'Road weather warning: reduced speed advised for high-sided loads.',
   },
   {
      at: 0.36,
      kind: 'accident',
      aheadKm: 14,
      lengthKm: 3,
      factor: 0.12,
      title: 'Accident',
      detail: 'Traffic message: collision, one lane blocked, traffic queueing.',
   },
   {
      at: 0.64,
      kind: 'closure',
      aheadKm: 16,
      lengthKm: 2,
      factor: 0.03,
      title: 'Road closure',
      detail: 'Traffic message: road closed for recovery work, heavy vehicles held.',
   },
];

interface Internal {
   status: SimStatus;
   path: PathIndex;
   km: number;
   prefix: LngLat[];
   prefixKm: number;
   v: number;
   clock: number;
   driveMin: number;
   breakDone: boolean;
   breakUntil: number | null;
   queueMin: number;
   alerts: SimAlert[];
   script: ScriptItem[];
   stops: SimStop[];
   notifications: SimNotification[];
   replans: number;
   autoNotified: boolean;
   plannedEta: number;
   eta: number;
}

function computeEta(S: Internal): number {
   let rem = (S.path.totalKm - S.km) / S.v;
   for (const a of S.alerts) {
      if (a.status !== 'active') continue;
      const overlap = Math.min(a.kmEnd, S.path.totalKm) - Math.max(a.kmStart, S.km);
      if (overlap > 0) rem += (overlap / S.v) * (1 / a.factor - 1);
   }
   if (S.breakUntil != null) rem += S.breakUntil - S.clock;
   else if (!S.breakDone && S.driveMin + rem > BREAK_AFTER_DRIVE_MIN) rem += BREAK_MIN;
   return S.clock + rem;
}

function step(S: Internal, dt: number) {
   S.clock += dt;
   if (S.breakUntil != null) {
      if (S.clock < S.breakUntil) return;
      S.breakUntil = null;
      S.breakDone = true;
   }

   let factor = 1;
   for (const a of S.alerts) {
      if (a.status !== 'active') continue;
      if (S.km >= a.kmStart && S.km <= a.kmEnd) {
         factor = Math.min(factor, a.factor);
         if (a.enteredAtMin == null) a.enteredAtMin = S.clock;
      }
   }
   S.km += S.v * factor * dt;
   S.driveMin += dt;
   if (factor < 1) S.queueMin += dt * (1 - factor);

   for (const a of S.alerts) {
      if (a.status !== 'active' || S.km <= a.kmEnd) continue;
      a.status = 'passed';
      if (a.enteredAtMin != null && a.kind !== 'weather') {
         const lost = S.clock - a.enteredAtMin - (a.kmEnd - a.kmStart) / S.v;
         if (lost > 3) {
            S.stops.push({
               kind: 'queue',
               label: `Held at ${a.title.toLowerCase()}`,
               atMin: a.enteredAtMin,
               durationMin: lost,
               coord: a.coord,
            });
         }
      }
   }

   const total = S.path.totalKm;
   const progress = (S.prefixKm + S.km) / Math.max(S.prefixKm + total, 0.001);
   while (S.script.length > 0 && progress >= S.script[0].at) {
      const item = S.script.shift()!;
      const left = total - S.km;
      if (left < 10) continue;
      const start = S.km + Math.min(item.aheadKm, left * 0.4);
      const end = Math.min(start + item.lengthKm, total - 1);
      if (end <= start) continue;
      const alert: SimAlert = {
         id: `${item.kind}-${Math.round(S.clock)}`,
         kind: item.kind,
         title: item.title,
         detail: item.detail,
         coord: S.path.pointAt((start + end) / 2),
         kmStart: start,
         kmEnd: end,
         factor: item.factor,
         spawnedAtMin: S.clock,
         status: 'active',
      };
      S.alerts.push(alert);
      toast.warning(`${item.title} ahead on the route`, {
         description: `${Math.round(start - S.km)} km ahead. ${item.detail}`,
      });
   }

   if (
      S.breakUntil == null &&
      !S.breakDone &&
      S.driveMin >= BREAK_AFTER_DRIVE_MIN &&
      S.km < total - 5
   ) {
      S.breakUntil = S.clock + BREAK_MIN;
      S.stops.push({
         kind: 'break',
         label: 'Driver rest break',
         atMin: S.clock,
         durationMin: BREAK_MIN,
         coord: S.path.pointAt(S.km),
      });
   }

   if (S.km >= total) {
      S.km = total;
      S.status = 'arrived';
   }
}

export function useTransportSim(plan: LockedPlan | null, thresholdMin: number) {
   const ref = useRef<Internal | null>(null);
   const [snap, setSnap] = useState<SimSnapshot>(IDLE);
   const [speed, setSpeed] = useState(300);
   const speedRef = useRef(speed);
   const thresholdRef = useRef(thresholdMin);
   speedRef.current = speed;
   thresholdRef.current = thresholdMin;

   const publish = useCallback(() => {
      const S = ref.current;
      if (!S) {
         setSnap(IDLE);
         return;
      }
      setSnap({
         status: S.status,
         clockMin: S.clock,
         pos: S.path.pointAt(S.km),
         drivenKm: S.prefixKm + S.km,
         remainingKm: S.path.totalKm - S.km,
         plannedEtaMin: S.plannedEta,
         etaMin: S.status === 'arrived' ? S.clock : S.eta,
         delayMin: (S.status === 'arrived' ? S.clock : S.eta) - S.plannedEta,
         onBreak: S.breakUntil != null,
         queueMin: S.queueMin,
         replans: S.replans,
         alerts: S.alerts.map((a) => ({ ...a })),
         stops: S.stops.slice(),
         notifications: S.notifications.slice(),
         drivenCoords: [...S.prefix, ...S.path.sliceTo(S.km)],
         activeCoords: S.path.coords,
      });
   }, []);

   const pushNotification = useCallback((S: Internal, kind: 'manual' | 'auto') => {
      const delay = S.eta - S.plannedEta;
      const text =
         kind === 'auto'
            ? `Automatic alert: delay ${fmtSigned(delay)} exceeds the ${thresholdRef.current} min threshold. New ETA ${fmtTime(S.eta)}.`
            : `Site notified: ETA ${fmtTime(S.eta)} (${fmtSigned(delay)} against plan).`;
      S.notifications.push({ atMin: S.clock, kind, text });
      if (kind === 'auto') toast.error('Site alerted automatically', { description: text });
      else toast.success('Site notified', { description: text });
   }, []);

   useEffect(() => {
      let last = performance.now();
      const timer = setInterval(() => {
         const now = performance.now();
         const dtReal = Math.min(1.5, (now - last) / 1000);
         last = now;
         const S = ref.current;
         if (!S || S.status !== 'running') return;
         let dt = (dtReal * speedRef.current) / 60;
         while (dt > 0 && S.status === 'running') {
            const h = Math.min(0.5, dt);
            step(S, h);
            dt -= h;
         }
         const status = S.status as SimStatus;
         S.eta = status === 'arrived' ? S.clock : computeEta(S);
         const delay = S.eta - S.plannedEta;
         if (status === 'running') {
            if (delay >= thresholdRef.current && !S.autoNotified) {
               S.autoNotified = true;
               pushNotification(S, 'auto');
            } else if (delay < thresholdRef.current - 5) {
               S.autoNotified = false;
            }
         }
         publish();
      }, TICK_MS);
      return () => clearInterval(timer);
   }, [publish, pushNotification]);

   const start = useCallback(() => {
      if (!plan) return;
      const path = new PathIndex(plan.route.coords);
      const ev = plan.evaluation;
      const S: Internal = {
         status: 'running',
         path,
         km: 0,
         prefix: [],
         prefixKm: 0,
         v: path.totalKm / Math.max(ev.driveMin, 1),
         clock: ev.departureMin,
         driveMin: 0,
         breakDone: false,
         breakUntil: null,
         queueMin: 0,
         alerts: [],
         script: SCRIPT.map((s) => ({ ...s })),
         stops: [],
         notifications: [],
         replans: 0,
         autoNotified: false,
         plannedEta: ev.etaMin,
         eta: ev.etaMin,
      };
      ref.current = S;
      publish();
   }, [plan, publish]);

   const pause = useCallback(() => {
      const S = ref.current;
      if (S?.status === 'running') {
         S.status = 'paused';
         publish();
      }
   }, [publish]);

   const resume = useCallback(() => {
      const S = ref.current;
      if (S?.status === 'paused') {
         S.status = 'running';
         publish();
      }
   }, [publish]);

   const reset = useCallback(() => {
      ref.current = null;
      setSnap(IDLE);
   }, []);

   const notifySite = useCallback(() => {
      const S = ref.current;
      if (!S || S.status === 'idle') return;
      pushNotification(S, 'manual');
      publish();
   }, [publish, pushNotification]);

   /** Route from the truck's current position to the site, around active incidents. */
   const replan = useCallback(async () => {
      const S = ref.current;
      if (!S || (S.status !== 'running' && S.status !== 'paused')) return;
      const previous = S.status;
      S.status = 'replanning';
      publish();

      const pos = S.path.pointAt(S.km);
      const blockers = S.alerts.filter(
         (a) => a.status === 'active' && a.kind !== 'weather' && a.kmEnd > S.km
      );
      const avoidsAll = (coords: LngLat[]) => {
         const p = new PathIndex(coords);
         return blockers.every((b) => p.nearest(b.coord).offKm > 0.4);
      };

      let pick: { coords: LngLat[]; baseDurationMin: number } | undefined;
      try {
         const routes = await fetchRoutes([pos, SITE_COORDS], {
            alternatives: true,
            excludePoints: blockers.map((b) => b.coord),
         });
         pick = routes.find((r) => avoidsAll(r.coords));
      } catch {
         // fall through to the detour attempts below
      }
      if (!pick && blockers.length > 0) {
         const bearing = turf.bearing(turf.point(pos), turf.point(blockers[0].coord));
         for (const [side, km] of [
            [1, 8],
            [-1, 8],
            [1, 20],
            [-1, 20],
         ]) {
            const via = turf.destination(turf.point(blockers[0].coord), km, bearing + 90 * side, {
               units: 'kilometers',
            }).geometry.coordinates as LngLat;
            try {
               const [r] = await fetchRoutes([pos, via, SITE_COORDS]);
               if (r && avoidsAll(r.coords)) {
                  pick = r;
                  break;
               }
            } catch {
               // try the next detour
            }
         }
      }

      if (ref.current !== S) return;
      if (!pick) {
         toast.error('No alternative road found', {
            description: 'The truck stays on the current route.',
         });
         S.status = previous;
         publish();
         return;
      }

      S.prefix = [...S.prefix, ...S.path.sliceTo(S.km)];
      S.prefixKm += S.km;
      const next = new PathIndex(pick.coords);
      for (const a of S.alerts) {
         if (a.status !== 'active') continue;
         const n = next.nearest(a.coord);
         if (n.offKm > 0.4) {
            a.status = 'avoided';
         } else {
            const half = (a.kmEnd - a.kmStart) / 2;
            a.kmStart = n.km - half;
            a.kmEnd = n.km + half;
            a.enteredAtMin = undefined;
         }
      }
      S.v = next.totalKm / Math.max(pick.baseDurationMin, 1);
      S.path = next;
      S.km = 0;
      S.replans += 1;
      S.eta = computeEta(S);
      S.status = previous;
      toast.success('Route re-planned from the current position', {
         description: `New ETA ${fmtTime(S.eta)} (${fmtSigned(S.eta - S.plannedEta)} against plan).`,
      });
      publish();
   }, [publish]);

   return { snap, speed, setSpeed, start, pause, resume, reset, notifySite, replan };
}
