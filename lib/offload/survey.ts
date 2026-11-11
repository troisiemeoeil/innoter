import * as turf from '@turf/turf';
import {
   accessPaths,
   siteZones,
   type ImageCorners,
   type ImagePoint,
   type LngLat,
} from '@/mock-data/drone-flights';

// ─── Image space to map space ───────────────────────────────────────────────

/** Map position of a point in the drone image (bilinear between its corners). */
export function imageToGeo([u, v]: ImagePoint, c: ImageCorners): LngLat {
   const [tl, tr, br, bl] = c;
   const mix = (i: 0 | 1) =>
      (1 - u) * (1 - v) * tl[i] + u * (1 - v) * tr[i] + u * v * br[i] + (1 - u) * v * bl[i];
   return [mix(0), mix(1)];
}

const ring = (pts: ImagePoint[], c: ImageCorners): LngLat[] => {
   const out = pts.map((p) => imageToGeo(p, c));
   return [...out, out[0]];
};

// ─── Measurements ───────────────────────────────────────────────────────────

export type MeasureKind = 'distance' | 'area' | 'height';

export interface Measurement {
   id: string;
   kind: MeasureKind;
   points: LngLat[];
}

export const distanceM = (points: LngLat[]): number =>
   points.length < 2 ? 0 : turf.length(turf.lineString(points), { units: 'kilometers' }) * 1000;

export const areaM2 = (points: LngLat[]): number =>
   points.length < 3 ? 0 : turf.area(turf.polygon([[...points, points[0]]]));

/** Height of an object from the length of its shadow on flat ground. */
export const heightFromShadowM = (shadowM: number, sunElevationDeg: number): number =>
   shadowM * Math.tan((sunElevationDeg * Math.PI) / 180);

export const fmtM = (m: number): string => (m >= 100 ? `${Math.round(m)} m` : `${m.toFixed(1)} m`);
export const fmtM2 = (m2: number): string =>
   m2 >= 10000 ? `${(m2 / 10000).toFixed(2)} ha` : `${Math.round(m2).toLocaleString('en-GB')} m²`;

export interface MeasureReadout {
   value: string;
   note: string;
   tone: 'neutral' | 'ok' | 'bad';
}

export function readMeasurement(
   m: Pick<Measurement, 'kind' | 'points'>,
   opts: { requiredM: number | null; sunElevationDeg: number }
): MeasureReadout {
   if (m.kind === 'area') {
      const closed = [...m.points, m.points[0]];
      return {
         value: fmtM2(areaM2(m.points)),
         note: `perimeter ${fmtM(distanceM(closed))}`,
         tone: 'neutral',
      };
   }
   const len = distanceM(m.points);
   if (m.kind === 'height') {
      return {
         value: `≈ ${fmtM(heightFromShadowM(len, opts.sunElevationDeg))} high`,
         note: `shadow ${fmtM(len)} at ${opts.sunElevationDeg}° sun`,
         tone: 'neutral',
      };
   }
   if (opts.requiredM == null) return { value: fmtM(len), note: '', tone: 'neutral' };
   const ok = len >= opts.requiredM;
   return {
      value: fmtM(len),
      note: ok
         ? `fits ${fmtM(opts.requiredM)}, ${fmtM(len - opts.requiredM)} spare`
         : `${fmtM(opts.requiredM - len)} short of ${fmtM(opts.requiredM)}`,
      tone: ok ? 'ok' : 'bad',
   };
}

// ─── Change detection between two flights ───────────────────────────────────

export type ChangeKind =
   | 'blocked_access'
   | 'new_materials'
   | 'materials_removed'
   | 'excavation'
   | 'other';

export interface DetectedChange {
   id: string;
   kind: ChangeKind;
   title: string;
   detail: string;
   /** Bounding box in image space: [u0, v0, u1, v1]. */
   box: [number, number, number, number];
   /** Share of the box that actually changed. */
   fill: number;
   /** How much busier (positive) or plainer (negative) the ground became. */
   textureDelta: number;
}

