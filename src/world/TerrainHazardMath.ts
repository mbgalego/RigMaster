/**
 * Pure terrain hazard classification & physics math for water margins, deep submersion,
 * and soft beach/dune sand traction (zero Phaser/DOM imports for Node unit testing).
 */

import type { RoadSurface } from '../systems/RoadNetwork';
import type { WorldBiome } from './WorldBiomeSystem';
import { WORLD_GEOGRAPHY_CONFIG } from './WorldGeographyConfig';

export type WaterState = 'none' | 'shallow' | 'submerged';
export type TerrainHazardSurface = 'solid' | 'water_shallow' | 'water_deep' | 'soft_sand';

export const WATER_SHALLOW_BELOW = WORLD_GEOGRAPHY_CONFIG.shoreThresholds.waterBelow; // 40
export const WATER_DEEP_BELOW = 16;
export const WATER_SUBMERGE_TOW_SEC = 0.65;
export const WATER_TOW_FEE_EUR = 650;
export const SAND_TOW_FEE_EUR = 350;
export const SAND_BOG_THRESHOLD = 0.82;

export interface TerrainHazardClassifyInput {
  layer: 0 | 1;
  elevationZ: number;
  roadSurface: RoadSurface | 'offroad';
  padGrip: number;
  onFerryDeck: boolean;
  activeFerryCrossing: boolean;
  paintedMaterial: string | null;
  coastMetric: number;
  isBeach: boolean;
  shoreKind: 'snow' | 'desert' | 'rock' | 'sand';
  biome: WorldBiome;
  region: number;
}

/**
 * Classifies ground under the tractor into `'solid'`, `'water_shallow'`, `'water_deep'`,
 * or `'soft_sand'`. Bridges, ramps, all roads (including `desert_sand`), paved pads/docks,
 * and Ro-Ro ferry decks are strictly exempt and always return `'solid'`.
 */
export function classifyTerrainHazard(input: TerrainHazardClassifyInput): TerrainHazardSurface {
  // Elevated bridges/viaducts, active ferry crossings, and ferry boarding decks are always solid
  if (
    input.layer === 1 ||
    input.elevationZ >= 0.06 ||
    input.activeFerryCrossing ||
    input.onFerryDeck
  ) {
    return 'solid';
  }

  // All network roads (including desert_sand tracks) and paved yard/dock pads stay solid
  if (input.roadSurface !== 'offroad' || input.padGrip > 0) {
    return 'solid';
  }

  // Explicit painted surfaces
  if (input.paintedMaterial === 'water_shallow') {
    return 'water_shallow';
  }
  if (input.paintedMaterial === 'water') {
    return 'water_deep';
  }
  if (
    input.paintedMaterial === 'sand' ||
    input.paintedMaterial === 'wet_sand' ||
    input.paintedMaterial === 'desert_dunes'
  ) {
    return 'soft_sand';
  }
  if (input.paintedMaterial !== null) {
    // Explicit solid painted surface (concrete, concrete_port, asphalt, grass, mesa, etc.)
    return 'solid';
  }

  // Natural coastline / river / lake water margins
  if (input.coastMetric < WATER_DEEP_BELOW) {
    return 'water_deep';
  }
  if (input.coastMetric < WATER_SHALLOW_BELOW) {
    return 'water_shallow';
  }

  // Soft coastal beach sand
  if (input.isBeach && (input.shoreKind === 'sand' || input.shoreKind === 'desert')) {
    return 'soft_sand';
  }

  // Off-road desert dunes (exclude oasis=16, rocky canyon mesa=15, firm savanna transition=13)
  if (
    input.biome === 'desert' &&
    input.region !== 16 &&
    input.region !== 15 &&
    input.region !== 13
  ) {
    return 'soft_sand';
  }

  return 'solid';
}

export interface SandSinkStepInput {
  currentSink: number;
  hazardKind: TerrainHazardSurface;
  sandGrip: number;
  throttleActive: boolean;
  absSpeedPx: number;
  dtSec: number;
}

/**
 * Advances `sandSinkRatio` (`0..1`) based on tire `sandGrip`:
 * - Off-road Mud/Sand (`sandGrip >= 0.94`) stays capped <= 0.14 and traverses cleanly.
 * - All-Terrain (`sandGrip >= 0.80`) caps at 0.50 (slow heavy crawl, never completely bogs).
 * - Highway / Winter / Studded (`sandGrip < 0.80`) sink rapidly into bogged stall (`>= 0.82`).
 */
