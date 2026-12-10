import { OFFICIAL_HUB_IDS, type HubId } from './GarageSystem';
import type { TrailerType } from '../entities/Trailer';
import { createCleanTruckDamage, type TruckDamageState } from './DamageSystem';
import {
  DEFAULT_TRUCK_UPGRADES,
  TRUCK_CATALOG,
  TRUCK_LIST,
  type BrakesUpgradeId,
  type CertificateId,
  type EngineUpgradeId,
  type SuspensionUpgradeId,
  type TiresUpgradeId,
  type TruckType,
  type TruckUpgrades,
  type UpgradeSlot,
} from './TruckCatalog';
import {
  DESERT_COOLING_KIT_PRICE_EUR,
  SNOW_CHAINS_KIT_PRICE_EUR,
  STARTING_CAREER_MONEY_EUR,
  formatEur,
  getUpgradePriceEur,
} from './EconomyMath';
import { SAVE_KEYS } from './SaveManager';
import { clearModeSession, type PersistedSandboxTruckState } from './SessionPersistence';
import { BaseSystem } from './BaseSystem';
import { DEFAULT_COMPANY_PROFILE, createSandboxBaseState } from './BaseCatalog';
import { DEFAULT_BASE_GATE_ANCHOR, resolvePlayerBaseWorldGeometry } from '../world/BaseLayout';
import {
  CLEAN_KM_FOR_POINT_RECOVERY,
  MAX_DRIVER_POINTS,
  MAX_TRAFFIC_OFFENSE_TIER,
  computeProgressiveTrafficFine,
} from './TrafficEnforcementMath';

export type GameMode = 'career' | 'sandbox';
export type MissionRating = 'S' | 'A' | 'B' | 'C';
export type ExpenseCategory = 'fuel' | 'repair' | 'upgrade' | 'truck' | 'base' | 'ferry' | 'other';

export interface CareerStats {
  missionsCompleted: number;
  missionsByRating: Record<MissionRating, number>;
  perfectDeliveries: number;
  totalDistanceKm: number;
  totalFuelLiters: number;
  ferryCrossings: number;
  totalMissionBonusEur: number;
  totalPenaltiesEur: number;
  expensesByCategory: Record<ExpenseCategory, number>;
  driverPoints: number;
  trafficOffenseTier: number;
  redLightViolations: number;
  totalTrafficFinesEur: number;
  cleanDistanceAccumKm: number;
}

export interface DriverLicenseRecord {
  driverPoints: number;
  maxDriverPoints: number;
  trafficOffenseTier: number;
  maxOffenseTier: number;
  redLightViolations: number;
  totalTrafficFinesEur: number;
  cleanDistanceAccumKm: number;
  kmToNextRecovery: number;
}

export interface RedLightPenaltyResult {
  appliedCareerPenalty: boolean;
  fineEur: number;
  paidEur: number;
  pointsLost: number;
  pointsAfter: number;
  offenseTierUsed: number;
  offenseTierAfter: number;
  multiplier: number;
  balanceAfterEur: number;
}

export interface DriverRankInfo {
  title: string;
  level: number;
  nextTitle: string | null;
  progressPct: number;
  nextThresholdRep: number | null;
}

export function createInitialCareerStats(): CareerStats {
  return {
    missionsCompleted: 0,
    missionsByRating: { S: 0, A: 0, B: 0, C: 0 },
    perfectDeliveries: 0,
    totalDistanceKm: 0,
    totalFuelLiters: 0,
    ferryCrossings: 0,
    totalMissionBonusEur: 0,
    totalPenaltiesEur: 0,
    expensesByCategory: { fuel: 0, repair: 0, upgrade: 0, truck: 0, base: 0, ferry: 0, other: 0 },
    driverPoints: MAX_DRIVER_POINTS,
    trafficOffenseTier: 0,
    redLightViolations: 0,
    totalTrafficFinesEur: 0,
    cleanDistanceAccumKm: 0,
  };
}

const DRIVER_RANKS: Array<{ minRep: number; title: string }> = [
  { minRep: 0, title: 'Aprendiz de Estrada' },
  { minRep: 500, title: 'Motorista Regional' },
  { minRep: 1500, title: 'Transportador Sénior' },
  { minRep: 3500, title: 'Comandante de Frota' },
  { minRep: 7000, title: 'Magnata da Logística' },
  { minRep: 12000, title: 'Lenda do RigWorld' },
];

export function computeDriverRank(totalRep: number): DriverRankInfo {
  let idx = 0;
  for (let i = 0; i < DRIVER_RANKS.length; i++) {
    if (totalRep >= DRIVER_RANKS[i].minRep) idx = i;
  }
  const current = DRIVER_RANKS[idx];
  const next = DRIVER_RANKS[idx + 1] ?? null;
  const progressPct = next
    ? Math.max(0, Math.min(100, Math.round(((totalRep - current.minRep) / (next.minRep - current.minRep)) * 100)))
    : 100;
  return {
    title: current.title,
    level: idx + 1,
    nextTitle: next ? next.title : null,
    progressPct,
    nextThresholdRep: next ? next.minRep : null,
  };
}

export interface TruckWearState {
  engine: number; // 0..100 (100 = fresh)
  brakes: number; // 0..100 (100 = fresh)
  tires: number;  // 0..100 (100 = fresh)
}

export function createCleanTruckWear(): TruckWearState {
  return { engine: 100, brakes: 100, tires: 100 };
}

export interface OwnedUpgradesState {
  engine: EngineUpgradeId[];
  brakes: BrakesUpgradeId[];
  suspension: SuspensionUpgradeId[];
  tires: TiresUpgradeId[];
  snowChainsOwned?: boolean;
  desertCoolingOwned?: boolean;
}

export function createDefaultOwnedUpgrades(): OwnedUpgradesState {
  return {
    engine: ['stock'],
    brakes: ['stock'],
    suspension: ['stock'],
    tires: ['highway'],
    snowChainsOwned: false,
    desertCoolingOwned: false,
  };
}

export interface FleetTruckState {
  id: string;
  type: TruckType;
  /** True once unlock requirements are satisfied (or base truck). */
  unlocked: boolean;
  /** True once the player has physically purchased/claimed this truck at a Stand. */
  claimed: boolean;
  locationHub: HubId;
  x: number;
  y: number;
  angle: number;
  layer: 0 | 1;
  upgrades: TruckUpgrades;
  ownedUpgrades?: OwnedUpgradesState;
  damage: TruckDamageState;
  wear: TruckWearState;
  fuel: number; // Litres
  isActive: boolean;
}

export interface ActiveTruckSnapshot {
  x: number;
  y: number;
  angle: number;
  layer: 0 | 1;
  locationHub: HubId;
  damage: TruckDamageState;
  wear: TruckWearState;
  fuel: number;
}

export interface CertificateDefinition {
  id: CertificateId;
  name: string;
  shortLabel: string;
  target: number;
  consecutive: boolean;
  description: string;
  unlocksSummary: string;
}

export interface CertificateState {
  id: CertificateId;
  unlocked: boolean;
  current: number;
  target: number;
  unlockedAt: number | null;
}

export interface MissionCertificateInput {
  trailerType: TrailerType;
  rating: MissionRating;
  repairedDuringMission: boolean;
  alignmentDeg: number;
  dockDurationSec: number;
  isNightMission: boolean;
  isOffroadRoute: boolean;
  dirtDistancePx: number;
  hadJackknife: boolean;
  minCargoHealth: number;
}

export interface SwapTruckResult {
  ok: boolean;
  reason?: string;
  previousTruck?: FleetTruckState;
  newTruck?: FleetTruckState;
}

export interface AcquireTruckResult {
  ok: boolean;
  reason?: string;
  truck?: FleetTruckState;
  previousTruck?: FleetTruckState;
  swapped?: boolean;
  spentEur?: number;
}

export interface InstallUpgradeResult {
  ok: boolean;
  reason?: string;
  spentEur: number;
  wasAlreadyOwned: boolean;
}

export const CERTIFICATE_CATALOG: Record<CertificateId, CertificateDefinition> = {
  ADR_Basic: {
    id: 'ADR_Basic',
    name: 'ADR Básico',
    shortLabel: 'ADR',
    target: 3,
    consecutive: false,
    description: '3 missões com cisterna combustível/ADR (rating A+) sem reparar durante a viagem.',
    unlocksSummary: 'Missões ADR avançadas, Bitrem Cisterna de longo curso e Volvo FH16 8×4',
  },
  Heavy_Combo: {
    id: 'Heavy_Combo',
    name: 'Comboio Pesado',
    shortLabel: 'HEAVY',
    target: 5,
    consecutive: false,
    description: '5 missões de Bitrem (rating A+) com alinhamento final ≤ 3°.',
    unlocksSummary: 'MAN TGX 6×4, Scania R 8×4 e contratos de duplo atrelado',
  },
  Precision_Dock: {
    id: 'Precision_Dock',
    name: 'Precisão em Doca',
    shortLabel: 'DOCK',
    target: 10,
    consecutive: true,
    description: '10 docas consecutivas com alinhamento ≤ 1.5° em ≤ 45 s.',
    unlocksSummary: 'Missões urbanas de alta precisão no Porto e Centro Histórico',
  },
  Night_Ops: {
    id: 'Night_Ops',
    name: 'Operações Noturnas',
    shortLabel: 'NIGHT',
    target: 5,
    consecutive: false,
    description: '5 missões concluídas entre 22h e 06h com rating A+.',
    unlocksSummary: 'Volvo FH 6×4 e contratos noturnos de longo curso',
  },
  Offroad_Master: {
    id: 'Offroad_Master',
    name: 'Mestre Fora-de-Estrada',
    shortLabel: 'OFFROAD',
    target: 3,
    consecutive: false,
    description: '3 missões em rota de terra/serra (rating A+) sem jackknife.',
    unlocksSummary: 'Scania R 8×4, Volvo FH16 8×4 e rotas de terra/serra',
  },
  Fragile_Expert: {
    id: 'Fragile_Expert',
    name: 'Especialista Carga Frágil',
    shortLabel: 'FRAGILE',
    target: 3,
    consecutive: false,
    description: '3 missões Vidro/ADR com rating S e integridade de carga ≥ 95%.',
    unlocksSummary: 'Volvo FH16 8×4 e transportes especiais de tolerância zero',
  },
};

