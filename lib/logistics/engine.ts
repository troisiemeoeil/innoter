import * as turf from '@turf/turf';
import { mapToken } from '@/components/common/map/env';
import {
   getModuleTransport,
   grossWeightT,
   SLOT_LENGTH_MIN,
   totalHeightM,
   type LoadProfile,
} from '@/mock-data/module-loads';
import type {
   LngLat,
   PlanContext,
   Restriction,
   RestrictionHit,
   RouteCandidate,
   RouteEvaluation,
   WeatherHit,
   WeatherWindow,
} from './types';

/** Construction site every module is delivered to. */
export const SITE_COORDS: LngLat = [23.146389309987672, 63.83318837748356];

/** Mapbox durations are for cars; an escorted heavy load is slower. */
const TRUCK_TIME_FACTOR = 1.25;
const BREAK_AFTER_DRIVE_MIN = 270;
const BREAK_MIN = 45;
const DIESEL_CO2_KG_PER_L = 2.66;
const MATCH_RADIUS_KM = 0.25;

// ─── Formatting ─────────────────────────────────────────────────────────────

export function fmtTime(min: number): string {
   const m = Math.round(min);
   const day = Math.floor(m / 1440);
   const r = ((m % 1440) + 1440) % 1440;
   const hh = String(Math.floor(r / 60)).padStart(2, '0');
   const mm = String(r % 60).padStart(2, '0');
   return `${hh}:${mm}${day > 0 ? ' +1d' : ''}`;
}

export function fmtDuration(min: number): string {
   const m = Math.max(0, Math.round(min));
   const h = Math.floor(m / 60);
   const r = m % 60;
   if (h === 0) return `${r} min`;
   return `${h} h ${String(r).padStart(2, '0')} min`;
}

export function fmtSigned(min: number): string {
   const m = Math.round(min);
   return `${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(m)} min`;
}

const f1 = (n: number) => n.toFixed(1);

// ─── Seeded randomness (stable per module) ──────────────────────────────────

export function seededRandom(seed: string): () => number {
   let h = 1779033703 ^ seed.length;
   for (let i = 0; i < seed.length; i++) {
      h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
   }
   let a = h >>> 0;
   return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
   };
}

// ─── Path geometry helper ───────────────────────────────────────────────────

function haversineKm(a: LngLat, b: LngLat): number {
   const R = 6371.0088;
   const toRad = Math.PI / 180;
   const dLat = (b[1] - a[1]) * toRad;
   const dLng = (b[0] - a[0]) * toRad;
   const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLng / 2) ** 2;
   return 2 * R * Math.asin(Math.sqrt(s));
}

/** A polyline with cumulative distances, for cheap "where is km X" lookups. */
export class PathIndex {
   readonly coords: LngLat[];
   readonly cum: number[];
   readonly totalKm: number;

   constructor(coords: LngLat[]) {
      this.coords = coords;
      this.cum = [0];
      for (let i = 1; i < coords.length; i++) {
         this.cum.push(this.cum[i - 1] + haversineKm(coords[i - 1], coords[i]));
      }
      this.totalKm = this.cum[this.cum.length - 1] ?? 0;
   }

   private segmentAt(km: number): number {
      let lo = 0;
      let hi = this.cum.length - 1;
      while (lo < hi - 1) {
         const mid = (lo + hi) >> 1;
         if (this.cum[mid] <= km) lo = mid;
         else hi = mid;
      }
      return lo;
   }

   pointAt(km: number): LngLat {
      if (this.coords.length === 0) return [0, 0];
      if (km <= 0 || this.coords.length === 1) return this.coords[0];
      if (km >= this.totalKm) return this.coords[this.coords.length - 1];
      const i = this.segmentAt(km);
      const span = this.cum[i + 1] - this.cum[i];
      const t = span > 0 ? (km - this.cum[i]) / span : 0;
      const a = this.coords[i];
      const b = this.coords[i + 1];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
   }

   sliceTo(km: number): LngLat[] {
      if (km <= 0) return [this.coords[0]];
      if (km >= this.totalKm) return this.coords.slice();
      const i = this.segmentAt(km);
      return [...this.coords.slice(0, i + 1), this.pointAt(km)];
   }

   sliceFrom(km: number): LngLat[] {
      if (km <= 0) return this.coords.slice();
      if (km >= this.totalKm) return [this.coords[this.coords.length - 1]];
      const i = this.segmentAt(km);
      return [this.pointAt(km), ...this.coords.slice(i + 1)];
   }

