// Drone surveys of the construction site and the site zoning used to explain
// what a change between two flights means.

export type LngLat = [number, number];
/** Image corners on the map: top-left, top-right, bottom-right, bottom-left. */
export type ImageCorners = [LngLat, LngLat, LngLat, LngLat];

export interface DroneFlight {
   id: 'today' | 'yesterday';
   label: string;
   /** Days before the current date the flight was flown. */
   daysAgo: number;
   time: string;
   url: string;
   /** Sun elevation at flight time, from the flight log. Used for shadow heights. */
   sunElevationDeg: number;
}

export const flights: Record<'today' | 'yesterday', DroneFlight> = {
   today: {
      id: 'today',
      label: 'Today',
      daysAgo: 0,
      time: '09:40',
      url: '/images/gem-site-edited.png',
      sunElevationDeg: 38,
   },
   yesterday: {
      id: 'yesterday',
      label: 'Yesterday',
      daysAgo: 1,
      time: '14:05',
      // Stand-in generated from today's capture. Replace with the real earlier flight.
      url: '/images/gem-site-yesterday.png',
      sunElevationDeg: 41,
   },
};

export const INITIAL_IMAGE_CORNERS: ImageCorners = [
   [23.150767864585703, 63.83372427215869],
   [23.141907222054897, 63.83451161053216],
   [23.141947766074935, 63.83233643949737],
   [23.148589037421317, 63.83175897310815],
];

/** A point in the drone image, as a share of its width and height (0..1). */
export type ImagePoint = [number, number];

export interface AccessPath {
   id: string;
   name: string;
   points: ImagePoint[];
   /** Clear width the path needs, metres. */
   widthM: number;
}

export const accessPaths: AccessPath[] = [
   {
      id: 'north-haul',
      name: 'North haul road to east gate',
      points: [
         [0.03, 0.15],
         [0.45, 0.14],
         [0.76, 0.12],
         [0.8, 0.13],
         [0.9, 0.15],
         [0.97, 0.2],
      ],
      widthM: 8,
   },
];

export interface SiteZone {
   id: string;
   name: string;
   kind: 'storage' | 'earthworks';
   polygon: ImagePoint[];
}

export const siteZones: SiteZone[] = [
   {
      id: 'laydown-north',
      name: 'North laydown yard',
      kind: 'storage',
      polygon: [
         [0.08, 0],
         [0.8, 0],
         [0.8, 0.105],
         [0.08, 0.105],
      ],
   },
   {
      id: 'laydown-east',
      name: 'East storage strip',
      kind: 'storage',
      polygon: [
         [0.78, 0.5],
         [0.95, 0.5],
         [0.95, 0.9],
         [0.78, 0.9],
      ],
   },
   {
      id: 'pit-west',
      name: 'West pit',
      kind: 'earthworks',
      polygon: [
         [0.04, 0.2],
         [0.3, 0.2],
         [0.3, 0.62],
         [0.04, 0.62],
      ],
   },
   {
      id: 'pit-south',
      name: 'South foundations',
      kind: 'earthworks',
      polygon: [
         [0.36, 0.58],
         [0.8, 0.58],
         [0.8, 0.92],
         [0.36, 0.92],
      ],
   },
];
