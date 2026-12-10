import type { TrailerType } from '../entities/Trailer';

export type ImpactZone = 'front' | 'side' | 'rear';

export interface RearLightsDamageState {
  brakeLeft: number;    // 0..100 (left stop / tail lamp)
  brakeRight: number;   // 0..100 (right stop / tail lamp)
  reverseLeft: number;  // 0..100 (left reverse lamp)
  reverseRight: number; // 0..100 (right reverse lamp)
}

export interface TruckDamageState {
  engine: number;     // 0..100 (affects torque & top speed)
  radiator: number;   // 0..100 (front impacts damage cooling; low health accelerates engine wear & derates power)
  steering: number;   // 0..100 (affects steering response & slight pull)
  chassis: number;    // 0..100 (structural integrity)
  lights: number;     // 0..100 (combined front + rear lighting integrity)
  leftLight: number;  // 0..100 (front-left headlamp)
  rightLight: number; // 0..100 (front-right headlamp)
  rearLights: RearLightsDamageState;
  overall: number;    // 0..100 (weighted average)
  steerPull: number;  // -1..+1 lateral bias direction from off-center hits
}

export interface ImpactEvent {
  x: number;
  y: number;
  speedPxS: number;
  zone: ImpactZone;
  sideSign: -1 | 0 | 1;
  target: 'truck' | 'trailer';
  damageDealt: number;
  cargoDamageDealt: number;
}

export interface CargoSensitivityProfile {
  /** Minimum normal impact speed (px/s) before cargo takes damage (~4.5 px/s = 1 km/h). */
  minImpactPxS: number;
  /** Multiplier applied to (speedPxS - minImpactPxS). */
  impactScale: number;
  /** Centripetal/lateral acceleration threshold (px/s^2) before cornering wear starts. */
  lateralGThreshold: number;
  /** Cargo damage per second when driving fast off-road. */
  offroadPenaltyRate: number;
  /** Cargo damage per second during severe/locked jackknife. */
  jackknifeRate: number;
}