export const CERTIFICATE_IDS: CertificateId[] = [
  'ADR_Basic',
  'Heavy_Combo',
  'Precision_Dock',
  'Night_Ops',
  'Offroad_Master',
  'Fragile_Expert',
];

const STORAGE_KEYS = SAVE_KEYS;

function cloneDamage(d: TruckDamageState): TruckDamageState {
  return {
    ...d,
    radiator: typeof d.radiator === 'number' ? d.radiator : 100,
    rearLights: { ...d.rearLights },
  };
}

function cloneOwnedUpgrades(owned?: OwnedUpgradesState, equipped?: TruckUpgrades): OwnedUpgradesState {
  const base = createDefaultOwnedUpgrades();
  if (owned) {
    for (const v of owned.engine ?? []) if (!base.engine.includes(v)) base.engine.push(v);
    for (const v of owned.brakes ?? []) if (!base.brakes.includes(v)) base.brakes.push(v);
    for (const v of owned.suspension ?? []) if (!base.suspension.includes(v)) base.suspension.push(v);
    for (const v of owned.tires ?? []) if (!base.tires.includes(v)) base.tires.push(v);
    if (owned.snowChainsOwned) base.snowChainsOwned = true;
    if (owned.desertCoolingOwned) base.desertCoolingOwned = true;
  }
  if (equipped) {
    if (!base.engine.includes(equipped.engine)) base.engine.push(equipped.engine);
    if (!base.brakes.includes(equipped.brakes)) base.brakes.push(equipped.brakes);
    if (!base.suspension.includes(equipped.suspension)) base.suspension.push(equipped.suspension);
    if (!base.tires.includes(equipped.tires)) base.tires.push(equipped.tires);
    if (equipped.snowChainsMounted) base.snowChainsOwned = true;
    if (equipped.desertCooling) base.desertCoolingOwned = true;
  }
  return base;
}

function cloneFleetTruck(t: FleetTruckState): FleetTruckState {
  return {
    ...t,
    upgrades: { ...t.upgrades },
    ownedUpgrades: cloneOwnedUpgrades(t.ownedUpgrades, t.upgrades),
    damage: cloneDamage(t.damage),
    wear: { ...t.wear },
  };
}

function createInitialReputation(): Record<HubId, number> {
  return {
    harbor: 0,
    shipyard: 0,
    industrial: 0,
    historic: 0,
    serra: 0,
    quarry: 0,
    floresta: 0,
    planalto: 0,
    arctic: 0,
    desert: 0,
  };
}

function createInitialCertificates(): Record<CertificateId, CertificateState> {
  const out = {} as Record<CertificateId, CertificateState>;
  for (const id of CERTIFICATE_IDS) {
    out[id] = {
      id,
      unlocked: false,
      current: 0,
      target: CERTIFICATE_CATALOG[id].target,
      unlockedAt: null,
    };
  }
  return out;
}

function createInitialFleet(unlockAll: boolean = false): FleetTruckState[] {
  return TRUCK_LIST.map((spec) => {
    const isStarter = spec.id === 'iveco_daily_4x2';
    return {
      id: `truck_${spec.id}`,
      type: spec.id,
      unlocked: unlockAll || isStarter,
      claimed: unlockAll || isStarter,
      locationHub: spec.homeHub,
      x: spec.defaultParkPos.x,
      y: spec.defaultParkPos.y,
      angle: spec.defaultParkPos.angle,
      layer: spec.defaultParkPos.layer,
      upgrades: { ...DEFAULT_TRUCK_UPGRADES },
      ownedUpgrades: createDefaultOwnedUpgrades(),
      damage: createCleanTruckDamage(),
      wear: createCleanTruckWear(),
      fuel: spec.fuelCapacityL,
      isActive: isStarter,
    };
  });
}

function createSandboxFleet(
  gateAnchor: { x: number; y: number; angle: number } = DEFAULT_BASE_GATE_ANCHOR,
): FleetTruckState[] {
  const fleet = createInitialFleet(true);
  const baseState = createSandboxBaseState(fleet);
  const geom = resolvePlayerBaseWorldGeometry(baseState, DEFAULT_COMPANY_PROFILE, gateAnchor);
  for (let i = 0; i < fleet.length; i++) {
    const slot = geom.parkingSlots[i];
    if (!slot) continue;
    fleet[i].x = slot.x;
    fleet[i].y = slot.y;
    fleet[i].angle = slot.angle;
    fleet[i].layer = 0;
    fleet[i].locationHub = 'harbor';
  }
  return fleet;
}

function safeGetStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore quota/private mode errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export class ReputationSystem {
  private static instance: ReputationSystem | null = null;

  private gameMode: GameMode = 'career';

  // Persistent Career state
  private careerReputation: Record<HubId, number> = createInitialReputation();
  private careerMoneyEur: number = STARTING_CAREER_MONEY_EUR;
  private careerTotalEarnedEur: number = 0;
  private careerTotalSpentEur: number = 0;
  private careerStats: CareerStats = createInitialCareerStats();
  private unsavedDistanceKmAccum: number = 0;
  private careerCertificates: Record<CertificateId, CertificateState> = createInitialCertificates();
  private careerFleet: FleetTruckState[] = createInitialFleet(false);
  private careerActiveTruckId: string = 'truck_iveco_daily_4x2';

  // Isolated Sandbox state (never pollutes Career persistence)
  private sandboxReputation: Record<HubId, number> = {
    harbor: 10000,
    shipyard: 10000,
    industrial: 10000,
    historic: 10000,
    serra: 10000,
    quarry: 10000,
    floresta: 10000,
    planalto: 10000,
    arctic: 10000,
    desert: 10000,
  };
  private sandboxBaseAnchor: { x: number; y: number; angle: number } = { ...DEFAULT_BASE_GATE_ANCHOR };
  private sandboxFleet: FleetTruckState[] = createSandboxFleet(DEFAULT_BASE_GATE_ANCHOR);
  private sandboxActiveTruckId: string = 'truck_iveco_daily_4x2';

  private listeners: Array<() => void> = [];
  /** True when Career fleet state has been loaded from or saved to localStorage. */
  private hasPersistedFleet: boolean = false;

  constructor() {
    this.loadFromStorage();
    // Always evaluate Career unlocks strictly against Career progress (never Sandbox bypass)
    this.evaluateTruckUnlocks();
  }

  public hasSavedFleetState(): boolean {
    return this.hasPersistedFleet;
  }

  public static getInstance(): ReputationSystem {
    if (!ReputationSystem.instance) {
      ReputationSystem.instance = new ReputationSystem();
    }
    return ReputationSystem.instance;
  }

  /** Test helper: resets singleton instance so storage reload can be tested cleanly. */
  public static resetInstanceForTests(): void {
    ReputationSystem.instance = null;
    BaseSystem.resetInstanceForTests();
  }

  public getGameMode(): GameMode {
    return this.gameMode;
  }

  public isSandbox(): boolean {
    return this.gameMode === 'sandbox';
  }

  public setGameMode(mode: GameMode): void {
    if (this.gameMode === mode) return;
    this.gameMode = mode;
    safeSetStorage(STORAGE_KEYS.gameMode, mode);
    this.notify();
  }

  // ---- Economy (€) ----

  public getMoney(): number {
    if (this.gameMode === 'sandbox') return 9_999_999;
    return this.careerMoneyEur;
  }

  public getEconomyTotals(): { balanceEur: number; totalEarnedEur: number; totalSpentEur: number } {
    return {
      balanceEur: this.getMoney(),
      totalEarnedEur: this.careerTotalEarnedEur,
      totalSpentEur: this.careerTotalSpentEur,
    };
  }

  public canAfford(costEur: number): boolean {
    if (this.gameMode === 'sandbox') return true;
    const cost = Math.max(0, Math.round(costEur));
    return this.careerMoneyEur >= cost;
  }

  /** Credits money to Career balance (no-op in Sandbox so Sandbox never pollutes Career). */
  public addMoney(amountEur: number): number {
    const delta = Math.max(0, Math.round(amountEur));
    if (delta <= 0 || this.gameMode === 'sandbox') return this.getMoney();
    this.careerMoneyEur += delta;
    this.careerTotalEarnedEur += delta;
    this.saveToStorage();
    this.notify();
    return this.careerMoneyEur;
  }

  public getCareerStats(): CareerStats {
    return {
      ...this.careerStats,
      missionsByRating: { ...this.careerStats.missionsByRating },
      expensesByCategory: { ...this.careerStats.expensesByCategory },
    };
  }

  /** Deducts money from Career balance (free/no-op in Sandbox). Returns false if insufficient funds. */
  public spendMoney(costEur: number, category: ExpenseCategory = 'other'): boolean {
    const cost = Math.max(0, Math.round(costEur));
    if (cost <= 0 || this.gameMode === 'sandbox') return true;
    if (this.careerMoneyEur < cost) return false;
    this.careerMoneyEur -= cost;
    this.careerTotalSpentEur += cost;
    this.careerStats.expensesByCategory[category] =
      (this.careerStats.expensesByCategory[category] ?? 0) + cost;
    this.saveToStorage();
    this.notify();
    return true;
  }

  public getDriverLicenseRecord(): DriverLicenseRecord {
    const pts = Math.max(0, Math.min(MAX_DRIVER_POINTS, Math.round(this.careerStats.driverPoints)));
    const tier = Math.max(0, Math.min(MAX_TRAFFIC_OFFENSE_TIER, Math.round(this.careerStats.trafficOffenseTier)));
    const needsRecovery = pts < MAX_DRIVER_POINTS || tier > 0;
    const accum = needsRecovery ? Math.max(0, this.careerStats.cleanDistanceAccumKm) : 0;
    const kmToNextRecovery = needsRecovery
      ? Math.max(0, Math.round((CLEAN_KM_FOR_POINT_RECOVERY - accum) * 10) / 10)
      : 0;
    return {
      driverPoints: this.gameMode === 'sandbox' ? MAX_DRIVER_POINTS : pts,
      maxDriverPoints: MAX_DRIVER_POINTS,
      trafficOffenseTier: this.gameMode === 'sandbox' ? 0 : tier,
      maxOffenseTier: MAX_TRAFFIC_OFFENSE_TIER,
      redLightViolations: this.careerStats.redLightViolations,
      totalTrafficFinesEur: this.careerStats.totalTrafficFinesEur,
      cleanDistanceAccumKm: Math.round(accum * 100) / 100,
      kmToNextRecovery,
    };
  }

  /**
   * Records a red-light infraction:
   * - Sandbox: non-penalizing educational preview (zero Career money/point impact).
   * - Career: progressive fine (1× -> 1.5× -> 2.25× -> 3×), deducts -2 driver points (0..12, no ban),
   *   resets clean-km recovery progress, and updates persistent records.
   */
  public recordRedLightViolation(): RedLightPenaltyResult {
    const fineEval = computeProgressiveTrafficFine(
      this.gameMode === 'sandbox' ? 0 : this.careerStats.trafficOffenseTier,
    );
    if (this.gameMode === 'sandbox') {
      return {
        appliedCareerPenalty: false,
        fineEur: fineEval.fineEur,
        paidEur: 0,
        pointsLost: 0,
        pointsAfter: MAX_DRIVER_POINTS,
        offenseTierUsed: 0,
        offenseTierAfter: 0,
        multiplier: fineEval.multiplier,
        balanceAfterEur: this.getMoney(),
      };
    }

    const paidEur = Math.min(this.careerMoneyEur, fineEval.fineEur);
    this.careerMoneyEur -= paidEur;
    this.careerTotalSpentEur += paidEur;
    this.careerStats.expensesByCategory.other =
      (this.careerStats.expensesByCategory.other ?? 0) + paidEur;
    this.careerStats.totalPenaltiesEur += fineEval.fineEur;
    this.careerStats.totalTrafficFinesEur += fineEval.fineEur;
    this.careerStats.redLightViolations += 1;
    this.careerStats.driverPoints = Math.max(
      0,
      this.careerStats.driverPoints - fineEval.pointsLost,
    );
    this.careerStats.trafficOffenseTier = fineEval.nextTier;
    this.careerStats.cleanDistanceAccumKm = 0;

    this.saveToStorage();
    this.notify();

    return {
      appliedCareerPenalty: true,
      fineEur: fineEval.fineEur,
      paidEur,
      pointsLost: fineEval.pointsLost,
      pointsAfter: this.careerStats.driverPoints,
      offenseTierUsed: fineEval.tierUsed,
      offenseTierAfter: fineEval.nextTier,
      multiplier: fineEval.multiplier,
      balanceAfterEur: this.careerMoneyEur,
    };
  }

  /**
   * Deducts an emergency hazard tow fee (water submersion or bogged sand) capped at available balance
   * so the player can never become soft-locked underwater/bogged with insufficient funds.
   */
  public applyEmergencyTowFee(feeEur: number): { paidEur: number; balanceAfterEur: number } {
    const target = Math.max(0, Math.round(feeEur));
    if (this.gameMode === 'sandbox' || target <= 0) {
      return { paidEur: 0, balanceAfterEur: this.getMoney() };
    }
    const paidEur = Math.min(this.careerMoneyEur, target);
    if (paidEur > 0) {
      this.careerMoneyEur -= paidEur;
      this.careerTotalSpentEur += paidEur;
      this.careerStats.expensesByCategory.other =
        (this.careerStats.expensesByCategory.other ?? 0) + paidEur;
      this.careerStats.totalPenaltiesEur += paidEur;
      this.saveToStorage();
      this.notify();
    }
    return { paidEur, balanceAfterEur: this.careerMoneyEur };
  }

  public recordMissionCompleted(input: {
    rating: MissionRating;
    bonusEur?: number;
    penaltiesEur?: number;
    minCargoHealth?: number;
    collisions?: number;
    trafficViolations?: number;
  }): void {
    if (this.gameMode === 'sandbox') return;
    this.careerStats.missionsCompleted += 1;
    this.careerStats.missionsByRating[input.rating] =
      (this.careerStats.missionsByRating[input.rating] ?? 0) + 1;
    if (
      input.rating === 'S' &&
      (input.collisions ?? 0) === 0 &&
      (input.trafficViolations ?? 0) === 0 &&
      (input.minCargoHealth ?? 100) >= 98
    ) {
      this.careerStats.perfectDeliveries += 1;
    }
    if ((input.trafficViolations ?? 0) === 0) {
      if (this.careerStats.driverPoints < MAX_DRIVER_POINTS) {
        this.careerStats.driverPoints = Math.min(
          MAX_DRIVER_POINTS,
          this.careerStats.driverPoints + 1,
        );
      }
      if (this.careerStats.trafficOffenseTier > 0) {
        this.careerStats.trafficOffenseTier = Math.max(
          0,
          this.careerStats.trafficOffenseTier - 1,
        );
      }
      if (
        this.careerStats.driverPoints >= MAX_DRIVER_POINTS &&
        this.careerStats.trafficOffenseTier <= 0
      ) {
        this.careerStats.cleanDistanceAccumKm = 0;
      }
    }
    this.careerStats.totalMissionBonusEur += Math.max(0, Math.round(input.bonusEur ?? 0));
    this.careerStats.totalPenaltiesEur += Math.max(0, Math.round(input.penaltiesEur ?? 0));
    this.saveToStorage();
    this.notify();
  }

  public addDrivenDistanceKm(deltaKm: number): void {
    if (this.gameMode === 'sandbox' || !Number.isFinite(deltaKm) || deltaKm <= 0) return;
    this.careerStats.totalDistanceKm += deltaKm;
    let recovered = false;
    if (
      this.careerStats.driverPoints < MAX_DRIVER_POINTS ||
      this.careerStats.trafficOffenseTier > 0
    ) {
      this.careerStats.cleanDistanceAccumKm += deltaKm;
      while (
        this.careerStats.cleanDistanceAccumKm >= CLEAN_KM_FOR_POINT_RECOVERY &&
        (this.careerStats.driverPoints < MAX_DRIVER_POINTS ||
          this.careerStats.trafficOffenseTier > 0)
      ) {
        this.careerStats.cleanDistanceAccumKm -= CLEAN_KM_FOR_POINT_RECOVERY;
        this.careerStats.driverPoints = Math.min(
          MAX_DRIVER_POINTS,
          this.careerStats.driverPoints + 1,
        );
        this.careerStats.trafficOffenseTier = Math.max(
          0,
          this.careerStats.trafficOffenseTier - 1,
        );
        recovered = true;
      }
      if (
        this.careerStats.driverPoints >= MAX_DRIVER_POINTS &&
        this.careerStats.trafficOffenseTier <= 0
      ) {
        this.careerStats.cleanDistanceAccumKm = 0;
      }
    }
    this.unsavedDistanceKmAccum += deltaKm;
    if (recovered || this.unsavedDistanceKmAccum >= 1.5) {
      this.unsavedDistanceKmAccum = 0;
      safeSetStorage(STORAGE_KEYS.playerStats, JSON.stringify(this.careerStats));
      this.notify();
    }
  }

  public recordFuelPurchased(liters: number): void {
    if (this.gameMode === 'sandbox' || !Number.isFinite(liters) || liters <= 0) return;
    this.careerStats.totalFuelLiters += Math.round(liters * 10) / 10;
    safeSetStorage(STORAGE_KEYS.playerStats, JSON.stringify(this.careerStats));
    this.notify();
  }

  public recordFerryCrossing(): void {
    if (this.gameMode === 'sandbox') return;
    this.careerStats.ferryCrossings += 1;
    safeSetStorage(STORAGE_KEYS.playerStats, JSON.stringify(this.careerStats));
    this.notify();
  }

  /** Test/debug helper to set Career balance directly. */
  public setCareerMoneyForTests(amountEur: number): void {
    this.careerMoneyEur = Math.max(0, Math.round(amountEur));
    this.saveToStorage();
    this.notify();
  }

  // ---- Reputation ----

  /** Ensures dynamically added HUBs exist in career (0) and sandbox (10000) maps. */
  public ensureHubIds(ids: HubId[]): void {
    let changed = false;
    for (const id of ids) {
      if (!id) continue;
      if (!(id in this.careerReputation)) {
        this.careerReputation[id] = 0;
        changed = true;
      }
      if (!(id in this.sandboxReputation)) {
        this.sandboxReputation[id] = 10000;
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  public getHubReputation(hubId: HubId): number {
    if (this.gameMode === 'sandbox') return this.sandboxReputation[hubId] ?? 10000;
    return this.careerReputation[hubId] ?? 0;
  }

  public getAllHubReputation(): Record<HubId, number> {
    if (this.gameMode === 'sandbox') return { ...this.sandboxReputation };
    return { ...this.careerReputation };
  }

  public getTotalReputation(): number {
    const rep = this.gameMode === 'sandbox' ? this.sandboxReputation : this.careerReputation;
    return Object.values(rep).reduce((sum, val) => sum + (val ?? 0), 0);
  }

  public getMaxSingleHubReputation(): number {
    const rep = this.gameMode === 'sandbox' ? this.sandboxReputation : this.careerReputation;
    return Object.values(rep).reduce((m, val) => Math.max(m, val ?? 0), 0);
  }

  /**
   * Adds positive reputation to a hub (reputation never decreases).
   * Automatically evaluates truck unlocks and returns any newly unlocked TruckTypes.
   */
  public addHubReputation(hubId: HubId, amount: number): TruckType[] {
    const delta = Math.max(0, Math.round(amount));
    if (delta <= 0) return [];

    if (this.gameMode === 'sandbox') {
      this.sandboxReputation[hubId] = (this.sandboxReputation[hubId] ?? 0) + delta;
      this.notify();
      return [];
    }

    this.careerReputation[hubId] = (this.careerReputation[hubId] ?? 0) + delta;
    const newlyUnlocked = this.evaluateTruckUnlocks();
    this.saveToStorage();
    this.notify();
    return newlyUnlocked;
  }

  // ---- Certificates ----

  public getCertificates(): CertificateState[] {
    if (this.gameMode === 'sandbox') {
      return CERTIFICATE_IDS.map((id) => ({
        id,
        unlocked: true,
        current: CERTIFICATE_CATALOG[id].target,
        target: CERTIFICATE_CATALOG[id].target,
        unlockedAt: 0,
      }));
    }
    return CERTIFICATE_IDS.map((id) => ({ ...this.careerCertificates[id] }));
  }

  public getCertificate(id: CertificateId): CertificateState {
    if (this.gameMode === 'sandbox') {
      return {
        id,
        unlocked: true,
        current: CERTIFICATE_CATALOG[id].target,
        target: CERTIFICATE_CATALOG[id].target,
        unlockedAt: 0,
      };
    }
    return { ...this.careerCertificates[id] };
  }

  public hasCertificate(id: CertificateId): boolean {
    if (this.gameMode === 'sandbox') return true;
    return this.careerCertificates[id]?.unlocked ?? false;
  }

  public getUnlockedCertificateIds(): CertificateId[] {
    if (this.gameMode === 'sandbox') return [...CERTIFICATE_IDS];
    return CERTIFICATE_IDS.filter((id) => this.careerCertificates[id].unlocked);
  }

  /**
   * Evaluates mission performance against all 6 specialization certificates.
   * Returns newly unlocked certificate IDs (in Sandbox mode, Career progress is untouched).
   */
  public recordMissionForCertificates(input: MissionCertificateInput): {
    newlyUnlockedCertificates: CertificateId[];
    newlyUnlockedTrucks: TruckType[];
  } {
    if (this.gameMode === 'sandbox') {
      return { newlyUnlockedCertificates: [], newlyUnlockedTrucks: [] };
    }

    const newlyUnlockedCertificates: CertificateId[] = [];
    const isAPlus = input.rating === 'S' || input.rating === 'A';
    const now = Date.now();

    const advance = (id: CertificateId, qualified: boolean) => {
      const cert = this.careerCertificates[id];
      if (cert.unlocked) return;
      if (qualified) {
        cert.current = Math.min(cert.target, cert.current + 1);
        if (cert.current >= cert.target) {
          cert.unlocked = true;
          cert.unlockedAt = now;
          newlyUnlockedCertificates.push(id);
        }
      } else if (CERTIFICATE_CATALOG[id].consecutive) {
        // Streak resets on miss before unlock
        cert.current = 0;
      }
    };

    // 1. ADR_Basic: 3 fuel/ADR tanker missions rating A+ without repairing
    const isFuelOrAdrTanker =
      input.trailerType === 'tanker_fuel' ||
      input.trailerType === 'tanker_crude' ||
      input.trailerType === 'tanker_chemical' ||
      input.trailerType === 'container_hazmat' ||
      input.trailerType === 'bitrem_tanker_lead' ||
      input.trailerType === 'tanker_hazmat';
    if (isFuelOrAdrTanker) {
      advance('ADR_Basic', isAPlus && !input.repairedDuringMission);
    }

    // 2. Heavy_Combo: 5 bitrem missions rating A+ with alignment <= 3 deg
    const isBitrem =
      input.trailerType === 'bitrem_lead' || input.trailerType === 'bitrem_tanker_lead';
    if (isBitrem) {
      advance('Heavy_Combo', isAPlus && input.alignmentDeg <= 3);
    }

    // 3. Precision_Dock: 10 consecutive docks <= 1.5 deg and <= 45 s
    advance(
      'Precision_Dock',
      input.alignmentDeg <= 1.5 && input.dockDurationSec <= 45,
    );

    // 4. Night_Ops: 5 missions between 22h-06h rating A+
    if (input.isNightMission) {
      advance('Night_Ops', isAPlus);
    }

    // 5. Offroad_Master: 3 dirt/serra missions rating A+ without jackknife
    if (input.isOffroadRoute || input.dirtDistancePx >= 400) {
      advance('Offroad_Master', isAPlus && !input.hadJackknife);
    }

    // 6. Fragile_Expert: 3 fragile_glass or ADR missions rating S with cargoHealth >= 95%
    const isFragileOrAdr =
      input.trailerType === 'fragile_glass' ||
      input.trailerType === 'tanker_hazmat' ||
      input.trailerType === 'tanker_chemical' ||
      input.trailerType === 'container_hazmat';
    if (isFragileOrAdr) {
      advance('Fragile_Expert', input.rating === 'S' && input.minCargoHealth >= 95);
    }

    const newlyUnlockedTrucks = this.evaluateTruckUnlocks();
    this.saveToStorage();
    this.notify();

    return { newlyUnlockedCertificates, newlyUnlockedTrucks };
  }

  // ---- Fleet & Physical Truck Unlock / Swap ----

  private getMutableFleet(): FleetTruckState[] {
    return this.gameMode === 'sandbox' ? this.sandboxFleet : this.careerFleet;
  }

  private getCurrentActiveId(): string {
    return this.gameMode === 'sandbox' ? this.sandboxActiveTruckId : this.careerActiveTruckId;
  }

  private setCurrentActiveId(id: string): void {
    if (this.gameMode === 'sandbox') {
      this.sandboxActiveTruckId = id;
    } else {
      this.careerActiveTruckId = id;
    }
  }

  /** Evaluates truck unlock requirements strictly against Career reputation & certificates. */
  private meetsCareerTruckUnlockRequirements(type: TruckType): boolean {
    const spec = TRUCK_CATALOG[type];
    if (!spec) return false;
    const req = spec.unlockReq;

    if (req.minHubRep) {
      if (req.minHubRep.hubId === 'any') {
        const maxCareerRep = Object.values(this.careerReputation).reduce((m, val) => Math.max(m, val ?? 0), 0);
        if (maxCareerRep < req.minHubRep.amount) return false;
      } else {
        if ((this.careerReputation[req.minHubRep.hubId] ?? 0) < req.minHubRep.amount) return false;
      }
    }

    for (const certId of req.requiredCertificates) {
      if (!this.careerCertificates[certId]?.unlocked) return false;
    }

    return true;
  }

  public meetsTruckUnlockRequirements(type: TruckType): boolean {
    if (this.gameMode === 'sandbox') return true;
    return this.meetsCareerTruckUnlockRequirements(type);
  }

  public evaluateTruckUnlocks(): TruckType[] {
    const newlyUnlocked: TruckType[] = [];
    for (const truck of this.careerFleet) {
      if (!truck.unlocked && this.meetsCareerTruckUnlockRequirements(truck.type)) {
        truck.unlocked = true;
        newlyUnlocked.push(truck.type);
      }
    }
    return newlyUnlocked;
  }

  public getFleet(): FleetTruckState[] {
    return this.getMutableFleet().map(cloneFleetTruck);
  }

  /**
   * Returns trucks owned/acquired by the player for the Fleet UI.
   * In Sandbox mode returns all 23 trucks; in Career mode returns only acquired (`claimed`) trucks
   * (starter truck + trucks visited and acquired at any of the 5 Stands).
   */
  public getAcquiredFleet(): FleetTruckState[] {
    if (this.gameMode === 'sandbox') {
      return this.sandboxFleet.map(cloneFleetTruck);
    }
    return this.careerFleet.filter((t) => t.claimed || t.isActive).map(cloneFleetTruck);
  }

  /** Returns Career claimed truck IDs strictly from Career fleet regardless of current active mode. */
  public getCareerClaimedTruckIds(): string[] {
    return this.careerFleet.filter((t) => t.claimed || t.isActive).map((t) => t.id);
  }

  public getTruckById(id: string): FleetTruckState | null {
    const found = this.getMutableFleet().find((t) => t.id === id);
    return found ? cloneFleetTruck(found) : null;
  }

  public getTruckByType(type: TruckType): FleetTruckState | null {
    const found = this.getMutableFleet().find((t) => t.type === type);
    return found ? cloneFleetTruck(found) : null;
  }

  public getActiveTruck(): FleetTruckState {
    const fleet = this.getMutableFleet();
    const activeId = this.getCurrentActiveId();
    const found = fleet.find((t) => t.id === activeId) ?? fleet.find((t) => t.isActive) ?? fleet[0];
    return cloneFleetTruck(found);
  }

  /** All acquired & unlocked trucks currently parked in the world (excluding the active truck). */
  public getParkedTrucks(): FleetTruckState[] {
    const activeId = this.getCurrentActiveId();
    const isSandbox = this.gameMode === 'sandbox';
    return this.getMutableFleet()
      .filter((t) => t.unlocked && (isSandbox || t.claimed) && t.id !== activeId)
      .map(cloneFleetTruck);
  }

  /** Persists live active truck state (position, wear, damage, fuel) back into the fleet record. */
  public syncActiveTruckState(snapshot: ActiveTruckSnapshot, persist: boolean = false): void {
    const fleet = this.getMutableFleet();
    const activeId = this.getCurrentActiveId();
    const active = fleet.find((t) => t.id === activeId);
    if (!active) return;

    active.x = snapshot.x;
    active.y = snapshot.y;
    active.angle = snapshot.angle;
    active.layer = snapshot.layer;
    active.locationHub = snapshot.locationHub;
    active.damage = cloneDamage(snapshot.damage);
    active.wear = { ...snapshot.wear };
    active.fuel = snapshot.fuel;

    if (persist && this.gameMode === 'career') {
      this.saveToStorage();
    }
  }

  /**
   * Physical truck swap (or instant swap in Sandbox when `allowRemoteInSandbox` is true).
   * Saves the previous truck's exact position, upgrades, wear, damage, and fuel where it stands,
   * and activates the target truck with its own preserved state.
   */
  public swapActiveTruck(
    targetTruckId: string,
    currentSnapshot: ActiveTruckSnapshot,
    options: { maxDistancePx?: number; allowRemoteInSandbox?: boolean } = {},
  ): SwapTruckResult {
    const fleet = this.getMutableFleet();
    const activeId = this.getCurrentActiveId();
    const current = fleet.find((t) => t.id === activeId);
    const target = fleet.find((t) => t.id === targetTruckId);

    if (!current || !target) {
      return { ok: false, reason: 'Camião não encontrado na frota.' };
    }
    if (current.id === target.id) {
      return { ok: false, reason: 'Este camião já está ativo.' };
    }
    if (!target.unlocked) {
      return { ok: false, reason: 'Camião ainda bloqueado.' };
    }

    const bypassDistance = this.gameMode === 'sandbox' && !!options.allowRemoteInSandbox;
    const maxDist = options.maxDistancePx ?? 160;
    if (!bypassDistance) {
      if (currentSnapshot.layer !== target.layer) {
        return { ok: false, reason: 'O camião está noutro piso (viaduto/solo).' };
      }
      const dist = Math.hypot(currentSnapshot.x - target.x, currentSnapshot.y - target.y);
      if (dist > maxDist) {
        return {
          ok: false,
          reason: `Aproxima-te do camião (${Math.round(dist)} px > ${maxDist} px).`,
        };
      }
    }

    // Save current truck state exactly where it is parked
    current.x = currentSnapshot.x;
    current.y = currentSnapshot.y;
    current.angle = currentSnapshot.angle;
    current.layer = currentSnapshot.layer;
    current.locationHub = currentSnapshot.locationHub;
    current.damage = cloneDamage(currentSnapshot.damage);
    current.wear = { ...currentSnapshot.wear };
    current.fuel = currentSnapshot.fuel;
    current.isActive = false;

    // Activate target truck
    target.isActive = true;
    target.claimed = true;
    this.setCurrentActiveId(target.id);

    if (this.gameMode === 'career') {
      this.saveToStorage();
    }
    this.notify();

    return {
      ok: true,
      previousTruck: cloneFleetTruck(current),
      newTruck: cloneFleetTruck(target),
    };
  }

  /**
   * Acquires (purchases) a truck directly from one of the 5 Dealerships (Stands).
   * In Career mode, purchasing a new truck deducts `spec.priceEur` from Career balance
   * (no opaque per-hub reputation gate; license + balance govern fleet expansion).
   * Already-owned (`claimed`) trucks can be switched into for 0 €.
   */
  public acquireTruckFromDealership(
    type: TruckType,
    deliveryPos: { x: number; y: number; angle: number; layer: 0 | 1; locationHub: HubId },
    swapNow: boolean = false,
    currentSnapshot?: ActiveTruckSnapshot,
  ): AcquireTruckResult {
    const fleet = this.getMutableFleet();
    const target = fleet.find((t) => t.type === type);
    if (!target) {
      return { ok: false, reason: 'Modelo não encontrado no catálogo.' };
    }

    const spec = TRUCK_CATALOG[type];
    const wasAlreadyClaimed = target.claimed;
    let spentEur = 0;

    if (this.gameMode !== 'sandbox' && !wasAlreadyClaimed) {
      const baseSys = BaseSystem.getInstance();
      const baseGate = baseSys.canAcquireNewTruckInCareer(this.getCareerClaimedTruckIds().length);
      if (!baseGate.ok) {
        return {
          ok: false,
          reason: baseGate.reason ?? 'Base indisponível ou sem vagas livres.',
        };
      }
      const price = Math.max(0, Math.round(spec.priceEur));
      if (this.careerMoneyEur < price) {
        return {
          ok: false,
          reason: `Saldo insuficiente: precisa de ${formatEur(price)} (saldo atual: ${formatEur(this.careerMoneyEur)}).`,
        };
      }
      this.careerMoneyEur -= price;
      this.careerTotalSpentEur += price;
      this.careerStats.expensesByCategory.truck =
        (this.careerStats.expensesByCategory.truck ?? 0) + price;
      spentEur = price;
    }

    target.unlocked = true;
    target.claimed = true;

    // Resolve authoritative Base delivery pose in Career mode when Base is owned
    let resolvedDelivery = deliveryPos;
    if (this.gameMode !== 'sandbox' && !wasAlreadyClaimed) {
      const baseSys = BaseSystem.getInstance();
      const slotIdx = baseSys.assignSlotForTruck(target.id);
      if (slotIdx !== null) {
        const slotPose = baseSys.getSlotWorldPose(slotIdx);
        if (slotPose) {
          resolvedDelivery = {
            x: slotPose.x,
            y: slotPose.y,
            angle: slotPose.angle,
            layer: slotPose.layer,
            locationHub: deliveryPos.locationHub,
          };
        }
      }
    }

    if (!wasAlreadyClaimed) {
      target.x = resolvedDelivery.x;
      target.y = resolvedDelivery.y;
      target.angle = resolvedDelivery.angle;
      target.layer = resolvedDelivery.layer;
      target.locationHub = resolvedDelivery.locationHub;
      target.fuel = spec.fuelCapacityL;
      target.damage = createCleanTruckDamage();
      target.wear = createCleanTruckWear();
      target.ownedUpgrades = createDefaultOwnedUpgrades();
    }

    let previousTruck: FleetTruckState | undefined;
    let swapped = false;

    if (swapNow && !target.isActive && currentSnapshot) {
      const activeId = this.getCurrentActiveId();
      const current = fleet.find((t) => t.id === activeId);
      if (current && current.id !== target.id) {
        current.x = currentSnapshot.x;
        current.y = currentSnapshot.y;
        current.angle = currentSnapshot.angle;
        current.layer = currentSnapshot.layer;
        current.locationHub = currentSnapshot.locationHub;
        current.damage = cloneDamage(currentSnapshot.damage);
        current.wear = { ...currentSnapshot.wear };
        current.fuel = currentSnapshot.fuel;
        current.isActive = false;

        // Spawn newly driven truck smoothly at the delivery bay (or Base slot)
        target.x = resolvedDelivery.x;
        target.y = resolvedDelivery.y;
        target.angle = resolvedDelivery.angle;
        target.layer = resolvedDelivery.layer;
        target.locationHub = resolvedDelivery.locationHub;
        target.isActive = true;
        this.setCurrentActiveId(target.id);
        previousTruck = cloneFleetTruck(current);
        swapped = true;
      }
    }

    if (this.gameMode === 'career') {
      this.saveToStorage();
    }
    this.notify();

    return {
      ok: true,
      truck: cloneFleetTruck(target),
      previousTruck,
      swapped,
      spentEur,
    };
  }

  /**
   * Relocates an owned truck back to its assigned Base parking slot (with tow fee in Career).
   * Blocks active trucks that are coupled to a trailer or carrying an active mission.
   */
  public recoverTruckToBase(
    truckId: string,
    targetPose: { x: number; y: number; angle: number; layer: 0 | 1; locationHub: HubId },
    feeEur: number,
    guard?: { hasCoupledTrailer?: boolean; hasActiveMission?: boolean },
  ): { ok: boolean; reason?: string; spentEur: number } {
    const fleet = this.getMutableFleet();
    const truck = fleet.find((t) => t.id === truckId);
    if (!truck || !truck.unlocked || (this.gameMode !== 'sandbox' && !truck.claimed)) {
      return { ok: false, reason: 'Camião não pertence à frota.', spentEur: 0 };
    }
    if (truck.isActive && (guard?.hasCoupledTrailer || guard?.hasActiveMission)) {
      return {
        ok: false,
        reason: 'Desacopla o atrelado e conclui/cancela a missão ativa antes de rebocar este camião para a Base.',
        spentEur: 0,
      };
    }

    const charged = this.gameMode === 'sandbox' ? 0 : Math.max(0, Math.round(feeEur));
    if (charged > 0) {
      if (!this.spendMoney(charged, 'base')) {
        return {
          ok: false,
          reason: `Saldo insuficiente para reboque: precisa de ${formatEur(charged)} (saldo atual: ${formatEur(this.careerMoneyEur)}).`,
          spentEur: 0,
        };
      }
    }

    truck.x = targetPose.x;
    truck.y = targetPose.y;
    truck.angle = targetPose.angle;
    truck.layer = targetPose.layer;
    truck.locationHub = targetPose.locationHub;

    if (this.gameMode === 'career') {
      this.saveToStorage();
    }
    this.notify();
    return { ok: true, spentEur: charged };
  }

  /** Returns whether a truck already owns a given upgrade option (owned options re-equip for 0 €). */
  public isUpgradeOwned(
    truckId: string,
    slot: UpgradeSlot,
    value: EngineUpgradeId | BrakesUpgradeId | SuspensionUpgradeId | TiresUpgradeId,
  ): boolean {
    if (this.gameMode === 'sandbox') return true;
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck) return false;
    const owned = cloneOwnedUpgrades(truck.ownedUpgrades, truck.upgrades);
    if (slot === 'engine') return owned.engine.includes(value as EngineUpgradeId);
    if (slot === 'brakes') return owned.brakes.includes(value as BrakesUpgradeId);
    if (slot === 'suspension') return owned.suspension.includes(value as SuspensionUpgradeId);
    if (slot === 'tires') return owned.tires.includes(value as TiresUpgradeId);
    return false;
  }

  /**
   * Purchases (if not already owned on this truck in Career) and installs a sidegrade upgrade.
   * Re-equipping stock or a previously purchased upgrade on the same truck is free (0 €).
   */
  public purchaseAndInstallUpgrade(
    truckId: string,
    slot: UpgradeSlot,
    value: EngineUpgradeId | BrakesUpgradeId | SuspensionUpgradeId | TiresUpgradeId,
  ): InstallUpgradeResult {
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck || !truck.unlocked) {
      return { ok: false, reason: 'Camião não disponível na frota.', spentEur: 0, wasAlreadyOwned: false };
    }

    const owned = cloneOwnedUpgrades(truck.ownedUpgrades, truck.upgrades);
    const alreadyOwned =
      this.gameMode === 'sandbox' ||
      (slot === 'engine' && owned.engine.includes(value as EngineUpgradeId)) ||
      (slot === 'brakes' && owned.brakes.includes(value as BrakesUpgradeId)) ||
      (slot === 'suspension' && owned.suspension.includes(value as SuspensionUpgradeId)) ||
      (slot === 'tires' && owned.tires.includes(value as TiresUpgradeId));

    const price = alreadyOwned ? 0 : getUpgradePriceEur(slot, value);
    if (price > 0 && this.gameMode !== 'sandbox') {
      if (this.careerMoneyEur < price) {
        return {
          ok: false,
          reason: `Saldo insuficiente: precisa de ${formatEur(price)} (saldo atual: ${formatEur(this.careerMoneyEur)}).`,
          spentEur: 0,
          wasAlreadyOwned: false,
        };
      }
      this.careerMoneyEur -= price;
      this.careerTotalSpentEur += price;
      this.careerStats.expensesByCategory.upgrade =
        (this.careerStats.expensesByCategory.upgrade ?? 0) + price;
    }

    if (slot === 'engine') {
      const v = value as EngineUpgradeId;
      truck.upgrades.engine = v;
      if (!owned.engine.includes(v)) owned.engine.push(v);
    } else if (slot === 'brakes') {
      const v = value as BrakesUpgradeId;
      truck.upgrades.brakes = v;
      if (!owned.brakes.includes(v)) owned.brakes.push(v);
    } else if (slot === 'suspension') {
      const v = value as SuspensionUpgradeId;
      truck.upgrades.suspension = v;
      if (!owned.suspension.includes(v)) owned.suspension.push(v);
    } else if (slot === 'tires') {
      const v = value as TiresUpgradeId;
      truck.upgrades.tires = v;
      if (!owned.tires.includes(v)) owned.tires.push(v);
    } else {
      return { ok: false, reason: 'Categoria de melhoria inválida.', spentEur: 0, wasAlreadyOwned: false };
    }
    truck.ownedUpgrades = owned;

    if (this.gameMode === 'career') {
      this.saveToStorage();
    }
    this.notify();
    return { ok: true, spentEur: price, wasAlreadyOwned: alreadyOwned };
  }

  /**
   * Installs a sidegrade upgrade on a specific truck (charges price in Career if not owned).
   * Upgrades remain bound to that truck when swapping vehicles.
   */
  public installUpgrade(
    truckId: string,
    slot: UpgradeSlot,
    value: EngineUpgradeId | BrakesUpgradeId | SuspensionUpgradeId | TiresUpgradeId,
  ): boolean {
    return this.purchaseAndInstallUpgrade(truckId, slot, value).ok;
  }

  /** Whether the truck owns the portable Snow Chains kit (always true in Sandbox). */
  public hasSnowChainsKit(truckId: string): boolean {
    if (this.gameMode === 'sandbox') return true;
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck) return false;
    return Boolean(truck.ownedUpgrades?.snowChainsOwned || truck.upgrades.snowChainsMounted);
  }

  /** Purchases the portable Snow Chains kit for `truckId` and mounts it immediately. */
  public purchaseSnowChainsKit(truckId: string): InstallUpgradeResult {
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck || !truck.unlocked) {
      return { ok: false, reason: 'Camião não disponível na frota.', spentEur: 0, wasAlreadyOwned: false };
    }
    const owned = cloneOwnedUpgrades(truck.ownedUpgrades, truck.upgrades);
    const alreadyOwned = this.gameMode === 'sandbox' || Boolean(owned.snowChainsOwned);
    const price = alreadyOwned ? 0 : SNOW_CHAINS_KIT_PRICE_EUR;
    if (price > 0 && this.gameMode !== 'sandbox') {
      if (this.careerMoneyEur < price) {
        return {
          ok: false,
          reason: `Saldo insuficiente: precisa de ${formatEur(price)} (saldo atual: ${formatEur(this.careerMoneyEur)}).`,
          spentEur: 0,
          wasAlreadyOwned: false,
        };
      }
      this.careerMoneyEur -= price;
      this.careerTotalSpentEur += price;
      this.careerStats.expensesByCategory.upgrade =
        (this.careerStats.expensesByCategory.upgrade ?? 0) + price;
    }
    owned.snowChainsOwned = true;
    truck.ownedUpgrades = owned;
    truck.upgrades.snowChainsMounted = true;
    if (this.gameMode === 'career') this.saveToStorage();
    this.notify();
    return { ok: true, spentEur: price, wasAlreadyOwned: alreadyOwned };
  }

  /** Mounts or unmounts portable Snow Chains on a truck that owns the kit (or in Sandbox). */
  public setSnowChainsMounted(truckId: string, mounted: boolean): { ok: boolean; reason?: string } {
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck) return { ok: false, reason: 'Camião não disponível na frota.' };
    if (mounted && !this.hasSnowChainsKit(truckId)) {
      return { ok: false, reason: 'Kit Correntes de Neve ainda não adquirido para este camião.' };
    }
    truck.upgrades.snowChainsMounted = mounted;
    if (this.gameMode === 'career') this.saveToStorage();
    this.notify();
    return { ok: true };
  }

  /** Whether the truck has the Tropical / Desert Radiator Cooling Kit installed (always owned in Sandbox). */
  public hasDesertCoolingKit(truckId: string): boolean {
    if (this.gameMode === 'sandbox') return true;
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck) return false;
    return Boolean(truck.ownedUpgrades?.desertCoolingOwned || truck.upgrades.desertCooling);
  }

  /** Purchases and installs/toggles the Desert Cooling Radiator Kit for `truckId`. */
  public purchaseOrToggleDesertCoolingKit(
    truckId: string,
    enable?: boolean,
  ): InstallUpgradeResult & { active: boolean } {
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck || !truck.unlocked) {
      return {
        ok: false,
        reason: 'Camião não disponível na frota.',
        spentEur: 0,
        wasAlreadyOwned: false,
        active: false,
      };
    }
    const nextEnable = enable !== undefined ? enable : !Boolean(truck.upgrades.desertCooling);
    const owned = cloneOwnedUpgrades(truck.ownedUpgrades, truck.upgrades);
    const alreadyOwned = this.gameMode === 'sandbox' || Boolean(owned.desertCoolingOwned);
    const price = !nextEnable || alreadyOwned ? 0 : DESERT_COOLING_KIT_PRICE_EUR;
    if (price > 0 && this.gameMode !== 'sandbox') {
      if (this.careerMoneyEur < price) {
        return {
          ok: false,
          reason: `Saldo insuficiente: precisa de ${formatEur(price)} (saldo atual: ${formatEur(this.careerMoneyEur)}).`,
          spentEur: 0,
          wasAlreadyOwned: false,
          active: Boolean(truck.upgrades.desertCooling),
        };
      }
      this.careerMoneyEur -= price;
      this.careerTotalSpentEur += price;
      this.careerStats.expensesByCategory.upgrade =
        (this.careerStats.expensesByCategory.upgrade ?? 0) + price;
    }
    if (nextEnable) owned.desertCoolingOwned = true;
    truck.ownedUpgrades = owned;
    truck.upgrades.desertCooling = nextEnable;
    if (this.gameMode === 'career') this.saveToStorage();
    this.notify();
    return { ok: true, spentEur: price, wasAlreadyOwned: alreadyOwned, active: nextEnable };
  }

  /** Resets truck wear and structural damage to 100% while preserving upgrades and live pose/fuel. */
  public repairTruckWearAndDamage(truckId: string, liveSnapshot?: ActiveTruckSnapshot): boolean {
    const truck = this.getMutableFleet().find((t) => t.id === truckId);
    if (!truck) return false;
    if (liveSnapshot) {
      truck.x = liveSnapshot.x;
      truck.y = liveSnapshot.y;
      truck.angle = liveSnapshot.angle;
      truck.layer = liveSnapshot.layer;
      truck.locationHub = liveSnapshot.locationHub;
      truck.fuel = liveSnapshot.fuel;
    }
    truck.damage = createCleanTruckDamage();
    truck.wear = createCleanTruckWear();
    if (this.gameMode === 'career') {
      this.saveToStorage();
    }
    this.notify();
    return true;
  }

  // ---- Sandbox Convenience ----

  public resetSandboxFleet(): void {
    this.sandboxFleet = createSandboxFleet(this.sandboxBaseAnchor);
    this.sandboxActiveTruckId = 'truck_iveco_daily_4x2';
    this.notify();
  }

  /** Restores the active Sandbox truck model, upgrades, pose, fuel, damage, and wear without touching Career. */
  public applySandboxActiveTruckSnapshot(
    snap: PersistedSandboxTruckState,
    locationHub: HubId,
  ): FleetTruckState {
    const target =
      this.sandboxFleet.find((t) => t.type === snap.type) ??
      this.sandboxFleet[0];
    for (const tr of this.sandboxFleet) {
      tr.isActive = tr.id === target.id;
    }
    this.sandboxActiveTruckId = target.id;
    target.x = snap.x;
    target.y = snap.y;
    target.angle = snap.angle;
    target.layer = snap.layer;
    target.locationHub = locationHub;
    target.fuel = snap.fuel;
    target.upgrades = { ...snap.upgrades };
    target.damage = cloneDamage(snap.damage);
    target.wear = { ...snap.wear };
    this.notify();
    return cloneFleetTruck(target);
  }

  /** Repositions untouched Sandbox fleet trucks if the Base gate anchor moves in a custom/edited world. */
  public syncSandboxFleetAnchor(gateAnchor: { x: number; y: number; angle: number }): void {
    const nextAnchor = {
      x: Math.round(gateAnchor.x),
      y: Math.round(gateAnchor.y),
      angle: gateAnchor.angle,
    };
    if (
      Math.abs(nextAnchor.x - this.sandboxBaseAnchor.x) < 1 &&
      Math.abs(nextAnchor.y - this.sandboxBaseAnchor.y) < 1 &&
      Math.abs(nextAnchor.angle - this.sandboxBaseAnchor.angle) < 0.001
    ) {
      return;
    }
    const baseState = createSandboxBaseState(this.sandboxFleet);
    const prevGeom = resolvePlayerBaseWorldGeometry(
      baseState,
      DEFAULT_COMPANY_PROFILE,
      this.sandboxBaseAnchor,
    );
    const nextGeom = resolvePlayerBaseWorldGeometry(
      baseState,
      DEFAULT_COMPANY_PROFILE,
      nextAnchor,
    );
    let moved = false;
    for (let i = 0; i < this.sandboxFleet.length; i++) {
      const truck = this.sandboxFleet[i];
      const oldSlot = prevGeom.parkingSlots[i];
      const newSlot = nextGeom.parkingSlots[i];
      if (!oldSlot || !newSlot) continue;
      if (truck.layer === 0 && Math.hypot(truck.x - oldSlot.x, truck.y - oldSlot.y) <= 20) {
        truck.x = newSlot.x;
        truck.y = newSlot.y;
        truck.angle = newSlot.angle;
        moved = true;
      }
    }
    this.sandboxBaseAnchor = nextAnchor;
    if (moved && this.gameMode === 'sandbox') {
      this.notify();
    }
  }

  // ---- Career Reset & Subscriptions ----

  public resetCareerProgress(): void {
    this.careerReputation = createInitialReputation();
    this.careerMoneyEur = STARTING_CAREER_MONEY_EUR;
    this.careerTotalEarnedEur = 0;
    this.careerTotalSpentEur = 0;
    this.careerStats = createInitialCareerStats();
    this.unsavedDistanceKmAccum = 0;
    this.careerCertificates = createInitialCertificates();
    this.careerFleet = createInitialFleet(false);
    this.careerActiveTruckId = 'truck_iveco_daily_4x2';
    this.evaluateTruckUnlocks();
    this.hasPersistedFleet = false;
    safeRemoveStorage(STORAGE_KEYS.hubReputation);
    safeRemoveStorage(STORAGE_KEYS.economy);
    safeRemoveStorage(STORAGE_KEYS.playerStats);
    safeRemoveStorage(STORAGE_KEYS.certificates);
    safeRemoveStorage(STORAGE_KEYS.certificateProgress);
    safeRemoveStorage(STORAGE_KEYS.truckFleet);
    safeRemoveStorage(STORAGE_KEYS.activeTruckId);
    safeRemoveStorage(STORAGE_KEYS.completedMissions);
    clearModeSession('career');
    BaseSystem.getInstance().resetCareerState();
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  // ---- Persistence ----

  public saveToStorage(): void {
    this.hasPersistedFleet = true;
    safeSetStorage(STORAGE_KEYS.hubReputation, JSON.stringify(this.careerReputation));
    safeSetStorage(
      STORAGE_KEYS.economy,
      JSON.stringify({
        balanceEur: this.careerMoneyEur,
        totalEarnedEur: this.careerTotalEarnedEur,
        totalSpentEur: this.careerTotalSpentEur,
      }),
    );
    safeSetStorage(STORAGE_KEYS.playerStats, JSON.stringify(this.careerStats));
    safeSetStorage(
      STORAGE_KEYS.certificates,
      JSON.stringify(CERTIFICATE_IDS.filter((id) => this.careerCertificates[id].unlocked)),
    );
    safeSetStorage(
      STORAGE_KEYS.certificateProgress,
      JSON.stringify(this.careerCertificates),
    );
    safeSetStorage(STORAGE_KEYS.truckFleet, JSON.stringify(this.careerFleet));
    safeSetStorage(STORAGE_KEYS.activeTruckId, this.careerActiveTruckId);
    safeSetStorage(STORAGE_KEYS.gameMode, this.gameMode);
  }

  private loadFromStorage(): void {
    const savedMode = safeGetStorage(STORAGE_KEYS.gameMode);
    if (savedMode === 'sandbox' || savedMode === 'career') {
      this.gameMode = savedMode;
    }

    // 1. Hub Reputation
    const rawRep = safeGetStorage(STORAGE_KEYS.hubReputation);
    if (rawRep) {
      try {
        const parsed = JSON.parse(rawRep) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [id, val] of Object.entries(parsed)) {
            if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
              this.careerReputation[id] = Math.round(val);
            }
          }
        }
        for (const id of OFFICIAL_HUB_IDS) {
          if (typeof this.careerReputation[id] !== 'number') {
            this.careerReputation[id] = 0;
          }
        }
      } catch {
        // ignore corrupt storage
      }
    }

    // 1b. Career Economy (€)
    const rawEcon = safeGetStorage(STORAGE_KEYS.economy);
    if (rawEcon) {
      try {
        const parsed = JSON.parse(rawEcon) as {
          balanceEur?: unknown;
          totalEarnedEur?: unknown;
          totalSpentEur?: unknown;
        };
        if (typeof parsed.balanceEur === 'number' && Number.isFinite(parsed.balanceEur) && parsed.balanceEur >= 0) {
          this.careerMoneyEur = Math.round(parsed.balanceEur);
        }
        if (typeof parsed.totalEarnedEur === 'number' && Number.isFinite(parsed.totalEarnedEur) && parsed.totalEarnedEur >= 0) {
          this.careerTotalEarnedEur = Math.round(parsed.totalEarnedEur);
        }
        if (typeof parsed.totalSpentEur === 'number' && Number.isFinite(parsed.totalSpentEur) && parsed.totalSpentEur >= 0) {
          this.careerTotalSpentEur = Math.round(parsed.totalSpentEur);
        }
      } catch {
        // ignore corrupt storage
      }
    }

    // 1c. Career Player Stats
    const rawStats = safeGetStorage(STORAGE_KEYS.playerStats);
    if (rawStats) {
      try {
        const parsed = JSON.parse(rawStats) as Partial<CareerStats>;
        const base = createInitialCareerStats();
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.missionsCompleted === 'number' && Number.isFinite(parsed.missionsCompleted)) {
            base.missionsCompleted = Math.max(0, Math.round(parsed.missionsCompleted));
          }
          if (parsed.missionsByRating && typeof parsed.missionsByRating === 'object') {
            for (const r of ['S', 'A', 'B', 'C'] as const) {
              const v = Number(parsed.missionsByRating[r]);
              if (Number.isFinite(v) && v >= 0) base.missionsByRating[r] = Math.round(v);
            }
          }
          if (typeof parsed.perfectDeliveries === 'number' && Number.isFinite(parsed.perfectDeliveries)) {
            base.perfectDeliveries = Math.max(0, Math.round(parsed.perfectDeliveries));
          }
          if (typeof parsed.totalDistanceKm === 'number' && Number.isFinite(parsed.totalDistanceKm)) {
            base.totalDistanceKm = Math.max(0, parsed.totalDistanceKm);
          }
          if (typeof parsed.totalFuelLiters === 'number' && Number.isFinite(parsed.totalFuelLiters)) {
            base.totalFuelLiters = Math.max(0, parsed.totalFuelLiters);
          }
          if (typeof parsed.ferryCrossings === 'number' && Number.isFinite(parsed.ferryCrossings)) {
            base.ferryCrossings = Math.max(0, Math.round(parsed.ferryCrossings));
          }
          if (typeof parsed.totalMissionBonusEur === 'number' && Number.isFinite(parsed.totalMissionBonusEur)) {
            base.totalMissionBonusEur = Math.max(0, Math.round(parsed.totalMissionBonusEur));
          }
          if (typeof parsed.totalPenaltiesEur === 'number' && Number.isFinite(parsed.totalPenaltiesEur)) {
            base.totalPenaltiesEur = Math.max(0, Math.round(parsed.totalPenaltiesEur));
          }
          if (parsed.expensesByCategory && typeof parsed.expensesByCategory === 'object') {
            for (const cat of ['fuel', 'repair', 'upgrade', 'truck', 'base', 'ferry', 'other'] as const) {
              const v = Number(parsed.expensesByCategory[cat]);
              if (Number.isFinite(v) && v >= 0) base.expensesByCategory[cat] = Math.round(v);
            }
          }
          if (typeof parsed.driverPoints === 'number' && Number.isFinite(parsed.driverPoints)) {
            base.driverPoints = Math.max(0, Math.min(MAX_DRIVER_POINTS, Math.round(parsed.driverPoints)));
          }
          if (typeof parsed.trafficOffenseTier === 'number' && Number.isFinite(parsed.trafficOffenseTier)) {
            base.trafficOffenseTier = Math.max(
              0,
              Math.min(MAX_TRAFFIC_OFFENSE_TIER, Math.round(parsed.trafficOffenseTier)),
            );
          }
          if (typeof parsed.redLightViolations === 'number' && Number.isFinite(parsed.redLightViolations)) {
            base.redLightViolations = Math.max(0, Math.round(parsed.redLightViolations));
          }
          if (typeof parsed.totalTrafficFinesEur === 'number' && Number.isFinite(parsed.totalTrafficFinesEur)) {
            base.totalTrafficFinesEur = Math.max(0, Math.round(parsed.totalTrafficFinesEur));
          }
          if (typeof parsed.cleanDistanceAccumKm === 'number' && Number.isFinite(parsed.cleanDistanceAccumKm)) {
            base.cleanDistanceAccumKm = Math.max(0, parsed.cleanDistanceAccumKm);
          }
          this.careerStats = base;
        }
      } catch {
        // ignore corrupt storage
      }
    }

    // 2. Certificates (both ID array and detailed progress)
    const rawCertProg = safeGetStorage(STORAGE_KEYS.certificateProgress);
    if (rawCertProg) {
      try {
        const parsed = JSON.parse(rawCertProg) as Partial<Record<CertificateId, Partial<CertificateState>>>;
        for (const id of CERTIFICATE_IDS) {
          const saved = parsed[id];
          if (saved && typeof saved === 'object') {
            const target = CERTIFICATE_CATALOG[id].target;
            const current =
              typeof saved.current === 'number' && Number.isFinite(saved.current)
                ? Math.max(0, Math.min(target, Math.round(saved.current)))
                : 0;
            const unlocked = Boolean(saved.unlocked) || current >= target;
            this.careerCertificates[id] = {
              id,
              unlocked,
              current: unlocked ? target : current,
              target,
              unlockedAt: typeof saved.unlockedAt === 'number' ? saved.unlockedAt : null,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    const rawCerts = safeGetStorage(STORAGE_KEYS.certificates);
    if (rawCerts) {
      try {
        const arr = JSON.parse(rawCerts);
        if (Array.isArray(arr)) {
          for (const id of arr) {
            if (typeof id === 'string' && id in this.careerCertificates) {
              const cid = id as CertificateId;
              this.careerCertificates[cid].unlocked = true;
              this.careerCertificates[cid].current = this.careerCertificates[cid].target;
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // 3. Truck Fleet
    const rawFleet = safeGetStorage(STORAGE_KEYS.truckFleet);
    if (rawFleet) {
      try {
        const parsed = JSON.parse(rawFleet);
        if (Array.isArray(parsed)) {
          this.hasPersistedFleet = true;
          const byId = new Map<string, Partial<FleetTruckState>>();
          for (const item of parsed) {
            if (item && typeof item === 'object' && typeof item.id === 'string') {
              byId.set(item.id, item as Partial<FleetTruckState>);
            }
          }
          for (const base of this.careerFleet) {
            const saved = byId.get(base.id);
            if (!saved) continue;
            if (typeof saved.unlocked === 'boolean') base.unlocked = base.unlocked || saved.unlocked;
            if (typeof saved.claimed === 'boolean') base.claimed = saved.claimed;
            if (typeof saved.locationHub === 'string' && saved.locationHub.trim().length > 0) {
              base.locationHub = saved.locationHub.trim();
            }
            if (typeof saved.x === 'number' && Number.isFinite(saved.x)) base.x = saved.x;
            if (typeof saved.y === 'number' && Number.isFinite(saved.y)) base.y = saved.y;
            if (typeof saved.angle === 'number' && Number.isFinite(saved.angle)) base.angle = saved.angle;
            base.layer = saved.layer === 1 ? 1 : 0;
            if (saved.upgrades && typeof saved.upgrades === 'object') {
              base.upgrades = {
                engine: saved.upgrades.engine ?? 'stock',
                brakes: saved.upgrades.brakes ?? 'stock',
                suspension: saved.upgrades.suspension ?? 'stock',
                tires: saved.upgrades.tires ?? 'highway',
                snowChainsMounted: Boolean(saved.upgrades.snowChainsMounted),
                desertCooling: Boolean(saved.upgrades.desertCooling),
              };
            }
            base.ownedUpgrades = cloneOwnedUpgrades(saved.ownedUpgrades, base.upgrades);
            if (saved.damage && typeof saved.damage === 'object') {
              base.damage = {
                ...createCleanTruckDamage(),
                ...saved.damage,
                radiator: typeof saved.damage.radiator === 'number' ? saved.damage.radiator : 100,
                rearLights: {
                  ...createCleanTruckDamage().rearLights,
                  ...(saved.damage.rearLights ?? {}),
                },
              };
            }
            if (saved.wear && typeof saved.wear === 'object') {
              base.wear = {
                engine: typeof saved.wear.engine === 'number' ? saved.wear.engine : 100,
                brakes: typeof saved.wear.brakes === 'number' ? saved.wear.brakes : 100,
                tires: typeof saved.wear.tires === 'number' ? saved.wear.tires : 100,
              };
            }
            if (typeof saved.fuel === 'number' && Number.isFinite(saved.fuel)) {
              base.fuel = Math.max(0, Math.min(TRUCK_CATALOG[base.type].fuelCapacityL, saved.fuel));
            }
            if (typeof saved.isActive === 'boolean') base.isActive = saved.isActive;
          }
        }
      } catch {
        // ignore
      }
    }

    // 4. Active Truck ID (ensure exactly one unlocked truck is active)
    const savedActive = safeGetStorage(STORAGE_KEYS.activeTruckId);
    const activeCandidate =
      this.careerFleet.find((t) => t.id === savedActive && t.unlocked) ??
      this.careerFleet.find((t) => t.isActive && t.unlocked) ??
      this.careerFleet[0];
    this.careerActiveTruckId = activeCandidate.id;
    for (const t of this.careerFleet) {
      t.isActive = t.id === this.careerActiveTruckId;
    }
  }
}
