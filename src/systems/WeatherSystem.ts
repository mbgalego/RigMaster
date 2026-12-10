import type { WeatherModifier } from './GarageSystem';

export type WeatherCellKind = 'rain' | 'fog' | 'storm' | 'clouds';
export type WeatherCondition = 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm';

export interface WeatherCell {
  id: string;
  kind: WeatherCellKind;
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  angle: number;
  vx: number;
  vy: number;
  intensity: number;
  lifeSec: number;
  maxLifeSec: number;
  seed: number;
}

export interface LocalWeatherSample {
  rainIntensity: number;
  stormIntensity: number;
  fogDensity: number;
  cloudCover: number;
  roadWetness: number;
  windVx: number;
  windVy: number;
  windSpeedKmh: number;
  /** Synchronized wind-gust burst strength (0..1) shared by crosswind physics, visual ribbons & HUD. */
  windGustIntensity: number;
  surfaceGrip: number;
  dominantCondition: WeatherCondition;
  isForcedOverride: boolean;
  dynamicEnabled: boolean;
}

export interface WindGustSampleInput {
  windSpeedKmh: number;
  stormIntensity: number;
  rainIntensity: number;
  altitudeM: number;
  timeSec: number;
  isDesert?: boolean;
}

export interface CrosswindVehicleProfile {
  hasTrailer: boolean;
  trailerType?: string | null;
  hasPupTrailer?: boolean;
  isRigidTruck?: boolean;
}

export interface CrosswindImpulseInput extends CrosswindVehicleProfile {
  windVx: number;
  windVy: number;
  truckAngleRad: number;
  vLongPxS: number;
  windGustIntensity: number;
  dtSec: number;
}

type WeatherListener = () => void;

const STORAGE_KEY = 'rigmaster_weather_dynamic_v1';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes a rolling, physically synchronized wind-gust intensity (0..1) from local weather
 * conditions and simulation time. Calm low-altitude clear weather returns 0; storms, desert
 * sandstorms, heavy wind speeds, and exposed Serra dos Ventos ridges produce distinct rolling gusts.
 */
export function computeWindGustIntensity(input: WindGustSampleInput): number {
  const stormTerm = clamp01(input.stormIntensity) * 0.96;
  const precipTerm = clamp01(input.rainIntensity) * (input.isDesert ? 0.86 : 0.42);
  const speedTerm = smoothstep(32, 64, input.windSpeedKmh) * 0.68;
  const ridgeTerm = smoothstep(310, 580, input.altitudeM) * 0.46;

  const basePotential = clamp01(Math.max(stormTerm, precipTerm, speedTerm, ridgeTerm));
  if (basePotential <= 0.02) return 0;

  // Multi-harmonic rolling gust wave: realistic 3–6 s bursts separated by brief lulls
  const w1 = 0.5 + 0.5 * Math.sin(input.timeSec * 0.85);
  const w2 = 0.5 + 0.5 * Math.sin(input.timeSec * 2.15 + 1.35);
  const pulse = Math.pow(w1 * 0.68 + w2 * 0.32, 1.3);
  const gustEnvelope = 0.32 + 0.68 * pulse;
  return Math.round(clamp01(basePotential * gustEnvelope) * 1000) / 1000;
}

/** Minimum wind gust speed (km/h) strictly above which the HUD wind warning is shown. */
export const WIND_GUST_WARNING_MIN_KMH = 70;

/** Returns true only when wind gusts exceed 70 km/h. */
export function shouldShowWindGustWarning(windSpeedKmh: number): boolean {
  return windSpeedKmh > WIND_GUST_WARNING_MIN_KMH;
}

/**
 * Named aerodynamic crosswind physics parameters shared by `computeCrosswindSailFactor`
 * and `computeCrosswindLateralImpulse`.
 */
