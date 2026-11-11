// Simulated transport data for each module: physical load dimensions, the
// installation sequence at the site and the unloading slot the truck must hit.

export interface LoadProfile {
   lengthM: number;
   widthM: number;
   heightM: number;
   weightT: number;
}

export interface ModuleTransport {
   load: LoadProfile;
   /** Installation order at the site (1 = first to be lifted in). */
   sequence: number;
   /** Start of the site unloading slot, minutes after midnight. */
   slotStartMin: number;
   /** Simulated drift of this truck's ETA against its slot (convoy view). */
   driftMin: number;
}

export const TRAILER = {
   name: 'Low-loader semi-trailer',
   deckHeightM: 0.9,
   tareT: 16.5,
   lengthM: 16.5,
};

export const SLOT_LENGTH_MIN = 45;
export const UNLOAD_MIN = 35;

export const moduleTransport: Record<string, ModuleTransport> = {
   PREFAB: {
      load: { lengthM: 7.2, widthM: 2.6, heightM: 3.3, weightT: 5.5 },
      sequence: 1,
      slotStartMin: 9 * 60,
      driftMin: 5,
   },
   HYBRID: {
      load: { lengthM: 8.4, widthM: 3.0, heightM: 1.8, weightT: 11 },
      sequence: 2,
      slotStartMin: 9 * 60 + 45,
      driftMin: 40,
   },
   DESIGN: {
      load: { lengthM: 6.0, widthM: 3.2, heightM: 3.0, weightT: 8 },
      sequence: 3,
      slotStartMin: 10 * 60 + 30,
      driftMin: -5,
   },
   COMPLIANCE: {
      load: { lengthM: 3.0, widthM: 3.0, heightM: 3.5, weightT: 9.5 },
      sequence: 4,
      slotStartMin: 11 * 60 + 15,
      driftMin: 0,
   },
   SUPPLY: {
      load: { lengthM: 5.0, widthM: 2.9, heightM: 3.4, weightT: 12 },
      sequence: 5,
      slotStartMin: 12 * 60,
      driftMin: 65,
   },
   STEEL: {
      load: { lengthM: 14.0, widthM: 2.5, heightM: 1.4, weightT: 16 },
      sequence: 6,
      slotStartMin: 12 * 60 + 45,
      driftMin: 0,
   },
   BLOKK: {
      load: { lengthM: 3.4, widthM: 2.5, heightM: 2.6, weightT: 4.2 },
      sequence: 7,
      slotStartMin: 13 * 60 + 30,
      driftMin: 10,
   },
   VOLUMETRIC: {
      load: { lengthM: 12.0, widthM: 4.2, heightM: 3.4, weightT: 18.5 },
      sequence: 8,
      slotStartMin: 14 * 60 + 15,
      driftMin: 0,
   },
   TIMBER: {
      load: { lengthM: 9.0, widthM: 2.9, heightM: 3.1, weightT: 7.5 },
      sequence: 9,
      slotStartMin: 15 * 60,
      driftMin: 50,
   },
   SUSTAINABILITY: {
      load: { lengthM: 9.0, widthM: 3.3, heightM: 2.2, weightT: 4 },
      sequence: 10,
      slotStartMin: 15 * 60 + 45,
      driftMin: 0,
   },
   TECH: {
      load: { lengthM: 8, widthM: 3.1, heightM: 3.2, weightT: 10 },
      sequence: 11,
      slotStartMin: 990,
      driftMin: 20,
   },
   RESEARCH: {
      load: { lengthM: 6.5, widthM: 2.8, heightM: 2.9, weightT: 6.5 },
      sequence: 12,
      slotStartMin: 1035,
      driftMin: 0,
   },
   MODSTEEL: {
      load: { lengthM: 10, widthM: 3.6, heightM: 3.2, weightT: 14 },
      sequence: 13,
      slotStartMin: 1080,
      driftMin: 0,
   },
   CONCRETE: {
      load: { lengthM: 6, widthM: 3, heightM: 3.5, weightT: 26 },
      sequence: 14,
      slotStartMin: 1125,
      driftMin: 0,
   },
   QUALITY: {
      load: { lengthM: 13, widthM: 3.4, heightM: 3, weightT: 3.8 },
      sequence: 15,
      slotStartMin: 1170,
      driftMin: 0,
   },
   ASSEMBLY: {
      load: { lengthM: 4.5, widthM: 2.8, heightM: 1.6, weightT: 3.2 },
      sequence: 16,
      slotStartMin: 1215,
      driftMin: 0,
   },
   INNOVATION: {
      load: { lengthM: 7, widthM: 3.6, heightM: 3.4, weightT: 13 },
      sequence: 17,
      slotStartMin: 1260,
      driftMin: 0,
   },
};

const FALLBACK: ModuleTransport = {
   load: { lengthM: 6, widthM: 3, heightM: 3, weightT: 8 },
   sequence: 99,
   slotStartMin: 14 * 60,
   driftMin: 0,
};

export function getModuleTransport(moduleId: string): ModuleTransport {
   return moduleTransport[moduleId] ?? FALLBACK;
}

export function totalHeightM(load: LoadProfile): number {
   return Math.round((load.heightM + TRAILER.deckHeightM) * 10) / 10;
}

export function grossWeightT(load: LoadProfile): number {
   return Math.round((load.weightT + TRAILER.tareT) * 10) / 10;
}
