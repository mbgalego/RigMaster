import {
  TRUCK_CATALOG,
  type BrakesUpgradeId,
  type EngineUpgradeId,
  type SuspensionUpgradeId,
  type TiresUpgradeId,
  type TruckType,
  type UpgradeSlot,
} from './TruckCatalog';
import type { TruckDamageState } from './DamageSystem';
import type { MissionRating, TruckWearState } from './ReputationSystem';

export const STARTING_CAREER_MONEY_EUR = 18_000;
export const DIESEL_PRICE_EUR_PER_L = 1.749;
export const ELECTRIC_PRICE_EUR_PER_UNIT = 0.42;

/**
 * Map-to-real distance scale used for fuel autonomy.
 * RigWorld HUD uses 1000 px = 1 km (~4-12 km per mission). Scaling fuel burn by 8.5x
 * real highway km lets real-world L/100km figures (19-65 L/100km) drive visible,
 * meaningful tank autonomy (~15-30 min of driving / ~8-18 contracts per full tank)
 * instead of draining dry in 3 minutes.
 */
export const WORLD_FUEL_DISTANCE_SCALE = 8.5;

export const RATING_PAYOUT_MULTIPLIERS: Record<MissionRating, number> = {
  S: 1.5,
  A: 1.2,
  B: 1.0,
  C: 0.7,
};

export type RepairPartId =
  | 'chassis'
  | 'engine'
  | 'radiator'
  | 'steering'
  | 'brakes'
  | 'tires'
  | 'lights'
  | 'trailer';

export interface RepairPartQuote {
  id: RepairPartId;
  label: string;
  description: string;
  healthPct: number;       // 0..100 (100 = pristine)
  damagePct: number;       // 0..100 (0 = pristine)
  needsRepair: boolean;
  costEur: number;
}

export interface RepairBreakdown {
  parts: RepairPartQuote[];
  damagedCount: number;
  totalCostEur: number;
  discountRate: number;
  discountEur: number;
  truckTierMultiplier: number;
}

export interface MissionPayoutBreakdown {
  grossBaseEur: number;
  afterRatingEur: number;
  hubBonusEur: number;
  cleanBonusForfeitedEur: number;
  cargoPenaltyEur: number;
  collisionPenaltyEur: number;
  netPayoutEur: number;
}

export interface FuelBurnInput {
  truckType: TruckType;
  distancePx: number;
  dtSec: number;
  speedKmh: number;
  isAccelerating: boolean;
  isBraking: boolean;
  terrainGrade: number;            // + uphill, - downhill
  trailerRollingDragFactor: number; // 1.0 solo, ~1.15-1.55 coupled
  rigidPayloadDragFactor: number;   // 1.0 empty, ~1.18-1.42 loaded
  hasCoupledTrailer: boolean;
  engineFuelMult: number;           // from EngineUpgradeSpec.fuelConsumptionMult
  engineHealth: number;             // 0..100
  radiatorHealth: number;           // 0..100
}

export interface FuelBurnResult {
  litersBurned: number;
  instantL100Km: number;
}

/** Formats Euro amounts cleanly in Portuguese locale (e.g. "18 000 €" / "1.450 €"). */
export function formatEur(amount: number): string {
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `−${absFormatted} €` : `${absFormatted} €`;
}

/** Returns unit energy/fuel price (€/L diesel or €/kWh equivalent for electric trucks). */
export function getFuelUnitPrice(truckType: TruckType): number {
  return TRUCK_CATALOG[truckType]?.isElectric
    ? ELECTRIC_PRICE_EUR_PER_UNIT
    : DIESEL_PRICE_EUR_PER_L;
}

/** Returns unit label ('L' for diesel, 'kWh' for electric). */
export function getFuelUnitLabel(truckType: TruckType): 'L' | 'kWh' {
  return TRUCK_CATALOG[truckType]?.isElectric ? 'kWh' : 'L';
}

/** Purchase price (€) for each mechanical upgrade tier. */
export const UPGRADE_PRICES_EUR: {
  engine: Record<EngineUpgradeId, number>;
  brakes: Record<BrakesUpgradeId, number>;
  suspension: Record<SuspensionUpgradeId, number>;
  tires: Record<TiresUpgradeId, number>;
} = {
  engine: {
    stock: 0,
    stage1: 4_800,
    stage2: 11_500,
  },
  brakes: {
    stock: 0,
    ceramic: 4_200,
    water_cooled: 7_800,
  },
  suspension: {
    stock: 0,
    heavy_duty: 5_400,
    air_ride: 8_600,
  },
  tires: {
    highway: 0,
    all_terrain: 2_900,
    winter: 3_400,
    studded_chains: 4_900,
    offroad_mud: 4_600,
  },
};