   /** Distance along the path of the point closest to `coord`, and how far off it is. */
   nearest(coord: LngLat): { km: number; offKm: number } {
      const kx = Math.cos((coord[1] * Math.PI) / 180);
      let best = Infinity;
      let bestKm = 0;
      for (let i = 0; i < this.coords.length - 1; i++) {
         const a = this.coords[i];
         const b = this.coords[i + 1];
         const dx = (b[0] - a[0]) * kx;
         const dy = b[1] - a[1];
         const len2 = dx * dx + dy * dy;
         let t = len2 > 0 ? ((coord[0] - a[0]) * kx * dx + (coord[1] - a[1]) * dy) / len2 : 0;
         t = Math.max(0, Math.min(1, t));
         const px = (coord[0] - (a[0] + (b[0] - a[0]) * t)) * kx;
         const py = coord[1] - (a[1] + (b[1] - a[1]) * t);
         const d2 = px * px + py * py;
         if (d2 < best) {
            best = d2;
            bestKm = this.cum[i] + (this.cum[i + 1] - this.cum[i]) * t;
         }
      }
      if (!Number.isFinite(best)) return { km: 0, offKm: Infinity };
      return { km: bestKm, offKm: Math.sqrt(best) * 111.19 };
   }
}

export function simplifyCoords(coords: LngLat[], tolerance = 0.0004): LngLat[] {
   if (coords.length < 3) return coords;
   const simplified = turf.simplify(turf.lineString(coords), { tolerance, highQuality: false });
   return simplified.geometry.coordinates as LngLat[];
}

// ─── Mapbox Directions ──────────────────────────────────────────────────────

interface RawRoute {
   coords: LngLat[];
   distanceKm: number;
   baseDurationMin: number;
   summary: string;
}

export async function fetchRoutes(
   points: LngLat[],
   opts: { alternatives?: boolean; exclude?: string[]; excludePoints?: LngLat[] } = {}
): Promise<RawRoute[]> {
   const path = points.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
   const exclude = [
      'ferry',
      ...(opts.exclude ?? []),
      ...(opts.excludePoints ?? []).map((p) => `point(${p[0].toFixed(5)} ${p[1].toFixed(5)})`),
   ];
   const params = [
      'geometries=geojson',
      'overview=full',
      `alternatives=${opts.alternatives ? 'true' : 'false'}`,
      `exclude=${encodeURIComponent(exclude.join(','))}`,
      `access_token=${mapToken.mapbox.accessToken}`,
   ];
   const res = await fetch(
      `https://api.mapbox.com/directions/v5/mapbox/driving/${path}?${params.join('&')}`
   );
   const data = await res.json();
   if (!res.ok || data.code !== 'Ok' || !data.routes?.length) {
      throw new Error(data.message ?? data.code ?? 'No route found');
   }
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   return data.routes.map((r: any) => ({
      coords: r.geometry.coordinates as LngLat[],
      distanceKm: r.distance / 1000,
      baseDurationMin: (r.duration / 60) * TRUCK_TIME_FACTOR,
      summary: (r.legs ?? [])
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         .map((l: any) => l.summary)
         .filter(Boolean)
         .join(' / '),
   }));
}

function lineOf(coords: LngLat[]) {
   return turf.lineString(simplifyCoords(coords, 0.0003));
}

/** Share of route `a` that runs on the same roads as route `b`. */
function overlapShare(a: LngLat[], b: LngLat[]): number {
   const pa = new PathIndex(a);
   const lb = lineOf(b);
   const n = 30;
   let close = 0;
   for (let i = 1; i < n; i++) {
      const p = pa.pointAt((pa.totalKm * i) / n);
      if (turf.pointToLineDistance(turf.point(p), lb, { units: 'kilometers' }) < 0.5) close++;
   }
   return close / (n - 1);
}

function offsetVia(origin: LngLat, dest: LngLat, side: 1 | -1, share = 0.14): LngLat {
   const o = turf.point(origin);
   const d = turf.point(dest);
   const dist = turf.distance(o, d, { units: 'kilometers' });
   const mid = turf.midpoint(o, d);
   const bearing = turf.bearing(o, d);
   const off = Math.min(40, Math.max(6, dist * share));
   return turf.destination(mid, off, bearing + 90 * side, { units: 'kilometers' }).geometry
      .coordinates as LngLat;
}