export const CROSSWIND_PHYSICS_CONFIG = {
  /** Lateral acceleration scale per px/s of crosswind component. */
  windAccelCoeff: 0.22,
  /** Maximum lateral crosswind acceleration clamp (px/s²), keeping rigs counter-steerable. */
  maxLateralAccelPxS2: 20,
  /** Frame delta safety cap (seconds). */
  maxDtSec: 0.1,
  /** Minimum longitudinal speed (px/s) below which crosswind lateral drift is ignored. */
  minLongSpeedPxS: 32,
  /** Longitudinal speed (px/s) at which aerodynamic crosswind reaches full effectiveness. */
  fullSpeedPxS: 135,
  /** Gust envelope smoothstep band (0..1) for activating lateral push. */
  gustActiveMin: 0.24,
  gustActiveMax: 0.92,
  minGustActiveThreshold: 0.001,
  /** Aerodynamic lateral "sail" vulnerability multipliers by vehicle/trailer class. */
  sailFactors: {
    soloTractor: 0,
    rigidTruck: 0.16,
    openLowTrailer: 0.28,
    tankerTrailer: 0.42,
    highBoxTrailer: 0.72,
    pupMultiplier: 1.28,
    maxCombined: 1.0,
  },
  openLowTrailerTypes: new Set<string>(['flatbed_heavy', 'flatbed_pipes', 'long_cargo', 'timber']),
  tankerTrailerTypes: new Set<string>([
    'tanker_milk',
    'tanker_fuel',
    'tanker_hazmat',
    'tanker_chemical',
    'tanker_crude',
    'silo_bulk',
    'bitrem_tanker_lead',
    'bitrem_tanker_pup',
  ]),
} as const;

/**
 * Returns the aerodynamic lateral "sail" vulnerability factor (0..1) for a vehicle configuration.
 * - Solo tractor cab (no trailer, low profile, heavy chassis): 0 (immune to being pushed off-road)
 * - Rigid truck (fixed box/mixer/tipper body): 0.16 (very subtle nudge only)
 * - Low/open trailers (flatbed/timber/long cargo): 0.28
 * - Cylindrical tankers: 0.42
 * - High-sided box/reefer/container trailers: 0.72
 * - Double/bitrem rigs: up to 0.92–1.0
 */
export function computeCrosswindSailFactor(profile: CrosswindVehicleProfile): number {
  const { sailFactors, openLowTrailerTypes, tankerTrailerTypes } = CROSSWIND_PHYSICS_CONFIG;
  if (!profile.hasTrailer) {
    return profile.isRigidTruck ? sailFactors.rigidTruck : sailFactors.soloTractor;
  }

  const t = profile.trailerType ?? 'standard';
  let baseSail: number = sailFactors.highBoxTrailer;
  if (openLowTrailerTypes.has(t)) {
    baseSail = sailFactors.openLowTrailer;
  } else if (tankerTrailerTypes.has(t)) {
    baseSail = sailFactors.tankerTrailer;
  }

  if (profile.hasPupTrailer) {
    baseSail = Math.min(sailFactors.maxCombined, baseSail * sailFactors.pupMultiplier);
  }
  return Math.round(baseSail * 1000) / 1000;
}

/**
 * Computes lateral crosswind velocity delta (px/s) for one frame.
 * Strictly 0 for solo tractors, slow maneuvers, or weak wind; smooth, counter-steerable
 * lateral gust push for tall coupled trailers during active gusts.
 */
export function computeCrosswindLateralImpulse(input: CrosswindImpulseInput): number {
  const sailFactor = computeCrosswindSailFactor(input);
  if (sailFactor <= 0) return 0;

  const gustActive = smoothstep(
    CROSSWIND_PHYSICS_CONFIG.gustActiveMin,
    CROSSWIND_PHYSICS_CONFIG.gustActiveMax,
    input.windGustIntensity,
  );
  if (gustActive <= CROSSWIND_PHYSICS_CONFIG.minGustActiveThreshold) return 0;

  const absSpeed = Math.abs(input.vLongPxS);
  if (absSpeed < CROSSWIND_PHYSICS_CONFIG.minLongSpeedPxS) return 0;
  const speedFactor = smoothstep(
    CROSSWIND_PHYSICS_CONFIG.minLongSpeedPxS,
    CROSSWIND_PHYSICS_CONFIG.fullSpeedPxS,
    absSpeed,
  );

  const latX = Math.cos(input.truckAngleRad);
  const latY = Math.sin(input.truckAngleRad);
  const windProj = input.windVx * latX + input.windVy * latY;

  const rawAccel =
    windProj * CROSSWIND_PHYSICS_CONFIG.windAccelCoeff * sailFactor * gustActive * speedFactor;
  const maxAccel = CROSSWIND_PHYSICS_CONFIG.maxLateralAccelPxS2;
  const clampedAccel = Math.max(-maxAccel, Math.min(maxAccel, rawAccel));
  return clampedAccel * Math.max(0, Math.min(CROSSWIND_PHYSICS_CONFIG.maxDtSec, input.dtSec));
}

