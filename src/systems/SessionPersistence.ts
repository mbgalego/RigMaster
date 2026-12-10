import type { TrailerType } from '../entities/Trailer';
import type { RearLightsDamageState, TruckDamageState } from './DamageSystem';
import { createCleanRearLightsDamage, createCleanTruckDamage } from './DamageSystem';
import type { GameMode, TruckWearState } from './ReputationSystem';
import {
  DEFAULT_TRUCK_UPGRADES,
  TRUCK_CATALOG,
  type TruckType,
  type TruckUpgrades,
} from './TruckCatalog';
import { SAVE_KEYS, SaveManager } from './SaveManager';
import { WORLD_GEOGRAPHY_CONFIG } from '../world/WorldGeographyConfig';

/**
 * Pure, Phaser-free live session snapshot persistence for RigMaster.
 *
 * Continuously checkpoints active missions, coupled/loose mission trailers,
 * rigid onboard cargo, active Sandbox truck state, TimeOfDay, and GPS pins
 * so unexpected browser tab reloads or OS memory discards never lose progress.
 * Career and Sandbox snapshots are isolated inside one versioned JSON record.
 */

export const LIVE_SESSION_SCHEMA_VERSION = 1;

export interface PersistedTrailerPose {
  type: TrailerType;
  x: number;
  y: number;
  angle: number;
  layer: 0 | 1;
  trailerHealth: number;
  cargoHealth: number;
  rearLights: RearLightsDamageState;
  maxGForce: number;
  originWobjId?: string;
}

export interface PersistedActiveMissionSnapshot {
  missionId: string;
  phase: 'pickup' | 'transit';
  isRigidMission: boolean;
  hasPickedUpOnce: boolean;
  elapsedSec: number;
  collisions: number;
  minCargoHealth: number;
  peakGForce: number;
  repairedDuringMission: boolean;
  hadJackknife: boolean;
  dirtDistancePx: number;
  startedAtNight: boolean;
  dockApproachStarted: boolean;
  dockDurationSec: number;
  dockHoldSec: number;
  loadHoldSec: number;
  currentStopIndex: number;
  reversedForUnload: boolean;
  trafficViolations: number;
  trafficFineEur: number;
  rigidCargoHealth?: number;
}

export interface PersistedSandboxTruckState {
  type: TruckType;
  upgrades: TruckUpgrades;
  x: number;
  y: number;
  angle: number;
  layer: 0 | 1;
  fuel: number;
  damage: TruckDamageState;
  wear: TruckWearState;
}

export interface PersistedTimeOfDayState {
  dayProgress: number;
  autoCycle: boolean;
  realTime: boolean;
}

export interface PersistedGpsDestSnapshot {
  x: number;
  y: number;
  label: string;
  subtitle?: string;
  kind: 'manual_pin' | 'poi';
  colorHex?: number;
  poiId?: string;
}

export interface PersistedGpsState {
  manualDest: PersistedGpsDestSnapshot | null;
  mutedAutoLegKey: string | null;
}

export interface PersistedModeSession {
  savedAt: number;
  coupledLead: PersistedTrailerPose | null;
  coupledPup: PersistedTrailerPose | null;
  missionPickupLead: PersistedTrailerPose | null;
  missionPickupPup: PersistedTrailerPose | null;
  activeMission: PersistedActiveMissionSnapshot | null;
  sandboxTruck: PersistedSandboxTruckState | null;
  timeOfDay: PersistedTimeOfDayState | null;
  gps: PersistedGpsState | null;
}

export interface PersistedSessionStore {
  version: number;
  career?: PersistedModeSession;
  sandbox?: PersistedModeSession;
}

const VALID_TRAILER_TYPES = new Set<TrailerType>([
  'standard',
  'reefer',
  'container',
  'tanker_milk',
  'long_cargo',
  'flatbed_heavy',
  'timber',
  'tanker_fuel',
  'tanker_chemical',
  'tanker_crude',
  'flatbed_pipes',
  'silo_bulk',
  'container_hazmat',
  'bitrem_lead',
  'bitrem_pup',
  'bitrem_tanker_lead',
  'bitrem_tanker_pup',
  'fragile_glass',
  'tanker_hazmat',
  'livestock_cattle',
  'livestock_equine',
]);