export function stepSandSinkRatio(input: SandSinkStepInput): number {
  const dt = Math.max(0, Math.min(0.1, input.dtSec));
  const cur = Math.max(0, Math.min(1, input.currentSink));

  if (input.hazardKind !== 'soft_sand') {
    return Math.max(0, cur - dt * 1.4);
  }

  const grip = Math.max(0.2, Math.min(1.0, input.sandGrip));
  const maxSink = grip >= 0.94 ? 0.14 : grip >= 0.80 ? 0.50 : 1.0;

  if (cur > maxSink) {
    return Math.max(maxSink, cur - dt * 0.9);
  }

  const movingOrSpinning = input.throttleActive || input.absSpeedPx > 5;
  if (!movingOrSpinning) {
    return cur;
  }

  const baseRate = grip >= 0.94 ? 0.18 : grip >= 0.80 ? 0.34 : (1.15 - grip * 0.65);
  const inputMult = input.throttleActive ? 1.0 : 0.45;
  return Math.min(maxSink, cur + baseRate * inputMult * dt);
}

export interface HazardPhysicsEffects {
  rollingMult: number;
  maxFwdMult: number;
  maxRevMult: number;
  accelMult: number;
  isBoggedInSand: boolean;
}

/**
 * Computes longitudinal drag, acceleration, and speed-cap multipliers for active terrain hazards.
 */
export function computeHazardPhysicsEffects(input: {
  hazardKind: TerrainHazardSurface;
  sandSinkRatio: number;
  sandGrip: number;
}): HazardPhysicsEffects {
  const sink = Math.max(0, Math.min(1, input.sandSinkRatio));
  const grip = Math.max(0.2, Math.min(1, input.sandGrip));

  if (input.hazardKind === 'water_shallow') {
    return {
      rollingMult: 4.8,
      maxFwdMult: 0.25,
      maxRevMult: 0.45,
      accelMult: 0.48,
      isBoggedInSand: false,
    };
  }

  if (input.hazardKind === 'water_deep') {
    return {
      rollingMult: 9.0,
      maxFwdMult: 0.08,
      maxRevMult: 0.15,
      accelMult: 0.18,
      isBoggedInSand: false,
    };
  }

  if (input.hazardKind === 'soft_sand') {
    const isBoggedInSand = grip < 0.80 && sink >= SAND_BOG_THRESHOLD;
    if (isBoggedInSand) {
      return {
        rollingMult: 12.0,
        maxFwdMult: 0.025,
        maxRevMult: 0.04,
        accelMult: 0.08,
        isBoggedInSand: true,
      };
    }

    if (grip >= 0.94) {
      // Off-road Mud/Sand tires glide over sand with gentle resistance
      return {
        rollingMult: 1.25 + sink * 0.4,
        maxFwdMult: 0.84 - sink * 0.18,
        maxRevMult: 0.86,
        accelMult: 0.86,
        isBoggedInSand: false,
      };
    }

    if (grip >= 0.80) {
      // All-terrain tires lose speed under heavy sand drag but keep pulling through
      return {
        rollingMult: 1.55 + sink * 2.2,
        maxFwdMult: 0.68 - sink * 0.42,
        maxRevMult: 0.68 - sink * 0.3,
        accelMult: 0.72 - sink * 0.35,
        isBoggedInSand: false,
      };
    }

    // Highway / winter / studded tires sink rapidly toward full bogging
    const bogNorm = Math.min(1, sink / SAND_BOG_THRESHOLD);
    return {
      rollingMult: 1.8 + bogNorm * 7.5,
      maxFwdMult: Math.max(0.05, 0.58 - bogNorm * 0.53),
      maxRevMult: Math.max(0.08, 0.58 - bogNorm * 0.50),
      accelMult: Math.max(0.14, 0.60 - bogNorm * 0.46),
      isBoggedInSand: false,
    };
  }

  // Solid ground (still clears residual sand drag quickly as sink decays to 0)
  return {
    rollingMult: 1 + sink * 0.8,
    maxFwdMult: 1 - sink * 0.25,
    maxRevMult: 1 - sink * 0.2,
    accelMult: 1 - sink * 0.2,
    isBoggedInSand: false,
  };
}
