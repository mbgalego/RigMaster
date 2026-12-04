/**
 * Pure, declarative geography, landmass, elevation, and offshore island geometry
 * configuration for RigWorld (`WorldTerrain` & `FerrySystem`).
 *
 * Kept free of Phaser/DOM imports so landmass bounds and island metadata are shared
 * as a single source of truth across terrain generation, ferry routing, and Node tests.
 */

export type GeographyBiome = 'temperate' | 'alpine' | 'snow' | 'desert';

export type OffshoreIslandKey =
  | 'atlantic_island'
  | 'frost_island'
  | 'dunes_island'
  | 'emerald_island'
  | 'south_island';

export interface EllipseShape {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface CapsuleShape {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  radius: number;
}

export interface IslandBoundingBox {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
}

export interface ElevationPeakSpec {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  heightM: number;
  innerEdge: number;
  outerEdge: number;
  smoothK: number;
}

export interface OffshoreIslandSpec {
  id: OffshoreIslandKey;
  name: string;
  defaultBiome: GeographyBiome;
  /** Disjoint world-space bounding box used for fast biome, region, and landmass classification. */
  bounds: IslandBoundingBox;
  core: EllipseShape;
  cape?: EllipseShape;
  capeSmoothK?: number;
  quayNose: CapsuleShape;
  quaySmoothK: number;
}

export const WORLD_GEOGRAPHY_CONFIG = {
  bounds: {
    /** Original RigWorld island dimensions (kept intact so existing hubs stay 100% preserved). */
    origW: 13824,
    origH: 10240,
    /** Expanded archipelago continent + 5 offshore islands bounds. */
    worldMinX: -15360,
    worldMinY: -15360,
    worldW: 34816,
    worldH: 29696,
  },
  shoreThresholds: {
    waterBelow: 40,
    beachBelow: 130,
  },
  /** Maps metres-per-world-pixel to realistic highway grade (m/m). */
  alpineGradeScale: 0.42,
  mainland: {
    origCornerMargin: 900,
    origCornerFactor: 0.35,
    nwMassif: {
      core: { cx: -2950, cy: -2050, rx: 2550, ry: 2450 } satisfies EllipseShape,
      summitCape: { cx: -3520, cy: -3080, rx: 1980, ry: 1520 } satisfies EllipseShape,
      serraria: { cx: -2450, cy: -350, rx: 1850, ry: 1380 } satisfies EllipseShape,
      smoothK: 380,
      unionK: 480,
    },
    northFoothills: {
      ridgeW: { ax: -1650, ay: -2300, bx: 2750, by: -1850, radius: 1460 } satisfies CapsuleShape,
      ridgeE: { ax: 2750, ay: -1850, bx: 7450, by: -680, radius: 1280 } satisfies CapsuleShape,
      neck: { ax: -900, ay: -450, bx: 3456, by: -150, radius: 950 } satisfies CapsuleShape,
      ridgeSmoothK: 360,
      neckSmoothK: 340,
      unionK: 440,
    },
    westFoothills: {
      upper: { ax: -2250, ay: -200, bx: -1950, by: 2950, radius: 1380 } satisfies CapsuleShape,
      neck: { ax: -1250, ay: 1200, bx: 350, by: 3072, radius: 1180 } satisfies CapsuleShape,
      lower: { ax: -1950, ay: 2950, bx: -1050, by: 6550, radius: 1180 } satisfies CapsuleShape,
      join: { ax: -1050, ay: 6550, bx: 520, by: 7168, radius: 920 } satisfies CapsuleShape,
      smoothK: 360,
      unionK: 440,
    },
    snowMass: {
      core: { cx: 22400, cy: -400, rx: 8200, ry: 4600 } satisfies EllipseShape,
      northCape: { cx: 24600, cy: -2400, rx: 5600, ry: 2900 } satisfies EllipseShape,
      join: { ax: 12600, ay: 1400, bx: 17400, by: 1100, radius: 2600 } satisfies CapsuleShape,
      southLobe: { cx: 19800, cy: 1850, rx: 5400, ry: 2250 } satisfies EllipseShape,
      primarySmoothK: 520,
      lobeSmoothK: 480,
      unionK: 560,
    },
    desertMass: {
      core: { cx: 22400, cy: 9900, rx: 8200, ry: 4500 } satisfies EllipseShape,
      southCape: { cx: 24400, cy: 11800, rx: 5600, ry: 2700 } satisfies EllipseShape,
      join: { ax: 12600, ay: 7900, bx: 17400, by: 8200, radius: 2500 } satisfies CapsuleShape,
      northLobe: { cx: 20000, cy: 7400, rx: 5200, ry: 2100 } satisfies EllipseShape,
      primarySmoothK: 520,
      lobeSmoothK: 480,
      unionK: 560,
    },
    eastPass: {
      capsule: { ax: 15800, ay: 2400, bx: 15800, by: 7200, radius: 2200 } satisfies CapsuleShape,
      unionK: 480,
    },
    downtown: {
      minX: 1950,
      maxX: 11850,
      minY: 9850,
      maxY: 16950,
      cornerMargin: 720,
      cornerFactor: 0.34,
      batterySouth: { cx: 6850, cy: 16650, rx: 4100, ry: 1080 } satisfies EllipseShape,
      neck: { ax: 3200, ay: 10200, bx: 10200, by: 10200, radius: 1320 } satisfies CapsuleShape,
      smoothK: 420,
      unionK: 460,
    },
    easternFjord: {
      minX: 18400,
      minY: 3400,
      maxY: 6400,
      capsule: { ax: 19400, ay: 4850, bx: 31600, by: 4850, radius: 860 } satisfies CapsuleShape,
      carveMultiplier: 1.45,
    },
    outerEdgeGuard: {
      fadeStart: 520,
      fadeEnd: 140,
      depthPenalty: 1100,
    },
    islets: [
      { cx: 10550, cy: -2550, rx: 640, ry: 340 },
      { cx: 11420, cy: -2050, rx: 260, ry: 190 },
      { cx: -4780, cy: 1520, rx: 310, ry: 230 },
      { cx: 29400, cy: -4550, rx: 520, ry: 310 },
      { cx: 25400, cy: 4850, rx: 360, ry: 210 },
      { cx: 29400, cy: 13800, rx: 540, ry: 300 },
      { cx: 4250, cy: 17900, rx: 360, ry: 270 },
    ] as readonly EllipseShape[],
  },
  offshoreIslands: {
    atlantic_island: {
      id: 'atlantic_island',
      name: 'Ilha Atlântica',
      defaultBiome: 'temperate',
      bounds: { minX: -5200, maxX: 900, minY: 11200, maxY: 17600 },
      core: { cx: -2250, cy: 14400, rx: 1980, ry: 1620 },
      quayNose: { ax: -1100, ay: 14400, bx: -340, by: 14400, radius: 320 },
      quaySmoothK: 280,
    },
    frost_island: {
      id: 'frost_island',
      name: 'Ilha Glacial',
      defaultBiome: 'snow',
      bounds: { minX: 3600, maxX: 14800, maxY: -6600 },
      core: { cx: 8900, cy: -11200, rx: 3750, ry: 2950 },
      cape: { cx: 11700, cy: -11400, rx: 1550, ry: 1300 },
      capeSmoothK: 420,
      quayNose: { ax: 8900, ay: -8600, bx: 8900, by: -7920, radius: 360 },
      quaySmoothK: 320,
    },
    dunes_island: {
      id: 'dunes_island',
      name: 'Ilha do Saara',
      defaultBiome: 'desert',
      bounds: { minX: 17600, minY: 17400 },
      core: { cx: 23500, cy: 22100, rx: 3850, ry: 2950 },
      cape: { cx: 20500, cy: 22450, rx: 1550, ry: 1300 },
      capeSmoothK: 420,
      quayNose: { ax: 23500, ay: 19500, bx: 23500, by: 18820, radius: 360 },
      quaySmoothK: 320,
    },
    emerald_island: {
      id: 'emerald_island',
      name: 'Ilha Esmeralda',
      defaultBiome: 'temperate',
      bounds: { maxX: -5600, minY: 400, maxY: 9400 },
      core: { cx: -10550, cy: 4900, rx: 3750, ry: 3000 },
      cape: { cx: -11450, cy: 2650, rx: 1600, ry: 1250 },
      capeSmoothK: 420,
      quayNose: { ax: -7300, ay: 4900, bx: -6620, by: 4900, radius: 360 },
      quaySmoothK: 320,
    },
    south_island: {
      id: 'south_island',
      name: 'Ilha Sul',
      defaultBiome: 'temperate',
      bounds: { minX: 1000, maxX: 13000, minY: 20200 },
      core: { cx: 6300, cy: 25250, rx: 3850, ry: 2950 },
      cape: { cx: 9150, cy: 25450, rx: 1550, ry: 1250 },
      capeSmoothK: 420,
      quayNose: { ax: 6300, ay: 22650, bx: 6300, by: 21970, radius: 360 },
      quaySmoothK: 320,
    },
  } as Record<OffshoreIslandKey, OffshoreIslandSpec>,
  islandSubRegions: {
    frost_island: {
      polarHarbor: { centerX: 8900, minY: -8900, halfWidthX: 1100 },
      glacialLake: {
        cx: 10300,
        cy: -11800,
        rx: 1600,
        ry: 980,
        noiseScale: 0.0015,
        noiseSaltX: 13,
        noiseSaltY: 29,
        noiseAmp: 0.24,
      },
      highGlacialAltM: 210,
    },
    dunes_island: {
      oasis: {
        cx: 24500,
        cy: 22700,
        radius: 1150,
        noiseScale: 0.0017,
        noiseSaltX: 7,
        noiseSaltY: 41,
        noiseAmp: 260,
      },
      mesaAltM: 55,
      canyonNoiseThreshold: 0.64,
      desertPort: { centerX: 23500, maxY: 19900, halfWidthX: 1150 },
    },
    emerald_island: {
      basaltCrestAltM: 220,
      alpineForestAltM: 55,
      harbor: { minX: -8100, centerY: 4900, halfHeightY: 1200 },
      forestPatchThreshold: 0.45,
    },
    south_island: {
      northPort: { centerX: 6300, maxY: 23400, halfWidthX: 1500 },
      industrialCape: { minX: 8000, minY: 24000, maxY: 26800 },
      urbanTown: { minX: 4600, maxX: 7600, minY: 23600, maxY: 25800 },
      farmlandValley: { minY: 25800, minX: 3800, maxX: 8400 },
      forestPatchThreshold: 0.56,
    },
    atlantic_island: {
      harborQuay: { minX: -960, minY: 13700, maxY: 15100 },
      lighthouseCape: { maxX: -3050, minY: 13600, maxY: 15200 },
      forestPatchThreshold: 0.54,
    },
  },
  elevation: {
    /** Offshore island elevation profiles & operational flattening circles/ellipses. */
    islandProfiles: {
      frost_island: {
        peak: { cx: 6750, cy: -11600, rx: 1850, ry: 1450, heightM: 255, innerEdge: 0.18, outerEdge: 1.08 },
        flatHub: { cx: 8900, cy: -9600, innerR: 1000, outerR: 1850 },
        flatLake: { cx: 10300, cy: -11800, rx: 1700, ry: 1100, innerEdge: 0.8, outerEdge: 1.15 },
      },
      dunes_island: {
        mesa: { cx: 20850, cy: 22450, rx: 2050, ry: 1450, heightM: 185, innerEdge: 0.42, outerEdge: 1.04 },
        flatHub: { cx: 23500, cy: 20600, innerR: 1050, outerR: 1850 },
        flatOasis: { cx: 24500, cy: 22700, innerR: 900, outerR: 1650 },
      },
      emerald_island: {
        ridge: { cx: -11900, cy: 4950, rx: 1950, ry: 1650, heightM: 285, innerEdge: 0.22, outerEdge: 1.10 },
        flatHub: { cx: -8550, cy: 4900, innerR: 1050, outerR: 1950 },
      },
    },
    eastContinent: {
      maskStartX: 13400,
      maskEndX: 14650,
      picoBranco: { cx: 26200, cy: -2950, rx: 2900, ry: 1850, heightM: 440, innerEdge: 0.20, outerEdge: 1.12, smoothK: 50 } satisfies ElevationPeakSpec,
      snowWest: { cx: 19000, cy: -3400, rx: 2400, ry: 1450, heightM: 265, innerEdge: 0.18, outerEdge: 1.08, smoothK: 50 } satisfies ElevationPeakSpec,
      mesaEast: { cx: 26800, cy: 8000, rx: 2600, ry: 1650, heightM: 205, innerEdge: 0.45, outerEdge: 1.02, smoothK: 40 } satisfies ElevationPeakSpec,
      mesaSouth: { cx: 18600, cy: 12900, rx: 2300, ry: 1450, heightM: 175, innerEdge: 0.42, outerEdge: 1.02, smoothK: 40 } satisfies ElevationPeakSpec,
      rockyPass: { cx: 16000, cy: 4850, rx: 1650, ry: 1200, heightM: 92, innerEdge: 0.15, outerEdge: 1.05, smoothK: 30 } satisfies ElevationPeakSpec,
      flatArctic: { cx: 22600, cy: -1400, innerR: 900, outerR: 1850 },
      flatLake: { cx: 21400, cy: 1250, rx: 2650, ry: 1380, innerEdge: 0.82, outerEdge: 1.18 },
      flatOasis: { cx: 22600, cy: 10800, innerR: 950, outerR: 1950 },
    },
    serraDosVentos: {
      summit: { cx: -3350, cy: -2950, rx: 2450, ry: 1850, heightM: 640, innerEdge: 0.32, outerEdge: 1.18, smoothK: 55 } satisfies ElevationPeakSpec,
      timber: { cx: -2350, cy: -550, rx: 1380, ry: 980, heightM: 210, innerEdge: 0.42, outerEdge: 1.15, smoothK: 55 } satisfies ElevationPeakSpec,
      secondaryFormations: [
        { cx: -2300, cy: -1750, rx: 1750, ry: 1150, heightM: 390, innerEdge: 0.18, outerEdge: 1.12, smoothK: 65 },
        { cx: -2550, cy: -3920, rx: 1850, ry: 1150, heightM: 465, innerEdge: 0.12, outerEdge: 1.05, smoothK: 60 },
        { cx: -4580, cy: -2350, rx: 1350, ry: 1550, heightM: 410, innerEdge: 0.14, outerEdge: 1.05, smoothK: 55 },
        { cx: 1350, cy: -2080, rx: 2150, ry: 1220, heightM: 295, innerEdge: 0.10, outerEdge: 1.08, smoothK: 50 },
        { cx: 4350, cy: -1620, rx: 2250, ry: 1120, heightM: 195, innerEdge: 0.10, outerEdge: 1.08, smoothK: 45 },
        { cx: 6850, cy: -880, rx: 1650, ry: 860, heightM: 105, innerEdge: 0.10, outerEdge: 1.08, smoothK: 35 },
        { cx: -2050, cy: 1950, rx: 1450, ry: 1680, heightM: 185, innerEdge: 0.12, outerEdge: 1.08, smoothK: 45 },
        { cx: -1720, cy: 4450, rx: 1220, ry: 1850, heightM: 130, innerEdge: 0.12, outerEdge: 1.08, smoothK: 40 },
        { cx: -1050, cy: 6350, rx: 920, ry: 1150, heightM: 70, innerEdge: 0.12, outerEdge: 1.08, smoothK: 30 },
      ] as readonly ElevationPeakSpec[],
    },
  },
} as const;

export const OFFSHORE_ISLAND_LIST: readonly OffshoreIslandSpec[] = [
  WORLD_GEOGRAPHY_CONFIG.offshoreIslands.frost_island,
  WORLD_GEOGRAPHY_CONFIG.offshoreIslands.dunes_island,
  WORLD_GEOGRAPHY_CONFIG.offshoreIslands.south_island,
  WORLD_GEOGRAPHY_CONFIG.offshoreIslands.emerald_island,
  WORLD_GEOGRAPHY_CONFIG.offshoreIslands.atlantic_island,
];

/** Tests whether a world coordinate `(x, y)` lies strictly inside an island's bounding box. */
export function isInsideIslandBounds(x: number, y: number, bounds: IslandBoundingBox): boolean {
  if (bounds.minX !== undefined && !(x > bounds.minX)) return false;
  if (bounds.maxX !== undefined && !(x < bounds.maxX)) return false;
  if (bounds.minY !== undefined && !(y > bounds.minY)) return false;
  if (bounds.maxY !== undefined && !(y < bounds.maxY)) return false;
  return true;
}

/**
 * Returns the offshore island specification containing `(x, y)`, or `null` if on the
 * mainland / open ocean outside island zones. Shared by `WorldTerrain` and `FerrySystem`.
 */
export function getOffshoreIslandAt(x: number, y: number): OffshoreIslandSpec | null {
  for (const island of OFFSHORE_ISLAND_LIST) {
    if (isInsideIslandBounds(x, y, island.bounds)) {
      return island;
    }
  }
  return null;
}