const WORLD_MIN_X_BOUND = WORLD_GEOGRAPHY_CONFIG.bounds.worldMinX - 2500;
const WORLD_MAX_X_BOUND = WORLD_GEOGRAPHY_CONFIG.bounds.worldW + 2500;
const WORLD_MIN_Y_BOUND = WORLD_GEOGRAPHY_CONFIG.bounds.worldMinY - 2500;
const WORLD_MAX_Y_BOUND = WORLD_GEOGRAPHY_CONFIG.bounds.worldH + 2500;

function isValidWorldX(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x) && x >= WORLD_MIN_X_BOUND && x <= WORLD_MAX_X_BOUND;
}

function isValidWorldY(y: unknown): y is number {
  return typeof y === 'number' && Number.isFinite(y) && y >= WORLD_MIN_Y_BOUND && y <= WORLD_MAX_Y_BOUND;
}

function clampFinite(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeRearLights(raw: unknown): RearLightsDamageState {
  const clean = createCleanRearLightsDamage();
  if (!raw || typeof raw !== 'object') return clean;
  const r = raw as Record<string, unknown>;
  return {
    brakeLeft: clampFinite(r.brakeLeft, clean.brakeLeft, 0, 100),
    brakeRight: clampFinite(r.brakeRight, clean.brakeRight, 0, 100),
    reverseLeft: clampFinite(r.reverseLeft, clean.reverseLeft, 0, 100),
    reverseRight: clampFinite(r.reverseRight, clean.reverseRight, 0, 100),
  };
}

function sanitizeDamage(raw: unknown): TruckDamageState {
  const clean = createCleanTruckDamage();
  if (!raw || typeof raw !== 'object') return clean;
  const r = raw as Record<string, unknown>;
  return {
    engine: clampFinite(r.engine, clean.engine, 0, 100),
    radiator: clampFinite(r.radiator, clean.radiator, 0, 100),
    steering: clampFinite(r.steering, clean.steering, 0, 100),
    chassis: clampFinite(r.chassis, clean.chassis, 0, 100),
    lights: clampFinite(r.lights, clean.lights, 0, 100),
    leftLight: clampFinite(r.leftLight, clean.leftLight, 0, 100),
    rightLight: clampFinite(r.rightLight, clean.rightLight, 0, 100),
    rearLights: sanitizeRearLights(r.rearLights),
    overall: clampFinite(r.overall, clean.overall, 0, 100),
    steerPull: clampFinite(r.steerPull, clean.steerPull, -1, 1),
  };
}

function sanitizeWear(raw: unknown): TruckWearState {
  const clean: TruckWearState = { engine: 100, brakes: 100, tires: 100 };
  if (!raw || typeof raw !== 'object') return clean;
  const r = raw as Record<string, unknown>;
  return {
    engine: clampFinite(r.engine, clean.engine, 0, 100),
    brakes: clampFinite(r.brakes, clean.brakes, 0, 100),
    tires: clampFinite(r.tires, clean.tires, 0, 100),
  };
}

function sanitizeUpgrades(raw: unknown): TruckUpgrades {
  const base: TruckUpgrades = { ...DEFAULT_TRUCK_UPGRADES };
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (r.engine === 'stock' || r.engine === 'stage1' || r.engine === 'stage2') {
    base.engine = r.engine;
  }
  if (r.brakes === 'stock' || r.brakes === 'ceramic' || r.brakes === 'water_cooled') {
    base.brakes = r.brakes;
  }
  if (r.suspension === 'stock' || r.suspension === 'heavy_duty' || r.suspension === 'air_ride') {
    base.suspension = r.suspension;
  }
  if (
    r.tires === 'highway' ||
    r.tires === 'all_terrain' ||
    r.tires === 'winter' ||
    r.tires === 'studded_chains' ||
    r.tires === 'offroad_mud'
  ) {
    base.tires = r.tires;
  }
  base.snowChainsMounted = Boolean(r.snowChainsMounted);
  base.desertCooling = Boolean(r.desertCooling);
  return base;
}

function sanitizeTrailerPose(raw: unknown): PersistedTrailerPose | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.type !== 'string' || !VALID_TRAILER_TYPES.has(r.type as TrailerType)) return null;
  if (!isValidWorldX(r.x) || !isValidWorldY(r.y)) return null;
  if (typeof r.angle !== 'number' || !Number.isFinite(r.angle)) return null;
  return {
    type: r.type as TrailerType,
    x: r.x,
    y: r.y,
    angle: r.angle,
    layer: r.layer === 1 ? 1 : 0,
    trailerHealth: clampFinite(r.trailerHealth, 100, 0, 100),
    cargoHealth: clampFinite(r.cargoHealth, 100, 0, 100),
    rearLights: sanitizeRearLights(r.rearLights),
    maxGForce: clampFinite(r.maxGForce, 0, 0, 100),
    originWobjId: typeof r.originWobjId === 'string' && r.originWobjId.length > 0 ? r.originWobjId : undefined,
  };
}