/**
 * Dynamic regional weather simulation & drifting cloud-shadow controller.
 *
 * - Simulates moving weather fronts (rain storms, coastal fog banks, and cloud decks)
 *   drifting across RigWorld along a gently shifting Atlantic wind field.
 * - Computes smooth spatial sampling at any world coordinate, factoring in altitude
 *   microclimates (Serra dos Ventos > 300 m) and morning valley/coastal fog.
 * - Tracks continuous road wetness memory so pavement dries gradually after leaving rain.
 * - Remains 100% compatible with forced modifiers (`rain`, `fog`, `night`) from Exam X
 *   and the Garages / Hubs quick bar.
 */
export class WeatherSystem {
  private static instance: WeatherSystem | null = null;

  public static getInstance(): WeatherSystem {
    if (!WeatherSystem.instance) {
      WeatherSystem.instance = new WeatherSystem();
    }
    return WeatherSystem.instance;
  }

  private dynamicEnabled: boolean = true;
  private cells: WeatherCell[] = [];
  private listeners: Set<WeatherListener> = new Set();
  private cellListeners: Set<WeatherListener> = new Set();
  private cellNotifyAccumSec: number = 0;

  // Continuous world-space cloud shadow drift accumulator (px)
  private cloudOffsetX: number = 0;
  private cloudOffsetY: number = 0;

  // Gently evolving global prevailing wind (Atlantic WNW -> ESE)
  private elapsedSec: number = 0;
  private windVx: number = 48;
  private windVy: number = 19;

  // Player-local road wetness memory (0 = dry, 1 = soaked)
  private roadWetness: number = 0;
  private nextCellSeq: number = 100;

  // Cached latest local sample for UI/inspection
  private latestSample: LocalWeatherSample = {
    rainIntensity: 0,
    stormIntensity: 0,
    fogDensity: 0,
    cloudCover: 0.24,
    roadWetness: 0,
    windVx: 48,
    windVy: 19,
    windSpeedKmh: 23,
    windGustIntensity: 0,
    surfaceGrip: 1.0,
    dominantCondition: 'clear',
    isForcedOverride: false,
    dynamicEnabled: true,
  };

  private constructor() {
    this.clearLegacyDisabledFlag();
    this.seedInitialCells();
  }