/** Fetch two or three genuinely different candidate routes. */
export async function fetchCandidates(origin: LngLat, dest: LngLat): Promise<RouteCandidate[]> {
   const found: RawRoute[] = [];
   const add = (routes: RawRoute[]) => {
      for (const r of routes) {
         if (found.length >= 3) return;
         const fastest = found[0]?.baseDurationMin ?? r.baseDurationMin;
         if (r.baseDurationMin > fastest * 1.7) continue;
         if (found.some((f) => overlapShare(r.coords, f.coords) > 0.85)) continue;
         found.push(r);
      }
   };

   add(await fetchRoutes([origin, dest], { alternatives: true }));

   const attempts: (() => Promise<RawRoute[]>)[] = [
      () => fetchRoutes([origin, dest], { exclude: ['motorway'] }),
      () => fetchRoutes([origin, offsetVia(origin, dest, 1), dest]),
      () => fetchRoutes([origin, offsetVia(origin, dest, -1), dest]),
      () => fetchRoutes([origin, offsetVia(origin, dest, 1, 0.08), dest]),
   ];
   for (const attempt of attempts) {
      if (found.length >= 3) break;
      try {
         add(await attempt());
      } catch {
         // A failed variant just means one candidate fewer.
      }
   }

   found.sort((a, b) => a.baseDurationMin - b.baseDurationMin);
   return found.map((r, i) => ({
      id: `r${i}`,
      label: `Route ${'ABC'[i]}`,
      summary: r.summary || 'Unnamed roads',
      coords: r.coords,
      distanceKm: r.distanceKm,
      baseDurationMin: r.baseDurationMin,
   }));
}

// ─── Simulated restrictions & weather ───────────────────────────────────────

/** Points of `route` that are not shared with any of `others` (the roads only it uses). */
function uniqueStretch(route: RouteCandidate, others: RouteCandidate[]): LngLat[] {
   if (others.length === 0) return [];
   const path = new PathIndex(route.coords);
   const lines = others.map((o) => lineOf(o.coords));
   const step = Math.max(1.5, path.totalKm / 120);
   const out: LngLat[] = [];
   for (let km = 4; km < path.totalKm - 4; km += step) {
      const p = path.pointAt(km);
      const pt = turf.point(p);
      if (lines.every((l) => turf.pointToLineDistance(pt, l, { units: 'kilometers' }) > 0.7)) {
         out.push(p);
      }
   }
   return out;
}

function trafficFactorAt(min: number): number {
   const g = (c: number, w: number) => Math.exp(-((min - c) ** 2) / (2 * w * w));
   return 1 + 0.14 * g(8 * 60, 55) + 0.17 * g(16 * 60 + 15, 70);
}