function sanitizeActiveMission(raw: unknown): PersistedActiveMissionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.missionId !== 'string' || r.missionId.trim().length === 0) return null;
  return {
    missionId: r.missionId.trim(),
    phase: r.phase === 'transit' ? 'transit' : 'pickup',
    isRigidMission: Boolean(r.isRigidMission),
    hasPickedUpOnce: Boolean(r.hasPickedUpOnce),
    elapsedSec: clampFinite(r.elapsedSec, 0, 0, 1_000_000),
    collisions: Math.max(0, Math.round(clampFinite(r.collisions, 0, 0, 100_000))),
    minCargoHealth: clampFinite(r.minCargoHealth, 100, 0, 100),
    peakGForce: clampFinite(r.peakGForce, 0, 0, 100),
    repairedDuringMission: Boolean(r.repairedDuringMission),
    hadJackknife: Boolean(r.hadJackknife),
    dirtDistancePx: clampFinite(r.dirtDistancePx, 0, 0, 100_000_000),
    startedAtNight: Boolean(r.startedAtNight),
    dockApproachStarted: Boolean(r.dockApproachStarted),
    dockDurationSec: clampFinite(r.dockDurationSec, 0, 0, 100_000),
    dockHoldSec: clampFinite(r.dockHoldSec, 0, 0, 120),
    loadHoldSec: clampFinite(r.loadHoldSec, 0, 0, 120),
    currentStopIndex: Math.max(0, Math.floor(clampFinite(r.currentStopIndex, 0, 0, 64))),
    reversedForUnload: Boolean(r.reversedForUnload),
    trafficViolations: Math.max(0, Math.round(clampFinite(r.trafficViolations, 0, 0, 10_000))),
    trafficFineEur: Math.max(0, Math.round(clampFinite(r.trafficFineEur, 0, 0, 10_000_000))),
    rigidCargoHealth:
      typeof r.rigidCargoHealth === 'number' && Number.isFinite(r.rigidCargoHealth)
        ? clampFinite(r.rigidCargoHealth, 100, 0, 100)
        : undefined,
  };
}

function sanitizeSandboxTruck(raw: unknown): PersistedSandboxTruckState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.type !== 'string' || !Object.prototype.hasOwnProperty.call(TRUCK_CATALOG, r.type)) {
    return null;
  }
  if (!isValidWorldX(r.x) || !isValidWorldY(r.y)) return null;
  if (typeof r.angle !== 'number' || !Number.isFinite(r.angle)) return null;
  return {
    type: r.type as TruckType,
    upgrades: sanitizeUpgrades(r.upgrades),
    x: r.x,
    y: r.y,
    angle: r.angle,
    layer: r.layer === 1 ? 1 : 0,
    fuel: clampFinite(r.fuel, 200, 0, 5000),
    damage: sanitizeDamage(r.damage),
    wear: sanitizeWear(r.wear),
  };
}

