/**
 * Pure biome, landmass, elevation, slope, region classification, and cell color
 * subsystem for RigWorld (`WorldTerrain`).
 *
 * Kept completely free of Phaser / DOM imports so terrain geography, elevation,
 * and M3 region boundary invariants can be unit-tested directly in Node.
 */

import {
  WORLD_GEOGRAPHY_CONFIG,
  OFFSHORE_ISLAND_LIST,
  getOffshoreIslandAt,
  type CapsuleShape,
  type ElevationPeakSpec,
  type EllipseShape,
} from './WorldGeographyConfig';

export interface TerrainSlopeSample {
  /** Altitude above sea level in metres (0 = coastal plain, ~640 = summit plateau) */
  altitudeM: number;
  /** Partial derivative d(altitudeM)/dx in m / world-px */
  dhdx: number;
  /** Partial derivative d(altitudeM)/dy in m / world-px */
  dhdy: number;
  /** Steepness magnitude in percent grade (e.g. 8.5 means 8.5%) */
  slopePercent: number;
}

export type WorldBiome = 'temperate' | 'alpine' | 'snow' | 'desert' | 'savanna';

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

function linearInterp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface CoastBoundsRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Conservative union bounding boxes covering every landmass, peninsula, rocky islet,
 * and offshore archipelago island padded generously so `coastMetric(x, y)` outside all
 * rects is guaranteed strictly `< -120` (deep open ocean).
 */
const COAST_ACTIVE_BOXES: readonly CoastBoundsRect[] = (() => {
  const boxes: CoastBoundsRect[] = [];
  const TARGET_MARGIN = 700;
  const pushBox = (minX: number, maxX: number, minY: number, maxY: number) => {
    boxes.push({ minX, maxX, minY, maxY });
  };
  const pushRectPad = (minX: number, maxX: number, minY: number, maxY: number, pad = TARGET_MARGIN) => {
    pushBox(minX - pad, maxX + pad, minY - pad, maxY + pad);
  };
  const pushEllipse = (e: EllipseShape) => {
    const minR = Math.min(e.rx, e.ry);
    const padX = TARGET_MARGIN * (e.rx / minR);
    const padY = TARGET_MARGIN * (e.ry / minR);
    pushBox(e.cx - e.rx - padX, e.cx + e.rx + padX, e.cy - e.ry - padY, e.cy + e.ry + padY);
  };
  const pushCapsule = (c: CapsuleShape) => {
    const r = c.radius + TARGET_MARGIN;
    pushBox(
      Math.min(c.ax, c.bx) - r,
      Math.max(c.ax, c.bx) + r,
      Math.min(c.ay, c.by) - r,
      Math.max(c.ay, c.by) + r,
    );
  };

  const cfg = WORLD_GEOGRAPHY_CONFIG.mainland;
  const b = WORLD_GEOGRAPHY_CONFIG.bounds;
  pushRectPad(0, b.origW, 0, b.origH);

  // Macro cluster 1: Serra dos Ventos + foothills
  pushEllipse(cfg.nwMassif.core);
  pushEllipse(cfg.nwMassif.summitCape);
  pushEllipse(cfg.nwMassif.serraria);
  pushCapsule(cfg.northFoothills.ridgeW);
  pushCapsule(cfg.northFoothills.ridgeE);
  pushCapsule(cfg.northFoothills.neck);
  pushCapsule(cfg.westFoothills.upper);
  pushCapsule(cfg.westFoothills.neck);
  pushCapsule(cfg.westFoothills.lower);
  pushCapsule(cfg.westFoothills.join);

  // Macro cluster 2: East connector bridge
  pushCapsule(cfg.eastBridge.northCorridor);
  pushCapsule(cfg.eastBridge.southCorridor);
  pushCapsule(cfg.eastBridge.centerFill);

  // Macro cluster 3: Forest / Mato continent + Snow + Desert
  pushRectPad(cfg.forestContinent.minX, cfg.forestContinent.maxX, cfg.forestContinent.minY, cfg.forestContinent.maxY);
  pushEllipse(cfg.forestContinent.nwCape);
  pushEllipse(cfg.forestContinent.swCape);
  pushEllipse(cfg.forestContinent.eastCapeNorth);
  pushEllipse(cfg.forestContinent.eastCapeSouth);

  pushEllipse(cfg.snowMass.core);
  pushEllipse(cfg.snowMass.northCape);
  pushEllipse(cfg.snowMass.westFjordHead);
  pushCapsule(cfg.snowMass.southBridge);
  pushCapsule(cfg.snowMass.quayNose);

  pushEllipse(cfg.desertMass.core);
  pushEllipse(cfg.desertMass.southCape);
  pushEllipse(cfg.desertMass.westFjordHead);
  pushCapsule(cfg.desertMass.northBridge);
  pushCapsule(cfg.desertMass.quayNose);

  // Macro cluster 4: Downtown peninsula
  pushRectPad(cfg.downtown.minX, cfg.downtown.maxX, cfg.downtown.minY, cfg.downtown.maxY);
  pushEllipse(cfg.downtown.batterySouth);
  pushCapsule(cfg.downtown.neck);

  // Macro cluster 5: Eastern Irregular Continent (Fábrica Química, Ribeira, Enseada, Poços de Petróleo + 5 towns)
  for (const e of cfg.eastIrregularLand.ellipses) pushEllipse(e);
  for (const c of cfg.eastIrregularLand.capsules) pushCapsule(c);

  // Macro cluster 6: Far North Mountainous Cordillera Continent (above Tundra/Arctic)
  for (const e of cfg.northMountainLand.ellipses) pushEllipse(e);
  for (const c of cfg.northMountainLand.capsules) pushCapsule(c);

  // Macro cluster 7: Far Northeast Savanna Continent (north of East Irregular Continent)
  for (const e of cfg.northEastSavannaLand.ellipses) pushEllipse(e);
  for (const c of cfg.northEastSavannaLand.capsules) pushCapsule(c);

  for (const islet of cfg.islets) pushEllipse(islet);
  for (const island of OFFSHORE_ISLAND_LIST) {
    pushEllipse(island.core);
    if (island.cape) pushEllipse(island.cape);
    pushCapsule(island.quayNose);
  }
  return boxes;
})();

/**
 * Guaranteed deep-inland rectangles where `coastMetric(x, y) >= 1300` (well above
 * all shore, beach, and elevation coast-taper thresholds >= 720).
 */
const DEEP_LAND_BOXES: readonly CoastBoundsRect[] = (() => {
  const b = WORLD_GEOGRAPHY_CONFIG.bounds;
  const fc = WORLD_GEOGRAPHY_CONFIG.mainland.forestContinent;
  const sc = WORLD_GEOGRAPHY_CONFIG.mainland.snowMass.core;
  const dc = WORLD_GEOGRAPHY_CONFIG.mainland.desertMass.core;
  return [
    { minX: 1500, maxX: b.origW - 1500, minY: 1500, maxY: b.origH - 1500 },
    { minX: fc.minX + 3200, maxX: fc.maxX - 3200, minY: fc.minY + 3200, maxY: fc.maxY - 3200 },
    { minX: sc.cx - 18000, maxX: sc.cx + 18000, minY: sc.cy - 8800, maxY: sc.cy + 8800 },
    { minX: dc.cx - 18000, maxX: dc.cx + 18000, minY: dc.cy - 8800, maxY: dc.cy + 8800 },
    { minX: 154000, maxX: 170000, minY: -20000, maxY: -10500 },
    { minX: 167000, maxX: 187000, minY: -2000, maxY: 10000 },
    { minX: 217000, maxX: 235000, minY: -12000, maxY: 0 },
    { minX: 193000, maxX: 215000, minY: 19500, maxY: 33500 },
    { minX: 73000, maxX: 92000, minY: -107500, maxY: -76000 },
    { minX: 55000, maxX: 73000, minY: -92000, maxY: -77500 },
    { minX: 163000, maxX: 185000, minY: -75000, maxY: -59000 },
    { minX: 202000, maxX: 223000, minY: -99000, maxY: -83000 },
  ];
})();

export class WorldBiomeSystem {
  public readonly seed: number;
  /** Rects of guaranteed land (coastal hubs: port, shipyard, mountain causeways…) */
  private landPatches: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  constructor(seed = 20260111) {
    this.seed = seed;
  }

  public setLandPatches(patches: Array<{ x0: number; y0: number; x1: number; y1: number }>): void {
    this.landPatches = patches;
  }

  public getLandPatches(): ReadonlyArray<{ x0: number; y0: number; x1: number; y1: number }> {
    return this.landPatches;
  }

  // ======================================================================
  // NOISE (seeded, deterministic)
  // ======================================================================

  public hash(ix: number, iy: number): number {
    let h = ix * 374761393 + iy * 668265263 + this.seed * 2246822519;
    h = (h ^ (h >>> 13)) * 1274126177;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967295;
  }

