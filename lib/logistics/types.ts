import type { LoadProfile } from '@/mock-data/module-loads';

export type LngLat = [number, number];

export type RestrictionKind = 'bridge_clearance' | 'width_limit' | 'thaw_weight' | 'closure';

export interface Restriction {
   id: string;
   kind: RestrictionKind;
   coord: LngLat;
   /** Metres (clearance / width), tonnes (weight) or minutes after midnight (closure end). */
   limit: number;
}

export interface WeatherWindow {
   id: string;
   kind: 'snow' | 'wind';
   label: string;
   fromMin: number;
   toMin: number;
   /** Position along the route, 0..1. */
   fraction: number;
   delayMin: number;
}

export interface RouteCandidate {
   id: string;
   label: string;
   summary: string;
   coords: LngLat[];
   distanceKm: number;
   /** Free-flow driving time for a heavy truck, minutes. */
   baseDurationMin: number;
   custom?: boolean;
   via?: LngLat;
}

export interface RestrictionHit {
   restriction: Restriction;
   km: number;
   atMin: number;
   blocking: boolean;
   tight: boolean;
   text: string;
}

export interface WeatherHit {
   window: WeatherWindow;
   atMin: number;
   severe: boolean;
   text: string;
}

export type SlotStatus = 'early' | 'on_slot' | 'late';

export interface RouteEvaluation {
   routeId: string;
   departureMin: number;
   driveMin: number;
   trafficDelayMin: number;
   trafficLevel: 'Light' | 'Moderate' | 'Heavy';
   weatherDelayMin: number;
   breakMin: number;
   etaMin: number;
   hits: RestrictionHit[];
   blocking: RestrictionHit[];
   weather: WeatherHit[];
   pass: boolean;
   fuelL: number;
   co2Kg: number;
   slotStatus: SlotStatus;
   /** Minutes relative to the slot: negative = early before slot start, positive = after slot end. */
   slotOffsetMin: number;
}

export interface PlanContext {
   moduleId: string;
   load: LoadProfile;
   candidates: RouteCandidate[];
   restrictions: Restriction[];
   weather: WeatherWindow[];
   recommendedId: string;
   defaultDepartureMin: number;
   slotStartMin: number;
   slotEndMin: number;
}

export interface LockedPlan {
   moduleId: string;
   route: RouteCandidate;
   evaluation: RouteEvaluation;
   lockedAtIso: string;
}

// ─── Transport simulation ───────────────────────────────────────────────────

export type AlertKind = 'accident' | 'closure' | 'weather';

export interface SimAlert {
   id: string;
   kind: AlertKind;
   title: string;
   detail: string;
   coord: LngLat;
   kmStart: number;
   kmEnd: number;
   factor: number;
   spawnedAtMin: number;
   status: 'active' | 'passed' | 'avoided';
   enteredAtMin?: number;
}

export interface SimStop {
   kind: 'break' | 'queue';
   label: string;
   atMin: number;
   durationMin: number;
   coord: LngLat;
}

export interface SimNotification {
   atMin: number;
   kind: 'manual' | 'auto';
   text: string;
}

// ─── Delivery record ────────────────────────────────────────────────────────

export interface DeliveryRecord {
   id: string;
   createdAtIso: string;
   moduleId: string;
   moduleName: string;
   supplier: string;
   transporter: string;
   origin: string;
   originCoord: LngLat;
   siteCoord: LngLat;
   scheduledDate: string;
   load: LoadProfile;
   slotStartMin: number;
   slotEndMin: number;
   planned: {
      label: string;
      summary: string;
      coords: LngLat[];
      distanceKm: number;
      departureMin: number;
      etaMin: number;
      fuelL: number;
      co2Kg: number;
   };
   actual: {
      coords: LngLat[];
      distanceKm: number;
      departureMin: number;
      arrivalMin: number;
      fuelL: number;
      co2Kg: number;
      replans: number;
   };
   stops: SimStop[];
   alerts: Pick<SimAlert, 'kind' | 'title' | 'detail' | 'coord' | 'spawnedAtMin' | 'status'>[];
   notifications: SimNotification[];
}