function sanitizeTimeOfDay(raw: unknown): PersistedTimeOfDayState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.dayProgress !== 'number' || !Number.isFinite(r.dayProgress)) return null;
  const normProgress = ((r.dayProgress % 1) + 1) % 1;
  return {
    dayProgress: normProgress,
    autoCycle: Boolean(r.autoCycle),
    realTime: Boolean(r.realTime),
  };
}

function sanitizeGpsState(raw: unknown): PersistedGpsState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  let manualDest: PersistedGpsDestSnapshot | null = null;
  if (r.manualDest && typeof r.manualDest === 'object') {
    const md = r.manualDest as Record<string, unknown>;
    if (isValidWorldX(md.x) && isValidWorldY(md.y) && typeof md.label === 'string' && md.label.length > 0) {
      manualDest = {
        x: md.x,
        y: md.y,
        label: md.label.slice(0, 140),
        subtitle: typeof md.subtitle === 'string' ? md.subtitle.slice(0, 140) : undefined,
        kind: md.kind === 'poi' ? 'poi' : 'manual_pin',
        colorHex: typeof md.colorHex === 'number' && Number.isFinite(md.colorHex) ? md.colorHex : undefined,
        poiId: typeof md.poiId === 'string' ? md.poiId : undefined,
      };
    }
  }
  const mutedAutoLegKey =
    typeof r.mutedAutoLegKey === 'string' && r.mutedAutoLegKey.length > 0
      ? r.mutedAutoLegKey
      : null;
  if (!manualDest && !mutedAutoLegKey) return null;
  return { manualDest, mutedAutoLegKey };
}

export function sanitizeModeSession(raw: unknown): PersistedModeSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return {
    savedAt: clampFinite(r.savedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
    coupledLead: sanitizeTrailerPose(r.coupledLead),
    coupledPup: sanitizeTrailerPose(r.coupledPup),
    missionPickupLead: sanitizeTrailerPose(r.missionPickupLead),
    missionPickupPup: sanitizeTrailerPose(r.missionPickupPup),
    activeMission: sanitizeActiveMission(r.activeMission),
    sandboxTruck: sanitizeSandboxTruck(r.sandboxTruck),
    timeOfDay: sanitizeTimeOfDay(r.timeOfDay),
    gps: sanitizeGpsState(r.gps),
  };
}

function readSessionStore(): PersistedSessionStore {
  const parsed = SaveManager.readJson<Record<string, unknown>>(SAVE_KEYS.liveSession);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { version: LIVE_SESSION_SCHEMA_VERSION };
  }
  const out: PersistedSessionStore = {
    version: LIVE_SESSION_SCHEMA_VERSION,
  };
  const career = sanitizeModeSession(parsed.career);
  if (career) out.career = career;
  const sandbox = sanitizeModeSession(parsed.sandbox);
  if (sandbox) out.sandbox = sandbox;
  return out;
}

export function loadModeSession(mode: GameMode): PersistedModeSession | null {
  const store = readSessionStore();
  return mode === 'sandbox' ? store.sandbox ?? null : store.career ?? null;
}

export function saveModeSession(mode: GameMode, session: PersistedModeSession): boolean {
  const sanitized = sanitizeModeSession(session);
  if (!sanitized) return false;
  const store = readSessionStore();
  if (mode === 'sandbox') {
    store.sandbox = sanitized;
  } else {
    store.career = sanitized;
  }
  return SaveManager.writeJson(SAVE_KEYS.liveSession, store);
}

export function clearModeSession(mode: GameMode): void {
  const store = readSessionStore();
  if (mode === 'sandbox') {
    delete store.sandbox;
  } else {
    delete store.career;
  }
  if (!store.career && !store.sandbox) {
    SaveManager.removeKey(SAVE_KEYS.liveSession);
  } else {
    SaveManager.writeJson(SAVE_KEYS.liveSession, store);
  }
}

export function clearAllModeSessions(): void {
  SaveManager.removeKey(SAVE_KEYS.liveSession);
}