  private smooth(t: number): number {
    return t * t * (3 - 2 * t);
  }

  public valueNoise(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = this.smooth(x - ix);
    const fy = this.smooth(y - iy);
    const a = this.hash(ix, iy);
    const b = this.hash(ix + 1, iy);
    const c = this.hash(ix, iy + 1);
    const d = this.hash(ix + 1, iy + 1);
    return linearInterp(linearInterp(a, b, fx), linearInterp(c, d, fx), fy);
  }

  public fbm(x: number, y: number, octaves = 4): number {
    let amp = 0.5;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.valueNoise(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  private ellipseMetric(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
    const nx = (x - cx) / rx;
    const ny = (y - cy) / ry;
    const d = Math.sqrt(nx * nx + ny * ny);
    return (1 - d) * Math.min(rx, ry);
  }

  private capsuleMetric(
    x: number,
    y: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    radius: number,
  ): number {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const px = x - (ax + t * dx);
    const py = y - (ay + t * dy);
    return radius - Math.sqrt(px * px + py * py);
  }

  private ellipseShapeMetric(x: number, y: number, shape: EllipseShape): number {
    return this.ellipseMetric(x, y, shape.cx, shape.cy, shape.rx, shape.ry);
  }

  private capsuleShapeMetric(x: number, y: number, shape: CapsuleShape): number {
    return this.capsuleMetric(x, y, shape.ax, shape.ay, shape.bx, shape.by, shape.radius);
  }

  private peakAltitude(x: number, y: number, peak: ElevationPeakSpec): number {
    const nx = (x - peak.cx) / peak.rx;
    const ny = (y - peak.cy) / peak.ry;
    const outer = peak.outerEdge;
    if (nx <= -outer || nx >= outer || ny <= -outer || ny >= outer) return 0;
    const dist = Math.sqrt(nx * nx + ny * ny);
    if (dist >= outer) return 0;
    return peak.heightM * (1 - smoothstep(peak.innerEdge, outer, dist));
  }

  // ======================================================================
  // LAND SHAPE (organic island + complete 360° NW Mountain Range & Foothills)
  // ======================================================================

  /**
   * Distance-to-shore metric: seamless organic union of original RigWorld [0..13824, 0..10240],
   * the complete 360° Serra dos Ventos massif, Cordilheira Norte, Costa Atlântica,
   * eastern snow/desert landmass, downtown peninsula, and 5 offshore islands.
   */
  public coastMetric(x: number, y: number): number {
    for (const p of this.landPatches) {
      if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1) return 1000;
    }
    const wiggle = (this.fbm(x * 0.0016, y * 0.0016, 3) - 0.5) * 380;
    const fineWiggle = (this.fbm(x * 0.0042 + 19, y * 0.0042 + 7, 2) - 0.5) * 120;
    const cfg = WORLD_GEOGRAPHY_CONFIG.mainland;
    const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;

    // 1. Original main island [0..ORIG_W, 0..ORIG_H]
    const dx1 = Math.min(x, bounds.origW - x);
    const dy1 = Math.min(y, bounds.origH - y);
    const d1 = Math.min(dx1, dy1);
    const cx1 = Math.max(0, cfg.origCornerMargin - dx1);
    const cy1 = Math.max(0, cfg.origCornerMargin - dy1);
    const corner1 = Math.sqrt(cx1 * cx1 + cy1 * cy1);
    const mainBase = d1 - corner1 * cfg.origCornerFactor;

    // 2. Complete Serra dos Ventos Alpine Massif
    const massifCore = this.ellipseShapeMetric(x, y, cfg.nwMassif.core);
    const massifSummitCape = this.ellipseShapeMetric(x, y, cfg.nwMassif.summitCape);
    const massifSerraria = this.ellipseShapeMetric(x, y, cfg.nwMassif.serraria);
    const nwCape = smoothMax(
      smoothMax(massifCore, massifSummitCape, cfg.nwMassif.smoothK),
      massifSerraria,
      cfg.nwMassif.smoothK,
    );

    // 3. Cordilheira Norte
    const northRidgeW = this.capsuleShapeMetric(x, y, cfg.northFoothills.ridgeW);
    const northRidgeE = this.capsuleShapeMetric(x, y, cfg.northFoothills.ridgeE);
    const northNeck = this.capsuleShapeMetric(x, y, cfg.northFoothills.neck);
    const northFoothills = smoothMax(
      smoothMax(northRidgeW, northRidgeE, cfg.northFoothills.ridgeSmoothK),
      northNeck,
      cfg.northFoothills.neckSmoothK,
    );

    // 4. Costa Atlântica Oeste
    const westUpper = this.capsuleShapeMetric(x, y, cfg.westFoothills.upper);
    const westNeck = this.capsuleShapeMetric(x, y, cfg.westFoothills.neck);
    const westLower = this.capsuleShapeMetric(x, y, cfg.westFoothills.lower);
    const westJoin = this.capsuleShapeMetric(x, y, cfg.westFoothills.join);
    const westFoothills = smoothMax(
      smoothMax(smoothMax(westUpper, westNeck, cfg.westFoothills.smoothK), westLower, cfg.westFoothills.smoothK),
      westJoin,
      cfg.westFoothills.smoothK,
    );

    // 5. East Connector Bridge (Original Island [0..13824] -> Central Forest/Mato Continent)
    const eastN = this.capsuleShapeMetric(x, y, cfg.eastBridge.northCorridor);
    const eastS = this.capsuleShapeMetric(x, y, cfg.eastBridge.southCorridor);
    const eastFill = this.capsuleShapeMetric(x, y, cfg.eastBridge.centerFill);
    const eastBridge = smoothMax(
      smoothMax(eastN, eastS, cfg.eastBridge.smoothK),
      eastFill,
      cfg.eastBridge.smoothK,
    );

    // 6. Massive Central Mato, Floresta, Serra & Pedreira Continent
    const fc = cfg.forestContinent;
    const fcCoreX = Math.min(x - fc.minX, fc.maxX - x);
    const fcCoreY = Math.min(y - fc.minY, fc.maxY - y);
    const fcRect = Math.min(fcCoreX, fcCoreY);
    const fcx = Math.max(0, fc.cornerMargin - fcCoreX);
    const fcy = Math.max(0, fc.cornerMargin - fcCoreY);
    const fcCorner = Math.sqrt(fcx * fcx + fcy * fcy);
    let forestMass = fcRect - fcCorner * fc.cornerFactor;
    forestMass = smoothMax(forestMass, this.ellipseShapeMetric(x, y, fc.nwCape), fc.smoothK);
    forestMass = smoothMax(forestMass, this.ellipseShapeMetric(x, y, fc.swCape), fc.smoothK);
    forestMass = smoothMax(forestMass, this.ellipseShapeMetric(x, y, fc.eastCapeNorth), fc.smoothK);
    forestMass = smoothMax(forestMass, this.ellipseShapeMetric(x, y, fc.eastCapeSouth), fc.smoothK);

    // 7. Far North Terras Geladas / Base Ártica (strictly north of Central Mato/Floresta)
    const snowCore = this.ellipseShapeMetric(x, y, cfg.snowMass.core);
    const snowNorthCape = this.ellipseShapeMetric(x, y, cfg.snowMass.northCape);
    const snowWestFjord = this.ellipseShapeMetric(x, y, cfg.snowMass.westFjordHead);
    const snowSouthBridge = this.capsuleShapeMetric(x, y, cfg.snowMass.southBridge);
    const snowQuay = this.capsuleShapeMetric(x, y, cfg.snowMass.quayNose);
    let snowMass = smoothMax(snowCore, snowNorthCape, cfg.snowMass.primarySmoothK);
    snowMass = smoothMax(snowMass, snowWestFjord, cfg.snowMass.lobeSmoothK);
    snowMass = smoothMax(snowMass, snowSouthBridge, cfg.snowMass.lobeSmoothK);
    snowMass = smoothMax(snowMass, snowQuay, cfg.snowMass.quaySmoothK);

    // 8. Far South Deserto Dourado / Cânion Vermelho (strictly south of Central Mato/Floresta)
    const desertCore = this.ellipseShapeMetric(x, y, cfg.desertMass.core);
    const desertSouthCape = this.ellipseShapeMetric(x, y, cfg.desertMass.southCape);
    const desertWestFjord = this.ellipseShapeMetric(x, y, cfg.desertMass.westFjordHead);
    const desertNorthBridge = this.capsuleShapeMetric(x, y, cfg.desertMass.northBridge);
    const desertQuay = this.capsuleShapeMetric(x, y, cfg.desertMass.quayNose);
    let desertMass = smoothMax(desertCore, desertSouthCape, cfg.desertMass.primarySmoothK);
    desertMass = smoothMax(desertMass, desertWestFjord, cfg.desertMass.lobeSmoothK);
    desertMass = smoothMax(desertMass, desertNorthBridge, cfg.desertMass.lobeSmoothK);
    desertMass = smoothMax(desertMass, desertQuay, cfg.desertMass.quaySmoothK);

    // 9. Southern Downtown Metropolitan Peninsula
    const dtCoreX = Math.min(x - cfg.downtown.minX, cfg.downtown.maxX - x);
    const dtCoreY = Math.min(y - cfg.downtown.minY, cfg.downtown.maxY - y);
    const dtRect = Math.min(dtCoreX, dtCoreY);
    const dtx = Math.max(0, cfg.downtown.cornerMargin - dtCoreX);
    const dty = Math.max(0, cfg.downtown.cornerMargin - dtCoreY);
    const dtCorner = Math.sqrt(dtx * dtx + dty * dty);
    const dtPeninsula = dtRect - dtCorner * cfg.downtown.cornerFactor;
    const dtBatterySouth = this.ellipseShapeMetric(x, y, cfg.downtown.batterySouth);
    const dtNeck = this.capsuleShapeMetric(x, y, cfg.downtown.neck);
    const downtownMass = smoothMax(
      smoothMax(dtPeninsula, dtBatterySouth, cfg.downtown.smoothK),
      dtNeck,
      cfg.downtown.smoothK,
    );

    // 10. Irregular Eastern Archipelago-Continent
    const ei = cfg.eastIrregularLand;
    let eastIrregularMass = -10000;
    if (x > 124000) {
      for (const e of ei.ellipses) {
        const m = this.ellipseShapeMetric(x, y, e);
        eastIrregularMass = eastIrregularMass < -9000 ? m : smoothMax(eastIrregularMass, m, ei.smoothK);
      }
      for (const c of ei.capsules) {
        const m = this.capsuleShapeMetric(x, y, c);
        eastIrregularMass = smoothMax(eastIrregularMass, m, ei.smoothK);
      }
    }

    // 10b. Far North Mountainous Cordillera Continent (north of Arctic/Tundra)
    const nm = cfg.northMountainLand;
    let northMountainMass = -10000;
    if (y < -41000 && x > 42000 && x < 126000) {
      for (const e of nm.ellipses) {
        const m = this.ellipseShapeMetric(x, y, e);
        northMountainMass = northMountainMass < -9000 ? m : smoothMax(northMountainMass, m, nm.smoothK);
      }
      for (const c of nm.capsules) {
        const m = this.capsuleShapeMetric(x, y, c);
        northMountainMass = smoothMax(northMountainMass, m, nm.smoothK);
      }
    }

    // 10c. Far Northeast Savanna Continent (north of East Irregular Continent)
    const nes = cfg.northEastSavannaLand;
    let eastSavannaMass = -10000;
    if (y < -20000 && x > 140000) {
      for (const e of nes.ellipses) {
        const m = this.ellipseShapeMetric(x, y, e);
        eastSavannaMass = eastSavannaMass < -9000 ? m : smoothMax(eastSavannaMass, m, nes.smoothK);
      }
      for (const c of nes.capsules) {
        const m = this.capsuleShapeMetric(x, y, c);
        eastSavannaMass = smoothMax(eastSavannaMass, m, nes.smoothK);
      }
    }

    let land = smoothMax(mainBase, nwCape, cfg.nwMassif.unionK);
    land = smoothMax(land, northFoothills, cfg.northFoothills.unionK);
    land = smoothMax(land, westFoothills, cfg.westFoothills.unionK);
    land = smoothMax(land, eastBridge, cfg.eastBridge.unionK);
    land = smoothMax(land, forestMass, fc.unionK);
    land = smoothMax(land, snowMass, cfg.snowMass.unionK);
    land = smoothMax(land, desertMass, cfg.desertMass.unionK);
    land = smoothMax(land, downtownMass, cfg.downtown.unionK);
    if (eastIrregularMass > -9000) {
      land = smoothMax(land, eastIrregularMass, ei.unionK);
    }
    if (northMountainMass > -9000) {
      land = smoothMax(land, northMountainMass, nm.unionK);
    }
    if (eastSavannaMass > -9000) {
      land = smoothMax(land, eastSavannaMass, nes.unionK);
    }

    // Outer-edge ocean margin guard
    const edgeX = Math.min(x - bounds.worldMinX, bounds.worldW - x);
    const edgeY = Math.min(y - bounds.worldMinY, bounds.worldH - y);
    const outerEdgeGuard =
      x < 0 || y < 0 || x > bounds.origW || y > bounds.origH
        ? smoothstep(cfg.outerEdgeGuard.fadeStart, cfg.outerEdgeGuard.fadeEnd, Math.min(edgeX, edgeY)) *
          cfg.outerEdgeGuard.depthPenalty
        : 0;

    // 9. Scenic offshore rocky islets
    let combined = land - outerEdgeGuard;
    for (const islet of cfg.islets) {
      const m = this.ellipseShapeMetric(x, y, islet);
      if (m > combined) combined = m;
    }

    // 9b-9f. All 5 Offshore Archipelago Islands (config-driven)
    for (const island of OFFSHORE_ISLAND_LIST) {
      let islandMetric = this.ellipseShapeMetric(x, y, island.core);
      if (island.cape && island.capeSmoothK !== undefined) {
        islandMetric = smoothMax(
          islandMetric,
          this.ellipseShapeMetric(x, y, island.cape),
          island.capeSmoothK,
        );
      }
      islandMetric = smoothMax(
        islandMetric,
        this.capsuleShapeMetric(x, y, island.quayNose),
        island.quaySmoothK,
      );
      if (islandMetric > combined) combined = islandMetric;
    }

    const applyFine = x < 0 || y < 0 || x > bounds.origW || y > bounds.origH;
    const eastWiggle =
      x > 126000
        ? (this.fbm(x * 0.00075 + 43, y * 0.00075 + 29, 3) - 0.5) * 950 * smoothstep(126000, 134000, x)
        : 0;
    const northFjordWiggle =
      y < -56000
        ? (this.fbm(x * 0.0008 + 61, y * 0.0008 + 13, 3) - 0.5) * 780 * smoothstep(-56000, -64000, y)
        : 0;
    return combined + wiggle + (applyFine ? fineWiggle : 0) + eastWiggle + northFjordWiggle;
  }

  /**
   * Fast coast-metric lookup for map/minimap/chunk classification: returns `-1000`
   * immediately when `(x, y)` lies strictly in open ocean far outside all landmasses
   * and islands, otherwise returns the exact `coastMetric(x, y)`.
   */
  public coastMetricFast(x: number, y: number): number {
    for (let i = 0; i < DEEP_LAND_BOXES.length; i++) {
      const box = DEEP_LAND_BOXES[i];
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
        return 2000;
      }
    }
    for (let i = 0; i < this.landPatches.length; i++) {
      const p = this.landPatches[i];
      if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1) return 1000;
    }
    for (let i = 0; i < COAST_ACTIVE_BOXES.length; i++) {
      const box = COAST_ACTIVE_BOXES[i];
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
        return this.coastMetric(x, y);
      }
    }
    return -1000;
  }

  public isWater(x: number, y: number): boolean {
    return this.coastMetric(x, y) < WORLD_GEOGRAPHY_CONFIG.shoreThresholds.waterBelow;
  }

  public isBeach(x: number, y: number): boolean {
    const m = this.coastMetric(x, y);
    return (
      m >= WORLD_GEOGRAPHY_CONFIG.shoreThresholds.waterBelow &&
      m < WORLD_GEOGRAPHY_CONFIG.shoreThresholds.beachBelow
    );
  }

  // ======================================================================
  // MOUNTAIN ELEVATION HEIGHTFIELD (Serra dos Ventos + Pico Branco + Mesas)
  // ======================================================================

  /**
   * Continuous elevation in metres:
   * - Strictly 0m across original RigWorld (50..13400, 50..10190) and Southern Downtown peninsula.
   * - Ilha Atlântica and Ilha Sul return 0m explicitly in the offshore island branch below.
   * - 640m flat summit plateau at Parque Eólico (-3350, -2950) + Serraria (210m).
   * - Pico Branco (NE Snow, ~440m) with flat Base Ártica & Frozen Glacial Lake basin (0m).
   * - Red Canyon Mesas (SE Desert, ~195m flat plateaus) with flat Oásis do Deserto (0m).
   */
  public elevationAt(x: number, y: number, knownCoastMetric?: number): number {
    // Fast-path: original RigWorld island and Southern Downtown peninsula stay flat at 0m
    if (x >= 50 && x <= 13400 && y >= 50 && y <= 19400) return 0;

    const elevCfg = WORLD_GEOGRAPHY_CONFIG.elevation;
    const island = getOffshoreIslandAt(x, y);
    if (island) {
      if (island.id === 'atlantic_island' || island.id === 'south_island') return 0;
      if (island.id === 'frost_island') {
        const { peak, flatHub, flatLake } = elevCfg.islandProfiles.frost_island;
        const px = (x - peak.cx) / peak.rx;
        const py = (y - peak.cy) / peak.ry;
        const peakDist = Math.sqrt(px * px + py * py);
        let ih = peak.heightM * (1 - smoothstep(peak.innerEdge, peak.outerEdge, peakDist));
        const hx = x - flatHub.cx;
        const hy = y - flatHub.cy;
        const hubMask = 1 - smoothstep(flatHub.innerR, flatHub.outerR, Math.sqrt(hx * hx + hy * hy));
        const lx = (x - flatLake.cx) / flatLake.rx;
        const ly = (y - flatLake.cy) / flatLake.ry;
        const lakeMask =
          1 - smoothstep(flatLake.innerEdge, flatLake.outerEdge, Math.sqrt(lx * lx + ly * ly));
        ih *= 1 - Math.max(hubMask, lakeMask);
        if (ih <= 0.2) return 0;
        const coastM = knownCoastMetric !== undefined ? knownCoastMetric : this.coastMetric(x, y);
        const coastTaper = coastM >= 520 ? 1 : smoothstep(50, 520, coastM);
        return Math.max(0, ih * coastTaper);
      }
      if (island.id === 'dunes_island') {
        const { mesa, flatHub, flatOasis } = elevCfg.islandProfiles.dunes_island;
        const mx = (x - mesa.cx) / mesa.rx;
        const my = (y - mesa.cy) / mesa.ry;
        const mesaDist = Math.sqrt(mx * mx + my * my);
        let ih = mesa.heightM * (1 - smoothstep(mesa.innerEdge, mesa.outerEdge, mesaDist));
        const hx = x - flatHub.cx;
        const hy = y - flatHub.cy;
        const hubMask = 1 - smoothstep(flatHub.innerR, flatHub.outerR, Math.sqrt(hx * hx + hy * hy));
        const ox = x - flatOasis.cx;
        const oy = y - flatOasis.cy;
        const oasisMask =
          1 - smoothstep(flatOasis.innerR, flatOasis.outerR, Math.sqrt(ox * ox + oy * oy));
        ih *= 1 - Math.max(hubMask, oasisMask);
        if (ih <= 0.2) return 0;
        const coastM = knownCoastMetric !== undefined ? knownCoastMetric : this.coastMetric(x, y);
        const coastTaper = coastM >= 520 ? 1 : smoothstep(50, 520, coastM);
        return Math.max(0, ih * coastTaper);
      }
      if (island.id === 'emerald_island') {
        const { ridge, flatHub } = elevCfg.islandProfiles.emerald_island;
        const rx = (x - ridge.cx) / ridge.rx;
        const ry = (y - ridge.cy) / ridge.ry;
        const ridgeDist = Math.sqrt(rx * rx + ry * ry);
        let ih = ridge.heightM * (1 - smoothstep(ridge.innerEdge, ridge.outerEdge, ridgeDist));
        const hx = x - flatHub.cx;
        const hy = y - flatHub.cy;
        const hubMask = 1 - smoothstep(flatHub.innerR, flatHub.outerR, Math.sqrt(hx * hx + hy * hy));
        ih *= 1 - hubMask;
        if (ih <= 0.2) return 0;
        const coastM = knownCoastMetric !== undefined ? knownCoastMetric : this.coastMetric(x, y);
        const coastTaper = coastM >= 520 ? 1 : smoothstep(50, 520, coastM);
        return Math.max(0, ih * coastTaper);
      }
    }

    // Irregular Eastern Continent Elevation (peaks, rolling ridges, flat zones for 4 HUBs & 5 towns + Savanna north)
    const eastIrreg = elevCfg.eastIrregular;
    if (x > eastIrreg.maskStartX) {
      const eastIrregMask = smoothstep(eastIrreg.maskStartX, eastIrreg.maskEndX, x);
      if (eastIrregMask <= 0.0005) return 0;

      const rollingNoise = this.fbm(x * 0.00022 + 19, y * 0.00022 + 37, 3);
      let ih = Math.max(0, (rollingNoise - 0.42) * 110);
      for (const peak of eastIrreg.peaks) {
        ih = smoothMax(ih, this.peakAltitude(x, y, peak), peak.smoothK);
      }
      let flatBlend = 0;
      for (const fz of eastIrreg.flatZones) {
        const dx = x - fz.cx;
        const dy = y - fz.cy;
        if (dx > -fz.outerR && dx < fz.outerR && dy > -fz.outerR && dy < fz.outerR) {
          const b = 1 - smoothstep(fz.innerR, fz.outerR, Math.sqrt(dx * dx + dy * dy));
          if (b > flatBlend) flatBlend = b;
        }
      }
      ih *= 1 - flatBlend;

      const savCfg = elevCfg.eastSavanna;
      if (y < savCfg.maskStartY && x > savCfg.maskStartX) {
        const savMask =
          smoothstep(savCfg.maskStartY, savCfg.maskEndY, y) *
          smoothstep(savCfg.maskStartX, savCfg.maskEndX, x);
        if (savMask > 0.0005) {
          const savPlainNoise = this.fbm(x * 0.00019 + 41, y * 0.00019 + 13, 3);
          let sh = 14 + Math.max(0, (savPlainNoise - 0.35) * 62);
          for (const peak of savCfg.peaks) {
            sh = smoothMax(sh, this.peakAltitude(x, y, peak), peak.smoothK);
          }
          for (const fz of savCfg.flatZones) {
            const dx = x - fz.cx;
            const dy = y - fz.cy;
            if (dx > -fz.outerR && dx < fz.outerR && dy > -fz.outerR && dy < fz.outerR) {
              const b = 1 - smoothstep(fz.innerR, fz.outerR, Math.sqrt(dx * dx + dy * dy));
              if (b > 0.001) {
                sh = linearInterp(sh, fz.targetAltM, b);
              }
            }
          }
          ih = linearInterp(ih, sh, savMask);
        }
      }

      if (ih <= 0.2) return 0;
      const coastM = knownCoastMetric !== undefined ? knownCoastMetric : this.coastMetric(x, y);
      const coastTaper = coastM >= 680 ? 1 : smoothstep(50, 680, coastM);
      return Math.max(0, ih * coastTaper * eastIrregMask);
    }

    // Eastern Continent Elevation (Mato/Floresta Highlands, Open-Pit Quarry, Far North Snow & Far South Desert)
    const eastCfg = elevCfg.eastContinent;
    if (x > eastCfg.maskStartX) {
      const eastMask = smoothstep(eastCfg.maskStartX, eastCfg.maskEndX, x);
      if (eastMask <= 0.0005) return 0;

      // Mountain ranges & plateaus across the massive continent
      const florestaAlt = this.peakAltitude(x, y, eastCfg.florestaSerra);
      const gargantaAlt = this.peakAltitude(x, y, eastCfg.centralGarganta);
      const planaltoAlt = this.peakAltitude(x, y, eastCfg.planaltoMassif);
      const snowPassAlt = this.peakAltitude(x, y, eastCfg.snowBorderPass);
      const picoAlt = this.peakAltitude(x, y, eastCfg.picoBranco);
      const snowWestAlt = this.peakAltitude(x, y, eastCfg.snowWestPeak);
      const quarryRimAlt = this.peakAltitude(x, y, eastCfg.quarryRim);

      // Flat-topped Desert Canyon Mesas (bounded early-exit avoids sqrt/smoothstep outside mesa footprints)
      let mesaCAlt = 0;
      let mesaCDist = 2;
      {
        const m = eastCfg.mesaCentral;
        const mcx = (x - m.cx) / m.rx;
        const mcy = (y - m.cy) / m.ry;
        if (mcx > -m.outerEdge && mcx < m.outerEdge && mcy > -m.outerEdge && mcy < m.outerEdge) {
          mesaCDist = Math.sqrt(mcx * mcx + mcy * mcy);
          if (mesaCDist < m.outerEdge) {
            mesaCAlt = m.heightM * (1 - smoothstep(m.innerEdge, m.outerEdge, mesaCDist));
          }
        }
      }

      let mesaEAlt = 0;
      let mesaEDist = 2;
      {
        const m = eastCfg.mesaEast;
        const mex = (x - m.cx) / m.rx;
        const mey = (y - m.cy) / m.ry;
        if (mex > -m.outerEdge && mex < m.outerEdge && mey > -m.outerEdge && mey < m.outerEdge) {
          mesaEDist = Math.sqrt(mex * mex + mey * mey);
          if (mesaEDist < m.outerEdge) {
            mesaEAlt = m.heightM * (1 - smoothstep(m.innerEdge, m.outerEdge, mesaEDist));
          }
        }
      }

      let mesaSAlt = 0;
      let mesaSDist = 2;
      {
        const m = eastCfg.mesaSouth;
        const msx = (x - m.cx) / m.rx;
        const msy = (y - m.cy) / m.ry;
        if (msx > -m.outerEdge && msx < m.outerEdge && msy > -m.outerEdge && msy < m.outerEdge) {
          mesaSDist = Math.sqrt(msx * msx + msy * msy);
          if (mesaSDist < m.outerEdge) {
            mesaSAlt = m.heightM * (1 - smoothstep(m.innerEdge, m.outerEdge, mesaSDist));
          }
        }
      }

      // Gentle rolling foothills across the Mato & Floresta plains (18..75m outside flat hubs/coast)
      let matoHills = 0;
      if (y > -23500 && y < 24500 && x > 32000) {
        const rollingNoise = this.fbm(x * 0.00018 + 7, y * 0.00018 + 13, 3);
        matoHills = Math.max(0, (rollingNoise - 0.38) * 145) * smoothstep(32000, 38000, x);
      }

      let eh = Math.max(matoHills, quarryRimAlt);
      eh = smoothMax(eh, florestaAlt, eastCfg.florestaSerra.smoothK);
      eh = smoothMax(eh, gargantaAlt, eastCfg.centralGarganta.smoothK);
      eh = smoothMax(eh, planaltoAlt, eastCfg.planaltoMassif.smoothK);
      eh = smoothMax(eh, snowPassAlt, eastCfg.snowBorderPass.smoothK);
      eh = smoothMax(eh, picoAlt, eastCfg.picoBranco.smoothK);
      eh = smoothMax(eh, snowWestAlt, eastCfg.snowWestPeak.smoothK);
      eh = smoothMax(eh, mesaCAlt, eastCfg.mesaCentral.smoothK);
      eh = smoothMax(eh, mesaEAlt, eastCfg.mesaEast.smoothK);
      eh = smoothMax(eh, mesaSAlt, eastCfg.mesaSouth.smoothK);

      // Open-Pit Quarry Crater ("Pedreira a Céu Aberto"): stepped/terraced excavation pit carving downward inside rim
      const qp = eastCfg.quarryPit;
      const qpx = (x - qp.cx) / qp.rx;
      const qpy = (y - qp.cy) / qp.ry;
      let pitNorm = 2;
      if (qpx > -1.12 && qpx < 1.12 && qpy > -1.12 && qpy < 1.12) {
        pitNorm = Math.sqrt(qpx * qpx + qpy * qpy);
        if (pitNorm < 1.12) {
          const pitBlend = 1 - smoothstep(0.84, 1.08, pitNorm);
          // Smooth terraced steps + steady spiral ramp grade (~10-15%) from rim (300m) down to pit floor (25m)
          const rampT = smoothstep(0.24, 0.94, pitNorm);
          const stairWave = Math.sin(rampT * Math.PI * 5) * 1.8;
          const pitTarget =
            linearInterp(qp.floorM, qp.rimM, rampT) +
            stairWave * smoothstep(0.26, 0.45, pitNorm) * (1 - smoothstep(0.82, 0.94, pitNorm));
          eh = linearInterp(eh, pitTarget, pitBlend);
        }
      }

      // Flatten HUB yards smoothly so docks, garages, and HQ buildings sit completely level
      const qYard = eastCfg.flatQuarryYard;
      const qyx = x - qYard.cx;
      const qyy = y - qYard.cy;
      let qYardBlend = 0;
      if (qyx > -qYard.outerR && qyx < qYard.outerR && qyy > -qYard.outerR && qyy < qYard.outerR) {
        qYardBlend = 1 - smoothstep(qYard.innerR, qYard.outerR, Math.sqrt(qyx * qyx + qyy * qyy));
        if (qYardBlend > 0.001) {
          eh = linearInterp(eh, qYard.targetAltM, qYardBlend);
        }
      }

      const fHub = eastCfg.flatFlorestaHub;
      const fhx = x - fHub.cx;
      const fhy = y - fHub.cy;
      let fHubBlend = 0;
      if (fhx > -fHub.outerR && fhx < fHub.outerR && fhy > -fHub.outerR && fhy < fHub.outerR) {
        fHubBlend = 1 - smoothstep(fHub.innerR, fHub.outerR, Math.sqrt(fhx * fhx + fhy * fhy));
        if (fHubBlend > 0.001) {
          eh = linearInterp(eh, fHub.targetAltM, fHubBlend);
        }
      }

      const pHub = eastCfg.flatPlanaltoHub;
      const phx = x - pHub.cx;
      const phy = y - pHub.cy;
      let pHubBlend = 0;
      if (phx > -pHub.outerR && phx < pHub.outerR && phy > -pHub.outerR && phy < pHub.outerR) {
        pHubBlend = 1 - smoothstep(pHub.innerR, pHub.outerR, Math.sqrt(phx * phx + phy * phy));
        if (pHubBlend > 0.001) {
          eh = linearInterp(eh, pHub.targetAltM, pHubBlend);
        }
      }

      if (eh <= 0.2) return 0;

      let arcticFlat = 0;
      {
        const fa = eastCfg.flatArctic;
        const ax = x - fa.cx;
        const ay = y - fa.cy;
        if (ax > -fa.outerR && ax < fa.outerR && ay > -fa.outerR && ay < fa.outerR) {
          arcticFlat = 1 - smoothstep(fa.innerR, fa.outerR, Math.sqrt(ax * ax + ay * ay));
        }
      }
      let lakeFlat = 0;
      {
        const fl = eastCfg.flatLake;
        const lx = (x - fl.cx) / fl.rx;
        const ly = (y - fl.cy) / fl.ry;
        if (lx > -fl.outerEdge && lx < fl.outerEdge && ly > -fl.outerEdge && ly < fl.outerEdge) {
          lakeFlat = 1 - smoothstep(fl.innerEdge, fl.outerEdge, Math.sqrt(lx * lx + ly * ly));
        }
      }
      let oasisFlat = 0;
      {
        const fo = eastCfg.flatOasis;
        const ox = x - fo.cx;
        const oy = y - fo.cy;
        if (ox > -fo.outerR && ox < fo.outerR && oy > -fo.outerR && oy < fo.outerR) {
          oasisFlat = 1 - smoothstep(fo.innerR, fo.outerR, Math.sqrt(ox * ox + oy * oy));
        }
      }
      eh *= 1 - Math.max(arcticFlat, lakeFlat, oasisFlat);

      let nmFlatProtect = 0;
      const nmCfg = elevCfg.northMountain;
      if (y < nmCfg.maskStartY) {
        const nmMask = smoothstep(nmCfg.maskStartY, nmCfg.maskEndY, y);
        const ridgeRaw = 1 - Math.abs(this.fbm(x * 0.00021 + 23, y * 0.00021 + 59, 3) * 2 - 1);
        const mtnFactor = smoothstep(-64000, -69500, y);
        let nmAlt = 55 + Math.pow(ridgeRaw, 1.25) * (55 + mtnFactor * 185);
        nmAlt = smoothMax(nmAlt, this.peakAltitude(x, y, nmCfg.midShelf), nmCfg.midShelf.smoothK);
        nmAlt = smoothMax(nmAlt, this.peakAltitude(x, y, nmCfg.cordilheiraPlateau), nmCfg.cordilheiraPlateau.smoothK);
        nmAlt = smoothMax(nmAlt, this.peakAltitude(x, y, nmCfg.westShelf), nmCfg.westShelf.smoothK);
        nmAlt = smoothMax(nmAlt, this.peakAltitude(x, y, nmCfg.eastShelf), nmCfg.eastShelf.smoothK);
        nmAlt = smoothMax(nmAlt, this.peakAltitude(x, y, nmCfg.summitMassif), nmCfg.summitMassif.smoothK);
        for (const peak of nmCfg.peaks) {
          nmAlt = smoothMax(nmAlt, this.peakAltitude(x, y, peak), peak.smoothK);
        }
        for (const fz of nmCfg.flatZones) {
          const dx = x - fz.cx;
          const dy = y - fz.cy;
          if (dx > -fz.outerR && dx < fz.outerR && dy > -fz.outerR && dy < fz.outerR) {
            const b = 1 - smoothstep(fz.innerR, fz.outerR, Math.sqrt(dx * dx + dy * dy));
            if (b > 0.001) {
              nmAlt = linearInterp(nmAlt, fz.targetAltM, b);
              if (b > nmFlatProtect) nmFlatProtect = b;
            }
          }
        }
        eh = linearInterp(eh, nmAlt, nmMask);
      }

      if (eh <= 0.2) return 0;
      const noise = (this.fbm(x * 0.0012 + 31, y * 0.0012 + 17, 3) - 0.5) * 26;
      const onProtectedPlateau = Math.max(
        smoothstep(0.54, 0.34, mesaCDist),
        smoothstep(0.54, 0.34, mesaEDist),
        smoothstep(0.52, 0.32, mesaSDist),
        pitNorm < 1.05 ? 1 : 0,
        fHubBlend,
        pHubBlend,
        qYardBlend,
        nmFlatProtect,
      );
      eh = Math.max(0, eh + noise * (1 - onProtectedPlateau) * Math.min(1, eh / 100));

      const coastM = knownCoastMetric !== undefined ? knownCoastMetric : this.coastMetric(x, y);
      const coastTaper = coastM >= 720 ? 1 : smoothstep(50, 720, coastM);
      return Math.max(0, eh * coastTaper * eastMask);
    }

    // Smooth boundary mask ensuring zero elevation bleed into original RigWorld (x >= 0, y >= 0)
    const westMask = smoothstep(50, -480, x);
    const northMask = smoothstep(50, -460, y);
    const cornerGuard = 1 - smoothstep(-280, 45, x) * smoothstep(-280, 45, y);
    const extMask = Math.max(westMask, northMask) * cornerGuard;
    if (extMask <= 0.0005) return 0;

    // Serra dos Ventos primary plateaus + secondary spurs/tails
    const serraCfg = elevCfg.serraDosVentos;
    const sdx = (x - serraCfg.summit.cx) / serraCfg.summit.rx;
    const sdy = (y - serraCfg.summit.cy) / serraCfg.summit.ry;
    const sDist = Math.sqrt(sdx * sdx + sdy * sdy);
    const summitAlt =
      serraCfg.summit.heightM * (1 - smoothstep(serraCfg.summit.innerEdge, serraCfg.summit.outerEdge, sDist));

    const tdx = (x - serraCfg.timber.cx) / serraCfg.timber.rx;
    const tdy = (y - serraCfg.timber.cy) / serraCfg.timber.ry;
    const tDist = Math.sqrt(tdx * tdx + tdy * tdy);
    const timberAlt =
      serraCfg.timber.heightM * (1 - smoothstep(serraCfg.timber.innerEdge, serraCfg.timber.outerEdge, tDist));

    let h = smoothMax(summitAlt, timberAlt, serraCfg.timber.smoothK);
    for (const formation of serraCfg.secondaryFormations) {
      h = smoothMax(h, this.peakAltitude(x, y, formation), formation.smoothK);
    }

    const onSummitPlateau = smoothstep(0.46, 0.30, sDist);
    const onTimberPlateau = smoothstep(0.56, 0.38, tDist);
    const plateauFlatness = Math.max(onSummitPlateau, onTimberPlateau);
    const ridgeNoise = (this.fbm(x * 0.0014 + 13, y * 0.0014 + 29, 3) - 0.5) * 44;
    h = Math.max(0, h + ridgeNoise * (1 - plateauFlatness) * Math.min(1, h / 120));

    if (onSummitPlateau > 0.01) {
      h = linearInterp(h, serraCfg.summit.heightM, onSummitPlateau);
    }
    if (onTimberPlateau > 0.01) {
      h = linearInterp(h, serraCfg.timber.heightM, onTimberPlateau);
    }

    if (plateauFlatness < 0.99) {
      const coastM = knownCoastMetric !== undefined ? knownCoastMetric : this.coastMetric(x, y);
      const coastTaper = coastM >= 540 ? 1 : smoothstep(45, 540, coastM);
      const effectiveTaper = linearInterp(coastTaper, 1, plateauFlatness);
      h *= effectiveTaper;
    }

    return Math.max(0, h * extMask);
  }

  public slopeAt(x: number, y: number, knownCoastMetric?: number, knownAlt?: number): TerrainSlopeSample {
    const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
    if (alt <= 0.1 && x > -200 && x < 13350 && y > -200 && y < 10190) {
      return { altitudeM: 0, dhdx: 0, dhdy: 0, slopePercent: 0 };
    }
    const safeCoastHint =
      knownCoastMetric !== undefined && knownCoastMetric >= 820 ? knownCoastMetric : undefined;
    const eps = 24;
    const hx1 = this.elevationAt(x + eps, y, safeCoastHint);
    const hx0 = this.elevationAt(x - eps, y, safeCoastHint);
    const hy1 = this.elevationAt(x, y + eps, safeCoastHint);
    const hy0 = this.elevationAt(x, y - eps, safeCoastHint);
    const dhdx = (hx1 - hx0) / (2 * eps);
    const dhdy = (hy1 - hy0) / (2 * eps);
    const gradeMag = Math.sqrt(dhdx * dhdx + dhdy * dhdy) * WORLD_GEOGRAPHY_CONFIG.alpineGradeScale;
    return {
      altitudeM: alt,
      dhdx,
      dhdy,
      slopePercent: gradeMag * 100,
    };
  }

  // ======================================================================
  // BIOME REGIONS
  // ======================================================================

  private isSerraFoothillsZone(x: number, y: number): boolean {
    return (x < -100 && y < 8500) || (y < -100 && x < 12500 && y > -4600);
  }

  /** High-level climate/biome classification used by physics, weather, and HUD. */
  public biomeAt(x: number, y: number, knownAlt?: number): WorldBiome {
    const island = getOffshoreIslandAt(x, y);
    if (island) {
      if (island.id === 'emerald_island') {
        const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y);
        return alt >= 55 ? 'alpine' : 'temperate';
      }
      return island.defaultBiome;
    }

    if (x > 128000) {
      if (y < -40500) {
        const yShift = (this.fbm(x * 0.0002 + 23, y * 0.0002 + 41, 2) - 0.5) * 1800;
        if (y + yShift < -40500) return 'savanna';
      }
      if (x > 186000 && y > 13000) return 'desert';
      const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y);
      if (alt >= 75) return 'alpine';
      return 'temperate';
    }

    if (x > 13000) {
      const yShift = (this.fbm(x * 0.00018 + 51, y * 0.00018 + 17, 3) - 0.5) * 2600;
      const effY = y + yShift;
      if (effY < -54500) {
        const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y);
        if (effY > -67500) {
          return alt >= 480 ? 'snow' : 'alpine';
        }
        return alt >= 455 || (effY < -104000 && alt >= 380) ? 'snow' : 'alpine';
      }
      if (effY < -22500) return 'snow';
      if (effY > 23500) return 'desert';
      const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y);
      if (alt >= 85) return 'alpine';
      return 'temperate';
    }
    const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y);
    if (alt >= 55 || this.isSerraFoothillsZone(x, y)) return 'alpine';
    return 'temperate';
  }

  /** Pure shoreline style classifier shared across WorldChunkRenderer, MinimapScene, and WorldMapModal. */
  public shoreKindAt(x: number, y: number, knownAlt?: number): 'snow' | 'desert' | 'rock' | 'sand' {
    const biome = this.biomeAt(x, y, knownAlt);
    if (biome === 'snow') return 'snow';
    if (biome === 'desert') return 'desert';
    const island = getOffshoreIslandAt(x, y);
    if (island?.id === 'emerald_island') return 'rock';
    if (!island && (x < -1200 || (y < -1200 && x < 12500))) return 'rock';
    if (biome === 'alpine') return 'rock';
    return 'sand';
  }

  /**
   * Region id:
   * 0 grass, 1 forest, 2 farmland, 3 urban, 4 industrial, 5 historic, 6 port,
   * 7 alpine pine / logging forest, 8 alpine rock / scree, 9 alpine summit plateau,
   * 10 frosted tundra (snow transition), 11 deep snowfields, 12 frozen glacial ice lake,
   * 13 arid savanna/steppe (desert transition), 14 golden desert dunes,
   * 15 red sandstone canyon mesa, 16 desert oasis,
   * 17 Atlantic scrubland & heath ("mato"), 18 Open-Pit Limestone Quarry ("pedreira")
   */
  public regionAt(x: number, y: number, knownCoastMetric?: number, knownAlt?: number): number {
    // Open ocean outside land falls back to neutral baseline 0
    if (
      knownCoastMetric !== undefined
        ? knownCoastMetric < WORLD_GEOGRAPHY_CONFIG.shoreThresholds.waterBelow
        : this.isWater(x, y)
    ) {
      return 0;
    }

    // Offshore Archipelago Islands — single source of truth via getOffshoreIslandAt & WORLD_GEOGRAPHY_CONFIG
    const island = getOffshoreIslandAt(x, y);
    if (island) {
      const subCfg = WORLD_GEOGRAPHY_CONFIG.islandSubRegions;
      switch (island.id) {
        case 'frost_island': {
          const cfg = subCfg.frost_island;
          const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
          if (y > cfg.polarHarbor.minY && Math.abs(x - cfg.polarHarbor.centerX) < cfg.polarHarbor.halfWidthX) {
            return 10; // Frosted polar harbor apron
          }
          const lk = cfg.glacialLake;
          const lakeNoise = (this.fbm(x * lk.noiseScale + lk.noiseSaltX, y * lk.noiseScale + lk.noiseSaltY, 3) - 0.5) * lk.noiseAmp;
          const lx = (x - lk.cx) / lk.rx;
          const ly = (y - lk.cy) / lk.ry;
          if (Math.sqrt(lx * lx + ly * ly) + lakeNoise < 1.0) return 12;
          if (alt >= cfg.highGlacialAltM) return 12;
          return 11;
        }
        case 'dunes_island': {
          const cfg = subCfg.dunes_island;
          const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
          const oa = cfg.oasis;
          const oasisNoise = (this.fbm(x * oa.noiseScale + oa.noiseSaltX, y * oa.noiseScale + oa.noiseSaltY, 2) - 0.5) * oa.noiseAmp;
          const ox = x - oa.cx;
          const oy = y - oa.cy;
          if (Math.sqrt(ox * ox + oy * oy) + oasisNoise < oa.radius) return 16;
          if (alt >= cfg.mesaAltM) return 15;
          const canyonNoise = this.fbm(x * 0.0009 + 19, y * 0.0009 + 53, 3);
          if (canyonNoise > cfg.canyonNoiseThreshold) return 15;
          if (y < cfg.desertPort.maxY && Math.abs(x - cfg.desertPort.centerX) < cfg.desertPort.halfWidthX) {
            return 13;
          }
          return 14;
        }
        case 'emerald_island': {
          const cfg = subCfg.emerald_island;
          const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
          if (alt >= cfg.basaltCrestAltM) return 8;
          if (alt >= cfg.alpineForestAltM) return 7;
          if (x > cfg.harbor.minX && Math.abs(y - cfg.harbor.centerY) < cfg.harbor.halfHeightY) return 6;
          const forestPatch = this.fbm(x * 0.0012 + 31, y * 0.0012 + 11, 3);
          return forestPatch > cfg.forestPatchThreshold ? 1 : 0;
        }
        case 'south_island': {
          const cfg = subCfg.south_island;
          if (y < cfg.northPort.maxY && Math.abs(x - cfg.northPort.centerX) < cfg.northPort.halfWidthX) return 6;
          if (x > cfg.industrialCape.minX && y > cfg.industrialCape.minY && y < cfg.industrialCape.maxY) return 4;
          if (
            x > cfg.urbanTown.minX &&
            x < cfg.urbanTown.maxX &&
            y > cfg.urbanTown.minY &&
            y < cfg.urbanTown.maxY
          ) {
            return 3;
          }
          if (
            y > cfg.farmlandValley.minY &&
            x > cfg.farmlandValley.minX &&
            x < cfg.farmlandValley.maxX
          ) {
            return 2;
          }
          const f = this.fbm(x * 0.0012 + 43, y * 0.0012 + 19, 3);
          return f > cfg.forestPatchThreshold ? 1 : 0;
        }
        case 'atlantic_island': {
          const cfg = subCfg.atlantic_island;
          if (x > cfg.harborQuay.minX && y > cfg.harborQuay.minY && y < cfg.harborQuay.maxY) return 6;
          if (x < cfg.lighthouseCape.maxX && y > cfg.lighthouseCape.minY && y < cfg.lighthouseCape.maxY) return 5;
          const islandForest = this.fbm(x * 0.0014 + 23, y * 0.0014 + 67, 3);
          return islandForest > cfg.forestPatchThreshold ? 1 : 0;
        }
      }
    }

    // Irregular Eastern Continent: 5 pass-through towns, Chemical Plant, Oilfields, East Cove, Ribeira & NE Savanna
    if (x > 128000) {
      // Northeast Savanna Biome (y < -40500)
      const savYShift = (this.fbm(x * 0.0002 + 23, y * 0.0002 + 41, 2) - 0.5) * 1800;
      if (y + savYShift < -40500) {
        if (Math.hypot(x - 184000, y + 52000) < 950) return 3; // Vila da Acácia town apron
        // Watering hole lush oasis basin
        const whNoise = (this.fbm(x * 0.0011 + 17, y * 0.0011 + 53, 2) - 0.5) * 280;
        if (Math.hypot(x - 195500, y + 80500) + whNoise < 1250) return 16;
        const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
        if (alt >= 115) return 20; // Savanna kopje & thorn-scrub highlands
        const savPatch = this.fbm(x * 0.00032 + 67, y * 0.00032 + 19, 3);
        return savPatch > 0.58 ? 20 : 19; // 20 = Acacia scrubland, 19 = Golden savanna plains
      }

      const townCenters = [
        [141500, 2000, 1100],
        [153000, -10500, 1050],
        [170000, 3500, 1050],
        [198000, -2500, 1050],
        [186000, 21500, 1050],
      ];
      for (const [tx, ty, tr] of townCenters) {
        if (Math.abs(x - tx) < tr && Math.abs(y - ty) < tr) {
          if (Math.hypot(x - tx, y - ty) < tr) return 3;
        }
      }
      if (Math.hypot(x - 162000, y + 14500) < 1350) return 4; // Fábrica Química industrial apron
      if (Math.hypot(x - 225000, y + 5500) < 1350) return 6;  // Terminal da Enseada maritime port apron
      if (Math.hypot(x - 204000, y - 26500) < 1650) return 18; // Campos de Petróleo industrial gravel pad
      if (x > 188000 && y > 13000) {
        const aridPatch = this.fbm(x * 0.00045 + 17, y * 0.00045 + 43, 3);
        return aridPatch > 0.62 ? 15 : 13;
      }
      if (Math.hypot(x - 178000, y - 3500) < 1900) return 2;  // Entreposto da Ribeira farmland belt
      const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
      if (alt >= 165) return 8;
      if (alt >= 75) return 7;
      const eNoise = this.fbm(x * 0.00035 + 29, y * 0.00035 + 71, 3);
      if (eNoise > 0.60) return 7;
      if (eNoise < 0.36) return 17;
      return eNoise > 0.48 ? 1 : 0;
    }

    // Massive Continental Expansion: North Snow / Central Mato & Floresta + Pedreira / South Desert
    if (x > 13000) {
      const xShift = (this.fbm(x * 0.0004 + 11, y * 0.0004 + 23, 3) - 0.5) * 950;
      const effX = x + xShift;
      if (effX >= 13400) {
        const yShift = (this.fbm(x * 0.00018 + 51, y * 0.00018 + 17, 3) - 0.5) * 2600;
        const effY = y + yShift;
        const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);

        // Far North Snow & Cordillera Mountain Continents
        if (effY < -52500) {
          if (effY > -67500) {
            if (alt >= 260) return 8;
            if (alt >= 165) return 7;
            return 10; // Frosted tundra mountain pass transition
          }
          const ridgePatch = this.fbm(x * 0.00038 + 17, y * 0.00038 + 43, 3);
          if (alt >= 675) return 12; // Glacial ice crown
          if (alt >= 500) return 11; // High alpine snowfields
          if (alt >= 395) return ridgePatch > 0.52 ? 11 : 9;
          if (alt >= 210) return 8;  // Steep alpine granite & scree
          if (alt >= 115) return ridgePatch > 0.50 ? 7 : 8;
          return ridgePatch > 0.56 ? 7 : 10;
        }
        if (effY < -22500) {
          if (effY > -25600) {
            return alt >= 195 ? 8 : 10; // Frosted tundra transition
          }
          const eastLake = WORLD_GEOGRAPHY_CONFIG.elevation.eastContinent.flatLake;
          const lakeNoise = (this.fbm(x * 0.0009 + 5, y * 0.0009 + 41, 3) - 0.5) * 0.24;
          const lx = (x - eastLake.cx) / 3800;
          const ly = (y - eastLake.cy) / 1850;
          const lakeDist = Math.sqrt(lx * lx + ly * ly) + lakeNoise;
          if (lakeDist < 1.0) return 12;
          if (alt >= 420) return 12;
          return 11;
        }

        // Far South Desert Biome
        if (effY > 23500) {
          const eastOasis = WORLD_GEOGRAPHY_CONFIG.elevation.eastContinent.flatOasis;
          const oasisNoise = (this.fbm(x * 0.0012 + 9, y * 0.0012 + 31, 2) - 0.5) * 340;
          const ox = x - eastOasis.cx;
          const oy = y - eastOasis.cy;
          if (Math.sqrt(ox * ox + oy * oy) + oasisNoise < 1550) {
            return 16;
          }
          if (effY < 27400) {
            return alt >= 110 ? 15 : 13; // Arid savanna / scrub transition
          }
          if (alt >= 72) return 15;
          const canyonPatch = this.fbm(x * 0.00045 + 61, y * 0.00045 + 19, 3);
          if (canyonPatch > 0.66) return 15;
          return 14;
        }

        // Open-Pit Limestone Quarry basin & rim (Pedreira Vale da Rocha)
        const qp = WORLD_GEOGRAPHY_CONFIG.elevation.eastContinent.quarryPit;
        const qNoise = (this.fbm(x * 0.0009 + 29, y * 0.0009 + 7, 2) - 0.5) * 0.14;
        const qx = (x - qp.cx) / (qp.rx * 1.48);
        const qy = (y - qp.cy) / (qp.ry * 1.48);
        if (Math.sqrt(qx * qx + qy * qy) + qNoise < 1.0) {
          return 18;
        }

        // Central Mato, Floresta & Mountain Ridges
        if (alt >= 340) return 9;
        if (alt >= 215) return 8;
        if (alt >= 80) return 7;

        const matoNoise = this.fbm(x * 0.00028 + 37, y * 0.00028 + 91, 3);
        const detailNoise = this.fbm(x * 0.00085 + 73, y * 0.00085 + 19, 2);
        if (matoNoise > 0.57) return 7;      // Dense Pine Floresta belts
        if (matoNoise < 0.41 || detailNoise > 0.60) return 17; // Mato / Atlantic Scrubland & Heath
        return detailNoise > 0.36 ? 1 : 0;   // Deep woodland & grass clearings
      }
    }

    // Mountain biomes driven by altitude in Serra dos Ventos & foothills
    const alt = knownAlt !== undefined ? knownAlt : this.elevationAt(x, y, knownCoastMetric);
    if (alt >= 520) return 9;
    if (alt >= 300) return 8;
    if (alt >= 55) return 7;

    // Port (NW coastal strip of original island)
    if (x >= -120 && x < 2800 && y >= -120 && y < 2100) return 6;
    // Shipyard (NE)
    if (x > 7400 && x < 10600 && y >= 0 && y < 1700) return 4;
    // Industrial (SE of original island)
    if (x > 9200 && x < 13400 && y > 6900 && y < 10300) return 4;
    // Southern Downtown Metropolitan District
    const dtCfg = WORLD_GEOGRAPHY_CONFIG.mainland.downtown;
    if (x >= 1300 && x <= 12800 && y >= dtCfg.minY + 100 && y <= dtCfg.maxY + 1200) return 3;
    // Historic (SW)
    if (x >= 0 && x < 2600 && y > 7200 && y <= WORLD_GEOGRAPHY_CONFIG.bounds.origH) return 5;
    // Urban centre band
    if (x > 3600 && x < 8200 && y > 2400 && y < 7600) return 3;
    // Farmland belt south of centre
    if (y > 7400 && y <= WORLD_GEOGRAPHY_CONFIG.bounds.origH && x > 2600 && x < 9200) return 2;
    // Foothills of Serra dos Ventos: dense pine forest
    if (this.isSerraFoothillsZone(x, y)) return 7;
    // Forest patches on the remaining countryside (noise-driven)
    const f = this.fbm(x * 0.0011 + 37, y * 0.0011 + 91, 3);
    if (f > 0.62) return 1;
    return 0;
  }

  /** Applies subtle NW directional hillshading (+bright on sunlit NW slopes, -dark on SE slopes). */
  public shadeHex(hex: string, shadeDelta: number): string {
    if (Math.abs(shadeDelta) < 0.01) return hex;
    const n = parseInt(hex.slice(1), 16);
    const shift = Math.round(shadeDelta * 36);
    const r = clamp(((n >> 16) & 255) + shift, 0, 255);
    const g = clamp(((n >> 8) & 255) + shift, 0, 255);
    const b = clamp((n & 255) + shift, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  public landCellColor(x: number, y: number, region: number, allowMountainShade = false): string {
    const v = this.fbm(x * 0.02, y * 0.02, 2);

    let base: string;
    switch (region) {
      case 20: {
        // Savanna Kopje & Thorn-Scrub (warm olive-ochre bush & rust kopje slopes)
        const sv = this.fbm(x * 0.0085 + 41, y * 0.0085 + 23, 3);
        base = sv > 0.60 ? '#8c773d' : sv > 0.34 ? '#756837' : '#5e592f';
        break;
      }
      case 19: {
        // Golden Savanna Plains (sun-baked ochre-gold tall grasslands)
        const sg = this.fbm(x * 0.0075 + 17, y * 0.0075 + 61, 3);
        base = sg > 0.62 ? '#c49d4d' : sg > 0.35 ? '#b08b41' : '#9b7836';
        break;
      }
      case 18: {
        // Open-Pit Limestone Quarry Terraces (tiered pale gravel & ochre rock benches)
        const q = this.fbm(x * 0.009 + 31, y * 0.009 + 7, 3);
        base = q > 0.62 ? '#9a9080' : q > 0.36 ? '#847b6c' : '#6f675a';
        break;
      }
      case 17: {
        // Mato / Atlantic Scrubland & Heath (warm dry olive-moss brush)
        const m = this.fbm(x * 0.008 + 13, y * 0.008 + 59, 2);
        base = m > 0.62 ? '#425229' : m > 0.35 ? '#344421' : '#29371b';
        break;
      }
      case 16: {
        const g = this.fbm(x * 0.01 + 11, y * 0.01 + 29, 2);
        base = g > 0.55 ? '#3f843a' : '#316d30';
        break;
      }
      case 15: {
        const r = this.fbm(x * 0.008 + 19, y * 0.008 + 37, 3);
        base = r > 0.62 ? '#bc6643' : r > 0.36 ? '#a25335' : '#8a442b';
        break;
      }
      case 14: {
        const d = this.fbm(x * 0.007 + 7, y * 0.007 + 43, 3);
        base = d > 0.64 ? '#dfb46e' : d > 0.38 ? '#cfa159' : '#be8e48';
        break;
      }
      case 13: {
        const s = this.fbm(x * 0.009 + 23, y * 0.009 + 13, 2);
        base = s > 0.58 ? '#a48f55' : s > 0.34 ? '#8a7b47' : '#70683c';
        break;
      }
      case 12: {
        const i = this.fbm(x * 0.012 + 3, y * 0.012 + 53, 2);
        base = i > 0.60 ? '#a8ddf5' : i > 0.35 ? '#88cbe9' : '#6db7dc';
        break;
      }
      case 11: {
        const sn = this.fbm(x * 0.008 + 17, y * 0.008 + 31, 3);
        base = sn > 0.64 ? '#e8f3fa' : sn > 0.36 ? '#d5e6f2' : '#c0d6e6';
        break;
      }
      case 10: {
        const tn = this.fbm(x * 0.009 + 47, y * 0.009 + 11, 2);
        base = tn > 0.60 ? '#8fa8a4' : tn > 0.36 ? '#6b857d' : '#4f6960';
        break;
      }
      case 9: {
        const f = this.fbm(x * 0.009 + 5, y * 0.009 + 19, 3);
        base = f > 0.66 ? '#95a3b0' : f > 0.42 ? '#7c8894' : '#68737f';
        break;
      }
      case 8: {
        const r = this.fbm(x * 0.012 + 41, y * 0.012 + 11, 2);
        base = r > 0.62 ? '#596066' : r > 0.36 ? '#4a5156' : '#3d4547';
        break;
      }
      case 7: {
        const p = this.fbm(x * 0.008 + 73, y * 0.008 + 17, 2);
        base = p > 0.62 ? '#233f28' : p > 0.36 ? '#1b3421' : '#152a1b';
        break;
      }
      case 6: {
        base = v > 0.5 ? '#2c3038' : '#272b33';
        break;
      }
      case 4: {
        base = v > 0.62 ? '#26262b' : v > 0.35 ? '#222226' : '#1d1d21';
        break;
      }
      case 5: {
        const c = this.valueNoise(Math.floor(x / 26), Math.floor(y / 26));
        base = c > 0.5 ? '#3d4046' : '#363940';
        break;
      }
      case 3: {
        base = v > 0.6 ? '#262a31' : v > 0.3 ? '#21242b' : '#1c1f25';
        break;
      }
      case 2: {
        const strip = Math.sin(x * 0.012 + this.hash(Math.floor(y / 400), 7) * 6.28) * 0.5 + 0.5;
        base = strip > 0.5 ? '#3d3a1e' : '#33301a';
        break;
      }
      case 1: {
        base = v > 0.5 ? '#1d3317' : '#182b13';
        break;
      }
      default: {
        const g = this.fbm(x * 0.006, y * 0.006, 2);
        base = g > 0.68 ? '#28461f' : g > 0.4 ? '#223c1c' : '#1c3318';
        break;
      }
    }

    if (allowMountainShade && ((region >= 7 && region !== 12 && region !== 16) || region === 17 || region === 18 || region === 19 || region === 20)) {
      const s = this.slopeAt(x, y);
      if (s.slopePercent > 1.2) {
        const lightDot = (s.dhdx * 0.707 + s.dhdy * 0.707) * 16.2;
        const delta = clamp(lightDot * 4.5, -0.75, 0.75);
        return this.shadeHex(base, delta);
      }
    }
    return base;
  }
}