export const CARGO_PROFILES: Record<TrailerType, CargoSensitivityProfile> = {
  standard: {
    minImpactPxS: 28,
    impactScale: 0.14,
    lateralGThreshold: 122,
    offroadPenaltyRate: 0.35,
    jackknifeRate: 4.0,
  },
  reefer: {
    minImpactPxS: 24,
    impactScale: 0.19,
    lateralGThreshold: 116,
    offroadPenaltyRate: 0.55,
    jackknifeRate: 4.8,
  },
  container: {
    minImpactPxS: 29,
    impactScale: 0.13,
    lateralGThreshold: 120,
    offroadPenaltyRate: 0.32,
    jackknifeRate: 3.8,
  },
  tanker_milk: {
    minImpactPxS: 22,
    impactScale: 0.21,
    lateralGThreshold: 98,
    offroadPenaltyRate: 0.7,
    jackknifeRate: 5.5,
  },
  long_cargo: {
    minImpactPxS: 24,
    impactScale: 0.19,
    lateralGThreshold: 110,
    offroadPenaltyRate: 0.55,
    jackknifeRate: 5.5,
  },
  flatbed_heavy: {
    minImpactPxS: 30,
    impactScale: 0.16,
    lateralGThreshold: 105,
    offroadPenaltyRate: 0.4,
    jackknifeRate: 5.0,
  },
  timber: {
    minImpactPxS: 26,
    impactScale: 0.17,
    lateralGThreshold: 108,
    offroadPenaltyRate: 0.25,
    jackknifeRate: 4.5,
  },
  tanker_fuel: {
    minImpactPxS: 20,
    impactScale: 0.25,
    lateralGThreshold: 90,
    offroadPenaltyRate: 0.85,
    jackknifeRate: 6.8,
  },
  bitrem_lead: {
    minImpactPxS: 25,
    impactScale: 0.16,
    lateralGThreshold: 115,
    offroadPenaltyRate: 0.45,
    jackknifeRate: 6.5,
  },
  bitrem_pup: {
    minImpactPxS: 25,
    impactScale: 0.16,
    lateralGThreshold: 112,
    offroadPenaltyRate: 0.45,
    jackknifeRate: 7.0,
  },
  bitrem_tanker_lead: {
    minImpactPxS: 21,
    impactScale: 0.23,
    lateralGThreshold: 95,
    offroadPenaltyRate: 0.75,
    jackknifeRate: 7.2,
  },
  bitrem_tanker_pup: {
    minImpactPxS: 21,
    impactScale: 0.23,
    lateralGThreshold: 92,
    offroadPenaltyRate: 0.75,
    jackknifeRate: 7.6,
  },
  fragile_glass: {
    minImpactPxS: 16,
    impactScale: 0.34,
    lateralGThreshold: 82,
    offroadPenaltyRate: 2.6,
    jackknifeRate: 9.0,
  },
  tanker_hazmat: {
    minImpactPxS: 15,
    impactScale: 0.36,
    lateralGThreshold: 78,
    offroadPenaltyRate: 2.4,
    jackknifeRate: 9.5,
  },
  tanker_chemical: {
    minImpactPxS: 16,
    impactScale: 0.34,
    lateralGThreshold: 80,
    offroadPenaltyRate: 2.2,
    jackknifeRate: 9.0,
  },
  tanker_crude: {
    minImpactPxS: 22,
    impactScale: 0.22,
    lateralGThreshold: 92,
    offroadPenaltyRate: 0.65,
    jackknifeRate: 6.4,
  },
  flatbed_pipes: {
    minImpactPxS: 28,
    impactScale: 0.17,
    lateralGThreshold: 106,
    offroadPenaltyRate: 0.35,
    jackknifeRate: 5.0,
  },
  silo_bulk: {
    minImpactPxS: 25,
    impactScale: 0.18,
    lateralGThreshold: 102,
    offroadPenaltyRate: 0.55,
    jackknifeRate: 5.2,
  },
  container_hazmat: {
    minImpactPxS: 18,
    impactScale: 0.31,
    lateralGThreshold: 88,
    offroadPenaltyRate: 1.9,
    jackknifeRate: 8.2,
  },
  livestock_cattle: {
    minImpactPxS: 19,
    impactScale: 0.29,
    lateralGThreshold: 84,
    offroadPenaltyRate: 1.4,
    jackknifeRate: 8.5,
  },
  livestock_equine: {
    minImpactPxS: 17,
    impactScale: 0.33,
    lateralGThreshold: 78,
    offroadPenaltyRate: 1.8,
    jackknifeRate: 9.2,
  },
};

/** World scale: 13.6m trailer = 220px (~16.2 px/m). 1g (9.81 m/s^2) ≈ 159 px/s^2. */
export const PX_PER_G = 159;
/** Equivalent deceleration pulse duration (s) used to translate collision impulse speed into peak g. */
export const IMPACT_DECEL_WINDOW_S = 0.15;

export function accelPxS2ToG(accelPxS2: number): number {
  return Math.abs(accelPxS2) / PX_PER_G;
}

export function impactSpeedPxSToG(speedPxS: number): number {
  return (Math.abs(speedPxS) / IMPACT_DECEL_WINDOW_S) / PX_PER_G;
}

export const MIN_TRUCK_DAMAGE_SPEED_PXS = 22; // ~4.9 km/h — gentle parking bumps cause zero wear
export const MIN_TRAILER_DAMAGE_SPEED_PXS = 24;
export const DAMAGE_COOLDOWN_MS = 200;

export function createCleanRearLightsDamage(): RearLightsDamageState {
  return {
    brakeLeft: 100,
    brakeRight: 100,
    reverseLeft: 100,
    reverseRight: 100,
  };
}

export function createCleanTruckDamage(): TruckDamageState {
  return {
    engine: 100,
    radiator: 100,
    steering: 100,
    chassis: 100,
    lights: 100,
    leftLight: 100,
    rightLight: 100,
    rearLights: createCleanRearLightsDamage(),
    overall: 100,
    steerPull: 0,
  };
}