export interface LocatedChange extends DetectedChange {
   ring: LngLat[];
   center: LngLat;
   areaM2: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
   return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Could not load ${url}`));
      img.src = url;
   });
}

const GRID_W = 348;
const DIFF_THRESHOLD = 22;
const MIN_CELLS = 36;

/**
 * Compare two aligned flights pixel by pixel and return the regions that
 * changed. Runs in the browser on a downsampled copy of both images.
 */
export async function detectChanges(
   beforeUrl: string,
   afterUrl: string
): Promise<DetectedChange[]> {
   const [a, b] = await Promise.all([loadImage(beforeUrl), loadImage(afterUrl)]);
   const w = GRID_W;
   const h = Math.round((GRID_W * b.naturalHeight) / b.naturalWidth);
   const read = (img: HTMLImageElement) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, w, h);
      return ctx.getImageData(0, 0, w, h).data;
   };
   const pa = read(a);
   const pb = read(b);

   const lum = (p: Uint8ClampedArray, i: number) =>
      0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
   const diff = new Float32Array(w * h);
   for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (pa[o + 3] < 128 || pb[o + 3] < 128) continue;
      diff[i] =
         (Math.abs(pa[o] - pb[o]) +
            Math.abs(pa[o + 1] - pb[o + 1]) +
            Math.abs(pa[o + 2] - pb[o + 2])) /
         3;
   }

   // Threshold, then grow by two cells so fragments of one object join up.
   const hot = new Uint8Array(w * h);
   for (let i = 0; i < w * h; i++) if (diff[i] > DIFF_THRESHOLD) hot[i] = 1;
   let mask = hot;
   for (let pass = 0; pass < 2; pass++) {
      const next = new Uint8Array(mask);
      for (let y = 1; y < h - 1; y++)
         for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            if (mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w]) next[i] = 1;
         }
      mask = next;
   }

   // Local contrast: how busy the ground looks around a cell.
   const texture = (p: Uint8ClampedArray, i: number) =>
      Math.abs(lum(p, i * 4) - lum(p, (i + 1) * 4)) + Math.abs(lum(p, i * 4) - lum(p, (i + w) * 4));

   const seen = new Uint8Array(w * h);
   const out: DetectedChange[] = [];
   for (let start = 0; start < w * h; start++) {
      if (!mask[start] || seen[start]) continue;
      const stack = [start];
      seen[start] = 1;
      let x0 = w,
         y0 = h,
         x1 = 0,
         y1 = 0,
         cells = 0,
         changed = 0,
         texBefore = 0,
         texAfter = 0;
      while (stack.length) {
         const i = stack.pop()!;
         const x = i % w;
         const y = (i / w) | 0;
         cells++;
         if (hot[i]) {
            changed++;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
         }
         if (x < w - 1 && y < h - 1) {
            texBefore += texture(pa, i);
            texAfter += texture(pb, i);
         }
         for (const n of [i - 1, i + 1, i - w, i + w]) {
            if (n < 0 || n >= w * h || seen[n] || !mask[n]) continue;
            if ((n === i - 1 && x === 0) || (n === i + 1 && x === w - 1)) continue;
            seen[n] = 1;
            stack.push(n);
         }
      }
      if (changed < MIN_CELLS) continue;
      out.push({
         id: `chg-${out.length + 1}`,
         kind: 'other',
         title: '',
         detail: '',
         box: [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h],
         fill: changed / ((x1 - x0 + 1) * (y1 - y0 + 1)),
         textureDelta: (texAfter - texBefore) / cells,
      });
   }
   return out;
}

/**
 * Place detected changes on the map and say what each one is, using the site
 * zoning: on an access path it is a blockage, in an earthworks zone it is
 * excavation, in a storage zone it is material arriving or leaving.
 */
export function locateChanges(changes: DetectedChange[], corners: ImageCorners): LocatedChange[] {
   const paths = accessPaths.map((p) => ({
      path: p,
      corridor: turf.buffer(
         turf.lineString(p.points.map((pt) => imageToGeo(pt, corners))),
         p.widthM / 2,
         { units: 'meters' }
      ),
   }));
   const zones = siteZones.map((z) => ({
      zone: z,
      poly: turf.polygon([ring(z.polygon, corners)]),
   }));

   return changes.map((c) => {
      const [u0, v0, u1, v1] = c.box;
      const geoRing = ring(
         [
            [u0, v0],
            [u1, v0],
            [u1, v1],
            [u0, v1],
         ],
         corners
      );
      const poly = turf.polygon([geoRing]);
      const area = turf.area(poly) * c.fill;
      const center = imageToGeo([(u0 + u1) / 2, (v0 + v1) / 2], corners);

      let kind: ChangeKind = 'other';
      let title = 'Site change';
      let detail = `About ${fmtM2(area)} looks different from the earlier flight.`;

      const blocked = paths.find((p) => p.corridor && turf.booleanIntersects(p.corridor, poly));
      const zone = zones.find((z) => turf.booleanPointInPolygon(turf.point(center), z.poly));
      if (blocked) {
         kind = 'blocked_access';
         title = 'Access path blocked';
         detail = `Something new stands on ${blocked.path.name}, which needs ${blocked.path.widthM} m clear.`;
      } else if (zone?.zone.kind === 'earthworks') {
         kind = 'excavation';
         title = 'Excavation';
         detail = `Ground has been dug or reshaped in ${zone.zone.name}, about ${fmtM2(area)}.`;
      } else if (zone?.zone.kind === 'storage') {
         const added = c.textureDelta >= 0;
         kind = added ? 'new_materials' : 'materials_removed';
         title = added ? 'New materials stored' : 'Materials removed';
         detail = `${added ? 'New stock' : 'Stock cleared'} in ${zone.zone.name}, about ${fmtM2(area)}.`;
      }
      return { ...c, kind, title, detail, ring: geoRing, center, areaM2: area };
   });
}

export function accessPathFeatures(corners: ImageCorners): GeoJSON.Feature[] {
   return accessPaths.map((p) => ({
      type: 'Feature',
      properties: { label: p.name },
      geometry: { type: 'LineString', coordinates: p.points.map((pt) => imageToGeo(pt, corners)) },
   }));
}
