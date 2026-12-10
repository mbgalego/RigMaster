/**
 * Pure, declarative geography, landmass, elevation, and offshore island geometry
 * configuration for RigWorld (`WorldTerrain` & `FerrySystem`).
 *
 * Kept free of Phaser/DOM imports so landmass bounds and island metadata are shared
 * as a single source of truth across terrain generation, ferry routing, and Node tests.
 */

export type GeographyBiome = 'temperate' | 'alpine' | 'snow' | 'desert' | 'savanna';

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
    /** Massive continental expansion + Northern Mountain Continent + 5 offshore islands + Irregular East Continent (~278.5 km × 196.6 km). */
    worldMinX: -16384,
    worldMinY: -131072,
    worldW: 262144,
    worldH: 65536,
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
    /** East Connector Isthmus linking Original Island [0..13824] cleanly into the Central Mato/Floresta continent (x >= 34500), well north of dunes_island. */
    eastBridge: {
      northCorridor: { ax: 12400, ay: 1400, bx: 36500, by: 800, radius: 2450 } satisfies CapsuleShape,
      southCorridor: { ax: 12400, ay: 8000, bx: 36500, by: 8400, radius: 2450 } satisfies CapsuleShape,
      centerFill: { ax: 13600, ay: 4700, bx: 36500, by: 4700, radius: 4200 } satisfies CapsuleShape,
      smoothK: 900,
      unionK: 680,
    },
    /** Massive Central Mato, Dense Forest, Serra & Open-Pit Quarry Continent (~4.2 × 10^9 px^2). */
    forestContinent: {
      minX: 34500,
      maxX: 118000,
      minY: -23000,
      maxY: 24000,
      cornerMargin: 4400,
      cornerFactor: 0.36,
      nwCape: { cx: 45500, cy: -22500, rx: 9500, ry: 5200 } satisfies EllipseShape,
      swCape: { cx: 46500, cy: 23000, rx: 9500, ry: 5200 } satisfies EllipseShape,
      eastCapeNorth: { cx: 119200, cy: -5500, rx: 5800, ry: 9600 } satisfies EllipseShape,
      eastCapeSouth: { cx: 119800, cy: 10500, rx: 5600, ry: 8800 } satisfies EllipseShape,
      smoothK: 1400,
      unionK: 950,
    },
    /** Far North Arctic Snow Continent (strictly north of Forest/Mato, y < -22000 down to -58000). */
    snowMass: {
      core: { cx: 76500, cy: -41500, rx: 32500, ry: 15800 } satisfies EllipseShape,
      northCape: { cx: 88000, cy: -47500, rx: 19500, ry: 10500 } satisfies EllipseShape,
      westFjordHead: { cx: 52400, cy: -40000, rx: 8400, ry: 11200 } satisfies EllipseShape,
      southBridge: { ax: 45500, ay: -22200, bx: 103000, by: -22200, radius: 5200 } satisfies CapsuleShape,
      quayNose: { ax: 45200, ay: -40000, bx: 42350, by: -40000, radius: 440 } satisfies CapsuleShape,
      primarySmoothK: 1600,
      lobeSmoothK: 1200,
      quaySmoothK: 340,
      unionK: 1100,
    },
    /** Far South Desert Continent (strictly south of Forest/Mato, y > +23500 down to +58000). */
    desertMass: {
      core: { cx: 76500, cy: 42500, rx: 32500, ry: 15800 } satisfies EllipseShape,
      southCape: { cx: 88000, cy: 47800, rx: 19500, ry: 10500 } satisfies EllipseShape,
      westFjordHead: { cx: 52400, cy: 40000, rx: 8400, ry: 11200 } satisfies EllipseShape,
      northBridge: { ax: 45500, ay: 23200, bx: 103000, by: 23200, radius: 5200 } satisfies CapsuleShape,
      quayNose: { ax: 45200, ay: 40000, bx: 42350, by: 40000, radius: 440 } satisfies CapsuleShape,
      primarySmoothK: 1600,
      lobeSmoothK: 1200,
      quaySmoothK: 340,
      unionK: 1100,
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
    outerEdgeGuard: {
      fadeStart: 1200,
      fadeEnd: 240,
      depthPenalty: 1400,
    },
    /** Irregular Eastern Archipelago-Continent (x ~ 130k..252k), sculpted with deep bays, capes & peninsulas. */
    eastIrregularLand: {
      ellipses: [
        { cx: 141500, cy: 2000, rx: 11500, ry: 15500 },    // West Gateway Peninsula (bridgeheads)
        { cx: 162000, cy: -15500, rx: 16500, ry: 11200 },  // Chemical Plant Peninsula
        { cx: 184500, cy: -28500, rx: 13800, ry: 10200 },  // North Jagged Cape
        { cx: 205000, cy: -21000, rx: 9800, ry: 8200 },    // Northeast Spit
        { cx: 177000, cy: 4000, rx: 19500, ry: 12200 },    // Central Ribeira Basin
        { cx: 226000, cy: -6000, rx: 16500, ry: 12500 },   // East Cove Maritime Cape
        { cx: 241000, cy: -16000, rx: 8800, ry: 6200 },    // Far NE Rocky Spit
        { cx: 233000, cy: 11500, rx: 9200, ry: 8000 },     // Enseada Southern Hook
        { cx: 172000, cy: 24500, rx: 16500, ry: 10500 },   // West Oilfield Ridge
        { cx: 150000, cy: 26500, rx: 9200, ry: 6800 },     // SW Rocky Headland
        { cx: 204000, cy: 26500, rx: 20500, ry: 13000 },   // Southeast Oilfield Basin
        { cx: 228500, cy: 32500, rx: 11500, ry: 8200 },    // Far SE Coastal Boot
      ] as readonly EllipseShape[],
      capsules: [
        { ax: 142500, ay: -5500, bx: 157500, by: -12500, radius: 7800 }, // North Bay Isthmus
        { ax: 144500, ay: 2000, bx: 196000, by: 2500, radius: 9200 },    // Central Spine
        { ax: 192000, ay: 1000, bx: 222000, by: -5500, radius: 8400 },   // East Cove Isthmus
        { ax: 178000, ay: 8000, bx: 188000, by: 23000, radius: 7400 },   // South Pass Corridor
        { ax: 223000, ay: 1500, bx: 211000, by: 22500, radius: 6400 },   // East Bay Coastal Link
      ] as readonly CapsuleShape[],
      smoothK: 1350,
      unionK: 950,
    },
    /** Far North Mountainous Cordillera Continent connected north of the Arctic/Tundra landmass (y ~ -52k..-120k). */
    northMountainLand: {
      ellipses: [
        { cx: 84500, cy: -66500, rx: 12500, ry: 7200 },   // Tundra Pass Foothills Gateway
        { cx: 61500, cy: -84500, rx: 16500, ry: 14500 },  // Western Alpine Massif
        { cx: 83000, cy: -86500, rx: 20500, ry: 16500 },  // Central Cordillera Heart
        { cx: 80500, cy: -104500, rx: 17500, ry: 12500 }, // High Summit Crown (cordilheira HUB)
        { cx: 105500, cy: -80500, rx: 14500, ry: 11200 }, // East Jagged Ridge Peninsula
        { cx: 103000, cy: -99500, rx: 11500, ry: 8800 },  // Northeast Fjord Headland
        { cx: 56500, cy: -102500, rx: 11500, ry: 8800 },  // Northwest Fjord Headland
      ] as readonly EllipseShape[],
      capsules: [
        { ax: 88000, ay: -48500, bx: 84500, by: -65500, radius: 6400 },   // Tundra Mountain Isthmus
        { ax: 63500, ay: -84500, bx: 101500, by: -82000, radius: 9200 },  // Central E-W Cordillera Spine
        { ax: 60000, ay: -99500, bx: 100500, by: -98500, radius: 8500 },  // North High-Ridge Spine
        { ax: 82000, ay: -68000, bx: 80500, by: -102000, radius: 10200 }, // Main N-S Mountain Backbone
      ] as readonly CapsuleShape[],
      smoothK: 1450,
      unionK: 1050,
    },
    /** Far Northeast Savanna Continent connected north of East Irregular Continent (y ~ -38k..-112k, x ~ 144k..242k). */
    northEastSavannaLand: {
      ellipses: [
        { cx: 174000, cy: -67000, rx: 19500, ry: 14500 },  // South-Central Rancho Savanna Plains
        { cx: 155500, cy: -64000, rx: 10500, ry: 8500 },   // Western Baobab Peninsula
        { cx: 162000, cy: -89000, rx: 13500, ry: 10500 },  // Northwest Kopje & Plains
        { cx: 196000, cy: -74000, rx: 16500, ry: 12500 },  // Central Acacia Steppe & Waterhole Basin
        { cx: 214000, cy: -92000, rx: 18500, ry: 14000 },  // Northeast Wildlife Reserve Savanna (savana_reserva HUB)
        { cx: 229500, cy: -73500, rx: 11200, ry: 9500 },   // East Savanna Sea Cliff Cape
        { cx: 190000, cy: -102500, rx: 12500, ry: 8200 },  // Northern Horizon Savanna Ridge
      ] as readonly EllipseShape[],
      capsules: [
        { ax: 183500, ay: -29500, bx: 179500, by: -51500, radius: 7400 },  // Savanna Isthmus (from East North Cape)
        { ax: 174000, ay: -67000, bx: 212000, by: -91000, radius: 10500 }, // Main SW–NE Savanna Spine
        { ax: 163000, ay: -86000, bx: 196000, by: -76000, radius: 8200 },  // NW–Central Acacia Corridor
        { ax: 214000, ay: -86000, bx: 226000, by: -74000, radius: 7800 },  // East Cape Link
      ] as readonly CapsuleShape[],
      smoothK: 1450,
      unionK: 1020,
    },
    islets: [
      { cx: 10550, cy: -2550, rx: 640, ry: 340 },
      { cx: 11420, cy: -2050, rx: 260, ry: 190 },
      { cx: -4780, cy: 1520, rx: 310, ry: 230 },
      { cx: 36500, cy: -36500, rx: 820, ry: 480 },
      { cx: 36500, cy: 36500, rx: 820, ry: 480 },
      { cx: 124500, cy: 2000, rx: 950, ry: 520 },
      { cx: 4250, cy: 17900, rx: 360, ry: 270 },
      { cx: 128500, cy: -14000, rx: 1200, ry: 750 },
      { cx: 128000, cy: 18500, rx: 1350, ry: 820 },
      { cx: 178500, cy: -14500, rx: 1100, ry: 680 },
      { cx: 215000, cy: 12500, rx: 1050, ry: 650 },
      { cx: 247500, cy: -3500, rx: 1300, ry: 780 },
      { cx: 195000, cy: -41000, rx: 1450, ry: 880 },
      { cx: 243000, cy: 26000, rx: 1250, ry: 720 },
      { cx: 43000, cy: -91500, rx: 1350, ry: 820 },
      { cx: 120500, cy: -89500, rx: 1400, ry: 880 },
      { cx: 65500, cy: -120500, rx: 1250, ry: 740 },
      { cx: 97000, cy: -115500, rx: 1300, ry: 780 },
      { cx: 146500, cy: -80500, rx: 1150, ry: 720 },
      { cx: 237500, cy: -97500, rx: 1350, ry: 820 },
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
      /** Explicitly bounded away from east mainland & far south desert continent (> 12 km clear ocean strait). */
      bounds: { minX: 17600, maxX: 29500, minY: 17400, maxY: 27000 },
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
      maskEndX: 15200,
      /** Open-Pit Quarry Crater Rim & Terraced Basin (Pedreira Vale da Rocha) */
      quarryRim: { cx: 61500, cy: 6200, rx: 6400, ry: 5600, heightM: 300, innerEdge: 0.58, outerEdge: 1.08, smoothK: 55 } satisfies ElevationPeakSpec,
      quarryPit: { cx: 61500, cy: 6200, rx: 3600, ry: 3000, rimM: 300, floorM: 25 },
      flatQuarryYard: { cx: 57200, cy: 6200, innerR: 650, outerR: 1550, targetAltM: 215 },
      /** Central & Highland Mountain Ranges (steep grades 10-16%) */
      florestaSerra: { cx: 48000, cy: -13500, rx: 9200, ry: 7200, heightM: 275, innerEdge: 0.30, outerEdge: 1.08, smoothK: 60 } satisfies ElevationPeakSpec,
      flatFlorestaHub: { cx: 48000, cy: -13500, innerR: 1050, outerR: 2200, targetAltM: 265 },
      centralGarganta: { cx: 76000, cy: -3500, rx: 8600, ry: 6800, heightM: 345, innerEdge: 0.18, outerEdge: 1.06, smoothK: 65 } satisfies ElevationPeakSpec,
      planaltoMassif: { cx: 96000, cy: 2000, rx: 10800, ry: 8400, heightM: 405, innerEdge: 0.24, outerEdge: 1.08, smoothK: 65 } satisfies ElevationPeakSpec,
      flatPlanaltoHub: { cx: 96000, cy: 2000, innerR: 1100, outerR: 2300, targetAltM: 395 },
      /** Steep North Snow Alpine Gate & Pico Branco */
      snowBorderPass: { cx: 74000, cy: -26500, rx: 14000, ry: 6400, heightM: 365, innerEdge: 0.18, outerEdge: 1.12, smoothK: 70 } satisfies ElevationPeakSpec,
      picoBranco: { cx: 86500, cy: -46000, rx: 9600, ry: 7200, heightM: 540, innerEdge: 0.18, outerEdge: 1.12, smoothK: 75 } satisfies ElevationPeakSpec,
      snowWestPeak: { cx: 59000, cy: -42500, rx: 7400, ry: 5400, heightM: 340, innerEdge: 0.18, outerEdge: 1.08, smoothK: 65 } satisfies ElevationPeakSpec,
      /** Steep South Desert Canyon Mesas & Red Sandstone Ridges */
      mesaCentral: { cx: 64500, cy: 33500, rx: 8400, ry: 5800, heightM: 245, innerEdge: 0.30, outerEdge: 1.14, smoothK: 45 } satisfies ElevationPeakSpec,
      mesaEast: { cx: 88500, cy: 38500, rx: 8800, ry: 5800, heightM: 265, innerEdge: 0.44, outerEdge: 1.00, smoothK: 45 } satisfies ElevationPeakSpec,
      mesaSouth: { cx: 78500, cy: 50500, rx: 7600, ry: 4600, heightM: 225, innerEdge: 0.42, outerEdge: 1.00, smoothK: 45 } satisfies ElevationPeakSpec,
      /** Operational flat valleys (Arctic Base, Glacial Lake, Desert Oasis) */
      flatArctic: { cx: 74000, cy: -43000, innerR: 1250, outerR: 2700 },
      flatLake: { cx: 70000, cy: -38500, rx: 4100, ry: 2150, innerEdge: 0.80, outerEdge: 1.18 },
      flatOasis: { cx: 74000, cy: 44000, innerR: 1250, outerR: 2800 },
    },
    eastIrregular: {
      maskStartX: 129500,
      maskEndX: 133500,
      peaks: [
        { cx: 186000, cy: -30500, rx: 9800, ry: 6400, heightM: 280, innerEdge: 0.22, outerEdge: 1.08, smoothK: 55 },
        { cx: 198500, cy: -8500, rx: 6200, ry: 4200, heightM: 185, innerEdge: 0.20, outerEdge: 1.06, smoothK: 45 },
        { cx: 217500, cy: 34500, rx: 9500, ry: 5800, heightM: 195, innerEdge: 0.26, outerEdge: 1.06, smoothK: 50 },
      ] as readonly ElevationPeakSpec[],
      flatZones: [
        { cx: 162000, cy: -14500, innerR: 1600, outerR: 3200 }, // HUB Fábrica Química
        { cx: 204000, cy: 26500, innerR: 2200, outerR: 4200 },  // HUB Poços de Petróleo
        { cx: 225000, cy: -5500, innerR: 1700, outerR: 3400 },  // HUB Terminal da Enseada
        { cx: 178000, cy: 3500, innerR: 1700, outerR: 3400 },   // HUB Entreposto da Ribeira
        { cx: 141500, cy: 2000, innerR: 1400, outerR: 2800 },   // Vila da Ponte
        { cx: 153000, cy: -10500, innerR: 1300, outerR: 2600 }, // Vila do Pinhal Norte
        { cx: 170000, cy: 3500, innerR: 1300, outerR: 2600 },   // Vila Central da Ribeira
        { cx: 198000, cy: -2500, innerR: 1300, outerR: 2600 },  // Aldeia da Serra Leste
        { cx: 186000, cy: 21500, innerR: 1300, outerR: 2600 },  // Vila dos Poços
      ],
    },
    northMountain: {
      maskStartY: -54500,
      maskEndY: -59500,
      midShelf: { cx: 82500, cy: -79000, rx: 17500, ry: 11800, heightM: 325, innerEdge: 0.62, outerEdge: 1.04, smoothK: 55 } satisfies ElevationPeakSpec,
      cordilheiraPlateau: { cx: 80500, cy: -96500, rx: 14500, ry: 10200, heightM: 540, innerEdge: 0.66, outerEdge: 1.02, smoothK: 55 } satisfies ElevationPeakSpec,
      westShelf: { cx: 61500, cy: -85500, rx: 12000, ry: 9200, heightM: 350, innerEdge: 0.56, outerEdge: 1.04, smoothK: 55 } satisfies ElevationPeakSpec,
      eastShelf: { cx: 103500, cy: -83500, rx: 11200, ry: 8500, heightM: 330, innerEdge: 0.52, outerEdge: 1.04, smoothK: 55 } satisfies ElevationPeakSpec,
      summitMassif: { cx: 81500, cy: -108500, rx: 5600, ry: 4600, heightM: 720, innerEdge: 0.36, outerEdge: 1.04, smoothK: 60 } satisfies ElevationPeakSpec,
      peaks: [
        { cx: 53000, cy: -78000, rx: 6600, ry: 5200, heightM: 760, innerEdge: 0.14, outerEdge: 1.02, smoothK: 60 },
        { cx: 65000, cy: -94000, rx: 6400, ry: 5200, heightM: 810, innerEdge: 0.14, outerEdge: 1.02, smoothK: 60 },
        { cx: 70000, cy: -74500, rx: 5800, ry: 4600, heightM: 690, innerEdge: 0.14, outerEdge: 1.02, smoothK: 55 },
        { cx: 93500, cy: -76000, rx: 6800, ry: 5400, heightM: 750, innerEdge: 0.14, outerEdge: 1.02, smoothK: 60 },
        { cx: 109500, cy: -79500, rx: 6800, ry: 5400, heightM: 740, innerEdge: 0.16, outerEdge: 1.02, smoothK: 60 },
        { cx: 98500, cy: -94500, rx: 6600, ry: 5200, heightM: 830, innerEdge: 0.15, outerEdge: 1.02, smoothK: 60 },
        { cx: 70000, cy: -107500, rx: 6800, ry: 4800, heightM: 870, innerEdge: 0.14, outerEdge: 1.02, smoothK: 65 },
        { cx: 93000, cy: -107500, rx: 6800, ry: 4800, heightM: 890, innerEdge: 0.14, outerEdge: 1.02, smoothK: 65 },
        { cx: 57500, cy: -102500, rx: 6400, ry: 4800, heightM: 720, innerEdge: 0.14, outerEdge: 1.02, smoothK: 60 },
        { cx: 104500, cy: -99000, rx: 6200, ry: 4800, heightM: 710, innerEdge: 0.14, outerEdge: 1.02, smoothK: 60 },
      ] as readonly ElevationPeakSpec[],
      flatZones: [
        { cx: 80500, cy: -96500, innerR: 1550, outerR: 3000, targetAltM: 540 }, // HUB Observatório da Cordilheira Norte
        { cx: 60500, cy: -86500, innerR: 950, outerR: 1950, targetAltM: 340 },  // Posto Alpino Oeste
        { cx: 81500, cy: -108500, innerR: 850, outerR: 1850, targetAltM: 720 }, // Miradouro do Glaciar (Cume Norte)
        { cx: 85000, cy: -65000, innerR: 1050, outerR: 2300, targetAltM: 110 }, // Passo da Tundra (Entrada das Serpentinas)
      ],
    },
    eastSavanna: {
      maskStartX: 140000,
      maskEndX: 148000,
      maskStartY: -39500,
      maskEndY: -47500,
      peaks: [
        { cx: 193500, cy: -69500, rx: 5600, ry: 4200, heightM: 185, innerEdge: 0.42, outerEdge: 1.02, smoothK: 48 },
        { cx: 162500, cy: -88500, rx: 6200, ry: 4600, heightM: 165, innerEdge: 0.36, outerEdge: 1.04, smoothK: 48 },
        { cx: 226500, cy: -74500, rx: 5200, ry: 3900, heightM: 210, innerEdge: 0.40, outerEdge: 1.02, smoothK: 48 },
        { cx: 191000, cy: -101000, rx: 5800, ry: 4100, heightM: 225, innerEdge: 0.38, outerEdge: 1.02, smoothK: 50 },
      ] as readonly ElevationPeakSpec[],
      flatZones: [
        { cx: 174000, cy: -68000, innerR: 1900, outerR: 3800, targetAltM: 28 },  // HUB Rancho Pecuário da Savana
        { cx: 212000, cy: -92000, innerR: 1900, outerR: 3800, targetAltM: 64 },  // HUB Entreposto Savana Norte / Reserva
        { cx: 184000, cy: -52000, innerR: 1300, outerR: 2600, targetAltM: 18 },  // Vila da Acácia (pass-through)
        { cx: 195500, cy: -80500, innerR: 1500, outerR: 2900, targetAltM: 12 },  // Lagoa / Charco da Savana
      ],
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