  /**
   * Clears any stale `rigmaster_weather_dynamic_v1=0` saved by earlier builds when
   * players clicked "Limpo" to cancel forced rain/fog, ensuring every session starts
   * with live regional weather fronts enabled (consistent with GarageSystem & TimeOfDaySystem).
   */
  private clearLegacyDisabledFlag(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  /**
   * Seeds an immediately interesting regional weather map across RigWorld while keeping
   * the central harbor spawn (5760, 4700) dry & clear at t = 0 so initial physics checks
   * and stock grip baselines stay deterministic.
   */
  public seedInitialCells(): void {
    this.cells = [
      {
        id: 'storm-serra-nw',
        kind: 'storm',
        x: -2450,
        y: -1650,
        radiusX: 2550,
        radiusY: 1950,
        angle: -0.35,
        vx: 54,
        vy: 20,
        intensity: 0.95,
        lifeSec: 60,
        maxLifeSec: 560,
        seed: 11,
      },
      {
        id: 'storm-atlantic-south',
        kind: 'storm',
        x: 6850,
        y: 9250,
        radiusX: 2150,
        radiusY: 1600,
        angle: -0.24,
        vx: 54,
        vy: 18,
        intensity: 0.90,
        lifeSec: 40,
        maxLifeSec: 540,
        seed: 13,
      },
      {
        id: 'rain-central-approach',
        kind: 'rain',
        x: 2650,
        y: 3150,
        radiusX: 1650,
        radiusY: 1250,
        angle: -0.18,
        vx: 50,
        vy: 18,
        intensity: 0.84,
        lifeSec: 45,
        maxLifeSec: 520,
        seed: 17,
      },
      {
        id: 'fog-atlantic-west',
        kind: 'fog',
        x: -1750,
        y: 2550,
        radiusX: 2250,
        radiusY: 1750,
        angle: 0.22,
        vx: 38,
        vy: 14,
        intensity: 0.85,
        lifeSec: 55,
        maxLifeSec: 580,
        seed: 23,
      },
      {
        id: 'rain-shipyard-ne',
        kind: 'rain',
        x: 9200,
        y: 1250,
        radiusX: 2250,
        radiusY: 1700,
        angle: -0.2,
        vx: 50,
        vy: 20,
        intensity: 0.8,
        lifeSec: 40,
        maxLifeSec: 520,
        seed: 37,
      },
      {
        id: 'clouds-north-ridge',
        kind: 'clouds',
        x: 4100,
        y: -1950,
        radiusX: 2950,
        radiusY: 1950,
        angle: 0.14,
        vx: 54,
        vy: 19,
        intensity: 0.78,
        lifeSec: 60,
        maxLifeSec: 600,
        seed: 51,
      },
      {
        id: 'clouds-industrial-se',
        kind: 'clouds',
        x: 9400,
        y: 7450,
        radiusX: 2700,
        radiusY: 1950,
        angle: -0.26,
        vx: 46,
        vy: 20,
        intensity: 0.72,
        lifeSec: 50,
        maxLifeSec: 580,
        seed: 67,
      },
      {
        id: 'clouds-historic-south',
        kind: 'clouds',
        x: 2250,
        y: 8850,
        radiusX: 2600,
        radiusY: 1800,
        angle: 0.18,
        vx: 44,
        vy: 16,
        intensity: 0.66,
        lifeSec: 70,
        maxLifeSec: 590,
        seed: 83,
      },
      {
        id: 'storm-arctic-ne',
        kind: 'storm',
        x: 75500,
        y: -44000,
        radiusX: 5200,
        radiusY: 3600,
        angle: -0.22,
        vx: 48,
        vy: 14,
        intensity: 0.92,
        lifeSec: 45,
        maxLifeSec: 600,
        seed: 97,
      },
      {
        id: 'storm-desert-se',
        kind: 'storm',
        x: 76000,
        y: 44500,
        radiusX: 5400,
        radiusY: 3800,
        angle: 0.14,
        vx: 58,
        vy: 12,
        intensity: 0.88,
        lifeSec: 50,
        maxLifeSec: 600,
        seed: 109,
      },
      {
        id: 'fog-floresta-serra',
        kind: 'fog',
        x: 48000,
        y: -13500,
        radiusX: 4600,
        radiusY: 3400,
        angle: 0.18,
        vx: 38,
        vy: 12,
        intensity: 0.84,
        lifeSec: 55,
        maxLifeSec: 610,
        seed: 113,
      },
      {
        id: 'rain-mato-central',
        kind: 'rain',
        x: 64000,
        y: -4500,
        radiusX: 5600,
        radiusY: 3800,
        angle: -0.2,
        vx: 50,
        vy: 18,
        intensity: 0.85,
        lifeSec: 40,
        maxLifeSec: 590,
        seed: 117,
      },
      {
        id: 'clouds-quarry-basin',
        kind: 'clouds',
        x: 61500,
        y: 6200,
        radiusX: 5200,
        radiusY: 3600,
        angle: 0.12,
        vx: 46,
        vy: 16,
        intensity: 0.74,
        lifeSec: 60,
        maxLifeSec: 620,
        seed: 121,
      },
      {
        id: 'storm-planalto-east',
        kind: 'storm',
        x: 96000,
        y: 2000,
        radiusX: 5000,
        radiusY: 3500,
        angle: -0.25,
        vx: 52,
        vy: 16,
        intensity: 0.90,
        lifeSec: 50,
        maxLifeSec: 610,
        seed: 125,
      },
      // Offshore Archipelago Dynamic Weather Cells (biome-matched across all 5 offshore islands)
      {
        id: 'storm-island-frost',
        kind: 'storm',
        x: 8900,
        y: -11200,
        radiusX: 3400,
        radiusY: 2600,
        angle: -0.18,
        vx: 46,
        vy: 14,
        intensity: 0.92,
        lifeSec: 45,
        maxLifeSec: 620,
        seed: 127,
      },
      {
        id: 'storm-island-dunes',
        kind: 'storm',
        x: 23500,
        y: 22100,
        radiusX: 3500,
        radiusY: 2650,
        angle: 0.16,
        vx: 56,
        vy: 12,
        intensity: 0.90,
        lifeSec: 50,
        maxLifeSec: 620,
        seed: 139,
      },
      {
        id: 'fog-island-emerald',
        kind: 'fog',
        x: -11400,
        y: 4600,
        radiusX: 2900,
        radiusY: 2250,
        angle: 0.2,
        vx: 38,
        vy: 14,
        intensity: 0.84,
        lifeSec: 55,
        maxLifeSec: 610,
        seed: 149,
      },
      {
        id: 'rain-island-emerald',
        kind: 'rain',
        x: -9400,
        y: 5300,
        radiusX: 2550,
        radiusY: 1950,
        angle: -0.22,
        vx: 48,
        vy: 18,
        intensity: 0.82,
        lifeSec: 40,
        maxLifeSec: 580,
        seed: 157,
      },
      {
        id: 'rain-island-south',
        kind: 'rain',
        x: 6300,
        y: 25250,
        radiusX: 3300,
        radiusY: 2450,
        angle: -0.15,
        vx: 50,
        vy: 18,
        intensity: 0.85,
        lifeSec: 45,
        maxLifeSec: 590,
        seed: 167,
      },
      {
        id: 'fog-island-atlantic',
        kind: 'fog',
        x: -2250,
        y: 14400,
        radiusX: 2350,
        radiusY: 1850,
        angle: 0.18,
        vx: 36,
        vy: 14,
        intensity: 0.86,
        lifeSec: 50,
        maxLifeSec: 600,
        seed: 179,
      },
    ];
    this.roadWetness = 0;
    this.cellNotifyAccumSec = 0;
    this.notifyCells();
  }

  public subscribe(listener: WeatherListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Subscribes to periodic (~0.6s) weather cell position pushes while dynamic
   * weather fronts are drifting, replacing UI setInterval polling (P2-03).
   */
  public subscribeCells(listener: WeatherListener): () => void {
    this.cellListeners.add(listener);
    return () => {
      this.cellListeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  private notifyCells(): void {
    this.cellListeners.forEach((fn) => fn());
  }

  public isDynamicEnabled(): boolean {
    return this.dynamicEnabled;
  }

  public setDynamicEnabled(enabled: boolean): void {
    if (this.dynamicEnabled === enabled) return;
    this.dynamicEnabled = enabled;
    if (!enabled) {
      this.roadWetness = 0;
    }
    this.notify();
    this.notifyCells();
  }

  public getCells(): readonly WeatherCell[] {
    return this.cells;
  }

  public getCloudOffset(): { x: number; y: number } {
    return { x: this.cloudOffsetX, y: this.cloudOffsetY };
  }

  public getWindVector(): { vx: number; vy: number; speedKmh: number } {
    const mag = Math.hypot(this.windVx, this.windVy);
    return {
      vx: this.windVx,
      vy: this.windVy,
      speedKmh: Math.round(mag * 0.45),
    };
  }

  public getLatestSample(): LocalWeatherSample {
    return this.latestSample;
  }

  /**
   * Advances moving weather cells, wind vector, and cloud-shadow drift.
   */
  public update(
    dtSec: number,
    worldMinX: number,
    worldMinY: number,
    worldSpanW: number,
    worldSpanH: number,
  ): void {
    const dt = Math.min(Math.max(dtSec, 0), 0.1);
    this.elapsedSec += dt;

    // Gentle prevailing Atlantic wind drift (shifts slowly over ~4 minutes; fast enough for fronts to traverse the island)
    const windAngle = 0.34 + Math.sin(this.elapsedSec * 0.024) * 0.34;
    const windSpeed = 54 + Math.sin(this.elapsedSec * 0.041 + 1.2) * 14;
    this.windVx = Math.cos(windAngle) * windSpeed;
    this.windVy = Math.sin(windAngle) * windSpeed;

    // Cloud shadows glide smoothly overhead in sync with the synoptic breeze
    this.cloudOffsetX += this.windVx * 0.95 * dt;
    this.cloudOffsetY += this.windVy * 0.95 * dt;

    if (!this.dynamicEnabled) return;

    const pad = 2600;
    const minX = worldMinX - pad;
    const maxX = worldMinX + worldSpanW + pad;
    const minY = worldMinY - pad;
    const maxY = worldMinY + worldSpanH + pad;

    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      // Blend each cell's velocity gently toward the prevailing wind
      const kindMul = c.kind === 'fog' ? 0.78 : c.kind === 'storm' ? 1.12 : 1.0;
      c.vx += (this.windVx * kindMul - c.vx) * Math.min(1, dt * 0.16);
      c.vy += (this.windVy * kindMul - c.vy) * Math.min(1, dt * 0.16);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.lifeSec += dt;

      const outOfBounds =
        c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.lifeSec >= c.maxLifeSec;
      if (outOfBounds) {
        this.respawnCell(c, worldMinX, worldMinY, worldSpanW, worldSpanH);
      }
    }

    if (this.cellListeners.size > 0) {
      this.cellNotifyAccumSec += dt;
      if (this.cellNotifyAccumSec >= 0.6) {
        this.cellNotifyAccumSec = 0;
        this.notifyCells();
      }
    }
  }

  private respawnCell(
    cell: WeatherCell,
    worldMinX: number,
    worldMinY: number,
    worldSpanW: number,
    worldSpanH: number,
  ): void {
    this.nextCellSeq += 1;
    const h1 = Math.abs(Math.sin(this.nextCellSeq * 12.9898 + cell.seed * 78.233) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin(this.nextCellSeq * 39.346 + cell.seed * 11.135) * 24634.6345) % 1;

    // Enter near the windward island coast so fronts traverse the full island instead of expiring in the ocean
    const fromWest = h1 < 0.68;
    cell.id = `${cell.kind}-${this.nextCellSeq}`;
    if (fromWest) {
      cell.x = worldMinX - 250;
      cell.y = worldMinY + h2 * (worldSpanH * 0.85);
    } else {
      cell.x = worldMinX + h2 * (worldSpanW * 0.72);
      cell.y = worldMinY - 250;
    }
    cell.radiusX = 2050 + h1 * 1150;
    cell.radiusY = 1550 + h2 * 850;
    cell.angle = (h1 - 0.5) * 0.7;
    cell.intensity =
      cell.kind === 'clouds'
        ? 0.64 + h2 * 0.24
        : cell.kind === 'storm'
          ? 0.82 + h2 * 0.18
          : 0.74 + h2 * 0.24;
    cell.lifeSec = 0;
    cell.maxLifeSec = 480 + h1 * 200;
    const kindMul = cell.kind === 'fog' ? 0.78 : cell.kind === 'storm' ? 1.12 : 1.0;
    cell.vx = this.windVx * kindMul;
    cell.vy = this.windVy * kindMul;
  }

  /** Computes the normalized life envelope (0..1) of a cell so fronts fade in/out cleanly. */
  public getCellEnvelope(cell: WeatherCell): number {
    const fadeIn = smoothstep(0, 18, cell.lifeSec);
    const fadeOut = 1 - smoothstep(cell.maxLifeSec - 24, cell.maxLifeSec, cell.lifeSec);
    return clamp01(fadeIn * fadeOut);
  }

  /**
   * Pure spatial query at any world position (does not mutate road wetness).
   */
  public sampleAt(
    wx: number,
    wy: number,
    altitudeM: number = 0,
    timeOfDayHours: number = 12,
    forcedModifier: WeatherModifier = 'clear',
    roadWetnessOverride?: number,
    biome: string = 'temperate',
  ): LocalWeatherSample {
    const altBoost = smoothstep(260, 560, altitudeM); // Serra dos Ventos alpine microclimate
    const localWindScale = 1 + altBoost * 0.35;
    const windVx = this.windVx * localWindScale;
    const windVy = this.windVy * localWindScale;
    const windSpeedKmh = Math.round(Math.hypot(windVx, windVy) * 0.45);
    const isDesert = biome === 'desert';

    // 1. Forced global overrides from Exam X or Garages / Hubs quick bar
    if (forcedModifier === 'storm') {
      const stormVx = windVx * 1.65;
      const stormVy = windVy * 1.65;
      const baseKmh = Math.round(windSpeedKmh * 1.65);
      const windGustIntensity = computeWindGustIntensity({
        windSpeedKmh: baseKmh,
        stormIntensity: 1,
        rainIntensity: 1,
        altitudeM,
        timeSec: this.elapsedSec,
        isDesert,
      });
      return {
        rainIntensity: 1,
        stormIntensity: 1,
        fogDensity: 0.24,
        cloudCover: 1,
        roadWetness: 1,
        windVx: stormVx,
        windVy: stormVy,
        windSpeedKmh: Math.round(baseKmh * (1 + windGustIntensity * 0.42)),
        windGustIntensity,
        surfaceGrip: 0.68,
        dominantCondition: 'storm',
        isForcedOverride: true,
        dynamicEnabled: this.dynamicEnabled,
      };
    }
    if (forcedModifier === 'rain') {
      const rainVx = windVx * 1.35;
      const rainVy = windVy * 1.35;
      const baseKmh = Math.round(windSpeedKmh * 1.35);
      const windGustIntensity = computeWindGustIntensity({
        windSpeedKmh: baseKmh,
        stormIntensity: 0,
        rainIntensity: 1,
        altitudeM,
        timeSec: this.elapsedSec,
        isDesert,
      });
      return {
        rainIntensity: 1,
        stormIntensity: 0,
        fogDensity: 0.18,
        cloudCover: 0.92,
        roadWetness: 1,
        windVx: rainVx,
        windVy: rainVy,
        windSpeedKmh: Math.round(baseKmh * (1 + windGustIntensity * 0.35)),
        windGustIntensity,
        surfaceGrip: 0.82,
        dominantCondition: 'rain',
        isForcedOverride: true,
        dynamicEnabled: this.dynamicEnabled,
      };
    }
    if (forcedModifier === 'fog') {
      return {
        rainIntensity: 0,
        stormIntensity: 0,
        fogDensity: 1,
        cloudCover: 0.65,
        roadWetness: 0.25,
        windVx: windVx * 0.6,
        windVy: windVy * 0.6,
        windSpeedKmh: Math.round(windSpeedKmh * 0.6),
        windGustIntensity: 0,
        surfaceGrip: 0.85,
        dominantCondition: 'fog',
        isForcedOverride: true,
        dynamicEnabled: this.dynamicEnabled,
      };
    }

    // 2. Dynamic disabled -> pure clear skies (or crisp night if forcedModifier === 'night')
    if (!this.dynamicEnabled) {
      return {
        rainIntensity: 0,
        stormIntensity: 0,
        fogDensity: 0,
        cloudCover: 0,
        roadWetness: 0,
        windVx,
        windVy,
        windSpeedKmh,
        windGustIntensity: 0,
        surfaceGrip: forcedModifier === 'night' ? 0.95 : 1.0,
        dominantCondition: 'clear',
        isForcedOverride: forcedModifier === 'night',
        dynamicEnabled: false,
      };
    }

    // 3. Dynamic regional cell accumulation
    let rainIntensity = 0;
    let stormIntensity = 0;
    let fogDensity = 0;
    let cloudCover = 0.22; // gentle scattered fair-weather cloud shadows across RigWorld

    for (const c of this.cells) {
      const env = this.getCellEnvelope(c);
      if (env <= 0.005) continue;

      const dx = wx - c.x;
      const dy = wy - c.y;
      const cosA = Math.cos(-c.angle);
      const sinA = Math.sin(-c.angle);
      const lx = (dx * cosA - dy * sinA) / Math.max(1, c.radiusX);
      const ly = (dx * sinA + dy * cosA) / Math.max(1, c.radiusY);
      const distSq = lx * lx + ly * ly;
      if (distSq >= 1) continue;

      const distNorm = Math.sqrt(distSq);
      const falloff = c.kind === 'fog'
        ? 1 - smoothstep(0.32, 1.0, distNorm)
        : 1 - smoothstep(0.18, 1.0, distNorm);
      const contrib = falloff * c.intensity * env;

      if (c.kind === 'storm') {
        stormIntensity = Math.max(stormIntensity, contrib);
        rainIntensity = Math.max(rainIntensity, Math.min(1, contrib * 1.15));
        cloudCover = Math.max(cloudCover, 0.55 + contrib * 0.45);
        fogDensity = Math.max(fogDensity, contrib * 0.24);
      } else if (c.kind === 'rain') {
        rainIntensity = Math.max(rainIntensity, contrib);
        // Rain fronts always carry heavy overhead cloud cover & light spray mist
        cloudCover = Math.max(cloudCover, 0.35 + contrib * 0.65);
        fogDensity = Math.max(fogDensity, contrib * 0.16);
      } else if (c.kind === 'fog') {
        fogDensity = Math.max(fogDensity, contrib);
        cloudCover = Math.max(cloudCover, 0.28 + contrib * 0.38);
      } else {
        cloudCover = Math.max(cloudCover, 0.22 + contrib * 0.68);
      }
    }

    // Altitude microclimate on Serra dos Ventos (> 260m): more clouds + subtle summit mist above 420m
    if (altBoost > 0.01) {
      cloudCover = clamp01(cloudCover + altBoost * 0.24);
      const summitMist = smoothstep(420, 620, altitudeM) * (0.14 + cloudCover * 0.16);
      fogDensity = Math.max(fogDensity, summitMist);
    }

    // Subtle early-morning coastal / dawn mist (05:15–07:45) without affecting daytime spawn at 09:07
    if (timeOfDayHours >= 5.25 && timeOfDayHours <= 7.75 && altitudeM < 90) {
      const dawnBell = 1 - Math.abs(timeOfDayHours - 6.5) / 1.25;
      fogDensity = Math.max(fogDensity, clamp01(dawnBell) * 0.22);
    }

    rainIntensity = clamp01(rainIntensity);
    stormIntensity = clamp01(stormIntensity);
    fogDensity = clamp01(fogDensity);
    cloudCover = clamp01(cloudCover);

    const stormWindMul = 1 + stormIntensity * 0.65;
    const finalWindVx = windVx * stormWindMul;
    const finalWindVy = windVy * stormWindMul;
    const baseWindSpeedKmh = Math.round(Math.hypot(finalWindVx, finalWindVy) * 0.45);
    const windGustIntensity = computeWindGustIntensity({
      windSpeedKmh: baseWindSpeedKmh,
      stormIntensity,
      rainIntensity,
      altitudeM,
      timeSec: this.elapsedSec,
      isDesert,
    });
    const finalWindSpeedKmh = Math.round(baseWindSpeedKmh * (1 + windGustIntensity * 0.42));

    const wetness =
      roadWetnessOverride !== undefined ? clamp01(roadWetnessOverride) : Math.max(rainIntensity, this.roadWetness);

    let surfaceGrip = 1.0;
    if (wetness >= 0.01 || fogDensity >= 0.04 || stormIntensity >= 0.04) {
      surfaceGrip = Math.max(0.55, Math.min(1.0, 1.0 - wetness * 0.14 - stormIntensity * 0.10 - fogDensity * 0.06));
    }
    if (forcedModifier === 'night') {
      surfaceGrip = Math.min(0.95, surfaceGrip);
    }

    const dominantCondition: WeatherCondition =
      stormIntensity >= 0.16
        ? 'storm'
        : rainIntensity >= 0.16
          ? 'rain'
          : fogDensity >= 0.22
            ? 'fog'
            : cloudCover >= 0.52
              ? 'cloudy'
              : 'clear';

    return {
      rainIntensity,
      stormIntensity,
      fogDensity,
      cloudCover,
      roadWetness: wetness,
      windVx: finalWindVx,
      windVy: finalWindVy,
      windSpeedKmh: finalWindSpeedKmh,
      windGustIntensity,
      surfaceGrip: Math.round(surfaceGrip * 1000) / 1000,
      dominantCondition,
      isForcedOverride: forcedModifier === 'night',
      dynamicEnabled: true,
    };
  }

  /**
   * Samples local weather at the player's position and updates road wetness memory.
   */
  public stepPlayerWeather(
    dtSec: number,
    wx: number,
    wy: number,
    altitudeM: number,
    timeOfDayHours: number,
    forcedModifier: WeatherModifier,
    biome: string = 'temperate',
  ): LocalWeatherSample {
    const dt = Math.min(Math.max(dtSec, 0), 0.1);
    const raw = this.sampleAt(wx, wy, altitudeM, timeOfDayHours, forcedModifier, this.roadWetness, biome);

    if (forcedModifier === 'rain' || forcedModifier === 'storm') {
      this.roadWetness = 1;
    } else if (!this.dynamicEnabled && forcedModifier === 'clear') {
      this.roadWetness = Math.max(0, this.roadWetness - 0.5 * dt);
    } else if (raw.rainIntensity > 0.04) {
      const target = raw.rainIntensity;
      if (this.roadWetness < target) {
        this.roadWetness = Math.min(target, this.roadWetness + 0.22 * dt);
      } else {
        this.roadWetness = Math.max(target, this.roadWetness - 0.04 * dt);
      }
    } else {
      // Pavement dries gradually over ~25 seconds after driving out of a rain front
      this.roadWetness = Math.max(0, this.roadWetness - 0.04 * dt);
    }

    const finalSample = this.sampleAt(
      wx,
      wy,
      altitudeM,
      timeOfDayHours,
      forcedModifier,
      this.roadWetness,
      biome,
    );
    this.latestSample = finalSample;
    return finalSample;
  }
}