function trafficDelay(departureMin: number, baseMin: number): number {
   const n = 8;
   let sum = 0;
   for (let i = 0; i < n; i++) sum += trafficFactorAt(departureMin + (baseMin * (i + 0.5)) / n);
   return baseMin * (sum / n - 1);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function generateRestrictions(
   moduleId: string,
   load: LoadProfile,
   candidates: RouteCandidate[]
): { restrictions: Restriction[]; structurallyBlocked: string | null } {
   const rnd = seededRandom(`${moduleId}-restrictions`);
   const height = totalHeightM(load);
   const gross = grossWeightT(load);
   const restrictions: Restriction[] = [];
   let structurallyBlocked: string | null = null;

   const unique = new Map<string, LngLat[]>();
   for (const c of candidates) {
      unique.set(
         c.id,
         uniqueStretch(
            c,
            candidates.filter((o) => o.id !== c.id)
         )
      );
   }
   const pick = (pts: LngLat[]) => pts[Math.floor(pts.length * (0.25 + rnd() * 0.5))];

   // One candidate carries a physical restriction this load cannot pass.
   if (candidates.length > 1) {
      const order = rnd() < 0.7 ? [0, 1, 2] : [1, 0, 2];
      const target = order.map((i) => candidates[i]).find((c) => c && unique.get(c.id)!.length > 0);
      if (target) {
         const coord = pick(unique.get(target.id)!);
         const options: Restriction[] = [
            {
               id: `${moduleId}-bridge`,
               kind: 'bridge_clearance',
               coord,
               limit: round1(height - 0.3 - Math.floor(rnd() * 3) * 0.1),
            },
            {
               id: `${moduleId}-thaw`,
               kind: 'thaw_weight',
               coord,
               limit: Math.floor(gross - 2 - rnd() * 6),
            },
         ];
         if (load.widthM >= 3) {
            options.push({
               id: `${moduleId}-width`,
               kind: 'width_limit',
               coord,
               limit: round1(load.widthM - 0.2 - Math.floor(rnd() * 3) * 0.1),
            });
         }
         const weights = height >= 3.8 ? [0.6, 0.2, 0.2] : [0.3, 0.45, 0.25];
         let roll = rnd() * weights.slice(0, options.length).reduce((a, b) => a + b, 0);
         let chosen = options[0];
         for (let i = 0; i < options.length; i++) {
            roll -= weights[i];
            if (roll <= 0) {
               chosen = options[i];
               break;
            }
         }
         restrictions.push(chosen);
         structurallyBlocked = target.id;
      }
   }

   // Every candidate also has posted limits the load clears (some only just).
   candidates.forEach((c, ci) => {
      const path = new PathIndex(c.coords);
      const count = 1 + Math.floor(rnd() * 2);
      for (let i = 0; i < count; i++) {
         const coord = path.pointAt(path.totalKm * (0.12 + rnd() * 0.76));
         const tight = rnd() < 0.3;
         if (rnd() < 0.6) {
            restrictions.push({
               id: `${moduleId}-info-${ci}-${i}`,
               kind: 'bridge_clearance',
               coord,
               limit: round1(Math.max(4.2, height + (tight ? 0.2 : 0.5 + rnd() * 0.8))),
            });
         } else {
            restrictions.push({
               id: `${moduleId}-info-${ci}-${i}`,
               kind: 'thaw_weight',
               coord,
               limit: Math.ceil(gross + (tight ? 1 : 6 + rnd() * 14)),
            });
         }
      }
   });

   return { restrictions, structurallyBlocked };
}

// ─── Evaluation ─────────────────────────────────────────────────────────────

function restrictionHit(
   r: Restriction,
   km: number,
   atMin: number,
   load: LoadProfile
): RestrictionHit {
   const height = totalHeightM(load);
   const gross = grossWeightT(load);
   let blocking = false;
   let tight = false;
   let text = '';
   if (r.kind === 'bridge_clearance') {
      blocking = r.limit < height;
      tight = !blocking && r.limit - height < 0.3;
      text = blocking
         ? `Bridge clearance ${f1(r.limit)} m < load height ${f1(height)} m`
         : `Bridge clearance ${f1(r.limit)} m, margin +${f1(r.limit - height)} m`;
   } else if (r.kind === 'width_limit') {
      blocking = r.limit < load.widthM;
      tight = !blocking && r.limit - load.widthM < 0.3;
      text = blocking
         ? `Width limit ${f1(r.limit)} m < load width ${f1(load.widthM)} m`
         : `Width limit ${f1(r.limit)} m, margin +${f1(r.limit - load.widthM)} m`;
   } else if (r.kind === 'thaw_weight') {
      blocking = r.limit < gross;
      tight = !blocking && r.limit - gross < 2;
      text = blocking
         ? `Thaw-season weight limit ${r.limit} t < gross weight ${f1(gross)} t`
         : `Thaw-season weight limit ${r.limit} t, margin +${f1(r.limit - gross)} t`;
   } else {
      blocking = atMin < r.limit;
      text = blocking
         ? `Roadworks closure until ${fmtTime(r.limit)}, truck arrives ${fmtTime(atMin)}`
         : `Roadworks closure ended ${fmtTime(r.limit)}, truck passes ${fmtTime(atMin)}`;
   }
   return { restriction: r, km, atMin, blocking, tight, text };
}

const lineCache = new WeakMap<LngLat[], ReturnType<typeof lineOf>>();
function cachedLine(coords: LngLat[]) {
   let line = lineCache.get(coords);
   if (!line) {
      line = lineOf(coords);
      lineCache.set(coords, line);
   }
   return line;
}

/** Restrictions lying on the route, with their distance along it. */
function matchRestrictions(
   route: RouteCandidate,
   restrictions: Restriction[]
): { restriction: Restriction; km: number }[] {
   const cached = matchCache.get(route.coords);
   if (cached && cached.restrictions === restrictions && cached.count === restrictions.length) {
      return cached.result;
   }
   const line = cachedLine(route.coords);
   const total = new PathIndex(line.geometry.coordinates as LngLat[]).totalKm;
   const out: { restriction: Restriction; km: number }[] = [];
   for (const r of restrictions) {
      const near = turf.nearestPointOnLine(line, turf.point(r.coord), { units: 'kilometers' });
      if ((near.properties.dist ?? Infinity) <= MATCH_RADIUS_KM) {
         const share = (near.properties.location ?? 0) / Math.max(total, 0.001);
         out.push({ restriction: r, km: share * route.distanceKm });
      }
   }
   out.sort((a, b) => a.km - b.km);
   matchCache.set(route.coords, { restrictions, count: restrictions.length, result: out });
   return out;
}

const matchCache = new WeakMap<
   LngLat[],
   {
      restrictions: Restriction[];
      count: number;
      result: { restriction: Restriction; km: number }[];
   }
>();

export function fuelLitresPer100Km(load: LoadProfile): number {
   return 24 + 0.55 * grossWeightT(load);
}

export function evaluateRoute(
   ctx: Pick<PlanContext, 'load' | 'restrictions' | 'weather' | 'slotStartMin' | 'slotEndMin'>,
   route: RouteCandidate,
   departureMin: number
): RouteEvaluation {
   const trafficDelayMin = trafficDelay(departureMin, route.baseDurationMin);
   const drive0 = route.baseDurationMin + trafficDelayMin;
   const height = totalHeightM(ctx.load);

   const weather: WeatherHit[] = [];
   for (const w of ctx.weather) {
      const atMin = departureMin + drive0 * w.fraction;
      if (atMin >= w.fromMin && atMin <= w.toMin) {
         const severe = w.kind === 'wind' && height >= 4;
         weather.push({
            window: w,
            atMin,
            severe,
            text: `${w.label} ${fmtTime(w.fromMin)}–${fmtTime(w.toMin)}${
               severe ? ', high-sided load at risk' : ''
            } (+${w.delayMin} min)`,
         });
      }
   }
   const weatherDelayMin = weather.reduce((s, w) => s + w.window.delayMin, 0);
   const driveMin = drive0 + weatherDelayMin;
   const breakMin = driveMin > BREAK_AFTER_DRIVE_MIN ? BREAK_MIN : 0;
   const etaMin = departureMin + driveMin + breakMin;

   const hits = matchRestrictions(route, ctx.restrictions).map(({ restriction, km }) => {
      const driven = (km / Math.max(route.distanceKm, 0.001)) * driveMin;
      const atMin = departureMin + driven + (driven > BREAK_AFTER_DRIVE_MIN ? breakMin : 0);
      return restrictionHit(restriction, km, atMin, ctx.load);
   });
   const blocking = hits.filter((h) => h.blocking);

   const fuelL =
      (route.distanceKm / 100) * fuelLitresPer100Km(ctx.load) * (1 + trafficDelayMin / 600);
   let slotStatus: RouteEvaluation['slotStatus'] = 'on_slot';
   let slotOffsetMin = 0;
   if (etaMin < ctx.slotStartMin) {
      slotStatus = 'early';
      slotOffsetMin = etaMin - ctx.slotStartMin;
   } else if (etaMin > ctx.slotEndMin) {
      slotStatus = 'late';
      slotOffsetMin = etaMin - ctx.slotEndMin;
   }

   return {
      routeId: route.id,
      departureMin,
      driveMin,
      trafficDelayMin,
      trafficLevel: trafficDelayMin < 6 ? 'Light' : trafficDelayMin < 15 ? 'Moderate' : 'Heavy',
      weatherDelayMin,
      breakMin,
      etaMin,
      hits,
      blocking,
      weather,
      pass: blocking.length === 0,
      fuelL,
      co2Kg: fuelL * DIESEL_CO2_KG_PER_L,
      slotStatus,
      slotOffsetMin,
   };
}

export function co2FromFuel(fuelL: number): number {
   return fuelL * DIESEL_CO2_KG_PER_L;
}

// ─── Plan context ───────────────────────────────────────────────────────────

export const DEPARTURE_MIN = 0;
export const DEPARTURE_MAX = 20 * 60;
export const DEPARTURE_STEP = 15;

export async function buildPlanContext(
   moduleId: string,
   origin: LngLat,
   slotStart?: number
): Promise<PlanContext> {
   const transport = getModuleTransport(moduleId);
   const { load } = transport;
   const slotStartMin = slotStart ?? transport.slotStartMin;
   const slotEndMin = slotStartMin + SLOT_LENGTH_MIN;
   const candidates = await fetchCandidates(origin, SITE_COORDS);
   const { restrictions, structurallyBlocked } = generateRestrictions(moduleId, load, candidates);

   const recommended = candidates.find((c) => c.id !== structurallyBlocked) ?? candidates[0];

   // Aim to arrive a few minutes into the slot.
   const base = { load, restrictions, weather: [], slotStartMin, slotEndMin };
   let departure = slotStartMin + 10 - recommended.baseDurationMin;
   for (let i = 0; i < 3; i++) {
      const ev = evaluateRoute(base, recommended, departure);
      departure += slotStartMin + 10 - ev.etaMin;
   }
   const defaultDepartureMin = Math.min(
      DEPARTURE_MAX,
      Math.max(DEPARTURE_MIN, Math.floor(departure / DEPARTURE_STEP) * DEPARTURE_STEP)
   );
   const trip = evaluateRoute(base, recommended, defaultDepartureMin).driveMin;

   // Weather windows sit either side of the default departure, so scrubbing
   // earlier or later runs into them.
   const weather: WeatherWindow[] = [
      {
         id: `${moduleId}-snow`,
         kind: 'snow',
         label: 'Snowfall and slippery surface',
         fromMin: defaultDepartureMin - 180,
         toMin: defaultDepartureMin + trip * 0.25 - 20,
         fraction: 0.25,
         delayMin: 14,
      },
      {
         id: `${moduleId}-wind`,
         kind: 'wind',
         label: 'Crosswind gusts 17 m/s',
         fromMin: defaultDepartureMin + trip * 0.7 + 40,
         toMin: defaultDepartureMin + trip * 0.7 + 260,
         fraction: 0.7,
         delayMin: 9,
      },
   ];

   // A third candidate is closed for roadworks until shortly after the default
   // departure would reach it: leaving later opens it up.
   const third = candidates.find((c) => c.id !== recommended.id && c.id !== structurallyBlocked);
   if (third) {
      const others = candidates.filter((o) => o.id !== third.id);
      const pts = uniqueStretch(third, others);
      if (pts.length > 0) {
         const coord = pts[Math.floor(pts.length / 2)];
         const path = new PathIndex(third.coords);
         const share = path.nearest(coord).km / Math.max(path.totalKm, 0.001);
         const ev = evaluateRoute(base, third, defaultDepartureMin);
         const driven = ev.driveMin * share;
         const reach =
            defaultDepartureMin + driven + (driven > BREAK_AFTER_DRIVE_MIN ? ev.breakMin : 0);
         restrictions.push({
            id: `${moduleId}-closure`,
            kind: 'closure',
            coord,
            limit: Math.ceil((reach + 35) / 30) * 30,
         });
      }
   }

   return {
      moduleId,
      load,
      candidates,
      restrictions,
      weather,
      recommendedId: recommended.id,
      defaultDepartureMin,
      slotStartMin,
      slotEndMin,
   };
}

/** Build a custom candidate that passes through the point the user dragged the route to. */
export async function fetchViaRoute(origin: LngLat, via: LngLat): Promise<RouteCandidate> {
   const [r] = await fetchRoutes([origin, via, SITE_COORDS]);
   return {
      id: 'custom',
      label: 'Custom',
      summary: r.summary || 'Dragged route',
      coords: r.coords,
      distanceKm: r.distanceKm,
      baseDurationMin: r.baseDurationMin,
      custom: true,
      via,
   };
}

/** Why the router did not choose `route`, in plain language. */
export function whyNot(
   route: RouteCandidate,
   evaluation: RouteEvaluation,
   chosen: RouteCandidate,
   chosenEval: RouteEvaluation
): string[] {
   const reasons = evaluation.blocking.map((h) => h.text);
   if (reasons.length === 0) {
      const dMin = Math.round(evaluation.etaMin - chosenEval.etaMin);
      const dKm = Math.round(route.distanceKm - chosen.distanceKm);
      if (dMin > 0) reasons.push(`${dMin} min slower than ${chosen.label}`);
      if (dKm > 0) reasons.push(`${dKm} km longer than ${chosen.label}`);
      for (const w of evaluation.weather) reasons.push(w.text);
      if (reasons.length === 0) reasons.push(`Passes every check; ${chosen.label} was preferred`);
   }
   return reasons;
}