export const SNOW_CHAINS_KIT_PRICE_EUR = 1_450;
export const DESERT_COOLING_KIT_PRICE_EUR = 3_200;

export function getUpgradePriceEur(
  slot: UpgradeSlot,
  value: EngineUpgradeId | BrakesUpgradeId | SuspensionUpgradeId | TiresUpgradeId,
): number {
  if (slot === 'engine') return UPGRADE_PRICES_EUR.engine[value as EngineUpgradeId] ?? 0;
  if (slot === 'brakes') return UPGRADE_PRICES_EUR.brakes[value as BrakesUpgradeId] ?? 0;
  if (slot === 'suspension') return UPGRADE_PRICES_EUR.suspension[value as SuspensionUpgradeId] ?? 0;
  if (slot === 'tires') return UPGRADE_PRICES_EUR.tires[value as TiresUpgradeId] ?? 0;
  return 0;
}

/**
 * Repair cost multiplier based on vehicle class / purchase value.
 * Light 4x2 trucks are cheaper to maintain (~0.78x); flagship 8x4/8x8 heavy rigs cost up to ~1.42x.
 */
export function getTruckRepairTierMultiplier(truckType: TruckType): number {
  const spec = TRUCK_CATALOG[truckType];
  if (!spec) return 1.0;
  const price = spec.priceEur ?? 80_000;
  const norm = Math.max(0, Math.min(1, (price - 34_000) / (235_000 - 34_000)));
  return +(0.78 + norm * 0.64).toFixed(2);
}

const PART_BASE_REPLACEMENT_EUR: Record<RepairPartId, number> = {
  chassis: 6_200,
  engine: 9_400,
  radiator: 3_400,
  steering: 3_100,
  brakes: 2_700,
  tires: 3_300,
  lights: 1_350,
  trailer: 4_800,
};

function computeSinglePartCost(
  partId: RepairPartId,
  healthPct: number,
  tierMult: number,
): number {
  const clamped = Math.max(0, Math.min(100, healthPct));
  const damageRatio = (100 - clamped) / 100;
  if (damageRatio < 0.005) return 0; // >= 99.5% is considered pristine

  const base = PART_BASE_REPLACEMENT_EUR[partId];
  // Mild non-linear curve: light wear/scratches cost slightly less per % than major rebuilds
  const scaled = base * Math.pow(damageRatio, 1.12) * (partId === 'trailer' ? 1.0 : tierMult);
  const rounded = Math.round(scaled / 5) * 5;
  return Math.max(35, rounded);
}

/**
 * Computes itemized repair breakdown across all truck subsystems (plus coupled trailer if present).
 * Each part's price scales dynamically with exact damage/wear percentage and truck value class.
 */
export function computeRepairBreakdown(params: {
  truckType: TruckType;
  damage: TruckDamageState;
  wear: TruckWearState;
  hasCoupledTrailer?: boolean;
  trailerHealth?: number;
  pupTrailerHealth?: number | null;
  discountRate?: number;
}): RepairBreakdown {
  const tierMult = getTruckRepairTierMultiplier(params.truckType);
  const d = params.damage;
  const w = params.wear;

  const radiatorHealth = typeof d.radiator === 'number' ? d.radiator : 100;
  // Engine service covers both impact damage and operational wear
  const effectiveEngineHealth = Math.min(d.engine, w.engine);

  const defs: Array<{
    id: RepairPartId;
    label: string;
    description: string;
    health: number;
  }> = [
    {
      id: 'chassis',
      label: 'Bate-Chapa & Cabina',
      description: 'Desempeno de cabina, para-choques e estrutura exterior',
      health: d.chassis,
    },
    {
      id: 'engine',
      label: 'Motor & Transmissão',
      description: 'Reparação de bloco, injeção e desgaste mecânico do motor',
      health: effectiveEngineHealth,
    },
    {
      id: 'radiator',
      label: 'Radiador & Arrefecimento',
      description: 'Substituição de favo, tubagens e evita sobreaquecimento',
      health: radiatorHealth,
    },
    {
      id: 'steering',
      label: 'Direção & Alinhamento',
      description: 'Corrige desvios laterais e folga na caixa de direção',
      health: d.steering,
    },
    {
      id: 'brakes',
      label: 'Sistema de Travões',
      description: 'Pastilhas, discos e purga do circuito pneumático',
      health: w.brakes,
    },
    {
      id: 'tires',
      label: 'Pneus & Rodagem',
      description: 'Substituição de pneus gastos para restaurar aderência',
      health: w.tires,
    },
    {
      id: 'lights',
      label: 'Óticas & Elétrica',
      description: 'Faróis dianteiros, luzes de travagem e marcha-atrás',
      health: d.lights,
    },
  ];

  if (params.hasCoupledTrailer) {
    const leadH = params.trailerHealth ?? 100;
    const pupH = params.pupTrailerHealth ?? 100;
    const combinedTrailerHealth =
      params.pupTrailerHealth !== null && params.pupTrailerHealth !== undefined
        ? (leadH + pupH) * 0.5
        : leadH;
    defs.push({
      id: 'trailer',
      label: 'Estrutura do Atrelado',
      description: 'Reparação estrutural do(s) reboque(s) acoplado(s) (carga não incluída)',
      health: combinedTrailerHealth,
    });
  }

  const rawDiscount = Number(params.discountRate ?? 0);
  const discountRate = Number.isFinite(rawDiscount) ? Math.max(0, Math.min(0.8, rawDiscount)) : 0;

  let rawTotalEur = 0;
  const parts: RepairPartQuote[] = defs.map((item) => {
    const healthPct = Math.round(Math.max(0, Math.min(100, item.health)) * 10) / 10;
    const damagePct = Math.round((100 - healthPct) * 10) / 10;
    const baseCostEur = computeSinglePartCost(item.id, healthPct, tierMult);
    rawTotalEur += baseCostEur;
    const costEur =
      baseCostEur > 0 && discountRate > 0
        ? Math.max(25, Math.round((baseCostEur * (1 - discountRate)) / 5) * 5)
        : baseCostEur;
    return {
      id: item.id,
      label: item.label,
      description: item.description,
      healthPct,
      damagePct,
      needsRepair: costEur > 0,
      costEur,
    };
  });

  const damagedCount = parts.filter((p) => p.needsRepair).length;
  const totalCostEur = parts.reduce((sum, p) => sum + p.costEur, 0);
  const discountEur = Math.max(0, rawTotalEur - totalCostEur);

  return {
    parts,
    damagedCount,
    totalCostEur,
    discountRate,
    discountEur,
    truckTierMultiplier: tierMult,
  };
}