export function computeCombinedLightsHealth(d: TruckDamageState): number {
  const frontAvg = (d.leftLight + d.rightLight) * 0.5;
  const r = d.rearLights;
  const rearAvg = (r.brakeLeft + r.brakeRight + r.reverseLeft + r.reverseRight) * 0.25;
  return Math.round(frontAvg * 0.65 + rearAvg * 0.35);
}

export function computeTruckOverall(d: TruckDamageState): number {
  const rad = typeof d.radiator === 'number' ? d.radiator : 100;
  const raw = d.engine * 0.34 + rad * 0.12 + d.steering * 0.22 + d.chassis * 0.22 + d.lights * 0.10;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** Returns true only when the tractor has zero structural/mechanical/optical damage (100% integrity). */
export function isTruckDamageAt100(d: TruckDamageState): boolean {
  const rad = typeof d.radiator === 'number' ? d.radiator : 100;
  const r = d.rearLights;
  return (
    d.overall >= 100 &&
    Math.round(d.engine) >= 100 &&
    Math.round(rad) >= 100 &&
    Math.round(d.steering) >= 100 &&
    Math.round(d.chassis) >= 100 &&
    Math.round(d.lights) >= 100 &&
    Math.round(d.leftLight) >= 100 &&
    Math.round(d.rightLight) >= 100 &&
    Math.round(r.brakeLeft) >= 100 &&
    Math.round(r.brakeRight) >= 100 &&
    Math.round(r.reverseLeft) >= 100 &&
    Math.round(r.reverseRight) >= 100
  );
}

export interface HeadlightOutput {
  active: boolean;
  factor: number; // 0..1 brightness/range scale
}

/**
 * Computes live output for a single lamp (headlight, brake/tail, or reverse) from its 0..100 health:
 *  - >= 75%: full illumination (1.0)
 *  - 45..74%: noticeably dimmed/cracked lamp (0.35..1.0)
 *  - 25..44%: failing electrical contact (intermittent flicker at 0.42)
 *  - < 25%: smashed / burnt out — completely OFF (stops illuminating)
 */
export function computeLampOutput(health: number, nowMs: number, phaseOffset: number): HeadlightOutput {
  if (health < 25) {
    return { active: false, factor: 0 };
  }
  if (health < 45) {
    const wave = Math.sin(nowMs * 0.028 + phaseOffset) + 0.45 * Math.sin(nowMs * 0.071 + phaseOffset);
    return wave > 0.25 ? { active: true, factor: 0.42 } : { active: false, factor: 0 };
  }
  if (health < 75) {
    return { active: true, factor: 0.35 + 0.65 * ((health - 45) / 30) };
  }
  return { active: true, factor: 1.0 };
}

export const computeHeadlightOutput = computeLampOutput;

/**
 * Resolves live left/right headlight output while remaining compatible with direct
 * `damage.lights` overrides (e.g. tests setting `damage.lights = 0`).
 */
export function getEffectiveHeadlightStates(
  d: TruckDamageState,
  nowMs: number,
): { left: HeadlightOutput; right: HeadlightOutput } {
  const expected = computeCombinedLightsHealth(d);
  const manualOverride = Math.abs(expected - Math.round(d.lights)) > 2;
  const leftHp = manualOverride ? d.lights : d.leftLight;
  const rightHp = manualOverride ? d.lights : d.rightLight;
  return {
    left: computeLampOutput(leftHp, nowMs, 0),
    right: computeLampOutput(rightHp, nowMs, 1.9),
  };
}

/**
 * Resolves live rear brake/tail and reverse lamp outputs from a RearLightsDamageState
 * (optionally falling back to a manual scalar `lights` override when provided).
 */
export function getEffectiveRearLightStates(
  r: RearLightsDamageState,
  nowMs: number,
  manualLightsOverride?: number,
): {
  brakeLeft: HeadlightOutput;
  brakeRight: HeadlightOutput;
  reverseLeft: HeadlightOutput;
  reverseRight: HeadlightOutput;
} {
  const useOverride = manualLightsOverride !== undefined;
  return {
    brakeLeft: computeLampOutput(useOverride ? manualLightsOverride : r.brakeLeft, nowMs, 0.7),
    brakeRight: computeLampOutput(useOverride ? manualLightsOverride : r.brakeRight, nowMs, 2.4),
    reverseLeft: computeLampOutput(useOverride ? manualLightsOverride : r.reverseLeft, nowMs, 1.3),
    reverseRight: computeLampOutput(useOverride ? manualLightsOverride : r.reverseRight, nowMs, 3.1),
  };
}

export function getTruckEffectiveRearLightStates(d: TruckDamageState, nowMs: number) {
  const expected = computeCombinedLightsHealth(d);
  const manualOverride = Math.abs(expected - Math.round(d.lights)) > 2 ? d.lights : undefined;
  return getEffectiveRearLightStates(d.rearLights, nowMs, manualOverride);
}

/**
 * Applies rear impact damage directly to stop/tail and reverse lamps based on
 * impact speed and lateral offset (corner hits burn out that side faster).
 */
export function applyRearLightsImpactDamage(
  r: RearLightsDamageState,
  speedPxS: number,
  sideSign: -1 | 0 | 1,
  minSpeedPxS: number,
): void {
  if (speedPxS < minSpeedPxS) return;
  const baseHit = Math.min(85, Math.max(8, (speedPxS - minSpeedPxS) * 1.65));

  if (sideSign === -1) {
    r.brakeLeft = Math.max(0, r.brakeLeft - baseHit * 1.5);
    r.reverseLeft = Math.max(0, r.reverseLeft - baseHit * 1.2);
    r.brakeRight = Math.max(0, r.brakeRight - baseHit * 0.15);
    r.reverseRight = Math.max(0, r.reverseRight - baseHit * 0.15);
  } else if (sideSign === 1) {
    r.brakeRight = Math.max(0, r.brakeRight - baseHit * 1.5);
    r.reverseRight = Math.max(0, r.reverseRight - baseHit * 1.2);
    r.brakeLeft = Math.max(0, r.brakeLeft - baseHit * 0.15);
    r.reverseLeft = Math.max(0, r.reverseLeft - baseHit * 0.15);
  } else {
    r.brakeLeft = Math.max(0, r.brakeLeft - baseHit * 1.45);
    r.brakeRight = Math.max(0, r.brakeRight - baseHit * 1.45);
    r.reverseLeft = Math.max(0, r.reverseLeft - baseHit * 1.45);
    r.reverseRight = Math.max(0, r.reverseRight - baseHit * 1.45);
  }
}

/**
 * Computes normal impact speed in px/s from Matter collision data + kinematic velocities.
 */
export function computeNormalImpactSpeedPxS(
  vxA: number,
  vyA: number,
  vxB: number,
  vyB: number,
  bodyVelAx: number,
  bodyVelAy: number,
  bodyVelBx: number,
  bodyVelBy: number,
  normal?: { x: number; y: number } | null,
): number {
  let rvx = vxA - vxB;
  let rvy = vyA - vyB;
  if (Math.hypot(rvx, rvy) < 0.5) {
    // Fallback to Matter per-step displacement velocity (~60Hz)
    rvx = (bodyVelAx - bodyVelBx) * 60;
    rvy = (bodyVelAy - bodyVelBy) * 60;
  }
  const totalSpeed = Math.hypot(rvx, rvy);
  if (totalSpeed < 0.01) return 0;

  if (normal && (Math.abs(normal.x) > 1e-4 || Math.abs(normal.y) > 1e-4)) {
    const nLen = Math.hypot(normal.x, normal.y) || 1;
    const nx = normal.x / nLen;
    const ny = normal.y / nLen;
    const normalProj = Math.abs(rvx * nx + rvy * ny);
    // Blend a small tangential component (0.25) so high-speed wall scrapes still register
    return Math.max(normalProj, totalSpeed * 0.35);
  }
  return totalSpeed;
}

/**
 * Maps a world collision contact point into the vehicle's local forward/right axes.
 * At angle 0, RigMaster forward is (0, -1) and right is (1, 0).
 */
export function localizeImpact(
  bodyX: number,
  bodyY: number,
  bodyAngle: number,
  width: number,
  length: number,
  contactPoint: { x: number; y: number },
): { zone: ImpactZone; sideSign: -1 | 0 | 1 } {
  const dx = contactPoint.x - bodyX;
  const dy = contactPoint.y - bodyY;
  const fwdX = Math.sin(bodyAngle);
  const fwdY = -Math.cos(bodyAngle);
  const latX = Math.cos(bodyAngle);
  const latY = Math.sin(bodyAngle);

  const localFwd = dx * fwdX + dy * fwdY;
  const localRight = dx * latX + dy * latY;

  let zone: ImpactZone = 'side';
  if (localFwd > length * 0.22) {
    zone = 'front';
  } else if (localFwd < -length * 0.22) {
    zone = 'rear';
  }

  let sideSign: -1 | 0 | 1 = 0;
  if (Math.abs(localRight) > width * 0.18) {
    sideSign = localRight > 0 ? 1 : -1;
  }

  return { zone, sideSign };
}

/**
 * Applies impact damage across truck subsystems and returns the overall integrity drop.
 */
export function applyTruckImpactDamage(
  state: TruckDamageState,
  speedPxS: number,
  zone: ImpactZone,
  sideSign: -1 | 0 | 1,
): number {
  if (speedPxS < MIN_TRUCK_DAMAGE_SPEED_PXS) return 0;

  const prevOverall = state.overall;
  if (typeof state.radiator !== 'number') state.radiator = 100;
  const excess = speedPxS - MIN_TRUCK_DAMAGE_SPEED_PXS;
  const baseSeverity = Math.min(28, Math.max(0.8, excess * 0.16));

  if (zone === 'front') {
    state.engine = Math.max(0, state.engine - baseSeverity * 0.95);
    state.radiator = Math.max(0, state.radiator - baseSeverity * 1.35);
    state.chassis = Math.max(0, state.chassis - baseSeverity * 0.85);
    if (sideSign === -1) {
      state.leftLight = Math.max(0, state.leftLight - baseSeverity * 3.6);
      state.rightLight = Math.max(0, state.rightLight - baseSeverity * 0.2);
    } else if (sideSign === 1) {
      state.rightLight = Math.max(0, state.rightLight - baseSeverity * 3.6);
      state.leftLight = Math.max(0, state.leftLight - baseSeverity * 0.2);
    } else {
      state.leftLight = Math.max(0, state.leftLight - baseSeverity * 2.0);
      state.rightLight = Math.max(0, state.rightLight - baseSeverity * 2.0);
    }
    state.lights = computeCombinedLightsHealth(state);
    if (sideSign !== 0) {
      state.steering = Math.max(0, state.steering - baseSeverity * 0.5);
      state.steerPull = Math.max(-1, Math.min(1, state.steerPull + sideSign * 0.25));
    }
  } else if (zone === 'side') {
    state.steering = Math.max(0, state.steering - baseSeverity * 0.85);
    state.chassis = Math.max(0, state.chassis - baseSeverity * 0.8);
    state.engine = Math.max(0, state.engine - baseSeverity * 0.2);
    state.radiator = Math.max(0, state.radiator - baseSeverity * 0.18);
    if (sideSign !== 0) {
      state.steerPull = Math.max(-1, Math.min(1, state.steerPull + sideSign * 0.35));
    }
  } else {
    state.chassis = Math.max(0, state.chassis - baseSeverity * 0.9);
    state.engine = Math.max(0, state.engine - baseSeverity * 0.2);
    applyRearLightsImpactDamage(state.rearLights, speedPxS, sideSign, MIN_TRUCK_DAMAGE_SPEED_PXS);
    state.lights = computeCombinedLightsHealth(state);
  }

  state.overall = computeTruckOverall(state);
  return Math.max(0, prevOverall - state.overall);
}

/**
 * Computes structural trailer and cargo integrity drops from an impact speed in px/s.
 */
export function applyTrailerAndCargoImpact(
  trailerHealth: number,
  cargoHealth: number,
  profile: CargoSensitivityProfile,
  speedPxS: number,
): { trailerHealth: number; cargoHealth: number; trailerLoss: number; cargoLoss: number } {
  let trailerLoss = 0;
  let cargoLoss = 0;

  if (speedPxS >= MIN_TRAILER_DAMAGE_SPEED_PXS) {
    trailerLoss = Math.min(22, Math.max(0.5, (speedPxS - MIN_TRAILER_DAMAGE_SPEED_PXS) * 0.14));
  }
  if (speedPxS >= profile.minImpactPxS) {
    cargoLoss = Math.min(35, Math.max(1, (speedPxS - profile.minImpactPxS) * profile.impactScale));
  }

  const nextTrailer = Math.max(0, trailerHealth - trailerLoss);
  const nextCargo = Math.max(0, cargoHealth - cargoLoss);
  return {
    trailerHealth: nextTrailer,
    cargoHealth: nextCargo,
    trailerLoss: trailerHealth - nextTrailer,
    cargoLoss: cargoHealth - nextCargo,
  };
}

export type CargoWearSurface = 'asphalt' | 'cobble' | 'dirt' | 'snow' | 'ice' | 'desert_sand' | 'offroad';

export interface SurfaceCargoTireRatings {
  dirtGrip?: number;
  offroadGrip?: number;
  sandGrip?: number;
}

/**
 * Computes continuous cargo integrity loss rate (%/s) from road surface roughness & speed.
 *
 * - Paved (`asphalt`, `cobble`) and winter (`snow`, `ice`) roads do NOT inflict vibration cargo damage
 *   (winter roads challenge traction/braking instead of bouncing the cargo).
 * - Designated `desert_sand` roads are safe at all normal highway speeds (up to ~67 km/h on stock tires,
 *   ~78 km/h on All-Terrain, ~88 km/h on Off-Road Mud/Sand), applying mild progressive vibration wear
 *   only if speeding excessively on loose sand.
 * - `dirt` logging trails are safe up to ~51 km/h (~69 km/h with All-Terrain/Off-Road tires).
 * - True `offroad` driving off the road applies full off-road cargo wear above maneuvering speeds.
 */
export function computeSurfaceCargoWearRate(
  surface: CargoWearSurface,
  speedPxS: number,
  offroadPenaltyRate: number,
  tires?: SurfaceCargoTireRatings,
): number {
  const spd = Math.abs(speedPxS);
  if (offroadPenaltyRate <= 0 || spd <= 75) return 0;

  if (surface === 'asphalt' || surface === 'cobble' || surface === 'snow' || surface === 'ice') {
    return 0;
  }

  if (surface === 'desert_sand') {
    const sandGrip = tires?.sandGrip ?? 0.52;
    const safeSpeedPxS = sandGrip >= 0.92 ? 215 : sandGrip >= 0.78 ? 190 : 165;
    if (spd <= safeSpeedPxS) return 0;
    const excessRatio = Math.min(1, (spd - safeSpeedPxS) / 45);
    return offroadPenaltyRate * 0.35 * excessRatio;
  }

  if (surface === 'dirt') {
    const dirtGrip = tires?.dirtGrip ?? 0.50;
    const safeSpeedPxS = dirtGrip >= 0.78 ? 168 : 125;
    if (spd <= safeSpeedPxS) return 0;
    const excessRatio = Math.min(1, (spd - safeSpeedPxS) / 55);
    return offroadPenaltyRate * 0.55 * excessRatio;
  }

  // True off-road terrain (grass, forest floor, open desert dunes, rocks)
  const offroadGrip = tires?.offroadGrip ?? 0.48;
  const safeOffroadPxS = offroadGrip >= 0.80 ? 95 : 75;
  if (spd <= safeOffroadPxS) return 0;
  const tireMitigation = offroadGrip >= 0.80 ? 0.6 : 1.0;
  return offroadPenaltyRate * tireMitigation;
}