/**
 * Computes mission monetary payout (€) based on job complexity, distance, risk,
 * rating (S/A/B/C), optional dominated-HUB bonus, cargo integrity penalty, and collision insurance deductible.
 */
export function computeMissionPayoutEur(params: {
  baseReputation: number;
  distancePx: number;
  riskMultiplier: number;
  rating: MissionRating;
  minCargoHealth?: number;
  collisions?: number;
  hubBonusMult?: number;
  trafficViolations?: number;
}): MissionPayoutBreakdown {
  const distKm = Math.max(0.5, params.distancePx / 1000);
  const grossBaseEur = Math.round(
    (params.baseReputation * 7.8 + distKm * 260) * Math.max(0.8, params.riskMultiplier),
  );
  const ratingMult = RATING_PAYOUT_MULTIPLIERS[params.rating] ?? 1.0;
  const afterRatingEur = Math.round(grossBaseEur * ratingMult);
  const bonusMult = Math.max(1.0, params.hubBonusMult ?? 1.0);
  const rawHubBonusEur = bonusMult > 1.0 ? Math.round(afterRatingEur * (bonusMult - 1.0)) : 0;
  const hasTrafficViolations = Math.max(0, Math.floor(params.trafficViolations ?? 0)) > 0;
  const hubBonusEur = hasTrafficViolations ? 0 : rawHubBonusEur;
  const cleanBonusForfeitedEur = hasTrafficViolations ? rawHubBonusEur : 0;

  const cargoHealth = Math.max(0, Math.min(100, params.minCargoHealth ?? 100));
  const cargoDamageRatio = (100 - cargoHealth) / 100;
  const cargoPenaltyEur =
    cargoDamageRatio > 0.005 ? Math.round(afterRatingEur * cargoDamageRatio * 0.55) : 0;

  const collisions = Math.max(0, Math.floor(params.collisions ?? 0));
  const collisionPenaltyEur = Math.min(
    Math.round(afterRatingEur * 0.35),
    collisions * 280,
  );

  const netPayoutEur = Math.max(
    350,
    Math.round((afterRatingEur + hubBonusEur - cargoPenaltyEur - collisionPenaltyEur) / 10) * 10,
  );

  return {
    grossBaseEur,
    afterRatingEur,
    hubBonusEur,
    cleanBonusForfeitedEur,
    cargoPenaltyEur,
    collisionPenaltyEur,
    netPayoutEur,
  };
}

/** Pre-calculates clean estimated payouts for S/A/B/C ratings to display on Mission Cards. */
export function estimateMissionPayoutsByRating(params: {
  baseReputation: number;
  distancePx: number;
  riskMultiplier: number;
  hubBonusMult?: number;
}): Record<MissionRating, number> {
  return {
    S: computeMissionPayoutEur({ ...params, rating: 'S', minCargoHealth: 100, collisions: 0 }).netPayoutEur,
    A: computeMissionPayoutEur({ ...params, rating: 'A', minCargoHealth: 100, collisions: 0 }).netPayoutEur,
    B: computeMissionPayoutEur({ ...params, rating: 'B', minCargoHealth: 100, collisions: 0 }).netPayoutEur,
    C: computeMissionPayoutEur({ ...params, rating: 'C', minCargoHealth: 100, collisions: 0 }).netPayoutEur,
  };
}

/**
 * Realistic scaled fuel consumption model adapted to RigWorld dimensions.
 * Accounts for:
 *  - Vehicle class & drivetrain (`baseFuelL100Km`: 16 kWh electric, 19–44 L/100km diesel)
 *  - Towed trailer mass & rigid onboard payload drag (`trailerRollingDragFactor`, `rigidPayloadDragFactor`)
 *  - Uphill climb resistance vs downhill coasting (`terrainGrade`)
 *  - Throttle load & low-speed stop-and-go inefficiency (`isAccelerating`, `speedKmh`)
 *  - Engine tuning upgrades (`engineFuelMult`) & mechanical inefficiency from damaged engine/radiator
 */
export function computeFuelBurn(input: FuelBurnInput): FuelBurnResult {
  const spec = TRUCK_CATALOG[input.truckType];
  const baseL100Km = spec?.baseFuelL100Km ?? 26;
  const isElectric = Boolean(spec?.isElectric);

  // 1. Load factor from coupled semi-trailer or rigid onboard payload
  const activeDrag = Math.max(input.trailerRollingDragFactor, input.rigidPayloadDragFactor, 1.0);
  let loadMult = 1.0;
  if (input.hasCoupledTrailer) {
    // Empty/standard trailer adds +22% base aerodynamic/rolling drag + scaled cargo mass
    loadMult = 1.22 + Math.max(0, activeDrag - 1.0) * 1.15;
  } else if (activeDrag > 1.02) {
    // Loaded rigid chassis (concrete mixer, loaded tipper, crane machinery, pallets)
    loadMult = 1.0 + (activeDrag - 1.0) * 1.05;
  }

  // 2. Terrain grade factor: uphill burns substantially more; downhill cuts injection (or regenerates slightly on electric)
  let gradeMult = 1.0;
  if (input.terrainGrade > 0.008) {
    gradeMult = 1.0 + Math.min(1.1, input.terrainGrade * 7.5);
  } else if (input.terrainGrade < -0.012 && !input.isAccelerating) {
    gradeMult = isElectric ? 0.12 : 0.22;
  }

  // 3. Throttle & speed profile: coasting uses overrun fuel cut; low-speed acceleration consumes more per km
  let throttleMult: number;
  if (input.isAccelerating) {
    const lowSpeedExtra = input.speedKmh < 35 ? 1.18 : 1.0;
    const aeroExtra = input.speedKmh > 78 ? 1 + (input.speedKmh - 78) * 0.008 : 1.0;
    throttleMult = 1.12 * lowSpeedExtra * aeroExtra;
  } else if (input.isBraking) {
    throttleMult = isElectric ? 0.1 : 0.18;
  } else {
    // Coasting in gear (fuel cut-off)
    throttleMult = 0.25;
  }

  // 4. Engine upgrade & mechanical condition penalty (damaged engine/radiator wastes up to +28% fuel)
  const engLoss = Math.max(0, (100 - Math.max(0, Math.min(100, input.engineHealth))) / 100);
  const radLoss = Math.max(0, (100 - Math.max(0, Math.min(100, input.radiatorHealth))) / 100);
  const conditionMult = 1 + engLoss * 0.2 + radLoss * 0.12;

  const effectiveL100Km =
    baseL100Km *
    loadMult *
    gradeMult *
    throttleMult *
    Math.max(0.5, input.engineFuelMult) *
    conditionMult;

  const distanceKm = Math.max(0, input.distancePx) / 1000;
  const scaledDistanceKm = distanceKm * WORLD_FUEL_DISTANCE_SCALE;
  const driveBurnL = (effectiveL100Km / 100) * scaledDistanceKm;

  // Tiny idle burn only when moving slowly or stopped with throttle off (~2.5 L/h real diesel → ~0.004 L/s scaled)
  const idleBurnL =
    input.distancePx < 0.5 && input.dtSec > 0
      ? (isElectric ? 0.0005 : 0.0022) * input.dtSec
      : 0;

  return {
    litersBurned: driveBurnL + idleBurnL,
    instantL100Km: input.speedKmh >= 3 ? +(Math.min(140, effectiveL100Km)).toFixed(1) : 0,
  };
}
