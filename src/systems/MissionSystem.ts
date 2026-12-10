import type { TrailerType } from '../entities/Trailer';
import {
  GarageSystem,
  ISLAND_HUB_IDS,
  isIslandHub,
  MAINLAND_HUB_IDS,
  type HubDockSpec,
  type HubId,
  type IslandHubId,
  type WeatherModifier,
} from './GarageSystem';
import { LicenseSystem, type LicenseId } from './LicenseSystem';
import {
  ReputationSystem,
  type MissionCertificateInput,
  type MissionRating,
} from './ReputationSystem';
import {
  axleConfigRank,
  TRUCK_CATALOG,
  type AxleConfig,
  type CertificateId,
  type TruckType,
  type TruckUpgrades,
} from './TruckCatalog';
import {
  computeMissionPayoutEur,
  estimateMissionPayoutsByRating,
} from './EconomyMath';
import {
  NIGHT_WINDOW_END_HOUR,
  NIGHT_WINDOW_START_HOUR,
  TimeOfDaySystem,
} from './TimeOfDaySystem';
import { SAVE_KEYS, SaveManager } from './SaveManager';
import type { PersistedActiveMissionSnapshot } from './SessionPersistence';
import islandMissionProfilesData from '../data/islandMissionProfiles.json';

export function isNightMissionTemplate(
  template: Pick<MissionTemplate, 'nightRecommended' | 'weatherHazard'>,
): boolean {
  return Boolean(template.nightRecommended || template.weatherHazard === 'night');
}

export const RATING_MULTIPLIERS: Record<MissionRating, number> = {
  S: 1.5,
  A: 1.2,
  B: 1.0,
  C: 0.7,
};

export type MissionVehicleMode = 'tractor' | 'rigid';
export type RigidCargoKind = 'concrete' | 'gravel' | 'machinery' | 'pallets' | 'expedition';

export interface RigidDeliveryStopSpec {
  hubId: HubId;
  dockIndex: number;
  dockId?: string;
  operation?: 'load' | 'unload';
  label?: string;
}

export interface ResolvedDeliveryStop {
  hubId: HubId;
  hubName: string;
  dockIndex: number;
  dockId?: string;
  operation: 'load' | 'unload';
  dock: HubDockSpec;
}

export interface MissionTemplate {
  id: string;
  title: string;
  description: string;
  originHub: HubId;
  targetHub: HubId;
  targetDockIndex: number;
  trailerType: TrailerType;
  requiredLicense: LicenseId;
  requiredAxleConfig: AxleConfig;
  requiredCertificates: CertificateId[];
  minOriginHubRep?: number;
  baseReputation: number;
  targetTimeSec: number;
  /** True when mission is intended/tagged for night window (22h-06h). */
  nightRecommended?: boolean;
  /** True when route uses dirt / off-road corridor (counts toward Offroad_Master). */
  isOffroadRoute?: boolean;
  /** Optional weather bias/hazard tag (e.g., rain on extreme ADR). */
  weatherHazard?: WeatherModifier;
  /** Optional WorldObject ID of the exact destination dock (survives dock reordering). */
  targetDockId?: string;
  /** True for player-authored missions created in the Map Editor. */
  isCustom?: boolean;
  /** 'tractor' (default) for semi-trailer missions, or 'rigid' for onboard chassis payload missions. */
  vehicleMode?: MissionVehicleMode;
  /** Restricts rigid missions to specific vocational models (e.g. concrete_mixer_8x4, tipper_6x4). */
  allowedRigidTypes?: TruckType[];
  /** Onboard cargo visual & physics archetype for rigid missions. */
  rigidCargoKind?: RigidCargoKind;
  /** Display label for onboard rigid cargo (e.g. 'Betão Fresco C30/37'). */
  rigidCargoLabel?: string;
  /** Chassis rolling/slope drag multiplier when loaded (1.0 = empty, up to ~1.42 heavy). */
  rigidPayloadDrag?: number;
  /** Origin hub dock index used as the loading bay for rigid missions. */
  pickupDockIndex?: number;
  /** Optional WorldObject ID of the loading bay for rigid missions. */
  pickupDockId?: string;
  /** Optional multi-stop load/unload sequence for tractor or urban rigid routes. */
  deliveryStops?: RigidDeliveryStopSpec[];
  /** True when the rigid vehicle must engage reverse near/in the bay to dump cargo (e.g. tipper). */
  requireReverseUnload?: boolean;
  /** Optional strict G-force ceiling above which rigid cargo integrity degrades. */
  strictGForceLimit?: number;
}

export interface MissionOffer extends MissionTemplate {
  distancePx: number;
  riskMultiplier: number;
  estimatedRepByRating: Record<MissionRating, number>;
  estimatedPayoutByRating: Record<MissionRating, number>;
  hubDominatedBonusActive?: boolean;
  targetDock: HubDockSpec;
  pickupDock?: HubDockSpec;
  resolvedStops?: ResolvedDeliveryStop[];
  originHubName: string;
  targetHubName: string;
}

export type ActiveMissionPhase = 'pickup' | 'transit';

/** Human-readable Portuguese labels for every trailer type in HUD/navigation notices. */
export const TRAILER_TYPE_LABELS: Record<TrailerType, string> = {
  standard: 'Lona Standard',
  reefer: 'Frigorífico',
  container: 'Contentor 40ft',
  tanker_milk: 'Cisterna Alimentar',
  long_cargo: 'Carga Ultra-Longa',
  flatbed_heavy: 'Prancha Pesada',
  timber: 'Toros Florestais',
  tanker_fuel: 'Cisterna Combustível',
  bitrem_lead: 'Bitrem (1.º Reboque)',
  bitrem_pup: 'Bitrem (2.º Reboque)',
  bitrem_tanker_lead: 'Bitrem Cisterna (1.º)',
  bitrem_tanker_pup: 'Bitrem Cisterna (2.º)',
  fragile_glass: 'Vidro Frágil',
  tanker_hazmat: 'Cisterna ADR',
  tanker_chemical: 'Cisterna Química',
  tanker_crude: 'Cisterna Petrolífera',
  flatbed_pipes: 'Prancha de Tubagens',
  silo_bulk: 'Silo Granel',
  container_hazmat: 'Contentor ADR',
  livestock_cattle: 'Boiadeiro Bovino (2 Pisos)',
  livestock_equine: 'Transporte Equestre & Fauna',
};

/** Lead trailer types available for selection in the Mission Editor (pups auto-pair with their leads). */
export const EDITABLE_MISSION_TRAILER_TYPES: TrailerType[] = [
  'standard',
  'container',
  'reefer',
  'tanker_milk',
  'timber',
  'long_cargo',
  'flatbed_heavy',
  'tanker_fuel',
  'bitrem_lead',
  'bitrem_tanker_lead',
  'fragile_glass',
  'tanker_hazmat',
  'tanker_chemical',
  'tanker_crude',
  'flatbed_pipes',
  'silo_bulk',
  'container_hazmat',
  'livestock_cattle',
  'livestock_equine',
];

/** Single source of truth for active mission navigation (world GPS arrow, minimap, world map, HUD). */
export interface MissionNavTarget {
  phase: ActiveMissionPhase;
  x: number;
  y: number;
  distPx: number;
  trailerType: TrailerType;
  trailerLabel: string;
  needsPupOnly: boolean;
  pickupHubName: string;
  targetHubName: string;
  targetDockLabel: string;
  pickupPos: { x: number; y: number } | null;
  deliveryPos: { x: number; y: number };
  hasWrongTrailerCoupled: boolean;
  isRigidMission?: boolean;
  rigidCargoLabel?: string;
  stopIndex?: number;
  totalStops?: number;
  currentStopOperation?: 'load' | 'unload';
  requireReverseUnload?: boolean;
}

export interface ActiveMissionState {
  mission: MissionOffer;
  phase: ActiveMissionPhase;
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
  loadRequiredSec: number;
  unloadRequiredSec: number;
  currentStopIndex: number;
  totalStops: number;
  reversedForUnload: boolean;
  inPickupDock: boolean;
  inTargetDock: boolean;
  lastDockAlignDeg: number;
  trafficViolations: number;
  trafficFineEur: number;
}

export interface MissionFrameUpdate {
  dt: number;
  coupledTrailerType: TrailerType | null;
  hasPupTrailer: boolean;
  cargoHealth: number;
  currentGForce: number;
  isJackknifed: boolean;
  onDirtOrOffroad: boolean;
  speedPxS: number;
  speedKmh: number;
  inTargetDock: boolean;
  dockAlignDeg: number;
  distToTargetDockPx: number;
  newCollisionsDelta: number;
  isNightNow: boolean;
  inPickupDock?: boolean;
  pickupAlignDeg?: number;
  isReversing?: boolean;
}

export interface MissionMetricsSnapshot {
  elapsedSec: number;
  targetTimeSec: number;
  collisions: number;
  minCargoHealth: number;
  alignmentDeg: number;
  dockDurationSec: number;
  peakGForce: number;
  repairedDuringMission: boolean;
  hadJackknife: boolean;
  dirtDistancePx: number;
  isNightMission: boolean;
  trafficViolations?: number;
}

export interface MissionCompletionResult {
  mission: MissionOffer;
  rating: MissionRating;
  baseReputation: number;
  ratingMultiplier: number;
  riskMultiplier: number;
  reputationAwarded: number;
  hubReputationAfter: number;
  payoutEur: number;
  grossPayoutEur: number;
  hubBonusEur: number;
  cleanBonusForfeitedEur: number;
  cargoPenaltyEur: number;
  collisionPenaltyEur: number;
  trafficViolations: number;
  trafficFineEur: number;
  balanceAfterEur: number;
  newlyUnlockedCertificates: CertificateId[];
  newlyUnlockedTrucks: TruckType[];
  newlyDominatedHubs: HubId[];
  metrics: MissionMetricsSnapshot;
  completedAt: number;
}

const CARGO_RISK_WEIGHT: Record<TrailerType, number> = {
  standard: 1.0,
  container: 1.02,
  reefer: 1.1,
  tanker_milk: 1.12,
  timber: 1.18,
  long_cargo: 1.22,
  flatbed_heavy: 1.22,
  tanker_fuel: 1.3,
  bitrem_lead: 1.32,
  bitrem_pup: 1.32,
  bitrem_tanker_lead: 1.48,
  bitrem_tanker_pup: 1.48,
  fragile_glass: 1.55,
  tanker_hazmat: 1.65,
  tanker_chemical: 1.62,
  tanker_crude: 1.38,
  flatbed_pipes: 1.24,
  silo_bulk: 1.15,
  container_hazmat: 1.5,
  livestock_cattle: 1.35,
  livestock_equine: 1.42,
};

/**
 * Distinct mission pool per hub — every hub reflects its real specialization on RigWorld.
 */
export const MISSION_TEMPLATES: MissionTemplate[] = [
  // ---- Porto Comercial (harbor): Urbano / Portuário / Curto Curso ----
  {
    id: 'harbor_city_dist',
    title: 'Distribuição Urbana Express',
    description: 'Paletes comerciais do Porto Comercial para a Doca Histórica.',
    originHub: 'harbor',
    targetHub: 'historic',
    targetDockIndex: 0,
    trailerType: 'standard',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 260,
    targetTimeSec: 210,
  },
  {
    id: 'harbor_container_40',
    title: 'Contentor Oceânico 40ft TEU',
    description: 'Transferência de contentor marítimo para o Estaleiro Logístico.',
    originHub: 'harbor',
    targetHub: 'shipyard',
    targetDockIndex: 0,
    trailerType: 'container',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 290,
    targetTimeSec: 220,
  },
  {
    id: 'harbor_reefer_coldchain',
    title: 'Cadeia de Frio — Pescado da Costa',
    description: 'Frigorífico isotérmico do cais portuário para a Zona Industrial Sul.',
    originHub: 'harbor',
    targetHub: 'industrial',
    targetDockIndex: 0,
    trailerType: 'reefer',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 340,
    targetTimeSec: 260,
  },
  {
    id: 'harbor_milk_tanker',
    title: 'Cisterna Alimentar — Leite Fresco',
    description: 'Transporte suave de cisterna alimentar sem oscilações bruscas em curva.',
    originHub: 'harbor',
    targetHub: 'historic',
    targetDockIndex: 1,
    trailerType: 'tanker_milk',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 320,
    targetTimeSec: 220,
  },
  {
    id: 'harbor_precision_night',
    title: 'Descarga Noturna de Precisão',
    description: 'Entrega cronometrada de frigorífico em cais estreito com precisão certificada.',
    originHub: 'harbor',
    targetHub: 'historic',
    targetDockIndex: 2,
    trailerType: 'reefer',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: ['Precision_Dock'],
    baseReputation: 420,
    targetTimeSec: 200,
    nightRecommended: true,
  },

  // ---- Estaleiro Logístico (shipyard): Industrial / Pesado / Médio Curso ----
  {
    id: 'shipyard_timber_run',
    title: 'Toros Florestais — Corredor Sul',
    description: 'Transporte de madeira serrada com passagem pela ligação em terra batida.',
    originHub: 'shipyard',
    targetHub: 'historic',
    targetDockIndex: 0,
    trailerType: 'timber',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 400,
    targetTimeSec: 280,
    isOffroadRoute: true,
  },
  {
    id: 'shipyard_wind_blade',
    title: 'Pá Eólica 62m — Transporte Indivisível',
    description: 'Carga ultra-longa com controlo de varrimento até à Zona Industrial Sul.',
    originHub: 'shipyard',
    targetHub: 'industrial',
    targetDockIndex: 1,
    trailerType: 'long_cargo',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 430,
    targetTimeSec: 250,
  },
  {
    id: 'shipyard_fuel_supply',
    title: 'Cisterna Combustível — Reforço Portuário',
    description: 'Reabastecimento de gasóleo marítimo até ao Porto Comercial.',
    originHub: 'shipyard',
    targetHub: 'harbor',
    targetDockIndex: 1,
    trailerType: 'tanker_fuel',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 440,
    targetTimeSec: 240,
  },
  {
    id: 'shipyard_heavy_flatbed',
    title: 'Prancha Pesada — Escavadora 42t',
    description: 'Maquinaria pesada em prancha rebaixada; requer trator 6×4 ou superior.',
    originHub: 'shipyard',
    targetHub: 'industrial',
    targetDockIndex: 2,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 520,
    targetTimeSec: 250,
  },
  {
    id: 'shipyard_bitrem_heavy',
    title: 'Comboio Bitrem de Aço Naval',
    description: 'Dupla articulação de carga estrutural para a Zona Industrial Sul.',
    originHub: 'shipyard',
    targetHub: 'industrial',
    targetDockIndex: 0,
    trailerType: 'bitrem_lead',
    requiredLicense: 'H',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['Heavy_Combo'],
    baseReputation: 640,
    targetTimeSec: 280,
  },

  // ---- Zona Industrial Sul (industrial): Petroquímico / Bitrem / ADR ----
  {
    id: 'industrial_fuel_express',
    title: 'Cisterna Petróleo — Terminal Norte',
    description: 'Abastecimento de combustível sem paragens técnicas até ao Estaleiro.',
    originHub: 'industrial',
    targetHub: 'shipyard',
    targetDockIndex: 1,
    trailerType: 'tanker_fuel',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 450,
    targetTimeSec: 240,
  },
  {
    id: 'industrial_bitrem_std',
    title: 'Bitrem Logístico — Carga Consolidada',
    description: 'Comboio duplo 25.25m com encaixe de precisão no Estaleiro Logístico.',
    originHub: 'industrial',
    targetHub: 'shipyard',
    targetDockIndex: 2,
    trailerType: 'bitrem_lead',
    requiredLicense: 'H',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 520,
    targetTimeSec: 270,
  },
  {
    id: 'industrial_dirt_timber',
    title: 'Rota de Terra — Abastecimento de Obra',
    description: 'Travessia da estrada de terra sul sem jackknife até ao Centro Histórico.',
    originHub: 'industrial',
    targetHub: 'historic',
    targetDockIndex: 2,
    trailerType: 'timber',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 460,
    targetTimeSec: 270,
    isOffroadRoute: true,
  },
  {
    id: 'industrial_bitrem_tanker',
    title: 'Bitrem Cisterna ADR — Travessia RigWorld',
    description: 'Dupla cisterna pressurizada para o Porto Comercial; exige ADR Básico e 6×4.',
    originHub: 'industrial',
    targetHub: 'harbor',
    targetDockIndex: 2,
    trailerType: 'bitrem_tanker_lead',
    requiredLicense: 'H',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 720,
    targetTimeSec: 300,
  },
  {
    id: 'industrial_adr_hazmat',
    title: 'Químicos ADR — Contenção Máxima',
    description: 'Cisterna de líquidos perigosos com tolerância mínima a impactos e força G.',
    originHub: 'industrial',
    targetHub: 'harbor',
    targetDockIndex: 0,
    trailerType: 'tanker_hazmat',
    requiredLicense: 'X',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 780,
    targetTimeSec: 290,
  },

  // ---- Centro Histórico (historic): Sensível / Noturno / Transversal ----
  {
    id: 'historic_night_supply',
    title: 'Abastecimento Comercial Noturno',
    description: 'Operação silenciosa entre 22h e 06h para o Porto Comercial.',
    originHub: 'historic',
    targetHub: 'harbor',
    targetDockIndex: 0,
    trailerType: 'standard',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 310,
    targetTimeSec: 220,
    nightRecommended: true,
  },
  {
    id: 'historic_dirt_supply',
    title: 'Comboio de Terra — Ligação Industrial',
    description: 'Percurso exigente pela estrada de terra sul sem perder controlo.',
    originHub: 'historic',
    targetHub: 'industrial',
    targetDockIndex: 1,
    trailerType: 'timber',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 440,
    targetTimeSec: 260,
    isOffroadRoute: true,
  },
  {
    id: 'historic_fragile_optics',
    title: 'Vidro Óptico Especial — Tolerância Zero',
    description: 'Componentes ópticos delicados exigindo condução impecável até ao Porto.',
    originHub: 'historic',
    targetHub: 'harbor',
    targetDockIndex: 1,
    trailerType: 'fragile_glass',
    requiredLicense: 'X',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 640,
    targetTimeSec: 240,
  },
  {
    id: 'historic_bitrem_tanker_adr',
    title: 'Bitrem Tanque ADR — Longo Curso',
    description: 'Comboio cisterna duplo transversal até ao Estaleiro; requer ADR Básico + 6×4.',
    originHub: 'historic',
    targetHub: 'shipyard',
    targetDockIndex: 0,
    trailerType: 'bitrem_tanker_lead',
    requiredLicense: 'H',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 760,
    targetTimeSec: 320,
    nightRecommended: true,
  },
  {
    id: 'historic_extreme_adr_8x4',
    title: 'Expedição ADR Extrema (8×4)',
    description: 'Químicos perigosos em rota mista de terra e chuva; exclusivo para 8×4 certificado.',
    originHub: 'historic',
    targetHub: 'shipyard',
    targetDockIndex: 2,
    trailerType: 'tanker_hazmat',
    requiredLicense: 'X',
    requiredAxleConfig: '8x4',
    requiredCertificates: ['ADR_Basic', 'Fragile_Expert', 'Offroad_Master'],
    baseReputation: 980,
    targetTimeSec: 340,
    isOffroadRoute: true,
    weatherHazard: 'rain',
  },

  // ---- Serra dos Ventos (serra): Montanha / Madeireiros & Parque Eólico ----
  {
    id: 'serra_alpine_supply',
    title: 'Abastecimento Alpino — Serraria ao Porto',
    description: 'Mercadoria da serra descendo a via costeira até ao Porto Comercial.',
    originHub: 'serra',
    targetHub: 'harbor',
    targetDockIndex: 0,
    trailerType: 'standard',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 340,
    targetTimeSec: 230,
  },
  {
    id: 'serra_timber_harbor',
    title: 'Extração Madeireira — Descida ao Porto',
    description: 'Recolha de toros na zona de madeireiros (210 m) com descida controlada até ao cais portuário.',
    originHub: 'serra',
    targetHub: 'harbor',
    targetDockIndex: 2,
    trailerType: 'timber',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 460,
    targetTimeSec: 250,
    isOffroadRoute: true,
  },
  {
    id: 'serra_timber_industrial',
    title: 'Toros da Serra — Serraria Industrial',
    description: 'Transporte de madeira serrada desde a Serra dos Ventos até à Zona Industrial Sul.',
    originHub: 'serra',
    targetHub: 'industrial',
    targetDockIndex: 0,
    trailerType: 'timber',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 580,
    targetTimeSec: 330,
    isOffroadRoute: true,
  },
  {
    id: 'serra_wind_blade_climb',
    title: 'Pá Eólica 62m — Escalada ao Cume',
    description: 'Transporte indivisível pelas curvas em serpentina até ao Parque Eólico no cume (640 m).',
    originHub: 'serra',
    targetHub: 'serra',
    targetDockIndex: 1,
    trailerType: 'long_cargo',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 540,
    targetTimeSec: 260,
  },
  {
    id: 'serra_wind_turbine_heavy',
    title: 'Gerador Eólico 42t — Topo da Serra (6×4)',
    description: 'Subida exigente em rampa acentuada com prancha pesada até à Subestação Eólica (640 m).',
    originHub: 'serra',
    targetHub: 'serra',
    targetDockIndex: 2,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 680,
    targetTimeSec: 260,
    isOffroadRoute: true,
  },

  // ---- Base Ártica — Pico Branco (arctic): Neve & Estradas de Gelo ----
  {
    id: 'arctic_polar_provisions',
    title: 'Provisões Polares — Estaleiro à Base Ártica',
    description: 'Transporte refrigerado pela estrada de neve e gelo até à Base Ártica. Recomendam-se Correntes de Neve ou Pneus de Gelo!',
    originHub: 'shipyard',
    targetHub: 'arctic',
    targetDockIndex: 0,
    trailerType: 'reefer',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 520,
    targetTimeSec: 340,
    isOffroadRoute: true,
  },
  {
    id: 'arctic_glacier_fuel',
    title: 'Combustível Ártico — Travessia do Lago Gelado',
    description: 'Cisterna de gasóleo invernal desde a Base Ártica até ao Estaleiro. Atenção máxima no piso de gelo puro!',
    originHub: 'arctic',
    targetHub: 'shipyard',
    targetDockIndex: 1,
    trailerType: 'tanker_fuel',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 640,
    targetTimeSec: 350,
    isOffroadRoute: true,
  },
  {
    id: 'arctic_heavy_machinery_desert',
    title: 'Travessia Continental — Gelo ao Deserto (6×4)',
    description: 'Grande expedição transcontinental de equipamento pesado da Base Ártica até ao Oásis do Deserto pelo desfiladeiro rochoso.',
    originHub: 'arctic',
    targetHub: 'desert',
    targetDockIndex: 2,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 880,
    targetTimeSec: 460,
    isOffroadRoute: true,
  },

  // ---- Oásis do Deserto (desert): Dunas, Cânion Vermelho & Calor Extremo ----
  {
    id: 'desert_oasis_water_tanker',
    title: 'Água Potável — Zona Industrial ao Oásis',
    description: 'Abastecimento vital atravessando a savana e as dunas douradas. Controle a temperatura do motor ou instale o Kit Deserto!',
    originHub: 'industrial',
    targetHub: 'desert',
    targetDockIndex: 0,
    trailerType: 'tanker_fuel',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 520,
    targetTimeSec: 340,
    isOffroadRoute: true,
  },
  {
    id: 'desert_solar_panels_industrial',
    title: 'Painéis Solares Frágeis — Cânion Vermelho',
    description: 'Carga frágil de módulos fotovoltaicos desde o Oásis do Deserto até à Zona Industrial. Cuidado com ventos de tempestade de areia!',
    originHub: 'desert',
    targetHub: 'industrial',
    targetDockIndex: 1,
    trailerType: 'fragile_glass',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 650,
    targetTimeSec: 360,
    isOffroadRoute: true,
  },
  {
    id: 'desert_canyon_mining_heavy',
    title: 'Maquinaria de Extração — Oásis ao Porto (6×4)',
    description: 'Transporte pesado pelas pistas de areia do deserto até ao Porto Comercial. Requer boa refrigeração e pneus mistos/todo-o-terreno.',
    originHub: 'desert',
    targetHub: 'harbor',
    targetDockIndex: 2,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 790,
    targetTimeSec: 420,
    isOffroadRoute: true,
  },

  // --- MATO, FLORESTA, PEDREIRA & PLANALTO (EXPANSÃO CONTINENTAL 100+ KM) ---
  {
    id: 'floresta_timber_harbor',
    title: 'Toros do Alto do Pinhal — Porto (76 km)',
    description: 'Transporte de madeira serrada desde os 265 m do Alto do Pinhal pelas descidas serpentinas do mato até ao Porto Comercial.',
    originHub: 'floresta',
    targetHub: 'harbor',
    targetDockIndex: 2,
    trailerType: 'timber',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 680,
    targetTimeSec: 950,
    isOffroadRoute: true,
  },
  {
    id: 'harbor_supply_floresta',
    title: 'Abastecimento Florestal — Alto do Pinhal',
    description: 'Longa subida continental atravessando o istmo e as curvas íngremes (15%) até ao planalto do Alto do Pinhal.',
    originHub: 'harbor',
    targetHub: 'floresta',
    targetDockIndex: 0,
    trailerType: 'standard',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 640,
    targetTimeSec: 920,
  },
  {
    id: 'quarry_pit_heavy_drill',
    title: 'Perfuradora de Cava — Descida Espiral (6×4)',
    description: 'Desça a rampa em espiral da Pedreira Vale da Rocha desde o despacho até aos 25 m do fundo da cava a céu aberto.',
    originHub: 'quarry',
    targetHub: 'quarry',
    targetDockIndex: 2,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 620,
    targetTimeSec: 360,
    isOffroadRoute: true,
  },
  {
    id: 'quarry_stone_industrial',
    title: 'Calcário Britado — Pedreira à Zona Industrial',
    description: 'Contentor pesado de rocha calcária da Pedreira Vale da Rocha rumo ao oeste através do grande corredor do mato.',
    originHub: 'quarry',
    targetHub: 'industrial',
    targetDockIndex: 0,
    trailerType: 'container',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 620,
    targetTimeSec: 840,
  },
  {
    id: 'industrial_fuel_quarry_bench',
    title: 'Gasóleo Industrial — Patamar Sul da Pedreira',
    description: 'Cisterna de gasóleo para as escavadoras do patamar intermédio da pedreira a céu aberto.',
    originHub: 'industrial',
    targetHub: 'quarry',
    targetDockIndex: 1,
    trailerType: 'tanker_fuel',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 690,
    targetTimeSec: 860,
    isOffroadRoute: true,
  },
  {
    id: 'quarry_to_planalto_heavy',
    title: 'Fundações Eólicas — Pedreira ao Planalto (6×4)',
    description: 'Carga indivisível da pedreira com subida final de 14% pelas serpentinas do Miradouro do Planalto (395 m).',
    originHub: 'quarry',
    targetHub: 'planalto',
    targetDockIndex: 0,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 740,
    targetTimeSec: 760,
    isOffroadRoute: true,
  },
  {
    id: 'shipyard_planalto_wind_blade',
    title: 'Pá Eólica 62m — Expedição Planalto (112 km)',
    description: 'Rota continental épica de 112 km do Estaleiro até aos 395 m do Miradouro do Planalto.',
    originHub: 'shipyard',
    targetHub: 'planalto',
    targetDockIndex: 2,
    trailerType: 'long_cargo',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 860,
    targetTimeSec: 1280,
  },
  {
    id: 'planalto_bitrem_harbor',
    title: 'Bitrem Oriental — Planalto ao Porto (112 km)',
    description: 'Comboio articulado duplo descendo o maciço oriental e cruzando todo o continente de mato até ao Porto.',
    originHub: 'planalto',
    targetHub: 'harbor',
    targetDockIndex: 5,
    trailerType: 'bitrem_lead',
    requiredLicense: 'H',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 940,
    targetTimeSec: 1320,
  },
  {
    id: 'floresta_arctic_pass_timber',
    title: 'Madeira de Construção — Passo Ártico (6×4)',
    description: 'Travessia montanhosa do Alto do Pinhal até à Base Ártica subindo os 365 m do Passo Ártico nevado.',
    originHub: 'floresta',
    targetHub: 'arctic',
    targetDockIndex: 1,
    trailerType: 'timber',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 840,
    targetTimeSec: 1120,
    isOffroadRoute: true,
  },
  {
    id: 'transcontinental_arctic_desert_adr',
    title: 'Comboio Transcontinental Ártico → Deserto (120 km)',
    description: 'Expedição extrema de extremo a extremo: da neve polar ao cânion do deserto cruzando mato, garganta e calor extremo.',
    originHub: 'arctic',
    targetHub: 'desert',
    targetDockIndex: 2,
    trailerType: 'tanker_hazmat',
    requiredLicense: 'X',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 1150,
    targetTimeSec: 1650,
    isOffroadRoute: true,
    nightRecommended: true,
  },

  // =========================================================================
  // MISSÕES VOCACIONAIS PARA CAMIÕES RÍGIDOS (CARGA PRÓPRIA — SEM ATRELADO)
  // =========================================================================

  // 1. Rígido 4x2 (Distribuição Urbana Multi-Paragem — Porto → 2 paragens no Centro Histórico)
  {
    id: 'rigid_harbor_urban_multi',
    title: 'Distribuição Urbana Multi-Paragem (2 Paragens)',
    description: 'Carregue paletes comerciais no Porto e realize 2 descargas rápidas com plataforma elevatória no Centro Histórico.',
    originHub: 'harbor',
    targetHub: 'historic',
    targetDockIndex: 0,
    pickupDockIndex: 0,
    deliveryStops: [
      { hubId: 'historic', dockIndex: 0 },
      { hubId: 'historic', dockIndex: 2 },
    ],
    trailerType: 'standard',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['school_rigid_4x2'],
    rigidCargoKind: 'pallets',
    rigidCargoLabel: 'Paletes Comerciais (2 Paragens)',
    rigidPayloadDrag: 1.18,
    requiredLicense: TRUCK_CATALOG.school_rigid_4x2.requiredLicense,
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 340,
    targetTimeSec: 250,
  },
  {
    id: 'rigid_historic_express_pallets',
    title: 'Rota de Comércio Local (2 Paragens)',
    description: 'Recolha mercadoria embalada no Centro Histórico e conclua 2 entregas consecutivas nos cais portuários.',
    originHub: 'historic',
    targetHub: 'harbor',
    targetDockIndex: 0,
    pickupDockIndex: 0,
    deliveryStops: [
      { hubId: 'harbor', dockIndex: 0 },
      { hubId: 'harbor', dockIndex: 3 },
    ],
    trailerType: 'standard',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['school_rigid_4x2'],
    rigidCargoKind: 'pallets',
    rigidCargoLabel: 'Encomendas Urbanas (2 Paragens)',
    rigidPayloadDrag: 1.18,
    requiredLicense: TRUCK_CATALOG.school_rigid_4x2.requiredLicense,
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 360,
    targetTimeSec: 260,
  },

  // 2. Betoneira 8x4 (Betão Fresco Contra-Relógio + Controlo de Força G)
  {
    id: 'rigid_industrial_concrete_rush',
    title: 'Betão Fresco C30/37 — Obra Urgente',
    description: 'Carregue betão na Zona Industrial e descarregue no Estaleiro antes de solidificar, evitando travagens bruscas.',
    originHub: 'industrial',
    targetHub: 'shipyard',
    targetDockIndex: 1,
    pickupDockIndex: 0,
    trailerType: 'tanker_milk',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['concrete_mixer_8x4'],
    rigidCargoKind: 'concrete',
    rigidCargoLabel: 'Betão Fresco C30/37 (9 m³)',
    rigidPayloadDrag: 1.36,
    strictGForceLimit: 0.62,
    requiredLicense: TRUCK_CATALOG.concrete_mixer_8x4.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 520,
    targetTimeSec: 215,
  },
  {
    id: 'rigid_harbor_concrete_pier',
    title: 'Betonagem Estrutural — Fundações Históricas',
    description: 'Transporte betão de alta densidade desde o Porto Comercial até às obras de reforço do Centro Histórico.',
    originHub: 'harbor',
    targetHub: 'historic',
    targetDockIndex: 1,
    pickupDockIndex: 2,
    trailerType: 'tanker_milk',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['concrete_mixer_8x4'],
    rigidCargoKind: 'concrete',
    rigidCargoLabel: 'Betão Estrutural C35/45',
    rigidPayloadDrag: 1.38,
    strictGForceLimit: 0.6,
    requiredLicense: TRUCK_CATALOG.concrete_mixer_8x4.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 490,
    targetTimeSec: 205,
  },

  // 3. Volquete 6x4 (Inertes Pesados + Descarga Obrigatória em Marcha-Atrás)
  {
    id: 'rigid_serra_tipper_gravel',
    title: 'Inertes da Pedreira — Descida da Serra',
    description: 'Carregue 24t de brita na Serra dos Ventos e bascule de marcha-atrás na Zona Industrial controlando os travões.',
    originHub: 'serra',
    targetHub: 'industrial',
    targetDockIndex: 1,
    pickupDockIndex: 0,
    trailerType: 'timber',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tipper_6x4'],
    rigidCargoKind: 'gravel',
    rigidCargoLabel: 'Brita & Inertes (24t)',
    rigidPayloadDrag: 1.38,
    requireReverseUnload: true,
    requiredLicense: TRUCK_CATALOG.tipper_6x4.requiredLicense,
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 510,
    targetTimeSec: 295,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_industrial_tipper_fill',
    title: 'Aterro Portuário — Volquete Basculante',
    description: 'Recolha gravilha compactada na Zona Industrial e descarregue em marcha-atrás no Estaleiro Logístico.',
    originHub: 'industrial',
    targetHub: 'shipyard',
    targetDockIndex: 2,
    pickupDockIndex: 2,
    trailerType: 'timber',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tipper_6x4'],
    rigidCargoKind: 'gravel',
    rigidCargoLabel: 'Gravilha de Aterro (22t)',
    rigidPayloadDrag: 1.34,
    requireReverseUnload: true,
    requiredLicense: TRUCK_CATALOG.tipper_6x4.requiredLicense,
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 430,
    targetTimeSec: 235,
  },

  // 4. Prancha com Grua 6x2 (Manutenção Técnica com Patolas & Braço Articulado)
  {
    id: 'rigid_shipyard_crane_gen',
    title: 'Manutenção Portuária — Gerador Industrial',
    description: 'Içamento e transporte de gerador marítimo do Estaleiro até ao Porto Comercial com descarga por grua hidráulica.',
    originHub: 'shipyard',
    targetHub: 'harbor',
    targetDockIndex: 4,
    pickupDockIndex: 0,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['flatbed_crane_6x2'],
    rigidCargoKind: 'machinery',
    rigidCargoLabel: 'Gerador Marítimo 14t',
    rigidPayloadDrag: 1.28,
    strictGForceLimit: 0.65,
    requiredLicense: TRUCK_CATALOG.flatbed_crane_6x2.requiredLicense,
    requiredAxleConfig: '6x2',
    requiredCertificates: [],
    baseReputation: 460,
    targetTimeSec: 240,
  },
  {
    id: 'rigid_serra_crane_wind',
    title: 'Manutenção Eólica — Transformador no Cume',
    description: 'Carregue equipamento técnico na Serraria e entregue na Subestação Eólica (640 m) usando a grua articulada.',
    originHub: 'serra',
    targetHub: 'serra',
    targetDockIndex: 2,
    pickupDockIndex: 0,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['flatbed_crane_6x2'],
    rigidCargoKind: 'machinery',
    rigidCargoLabel: 'Transformador Eólico 16t',
    rigidPayloadDrag: 1.32,
    strictGForceLimit: 0.62,
    requiredLicense: TRUCK_CATALOG.flatbed_crane_6x2.requiredLicense,
    requiredAxleConfig: '6x2',
    requiredCertificates: [],
    baseReputation: 540,
    targetTimeSec: 250,
    isOffroadRoute: true,
  },

  // 5. Tatra Phoenix 8x8 (Expedição Off-Road Pesada & Logística Extrema)
  {
    id: 'rigid_serra_tatra_storm',
    title: 'Expedição 8×8 — Suprimentos sob Tempestade',
    description: 'Subida extrema em terra batida e chuva até ao Parque Eólico da Serra com tração integral 8×8.',
    originHub: 'serra',
    targetHub: 'serra',
    targetDockIndex: 1,
    pickupDockIndex: 0,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tatra_phoenix_8x8'],
    rigidCargoKind: 'expedition',
    rigidCargoLabel: 'Módulos de Expedição 8×8',
    rigidPayloadDrag: 1.4,
    requiredLicense: TRUCK_CATALOG.tatra_phoenix_8x8.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 640,
    targetTimeSec: 255,
    isOffroadRoute: true,
    weatherHazard: 'rain',
  },
  {
    id: 'rigid_historic_tatra_rescue',
    title: 'Logística Off-Road — Corredor de Terra Sul',
    description: 'Transporte pesado pelo corredor não pavimentado do Centro Histórico até à Zona Industrial Sul.',
    originHub: 'historic',
    targetHub: 'industrial',
    targetDockIndex: 0,
    pickupDockIndex: 2,
    trailerType: 'timber',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tatra_phoenix_8x8'],
    rigidCargoKind: 'expedition',
    rigidCargoLabel: 'Equipamento de Apoio Pesado',
    rigidPayloadDrag: 1.36,
    requiredLicense: TRUCK_CATALOG.tatra_phoenix_8x8.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 560,
    targetTimeSec: 265,
    isOffroadRoute: true,
  },

  // 6. Missões Vocacionais Continentais (Pedreira a Céu Aberto, Planalto & Expedição Ártica)
  {
    id: 'rigid_quarry_tipper_pit',
    title: 'Extração da Cava — Subida Espiral (Volquete)',
    description: 'Carregue 24t de calcário no fundo da cava (25 m), suba a rampa em espiral e bascule em marcha-atrás no cais superior.',
    originHub: 'quarry',
    targetHub: 'quarry',
    targetDockIndex: 0,
    pickupDockIndex: 2,
    trailerType: 'timber',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tipper_6x4'],
    rigidCargoKind: 'gravel',
    rigidCargoLabel: 'Calcário Bruto da Cava (24t)',
    rigidPayloadDrag: 1.4,
    requireReverseUnload: true,
    requiredLicense: TRUCK_CATALOG.tipper_6x4.requiredLicense,
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 640,
    targetTimeSec: 360,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_quarry_mixer_bench',
    title: 'Betonagem de Bancada — Patamar Sul da Pedreira',
    description: 'Estabilização de talude na Pedreira Vale da Rocha: entregue betão fresco no patamar sul sem exceder forças G.',
    originHub: 'quarry',
    targetHub: 'quarry',
    targetDockIndex: 1,
    pickupDockIndex: 0,
    trailerType: 'tanker_milk',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['concrete_mixer_8x4'],
    rigidCargoKind: 'concrete',
    rigidCargoLabel: 'Betão Projectado C35/45 (9 m³)',
    rigidPayloadDrag: 1.38,
    strictGForceLimit: 0.6,
    requiredLicense: TRUCK_CATALOG.concrete_mixer_8x4.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 580,
    targetTimeSec: 260,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_planalto_crane_wind',
    title: 'Inversor Eólico — Subestação do Planalto',
    description: 'Transporte técnico com grua articulada entre as plataformas de alta altitude do Miradouro do Planalto (395 m).',
    originHub: 'planalto',
    targetHub: 'planalto',
    targetDockIndex: 2,
    pickupDockIndex: 0,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['flatbed_crane_6x2'],
    rigidCargoKind: 'machinery',
    rigidCargoLabel: 'Inversor Eólico 18t',
    rigidPayloadDrag: 1.32,
    strictGForceLimit: 0.64,
    requiredLicense: TRUCK_CATALOG.flatbed_crane_6x2.requiredLicense,
    requiredAxleConfig: '6x2',
    requiredCertificates: [],
    baseReputation: 560,
    targetTimeSec: 240,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_floresta_tatra_arctic',
    title: 'Expedição 8×8 — Alto do Pinhal à Base Ártica',
    description: 'Comboio off-road pesado atravessando nevoeiro florestal e o Passo Ártico (365 m) rumo ao extremo norte.',
    originHub: 'floresta',
    targetHub: 'arctic',
    targetDockIndex: 0,
    pickupDockIndex: 0,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tatra_phoenix_8x8'],
    rigidCargoKind: 'expedition',
    rigidCargoLabel: 'Equipamento Polar 8×8',
    rigidPayloadDrag: 1.4,
    requiredLicense: TRUCK_CATALOG.tatra_phoenix_8x8.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 880,
    targetTimeSec: 1180,
    isOffroadRoute: true,
    weatherHazard: 'fog',
  },

  // =========================================================================
  // EXPANSÃO LESTE: NOVOS HUBS, NOVOS ATRELADOS, CIDADES OBRIGATÓRIAS & MULTI-STAGE
  // =========================================================================

  // ---- Rotas Diretas dos 4 Novos HUBs & 5 Novos Atrelados ----
  {
    id: 'chemical_tanker_harbor',
    title: 'Reagentes Industriais — Valongo ao Porto',
    description: 'Cisterna química especializada atravessando as vilas orientais e as pontes até ao Porto Comercial.',
    originHub: 'chemical',
    targetHub: 'harbor',
    targetDockIndex: 0,
    trailerType: 'tanker_chemical',
    requiredLicense: 'X',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 840,
    targetTimeSec: 1120,
  },
  {
    id: 'chemical_hazmat_east_cove',
    title: 'Contentor ADR — Química à Enseada Leste',
    description: 'Contentor ISO pressurizado entre a Fábrica Química de Valongo e o Terminal da Enseada Leste.',
    originHub: 'chemical',
    targetHub: 'east_cove',
    targetDockIndex: 0,
    trailerType: 'container_hazmat',
    requiredLicense: 'X',
    requiredAxleConfig: '4x2',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 690,
    targetTimeSec: 680,
  },
  {
    id: 'oilfield_crude_chemical',
    title: 'Crude Bruto — Campos Petrolíferos a Valongo',
    description: 'Cisterna petrolífera carregada de crude bruto dos poços de extração até à refinaria química.',
    originHub: 'oilfield',
    targetHub: 'chemical',
    targetDockIndex: 1,
    trailerType: 'tanker_crude',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 740,
    targetTimeSec: 760,
    isOffroadRoute: true,
  },
  {
    id: 'oilfield_pipes_east_cove',
    title: 'Condutas de Perfuração — Rota da Enseada',
    description: 'Prancha de tubagens petrolíferas desde os Campos Petrolíferos Leste até ao Terminal da Enseada Leste.',
    originHub: 'oilfield',
    targetHub: 'east_cove',
    targetDockIndex: 1,
    trailerType: 'flatbed_pipes',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 580,
    targetTimeSec: 540,
    isOffroadRoute: true,
  },
  {
    id: 'east_cove_silo_ribeira',
    title: 'Granéis & Polímeros — Enseada à Ribeira',
    description: 'Silo granel pressurizado entre o Terminal da Enseada Leste e o Entreposto da Ribeira.',
    originHub: 'east_cove',
    targetHub: 'ribeira',
    targetDockIndex: 0,
    trailerType: 'silo_bulk',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 510,
    targetTimeSec: 520,
  },
  {
    id: 'east_cove_chemical_silo',
    title: 'Matéria-Prima Química — Silo Granel',
    description: 'Abastecimento de granulados industriais da Enseada Leste até à Fábrica Química de Valongo.',
    originHub: 'east_cove',
    targetHub: 'chemical',
    targetDockIndex: 2,
    trailerType: 'silo_bulk',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 540,
    targetTimeSec: 640,
  },
  {
    id: 'ribeira_pipes_oilfield',
    title: 'Tubagem de Oleoduto — Ribeira aos Poços',
    description: 'Entrega de tubos industriais atravessando Vila dos Poços rumo aos Campos Petrolíferos Leste.',
    originHub: 'ribeira',
    targetHub: 'oilfield',
    targetDockIndex: 0,
    trailerType: 'flatbed_pipes',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 590,
    targetTimeSec: 560,
    isOffroadRoute: true,
  },
  {
    id: 'industrial_crude_bridges',
    title: 'Tubagens & Ponte Leste — Zona Industrial aos Poços',
    description: 'Travessia inter-regional sobre a ponte rodoviária leste e passagens urbanas sem auto-estrada.',
    originHub: 'industrial',
    targetHub: 'oilfield',
    targetDockIndex: 2,
    trailerType: 'flatbed_pipes',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 860,
    targetTimeSec: 1180,
    isOffroadRoute: true,
  },

  // ---- Missões Multi-Stage de Trator (Carga & Descarga Sequencial) ----
  {
    id: 'tractor_multi_east_chemical_loop',
    title: 'Circuito Químico Leste (3 Etapas)',
    description: 'Descarregue reagentes em Vila do Pinhal Norte, carregue tambores ADR na Ribeira e finalize na Enseada Leste.',
    originHub: 'chemical',
    targetHub: 'east_cove',
    targetDockIndex: 0,
    deliveryStops: [
      { hubId: 'chemical', dockIndex: 0, dockId: 'wo_town_pinhal_dock', operation: 'unload', label: 'Vila do Pinhal Norte (Descarga)' },
      { hubId: 'ribeira', dockIndex: 1, operation: 'load', label: 'Entreposto da Ribeira (Carga)' },
      { hubId: 'east_cove', dockIndex: 2, operation: 'unload', label: 'Terminal Enseada Leste (Entrega Final)' },
    ],
    trailerType: 'container_hazmat',
    requiredLicense: 'X',
    requiredAxleConfig: '4x2',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 920,
    targetTimeSec: 980,
  },
  {
    id: 'tractor_multi_oilfield_supply',
    title: 'Logística de Oleoduto (3 Etapas)',
    description: 'Entregue tubagens em Vila dos Poços, reabasteça na Ribeira e conclua a descarga na Fábrica Química de Valongo.',
    originHub: 'oilfield',
    targetHub: 'chemical',
    targetDockIndex: 0,
    deliveryStops: [
      { hubId: 'oilfield', dockIndex: 0, dockId: 'wo_town_pocos_dock', operation: 'unload', label: 'Vila dos Poços (Descarga)' },
      { hubId: 'ribeira', dockIndex: 0, operation: 'load', label: 'Entreposto da Ribeira (Carga)' },
      { hubId: 'chemical', dockIndex: 0, operation: 'unload', label: 'Fábrica Química Valongo (Entrega Final)' },
    ],
    trailerType: 'flatbed_pipes',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 880,
    targetTimeSec: 960,
    isOffroadRoute: true,
  },
  {
    id: 'tractor_multi_bridge_tanker',
    title: 'Corredor das Pontes Leste — Cisterna (3 Etapas)',
    description: 'Cruze a ponte leste para descarregar em Vila da Ponte, carregue crude nos Poços e entregue na Fábrica Química.',
    originHub: 'industrial',
    targetHub: 'chemical',
    targetDockIndex: 1,
    deliveryStops: [
      { hubId: 'ribeira', dockIndex: 0, dockId: 'wo_town_ponte_dock', operation: 'unload', label: 'Vila da Ponte (Descarga)' },
      { hubId: 'oilfield', dockIndex: 1, operation: 'load', label: 'Campos Petrolíferos (Carga Crude)' },
      { hubId: 'chemical', dockIndex: 1, operation: 'unload', label: 'Fábrica Química Valongo (Entrega)' },
    ],
    trailerType: 'tanker_chemical',
    requiredLicense: 'X',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['ADR_Basic'],
    baseReputation: 1120,
    targetTimeSec: 1380,
  },
  {
    id: 'tractor_multi_ribeira_silo',
    title: 'Rota Granel das Vilas (3 Etapas)',
    description: 'Descarregue cereal em Vila Central, carregue na Enseada Leste e entregue no armazém de Vila do Pinhal Norte.',
    originHub: 'ribeira',
    targetHub: 'chemical',
    targetDockIndex: 0,
    deliveryStops: [
      { hubId: 'ribeira', dockIndex: 0, dockId: 'wo_town_vcentral_dock', operation: 'unload', label: 'Vila Central da Ribeira (Descarga)' },
      { hubId: 'east_cove', dockIndex: 0, operation: 'load', label: 'Terminal Enseada Leste (Carga)' },
      { hubId: 'chemical', dockIndex: 0, dockId: 'wo_town_pinhal_dock', operation: 'unload', label: 'Vila do Pinhal Norte (Entrega)' },
    ],
    trailerType: 'silo_bulk',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 790,
    targetTimeSec: 920,
  },

  // ---- Missões Rígidas Orientais & Entregas em Vilas Obrigatórias ----
  {
    id: 'rigid_ribeira_towns_pallets',
    title: 'Comércio das Vilas — Rígido Leste (2 Paragens)',
    description: 'Carregue mercadoria na Ribeira e faça entregas urbanas obrigatórias em Vila Central e Vila da Ponte.',
    originHub: 'ribeira',
    targetHub: 'ribeira',
    targetDockIndex: 0,
    pickupDockIndex: 0,
    deliveryStops: [
      { hubId: 'ribeira', dockIndex: 0, dockId: 'wo_town_vcentral_dock', operation: 'unload', label: 'Vila Central da Ribeira' },
      { hubId: 'ribeira', dockIndex: 1, dockId: 'wo_town_ponte_dock', operation: 'unload', label: 'Vila da Ponte' },
    ],
    trailerType: 'standard',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['school_rigid_4x2'],
    rigidCargoKind: 'pallets',
    rigidCargoLabel: 'Abastecimento Urbano Leste (2 Paragens)',
    rigidPayloadDrag: 1.2,
    requiredLicense: TRUCK_CATALOG.school_rigid_4x2.requiredLicense,
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 460,
    targetTimeSec: 460,
  },
  {
    id: 'rigid_east_towns_concrete',
    title: 'Betonagem das Vilas — Rígido 8×4 (3 Paragens)',
    description: 'Forneça betão fresco sequencialmente em Vila da Ponte, Vila Central e Aldeia da Serra Leste sem forças G bruscas.',
    originHub: 'ribeira',
    targetHub: 'east_cove',
    targetDockIndex: 0,
    pickupDockIndex: 1,
    deliveryStops: [
      { hubId: 'ribeira', dockIndex: 0, dockId: 'wo_town_ponte_dock', operation: 'unload', label: 'Obra Vila da Ponte' },
      { hubId: 'ribeira', dockIndex: 1, dockId: 'wo_town_vcentral_dock', operation: 'unload', label: 'Obra Vila Central' },
      { hubId: 'east_cove', dockIndex: 0, dockId: 'wo_town_serraleste_dock', operation: 'unload', label: 'Obra Aldeia da Serra Leste' },
    ],
    trailerType: 'tanker_milk',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['concrete_mixer_8x4'],
    rigidCargoKind: 'concrete',
    rigidCargoLabel: 'Betão Fresco Municipal (3 Paragens)',
    rigidPayloadDrag: 1.38,
    strictGForceLimit: 0.62,
    requiredLicense: TRUCK_CATALOG.concrete_mixer_8x4.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 740,
    targetTimeSec: 680,
  },
  {
    id: 'rigid_oilfield_pocos_tipper',
    title: 'Cascalho de Sondagem — Vila dos Poços (Volquete)',
    description: 'Recolha brita nos Campos Petrolíferos e bascule em marcha-atrás na obra rodoviária de Vila dos Poços.',
    originHub: 'oilfield',
    targetHub: 'oilfield',
    targetDockIndex: 0,
    targetDockId: 'wo_town_pocos_dock',
    pickupDockIndex: 0,
    trailerType: 'timber',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tipper_6x4'],
    rigidCargoKind: 'gravel',
    rigidCargoLabel: 'Brita & Cascalho de Poço (24t)',
    rigidPayloadDrag: 1.38,
    requireReverseUnload: true,
    requiredLicense: TRUCK_CATALOG.tipper_6x4.requiredLicense,
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 540,
    targetTimeSec: 360,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_east_cove_crane_serra',
    title: 'Grua Técnica Leste — Serra Leste & Valongo (2 Paragens)',
    description: 'Transporte bombas e válvulas desde o Terminal da Enseada Leste até Aldeia da Serra Leste e Fábrica Química.',
    originHub: 'east_cove',
    targetHub: 'chemical',
    targetDockIndex: 0,
    pickupDockIndex: 0,
    deliveryStops: [
      { hubId: 'east_cove', dockIndex: 0, dockId: 'wo_town_serraleste_dock', operation: 'unload', label: 'Aldeia da Serra Leste' },
      { hubId: 'chemical', dockIndex: 0, operation: 'unload', label: 'Fábrica Química de Valongo' },
    ],
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['flatbed_crane_6x2'],
    rigidCargoKind: 'machinery',
    rigidCargoLabel: 'Válvulas & Bombas Industriais (16t)',
    rigidPayloadDrag: 1.32,
    strictGForceLimit: 0.64,
    requiredLicense: TRUCK_CATALOG.flatbed_crane_6x2.requiredLicense,
    requiredAxleConfig: '6x2',
    requiredCertificates: [],
    baseReputation: 680,
    targetTimeSec: 620,
  },
  {
    id: 'rigid_oilfield_tatra_safari',
    title: 'Expedição Leste 8×8 — Poços à Enseada (2 Paragens)',
    description: 'Comboio 8×8 de apoio técnico passando por Vila dos Poços até ao Terminal da Enseada Leste.',
    originHub: 'oilfield',
    targetHub: 'east_cove',
    targetDockIndex: 1,
    pickupDockIndex: 1,
    deliveryStops: [
      { hubId: 'oilfield', dockIndex: 0, dockId: 'wo_town_pocos_dock', operation: 'unload', label: 'Vila dos Poços' },
      { hubId: 'east_cove', dockIndex: 1, operation: 'unload', label: 'Terminal Enseada Leste' },
    ],
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tatra_phoenix_8x8'],
    rigidCargoKind: 'expedition',
    rigidCargoLabel: 'Módulos Petrolíferos 8×8',
    rigidPayloadDrag: 1.4,
    requiredLicense: TRUCK_CATALOG.tatra_phoenix_8x8.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 790,
    targetTimeSec: 640,
    isOffroadRoute: true,
  },

  // ---- Missões da Cordilheira Norte (Montanhas Serpenteantes a Norte da Tundra) ----
  {
    id: 'arctic_fuel_cordilheira',
    title: 'Cisterna Invernal — Subida à Cordilheira Norte',
    description: 'Transportar gasóleo ártico desde a Base Ártica pelos ganchos serpenteantes até ao Observatório da Cordilheira Norte.',
    originHub: 'arctic',
    targetHub: 'cordilheira',
    targetDockIndex: 0,
    trailerType: 'tanker_fuel',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 760,
    targetTimeSec: 720,
    isOffroadRoute: true,
  },
  {
    id: 'shipyard_radar_cordilheira',
    title: 'Torres de Radar Alpino — Estaleiro à Cordilheira',
    description: 'Carga indivisível de grande comprimento em travessia continental até às curvas fechadas da Cordilheira Norte.',
    originHub: 'shipyard',
    targetHub: 'cordilheira',
    targetDockIndex: 1,
    trailerType: 'long_cargo',
    requiredLicense: 'H',
    requiredAxleConfig: '6x4',
    requiredCertificates: ['Heavy_Combo'],
    baseReputation: 1020,
    targetTimeSec: 1280,
    isOffroadRoute: true,
  },
  {
    id: 'quarry_machinery_cordilheira',
    title: 'Limpa-Neves Pesado — Pedreira à Cordilheira',
    description: 'Prancha pesada com equipamento de desobstrução alpina para as estradas de neve e terra da Cordilheira Norte.',
    originHub: 'quarry',
    targetHub: 'cordilheira',
    targetDockIndex: 2,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 880,
    targetTimeSec: 980,
    isOffroadRoute: true,
  },
  {
    id: 'harbor_reefer_cordilheira',
    title: 'Expedição Científica — Frigorífico Porto à Cordilheira',
    description: 'Víveres e equipamento laboratorial criogénico destinados à estação de alta altitude na Cordilheira Norte.',
    originHub: 'harbor',
    targetHub: 'cordilheira',
    targetDockIndex: 0,
    trailerType: 'reefer',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 790,
    targetTimeSec: 1080,
    isOffroadRoute: true,
  },
  {
    id: 'cordilheira_ice_core_arctic',
    title: 'Amostras Glaciares — Descida das Serpentinas',
    description: 'Descida técnica controlada de retorno com sensores criogénicos entre o Observatório da Cordilheira e a Base Ártica.',
    originHub: 'cordilheira',
    targetHub: 'arctic',
    targetDockIndex: 1,
    trailerType: 'reefer',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 740,
    targetTimeSec: 690,
    isOffroadRoute: true,
  },
  {
    id: 'tractor_multi_north_cordillera',
    title: 'Operação Alta Montanha — Anel da Cordilheira (3 Etapas)',
    description: 'Descarregue peças na Base Ártica, recolha combustível de altitude na Cordilheira Norte e entregue no Miradouro do Planalto.',
    originHub: 'floresta',
    targetHub: 'planalto',
    targetDockIndex: 1,
    deliveryStops: [
      { hubId: 'arctic', dockIndex: 0, operation: 'unload', label: 'Base Ártica (Descarga)' },
      { hubId: 'cordilheira', dockIndex: 1, operation: 'load', label: 'Cordilheira Norte (Carga)' },
      { hubId: 'planalto', dockIndex: 1, operation: 'unload', label: 'Miradouro do Planalto (Entrega)' },
    ],
    trailerType: 'flatbed_heavy',
    requiredLicense: 'H',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 1180,
    targetTimeSec: 1460,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_cordilheira_tatra_summit',
    title: 'Comboio Alpino 8×8 — Cordilheira à Base Ártica',
    description: 'Missão de montanha extrema com o Tatra 8×8 descendo os ganchos da Cordilheira Norte rumo à Base Ártica.',
    originHub: 'cordilheira',
    targetHub: 'arctic',
    targetDockIndex: 2,
    pickupDockIndex: 0,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tatra_phoenix_8x8'],
    rigidCargoKind: 'expedition',
    rigidCargoLabel: 'Módulos Meteorológicos 8×8',
    rigidPayloadDrag: 1.4,
    requiredLicense: TRUCK_CATALOG.tatra_phoenix_8x8.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 840,
    targetTimeSec: 680,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_cordilheira_crane_observatory',
    title: 'Grua do Observatório — Manutenção Cordilheira',
    description: 'Transporte componentes sensíveis de radar dentro do complexo da Cordilheira Norte sem exceder forças G laterais.',
    originHub: 'cordilheira',
    targetHub: 'cordilheira',
    targetDockIndex: 2,
    pickupDockIndex: 1,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['flatbed_crane_6x2'],
    rigidCargoKind: 'machinery',
    rigidCargoLabel: 'Antenas & Geradores Alpinos (16t)',
    rigidPayloadDrag: 1.32,
    strictGForceLimit: 0.64,
    requiredLicense: TRUCK_CATALOG.flatbed_crane_6x2.requiredLicense,
    requiredAxleConfig: '6x2',
    requiredCertificates: [],
    baseReputation: 560,
    targetTimeSec: 360,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_cordilheira_tipper_slopes',
    title: 'Estabilização das Serpentinas — Basculante 6×4',
    description: 'Recolha gravilha antideslizante no cais da Cordilheira Norte e bascule em marcha-atrás na zona de manutenção.',
    originHub: 'cordilheira',
    targetHub: 'cordilheira',
    targetDockIndex: 0,
    pickupDockIndex: 2,
    trailerType: 'timber',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tipper_6x4'],
    rigidCargoKind: 'gravel',
    rigidCargoLabel: 'Gravilha Antiderrapante Alpina (24t)',
    rigidPayloadDrag: 1.38,
    requireReverseUnload: true,
    requiredLicense: TRUCK_CATALOG.tipper_6x4.requiredLicense,
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 520,
    targetTimeSec: 340,
    isOffroadRoute: true,
  },

  // ---- Missões da Savana Norte & Transporte de Animais (Vivos) ----
  {
    id: 'savana_cattle_to_reserva',
    title: 'Manada Bovina — Rancho à Reserva Savana',
    description: 'Transportar gado bovino em boiadeiro de dois pisos do Rancho Pecuário da Savana até à Reserva Norte evitando travagens bruscas.',
    originHub: 'savana_rancho',
    targetHub: 'savana_reserva',
    targetDockIndex: 0,
    trailerType: 'livestock_cattle',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 540,
    targetTimeSec: 390,
    strictGForceLimit: 0.72,
    isOffroadRoute: true,
  },
  {
    id: 'savana_equine_safari_loop',
    title: 'Cavalos & Fauna — Pista da Lagoa das Acácias',
    description: 'Transporte delicado de cavalos e fauna protegida com condução suave entre o Rancho Pecuário e o Entreposto Savana Norte.',
    originHub: 'savana_rancho',
    targetHub: 'savana_reserva',
    targetDockIndex: 1,
    trailerType: 'livestock_equine',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 490,
    targetTimeSec: 410,
    strictGForceLimit: 0.68,
    isOffroadRoute: true,
  },
  {
    id: 'savana_cattle_rancho_to_ribeira',
    title: 'Boiadeiro 2 Pisos — Rancho à Ribeira',
    description: 'Escoamento pecuário pela passagem obrigatória de Vila da Acácia até ao Entreposto da Ribeira.',
    originHub: 'savana_rancho',
    targetHub: 'ribeira',
    targetDockIndex: 0,
    trailerType: 'livestock_cattle',
    requiredLicense: 'CE',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 670,
    targetTimeSec: 590,
    strictGForceLimit: 0.72,
  },
  {
    id: 'savana_equine_reserva_to_harbor',
    title: 'Expedição Equestre — Reserva ao Porto Comercial',
    description: 'Transporte continental de equinos selecionados desde a Reserva da Savana até aos cais oceânicos do Porto.',
    originHub: 'savana_reserva',
    targetHub: 'harbor',
    targetDockIndex: 1,
    trailerType: 'livestock_equine',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 880,
    targetTimeSec: 1180,
    strictGForceLimit: 0.68,
  },
  {
    id: 'savana_forage_silo_rancho',
    title: 'Forragem & Cereal — Ribeira ao Rancho Savana',
    description: 'Abastecer os silos pecuários da Savana com ração e cereais a granel pela estrada de Vila da Acácia.',
    originHub: 'ribeira',
    targetHub: 'savana_rancho',
    targetDockIndex: 2,
    trailerType: 'silo_bulk',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 580,
    targetTimeSec: 580,
  },
  {
    id: 'savana_chemical_vet_supply',
    title: 'Vacinas Veterinárias — Química à Reserva Savana',
    description: 'Frigorífico com medicamentos veterinários e vacinas refrigeradas da Fábrica Química até à Reserva Savana Norte.',
    originHub: 'chemical',
    targetHub: 'savana_reserva',
    targetDockIndex: 2,
    trailerType: 'reefer',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 620,
    targetTimeSec: 640,
  },
  {
    id: 'savana_reserva_water_tanker',
    title: 'Cisterna de Água Potável — Beberouros da Reserva',
    description: 'Reabastecer os depósitos de água potável da Reserva Savana Norte para proteção da fauna na época seca.',
    originHub: 'ribeira',
    targetHub: 'savana_reserva',
    targetDockIndex: 2,
    trailerType: 'tanker_milk',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 640,
    targetTimeSec: 720,
    isOffroadRoute: true,
  },
  {
    id: 'savana_excavator_reserva',
    title: 'Escavadora de Charcos — Estaleiro à Reserva',
    description: 'Prancha pesada (6×4) com máquina de escavação para abertura de linhas de água na Savana Norte.',
    originHub: 'shipyard',
    targetHub: 'savana_reserva',
    targetDockIndex: 0,
    trailerType: 'flatbed_heavy',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 940,
    targetTimeSec: 1260,
    isOffroadRoute: true,
  },
  {
    id: 'savana_equine_desert_transfer',
    title: 'Reintrodução de Fauna — Deserto à Reserva Savana',
    description: 'Longa expedição transcontinental (6×4) com transporte equestre entre o Oásis do Deserto e a Savana Norte.',
    originHub: 'desert',
    targetHub: 'savana_reserva',
    targetDockIndex: 1,
    trailerType: 'livestock_equine',
    requiredLicense: 'CE',
    requiredAxleConfig: '6x4',
    requiredCertificates: [],
    baseReputation: 990,
    targetTimeSec: 1380,
    strictGForceLimit: 0.70,
    isOffroadRoute: true,
  },
  {
    id: 'tractor_multi_savanna_circuit',
    title: 'Circuito Pecuário da Savana (3 Etapas)',
    description: 'Descarregue mantimentos em Vila da Acácia, carregue equipa equestre no Rancho Savana e conclua na Reserva Norte.',
    originHub: 'ribeira',
    targetHub: 'savana_reserva',
    targetDockIndex: 1,
    deliveryStops: [
      { hubId: 'savana_rancho', dockIndex: 0, dockId: 'wo_town_acacia_dock', operation: 'unload', label: 'Vila da Acácia (Baía Urbana)' },
      { hubId: 'savana_rancho', dockIndex: 0, operation: 'load', label: 'Rancho Savana (Carga Equestre)' },
      { hubId: 'savana_reserva', dockIndex: 1, operation: 'unload', label: 'Reserva Savana Norte (Entrega)' },
    ],
    trailerType: 'livestock_equine',
    requiredLicense: 'C',
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 860,
    targetTimeSec: 940,
    strictGForceLimit: 0.70,
  },
  {
    id: 'rigid_savana_acacia_forage',
    title: 'Ração & Suplementos — Rancho a Vila da Acácia',
    description: 'Entrega local em camião rígido desde o Rancho Pecuário da Savana até ao entreposto urbano de Vila da Acácia.',
    originHub: 'savana_rancho',
    targetHub: 'savana_rancho',
    targetDockIndex: 0,
    pickupDockIndex: 2,
    deliveryStops: [
      { hubId: 'savana_rancho', dockIndex: 0, dockId: 'wo_town_acacia_dock', operation: 'unload', label: 'Vila da Acácia (Baía Urbana)' },
    ],
    trailerType: 'standard',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['school_rigid_4x2'],
    rigidCargoKind: 'pallets',
    rigidCargoLabel: 'Sacos de Ração & Sal Mineral (4.5t)',
    rigidPayloadDrag: 1.06,
    requiredLicense: TRUCK_CATALOG.school_rigid_4x2.requiredLicense,
    requiredAxleConfig: '4x2',
    requiredCertificates: [],
    baseReputation: 380,
    targetTimeSec: 340,
  },
  {
    id: 'rigid_savana_reserva_tatra_safari',
    title: 'Expedição Safari 8×8 — Rancho à Reserva Savana',
    description: 'Travessia pelas pistas de terra dos afloramentos rochosos da Savana ao volante do Tatra Phoenix 8×8.',
    originHub: 'savana_rancho',
    targetHub: 'savana_reserva',
    targetDockIndex: 2,
    pickupDockIndex: 2,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['tatra_phoenix_8x8'],
    rigidCargoKind: 'expedition',
    rigidCargoLabel: 'Posto Móvel de Vigilância Ambiental (18t)',
    rigidPayloadDrag: 1.34,
    requiredLicense: TRUCK_CATALOG.tatra_phoenix_8x8.requiredLicense,
    requiredAxleConfig: '8x4',
    requiredCertificates: [],
    baseReputation: 720,
    targetTimeSec: 520,
    isOffroadRoute: true,
  },
  {
    id: 'rigid_savana_crane_wateringhole',
    title: 'Grua de Manutenção — Bombas da Reserva Savana',
    description: 'Transporte um módulo de bombagem solar entre os cais da Reserva Savana mantendo condução sem choques laterais.',
    originHub: 'savana_reserva',
    targetHub: 'savana_reserva',
    targetDockIndex: 0,
    pickupDockIndex: 2,
    trailerType: 'flatbed_heavy',
    vehicleMode: 'rigid',
    allowedRigidTypes: ['flatbed_crane_6x2'],
    rigidCargoKind: 'machinery',
    rigidCargoLabel: 'Estação Solar de Bombagem (14t)',
    rigidPayloadDrag: 1.24,
    strictGForceLimit: 0.65,
    requiredLicense: TRUCK_CATALOG.flatbed_crane_6x2.requiredLicense,
    requiredAxleConfig: '6x2',
    requiredCertificates: [],
    baseReputation: 460,
    targetTimeSec: 310,
  },
];

interface IslandMetaInfo {
  shortName: string;
  articleTo: string;
  articleFrom: string;
  biomeNote: string;
  offroad: boolean;
  baseTimeBonus: number;
  repBonus: number;
  cargoFlavors: Array<{
    suffix: string;
    titlePrefix: string;
    descCargo: string;
    trailerType: TrailerType;
    requiredLicense: LicenseId;
    requiredAxleConfig: AxleConfig;
    requiredCertificates: CertificateId[];
    dockIndex: number;
    baseRep: number;
    timeSec: number;
    nightRecommended?: boolean;
    weatherHazard?: WeatherModifier;
    isOffroad?: boolean;
  }>;
}

const VALID_PROFILE_LICENSES = new Set<string>(['C', 'CE', 'H', 'X']);
const VALID_PROFILE_AXLES = new Set<string>(['4x2', '6x4', '8x4']);
const VALID_PROFILE_TRAILERS = new Set<string>([
  'standard',
  'reefer',
  'container',
  'long_cargo',
  'flatbed_heavy',
  'timber',
  'tanker_milk',
  'tanker_fuel',
  'tanker_hazmat',
  'fragile_glass',
  'bitrem_lead',
  'bitrem_tanker_lead',
  'tanker_chemical',
  'tanker_crude',
  'flatbed_pipes',
  'silo_bulk',
  'container_hazmat',
  'livestock_cattle',
  'livestock_equine',
]);

export interface IslandMissionProfilesJson {
  hubShortNames: Record<string, string>;
  islandMissionProfiles: Record<IslandHubId, IslandMetaInfo>;
}

/**
 * Runtime schema validator for `islandMissionProfiles.json` so malformed edits fail
 * immediately with a descriptive error rather than silently generating broken missions.
 */
export function validateIslandMissionProfiles(
  raw: unknown,
  hubDockCounts?: Partial<Record<string, number>>,
): IslandMissionProfilesJson {
  if (!raw || typeof raw !== 'object') {
    throw new Error('[MissionSystem] islandMissionProfiles.json must be a JSON object.');
  }
  const root = raw as Record<string, unknown>;
  if (!root.hubShortNames || typeof root.hubShortNames !== 'object' || Array.isArray(root.hubShortNames)) {
    throw new Error('[MissionSystem] islandMissionProfiles.json is missing a valid "hubShortNames" map.');
  }
  const hubNames = root.hubShortNames as Record<string, unknown>;
  for (const hubId of [...MAINLAND_HUB_IDS, ...ISLAND_HUB_IDS]) {
    if (typeof hubNames[hubId] !== 'string' || !hubNames[hubId].trim()) {
      throw new Error(`[MissionSystem] hubShortNames missing non-empty name for hub "${hubId}".`);
    }
  }

  if (
    !root.islandMissionProfiles ||
    typeof root.islandMissionProfiles !== 'object' ||
    Array.isArray(root.islandMissionProfiles)
  ) {
    throw new Error('[MissionSystem] islandMissionProfiles.json is missing "islandMissionProfiles".');
  }
  const profiles = root.islandMissionProfiles as Record<string, unknown>;

  for (const islandId of ISLAND_HUB_IDS) {
    const p = profiles[islandId] as Record<string, unknown> | undefined;
    if (!p || typeof p !== 'object') {
      throw new Error(`[MissionSystem] Missing island profile for "${islandId}".`);
    }
    for (const strKey of ['shortName', 'articleTo', 'articleFrom', 'biomeNote'] as const) {
      if (typeof p[strKey] !== 'string' || !(p[strKey] as string).trim()) {
        throw new Error(`[MissionSystem] Island "${islandId}" has invalid "${strKey}".`);
      }
    }
    if (typeof p.offroad !== 'boolean') {
      throw new Error(`[MissionSystem] Island "${islandId}" field "offroad" must be boolean.`);
    }
    if (typeof p.baseTimeBonus !== 'number' || !Number.isFinite(p.baseTimeBonus)) {
      throw new Error(`[MissionSystem] Island "${islandId}" field "baseTimeBonus" must be a finite number.`);
    }
    if (typeof p.repBonus !== 'number' || !Number.isFinite(p.repBonus)) {
      throw new Error(`[MissionSystem] Island "${islandId}" field "repBonus" must be a finite number.`);
    }
    if (!Array.isArray(p.cargoFlavors) || p.cargoFlavors.length !== 5) {
      throw new Error(`[MissionSystem] Island "${islandId}" must define exactly 5 cargoFlavors.`);
    }

    const dockLimit = hubDockCounts?.[islandId];
    p.cargoFlavors.forEach((rawFlavor, idx) => {
      if (!rawFlavor || typeof rawFlavor !== 'object') {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] must be an object.`);
      }
      const f = rawFlavor as Record<string, unknown>;
      for (const sKey of ['suffix', 'titlePrefix', 'descCargo'] as const) {
        if (typeof f[sKey] !== 'string' || !(f[sKey] as string).trim()) {
          throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] missing "${sKey}".`);
        }
      }
      if (typeof f.trailerType !== 'string' || !VALID_PROFILE_TRAILERS.has(f.trailerType)) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] has invalid trailerType "${String(f.trailerType)}".`);
      }
      if (typeof f.requiredLicense !== 'string' || !VALID_PROFILE_LICENSES.has(f.requiredLicense)) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] has invalid requiredLicense "${String(f.requiredLicense)}".`);
      }
      if (typeof f.requiredAxleConfig !== 'string' || !VALID_PROFILE_AXLES.has(f.requiredAxleConfig)) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] has invalid requiredAxleConfig "${String(f.requiredAxleConfig)}".`);
      }
      if (!Array.isArray(f.requiredCertificates) || !f.requiredCertificates.every((c) => typeof c === 'string')) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] field "requiredCertificates" must be string[].`);
      }
      if (typeof f.dockIndex !== 'number' || !Number.isInteger(f.dockIndex) || f.dockIndex < 0) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] has invalid dockIndex "${String(f.dockIndex)}".`);
      }
      if (typeof dockLimit === 'number' && f.dockIndex >= dockLimit) {
        throw new Error(
          `[MissionSystem] ${islandId}.cargoFlavors[${idx}] dockIndex=${f.dockIndex} exceeds available docks (${dockLimit}).`,
        );
      }
      if (typeof f.baseRep !== 'number' || !Number.isFinite(f.baseRep) || f.baseRep <= 0) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] has invalid baseRep.`);
      }
      if (typeof f.timeSec !== 'number' || !Number.isFinite(f.timeSec) || f.timeSec <= 0) {
        throw new Error(`[MissionSystem] ${islandId}.cargoFlavors[${idx}] has invalid timeSec.`);
      }
    });
  }

  return root as unknown as IslandMissionProfilesJson;
}

const VALIDATED_ISLAND_PROFILES = validateIslandMissionProfiles(islandMissionProfilesData);

const HUB_SHORT_NAMES: Record<string, string> = VALIDATED_ISLAND_PROFILES.hubShortNames;

const ISLAND_MISSION_PROFILES: Record<IslandHubId, IslandMetaInfo> =
  VALIDATED_ISLAND_PROFILES.islandMissionProfiles;

function buildArchipelagoIslandMissions(): MissionTemplate[] {
  const generated: MissionTemplate[] = [];

  // 1. Every mainland HUB (10) × Every island HUB (5) × 5 missions = 250 missions
  for (const originHub of MAINLAND_HUB_IDS) {
    const originName = HUB_SHORT_NAMES[originHub] ?? originHub;
    for (const targetIsland of ISLAND_HUB_IDS) {
      const info = ISLAND_MISSION_PROFILES[targetIsland];
      for (let i = 0; i < info.cargoFlavors.length; i++) {
        const flavor = info.cargoFlavors[i];
        generated.push({
          id: `ferry_${originHub}_to_${targetIsland}_${i + 1}_${flavor.suffix}`,
          title: `${flavor.titlePrefix} (${info.shortName})`,
          description: `${flavor.descCargo}, partindo de ${originName} com destino ${info.articleTo}. ${info.biomeNote}`,
          originHub,
          targetHub: targetIsland,
          targetDockIndex: flavor.dockIndex,
          trailerType: flavor.trailerType,
          requiredLicense: flavor.requiredLicense,
          requiredAxleConfig: flavor.requiredAxleConfig,
          requiredCertificates: [...flavor.requiredCertificates],
          baseReputation: flavor.baseRep,
          targetTimeSec: flavor.timeSec,
          isOffroadRoute: flavor.isOffroad || originHub === 'arctic' || originHub === 'desert' ? true : undefined,
          nightRecommended: flavor.nightRecommended,
          weatherHazard: flavor.weatherHazard,
        });
      }
    }
  }

  // 2. Every island HUB (5) × Every OTHER island HUB (4) × 5 missions = 100 inter-island missions
  for (const originIsland of ISLAND_HUB_IDS) {
    const originInfo = ISLAND_MISSION_PROFILES[originIsland];
    for (const targetIsland of ISLAND_HUB_IDS) {
      if (originIsland === targetIsland) continue;
      const targetInfo = ISLAND_MISSION_PROFILES[targetIsland];
      for (let i = 0; i < targetInfo.cargoFlavors.length; i++) {
        const flavor = targetInfo.cargoFlavors[i];
        generated.push({
          id: `interisland_${originIsland}_to_${targetIsland}_${i + 1}_${flavor.suffix}`,
          title: `Rota Inter-Ilhas: ${flavor.titlePrefix}`,
          description: `${flavor.descCargo} em ligação marítima ${originInfo.articleFrom} até ${targetInfo.articleTo}. ${targetInfo.biomeNote}`,
          originHub: originIsland,
          targetHub: targetIsland,
          targetDockIndex: flavor.dockIndex,
          trailerType: flavor.trailerType,
          requiredLicense: flavor.requiredLicense,
          requiredAxleConfig: flavor.requiredAxleConfig,
          requiredCertificates: [...flavor.requiredCertificates],
          baseReputation: flavor.baseRep + 60,
          targetTimeSec: flavor.timeSec + 45,
          isOffroadRoute: flavor.isOffroad || originInfo.offroad ? true : undefined,
          nightRecommended: flavor.nightRecommended,
          weatherHazard: flavor.weatherHazard,
        });
      }
    }

    // 3. Every island HUB (5) × 5 return missions to mainland HUBs = 25 return missions
    const mainlandTargets: Array<{
      hub: HubId;
      dockIndex: number;
      trailerType: TrailerType;
      license: LicenseId;
      axle: AxleConfig;
      title: string;
      cargo: string;
      baseRep: number;
      timeSec: number;
    }> = [
      {
        hub: 'harbor',
        dockIndex: 0,
        trailerType: 'container',
        license: 'C',
        axle: '4x2',
        title: `Exportação ${originInfo.shortName} → Porto Comercial`,
        cargo: 'Contentor marítimo 40ft de regresso ao continente',
        baseRep: 440 + originInfo.repBonus,
        timeSec: 340 + originInfo.baseTimeBonus,
      },
      {
        hub: 'shipyard',
        dockIndex: 1,
        trailerType: 'reefer',
        license: 'C',
        axle: '4x2',
        title: `Carga Refrigerada ${originInfo.shortName} → Estaleiro`,
        cargo: 'Frigorífico regional via ferry Ro-Ro até ao Estaleiro Logístico',
        baseRep: 470 + originInfo.repBonus,
        timeSec: 350 + originInfo.baseTimeBonus,
      },
      {
        hub: 'industrial',
        dockIndex: 0,
        trailerType: 'tanker_fuel',
        license: 'CE',
        axle: '4x2',
        title: `Retorno Cisterna ${originInfo.shortName} → Zona Industrial`,
        cargo: 'Cisterna logística em travessia de regresso à Zona Industrial Sul',
        baseRep: 560 + originInfo.repBonus,
        timeSec: 370 + originInfo.baseTimeBonus,
      },
      {
        hub: 'historic',
        dockIndex: 1,
        trailerType: 'standard',
        license: 'C',
        axle: '4x2',
        title: `Distribuição Continental ${originInfo.shortName} → Centro Histórico`,
        cargo: 'Paletes de mercadoria insular até às docas do Centro Histórico',
        baseRep: 450 + originInfo.repBonus,
        timeSec: 345 + originInfo.baseTimeBonus,
      },
      {
        hub: originIsland === 'island_frost' ? 'desert' : originIsland === 'island_dunes' ? 'arctic' : 'serra',
        dockIndex: 0,
        trailerType: 'flatbed_heavy',
        license: 'CE',
        axle: '6x4',
        title: `Grande Expedição ${originInfo.shortName} → ${
          HUB_SHORT_NAMES[
            originIsland === 'island_frost' ? 'desert' : originIsland === 'island_dunes' ? 'arctic' : 'serra'
          ]
        }`,
        cargo: 'Prancha pesada de equipamento especial combinando ferry e estrada continental (6×4)',
        baseRep: 720 + originInfo.repBonus,
        timeSec: 440 + originInfo.baseTimeBonus,
      },
    ];

    for (let i = 0; i < mainlandTargets.length; i++) {
      const m = mainlandTargets[i];
      generated.push({
        id: `return_${originIsland}_to_${m.hub}_${i + 1}`,
        title: m.title,
        description: `${m.cargo}, partindo ${originInfo.articleFrom}. ${originInfo.biomeNote}`,
        originHub: originIsland,
        targetHub: m.hub,
        targetDockIndex: m.dockIndex,
        trailerType: m.trailerType,
        requiredLicense: m.license,
        requiredAxleConfig: m.axle,
        requiredCertificates: [],
        baseReputation: m.baseRep,
        targetTimeSec: m.timeSec,
        isOffroadRoute: originInfo.offroad || m.hub === 'arctic' || m.hub === 'desert' || m.hub === 'serra' ? true : undefined,
      });
    }
  }

  return generated;
}

MISSION_TEMPLATES.push(...buildArchipelagoIslandMissions());

/**
 * Guarantees a minimum of 2 missions between every ordered pair of HUBs (A→B, A≠B).
 * Missions already present are preserved; only missing pairs are filled in.
 * This ensures the player can always find work between any two hubs, mainland or island.
 */
function buildCompleteHubMatrixMissions(): MissionTemplate[] {
  const generated: MissionTemplate[] = [];
  const allHubs = [...MAINLAND_HUB_IDS, ...ISLAND_HUB_IDS];

  // Count existing missions per ordered origin→target pair
  const pairCount = new Map<string, number>();
  for (const t of MISSION_TEMPLATES) {
    if (t.originHub === t.targetHub) continue;
    const key = `${t.originHub}->${t.targetHub}`;
    pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
  }

  const trailerPool: TrailerType[] = [
    'standard', 'container', 'reefer', 'tanker_fuel', 'flatbed_heavy',
    'timber', 'long_cargo', 'bitrem_lead', 'fragile_glass', 'tanker_milk',
    'tanker_crude', 'flatbed_pipes', 'silo_bulk', 'livestock_cattle', 'livestock_equine',
  ];
  const licensePool: LicenseId[] = ['C', 'C', 'C', 'CE', 'CE', 'H', 'X'];
  const axlePool: AxleConfig[] = ['4x2', '4x2', '4x2', '6x4', '6x4', '8x4'];

  let added = 0;
  for (const originHub of allHubs) {
    const originName = HUB_SHORT_NAMES[originHub] ?? originHub;
    for (const targetHub of allHubs) {
      if (originHub === targetHub) continue;
      const key = `${originHub}->${targetHub}`;
      const existing = pairCount.get(key) ?? 0;
      const need = Math.max(0, 2 - existing);
      const targetName = HUB_SHORT_NAMES[targetHub] ?? targetHub;

      for (let i = 0; i < need; i++) {
        const trailer = trailerPool[(added + i) % trailerPool.length];
        const license = licensePool[(added + i) % licensePool.length];
        const axle = axlePool[(added + i) % axlePool.length];
        const isLongHaul =
          (isIslandHub(originHub) && !isIslandHub(targetHub)) ||
          (!isIslandHub(originHub) && isIslandHub(targetHub));
        const baseRep = isLongHaul ? 700 + (added % 4) * 80 : 400 + (added % 4) * 60;
        const timeSec = isLongHaul ? 900 + (added % 3) * 300 : 300 + (added % 3) * 120;

        generated.push({
          id: `hubmatrix_${originHub}_to_${targetHub}_${i + 1}`,
          title: `Rota ${originName} → ${targetName}`,
          description: `Transporte comercial de ${originName} para ${targetName}. Ligação direta entre ${originName} e ${targetName}.`,
          originHub,
          targetHub,
          targetDockIndex: i % 3,
          trailerType: trailer,
          requiredLicense: license,
          requiredAxleConfig: axle,
          requiredCertificates: license === 'X' ? ['ADR_Basic'] : [],
          baseReputation: baseRep,
          targetTimeSec: timeSec,
          isOffroadRoute:
            originHub === 'arctic' ||
            targetHub === 'arctic' ||
            originHub === 'cordilheira' ||
            targetHub === 'cordilheira' ||
            originHub === 'desert' ||
            targetHub === 'desert' ||
            originHub === 'quarry' ||
            targetHub === 'quarry' ||
            originHub === 'oilfield' ||
            targetHub === 'oilfield' ||
            originHub === 'savana_reserva' ||
            targetHub === 'savana_reserva'
              ? true
              : undefined,
          nightRecommended: license === 'X' || axle === '8x4',
        });
        added++;
      }
    }
  }

  if (added > 0) {
    console.info(
      `[MissionSystem] buildCompleteHubMatrixMissions: added ${added} missions to guarantee 2+ per hub pair.`,
    );
  }

  return generated;
}

MISSION_TEMPLATES.push(...buildCompleteHubMatrixMissions());

export interface CompletedMissionRecord {
  missionId: string;
  completions: number;
  bestRating: MissionRating;
  lastCompletedAt: number;
}

const RATING_RANK: Record<MissionRating, number> = {
  S: 4,
  A: 3,
  B: 2,
  C: 1,
};

export class MissionSystem {
  private static instance: MissionSystem | null = null;
  private static readonly DOCK_HOLD_REQUIRED_SEC = 1.5;
  private static readonly RIGID_LOAD_REQUIRED_SEC = 2.2;
  private static readonly RIGID_UNLOAD_REQUIRED_SEC = 2.5;

  private activeMission: ActiveMissionState | null = null;
  private lastCompletion: MissionCompletionResult | null = null;
  private completedMissionCount: number = 0;
  private completedArchive: Record<string, CompletedMissionRecord> = {};
  private customMissions: MissionTemplate[] = [];
  private listeners: Array<() => void> = [];
  private unsubGarage: (() => void) | null = null;

  private constructor() {
    this.loadCompletedArchive();
    this.unsubGarage = GarageSystem.getInstance().subscribe(() => {
      this.refreshActiveMissionDock();
    });
  }

  private loadCompletedArchive(): void {
    const raw = SaveManager.readJson<Record<string, unknown>>(SAVE_KEYS.completedMissions);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      this.completedArchive = {};
      return;
    }
    const clean: Record<string, CompletedMissionRecord> = {};
    for (const [missionId, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== 'object') continue;
      const r = entry as Record<string, unknown>;
      const completions = Math.max(1, Math.floor(Number(r.completions) || 1));
      const ratingRaw = r.bestRating;
      const bestRating: MissionRating =
        ratingRaw === 'S' || ratingRaw === 'A' || ratingRaw === 'B' || ratingRaw === 'C'
          ? ratingRaw
          : 'B';
      const lastCompletedAt = Number(r.lastCompletedAt) || Date.now();
      clean[missionId] = {
        missionId,
        completions,
        bestRating,
        lastCompletedAt,
      };
    }
    this.completedArchive = clean;
  }

  private saveCompletedArchive(): void {
    SaveManager.writeJson(SAVE_KEYS.completedMissions, this.completedArchive);
  }

  public isMissionCompleted(missionId: string): boolean {
    return Boolean(this.completedArchive[missionId]);
  }

  public getCompletedMissionRecord(missionId: string): CompletedMissionRecord | null {
    const rec = this.completedArchive[missionId];
    return rec ? { ...rec } : null;
  }

  public getCompletedArchiveCount(): number {
    return Object.keys(this.completedArchive).length;
  }

  public clearCompletedArchive(): void {
    this.completedArchive = {};
    SaveManager.removeKey(SAVE_KEYS.completedMissions);
    this.notify();
  }

  public static getInstance(): MissionSystem {
    if (!MissionSystem.instance) {
      MissionSystem.instance = new MissionSystem();
    }
    return MissionSystem.instance;
  }

  /** Test helper to reset singleton cleanly. */
  public static resetInstanceForTests(): void {
    MissionSystem.instance?.unsubGarage?.();
    MissionSystem.instance = null;
  }

  /** Returns copies of all custom missions stored in the active world. */
  public getCustomMissions(): MissionTemplate[] {
    return this.customMissions.map((m) => ({
      ...m,
      requiredCertificates: [...m.requiredCertificates],
      isCustom: true,
    }));
  }

  /** Returns official + custom mission templates combined. */
  public getAllTemplates(): MissionTemplate[] {
    return [...MISSION_TEMPLATES, ...this.customMissions];
  }

  /** Re-synchronizes the active mission's targetDock (and pickup/stops for rigid) with live world dock geometry after world load/edits. */
  public refreshActiveMissionDock(): void {
    if (!this.activeMission) return;
    const m = this.activeMission.mission;
    const gar = GarageSystem.getInstance();
    const live = gar.resolveLiveDock(
      m.targetHub,
      m.targetDockId ?? m.targetDock.id,
      m.targetDockIndex,
      m.targetDock,
    );
    let changed = false;
    const cur = m.targetDock;
    if (
      cur.id !== live.id ||
      cur.x !== live.x ||
      cur.y !== live.y ||
      cur.width !== live.width ||
      cur.height !== live.height ||
      cur.requiredAngleDeg !== live.requiredAngleDeg ||
      cur.label !== live.label
    ) {
      m.targetDock = { ...live };
      changed = true;
    }
    if (m.pickupDock) {
      const livePickup = gar.resolveLiveDock(
        m.originHub,
        m.pickupDock.id,
        m.pickupDockIndex ?? 0,
        m.pickupDock,
      );
      if (
        m.pickupDock.x !== livePickup.x ||
        m.pickupDock.y !== livePickup.y ||
        m.pickupDock.requiredAngleDeg !== livePickup.requiredAngleDeg
      ) {
        m.pickupDock = { ...livePickup };
        changed = true;
      }
    }
    if (changed) {
      this.notify();
    }
  }

  /** Replaces all custom missions (called when loading/importing/undoing a World JSON). */
  public setCustomMissions(rawList: unknown[]): void {
    const validTrailers = new Set<string>(EDITABLE_MISSION_TRAILER_TYPES);
    const validLicenses = new Set<LicenseId>(['C', 'CE', 'H', 'X']);
    const validAxles = new Set<AxleConfig>(['4x2', '6x4', '8x4']);
    const seen = new Set<string>();
    const sanitized: MissionTemplate[] = [];

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, any>;
      const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
      const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 64) : '';
      const originHub = typeof r.originHub === 'string' && r.originHub.trim() ? r.originHub.trim() : '';
      const targetHub = typeof r.targetHub === 'string' && r.targetHub.trim() ? r.targetHub.trim() : '';
      if (!id || !title || !originHub || !targetHub || seen.has(id)) continue;
      seen.add(id);

      const trailerType: TrailerType = validTrailers.has(r.trailerType) ? r.trailerType : 'standard';
      const requiredLicense: LicenseId = validLicenses.has(r.requiredLicense) ? r.requiredLicense : 'C';
      const requiredAxleConfig: AxleConfig = validAxles.has(r.requiredAxleConfig) ? r.requiredAxleConfig : '4x2';
      const targetDockIndex = Number.isFinite(Number(r.targetDockIndex)) ? Math.max(0, Math.floor(Number(r.targetDockIndex))) : 0;
      const baseReputation = Number.isFinite(Number(r.baseReputation))
        ? Math.max(50, Math.min(2500, Math.round(Number(r.baseReputation))))
        : 320;
      const targetTimeSec = Number.isFinite(Number(r.targetTimeSec))
        ? Math.max(45, Math.min(4200, Math.round(Number(r.targetTimeSec))))
        : 240;

      sanitized.push({
        id,
        title,
        description:
          typeof r.description === 'string' && r.description.trim()
            ? r.description.trim().slice(0, 160)
            : `Entrega personalizada para ${targetHub}.`,
        originHub,
        targetHub,
        targetDockIndex,
        targetDockId: typeof r.targetDockId === 'string' && r.targetDockId.trim() ? r.targetDockId.trim() : undefined,
        trailerType,
        requiredLicense,
        requiredAxleConfig,
        requiredCertificates: Array.isArray(r.requiredCertificates)
          ? (r.requiredCertificates.filter((c: unknown) => typeof c === 'string') as CertificateId[])
          : [],
        minOriginHubRep:
          Number.isFinite(Number(r.minOriginHubRep)) && Number(r.minOriginHubRep) > 0
            ? Math.round(Number(r.minOriginHubRep))
            : undefined,
        baseReputation,
        targetTimeSec,
        nightRecommended: Boolean(r.nightRecommended),
        isOffroadRoute: Boolean(r.isOffroadRoute),
        weatherHazard:
          r.weatherHazard === 'rain' ||
          r.weatherHazard === 'storm' ||
          r.weatherHazard === 'fog' ||
          r.weatherHazard === 'night' ||
          r.weatherHazard === 'clear'
            ? r.weatherHazard
            : undefined,
        isCustom: true,
      });
    }

    this.customMissions = sanitized;

    // If active mission was a custom mission that no longer exists, cancel it cleanly.
    if (
      this.activeMission?.mission.isCustom &&
      !this.customMissions.some((m) => m.id === this.activeMission?.mission.id)
    ) {
      this.activeMission = null;
    }

    this.notify();
  }

  /** Creates or updates a custom mission template and notifies listeners. */
  public upsertCustomMission(
    input: Omit<MissionTemplate, 'id' | 'isCustom'> & { id?: string },
  ): MissionTemplate {
    let id = input.id?.trim() ?? '';
    if (!id || MISSION_TEMPLATES.some((t) => t.id === id)) {
      let n = this.customMissions.length + 1;
      while (this.customMissions.some((m) => m.id === `custom_mis_${n}`)) n++;
      id = `custom_mis_${n}`;
    }

    const template: MissionTemplate = {
      ...input,
      id,
      title: input.title.trim().slice(0, 64) || 'Missão Personalizada',
      description: input.description.trim().slice(0, 160) || 'Transporte personalizado entre HUBs.',
      targetDockIndex: Math.max(0, Math.floor(input.targetDockIndex || 0)),
      targetDockId: input.targetDockId?.trim() || undefined,
      requiredCertificates: [...(input.requiredCertificates ?? [])],
      baseReputation: Math.max(50, Math.min(2500, Math.round(input.baseReputation || 300))),
      targetTimeSec: Math.max(45, Math.min(4200, Math.round(input.targetTimeSec || 240))),
      nightRecommended: Boolean(input.nightRecommended),
      isOffroadRoute: Boolean(input.isOffroadRoute),
      isCustom: true,
    };

    const idx = this.customMissions.findIndex((m) => m.id === id);
    if (idx >= 0) {
      this.customMissions[idx] = template;
    } else {
      this.customMissions.push(template);
    }

    this.notify();
    return { ...template, requiredCertificates: [...template.requiredCertificates] };
  }

  /** Deletes a custom mission by ID. Returns true if found and removed. */
  public deleteCustomMission(id: string): boolean {
    const before = this.customMissions.length;
    this.customMissions = this.customMissions.filter((m) => m.id !== id);
    if (this.customMissions.length === before) return false;
    if (this.activeMission?.mission.id === id) {
      this.activeMission = null;
    }
    this.notify();
    return true;
  }

  /** Computes suggested base reputation, target time, distance, and risk for the Mission Editor. */
  public computeSuggestedMissionStats(params: {
    originHub: HubId;
    targetHub: HubId;
    targetDockIndex: number;
    targetDockId?: string;
    trailerType: TrailerType;
    isOffroadRoute?: boolean;
    nightRecommended?: boolean;
  }): {
    distancePx: number;
    suggestedBaseRep: number;
    suggestedTimeSec: number;
    riskMultiplier: number;
    estimatedRepByRating: Record<MissionRating, number>;
  } {
    const garage = GarageSystem.getInstance();
    const originHubData = garage.getHub(params.originHub);
    const targetHubData = garage.getHub(params.targetHub);
    const matchedDock =
      (params.targetDockId
        ? targetHubData.docks.find((d) => d.id === params.targetDockId)
        : undefined) ?? garage.getHubDock(params.targetHub, params.targetDockIndex);

    const distancePx = Math.round(
      Math.hypot(
        matchedDock.x - originHubData.locationWorld.x,
        matchedDock.y - originHubData.locationWorld.y,
      ),
    );
    const cargoFactor = CARGO_RISK_WEIGHT[params.trailerType] ?? 1.0;
    const rawRep = (220 + (distancePx / 1000) * 14) * cargoFactor + (params.isOffroadRoute ? 60 : 0) + (params.nightRecommended ? 45 : 0);
    const suggestedBaseRep = Math.max(150, Math.min(2400, Math.round(rawRep / 10) * 10));
    const speedPxPerSec = params.isOffroadRoute ? 48 : 65;
    const suggestedTimeSec = Math.max(90, Math.min(3600, Math.round((75 + distancePx / speedPxPerSec) / 10) * 10));

    const previewTemplate: MissionTemplate = {
      id: '_preview',
      title: '_preview',
      description: '',
      originHub: params.originHub,
      targetHub: params.targetHub,
      targetDockIndex: params.targetDockIndex,
      targetDockId: params.targetDockId,
      trailerType: params.trailerType,
      requiredLicense: 'C',
      requiredAxleConfig: '4x2',
      requiredCertificates: [],
      baseReputation: suggestedBaseRep,
      targetTimeSec: suggestedTimeSec,
      isOffroadRoute: params.isOffroadRoute,
      nightRecommended: params.nightRecommended,
    };
    const riskMultiplier = this.computeRiskMultiplier(
      previewTemplate,
      distancePx,
      garage.getActiveModifier(),
    );
    const estimatedRepByRating: Record<MissionRating, number> = {
      S: Math.round(suggestedBaseRep * RATING_MULTIPLIERS.S * riskMultiplier),
      A: Math.round(suggestedBaseRep * RATING_MULTIPLIERS.A * riskMultiplier),
      B: Math.round(suggestedBaseRep * RATING_MULTIPLIERS.B * riskMultiplier),
      C: Math.round(suggestedBaseRep * RATING_MULTIPLIERS.C * riskMultiplier),
    };

    return {
      distancePx,
      suggestedBaseRep,
      suggestedTimeSec,
      riskMultiplier,
      estimatedRepByRating,
    };
  }

  /** Computes combined risk multiplier from cargo, distance, weather/night, and off-road route. */
  public computeRiskMultiplier(
    template: MissionTemplate,
    distancePx: number,
    activeWeather: WeatherModifier,
  ): number {
    const cargoFactor = CARGO_RISK_WEIGHT[template.trailerType] ?? 1.0;
    const distanceBonus =
      distancePx <= 8750
        ? Math.max(0, distancePx / 25000)
        : Math.min(0.75, 0.35 + (distancePx - 8750) / 200000);
    const weather = template.weatherHazard ?? activeWeather;
    const weatherBonus =
      weather === 'storm'
        ? 0.25
        : weather === 'rain'
          ? 0.2
          : weather === 'fog' || weather === 'night'
            ? 0.12
            : 0;
    const nightBonus = template.nightRecommended && weather !== 'night' ? 0.1 : 0;
    const offroadBonus = template.isOffroadRoute ? 0.15 : 0;

    return +(cargoFactor * (1 + distanceBonus + weatherBonus + nightBonus + offroadBonus)).toFixed(2);
  }

  /** Builds a concrete MissionOffer with real RigWorld dock coordinates and projected rep. */
  public buildOffer(template: MissionTemplate): MissionOffer {
    const garage = GarageSystem.getInstance();
    const originHubData = garage.getHub(template.originHub);
    const targetHubData = garage.getHub(template.targetHub);

    let resolvedStops: ResolvedDeliveryStop[] | undefined;
    if (template.deliveryStops && template.deliveryStops.length > 0) {
      resolvedStops = template.deliveryStops.map((st) => {
        const h = garage.getHub(st.hubId);
        const dock = garage.resolveLiveDock(st.hubId, st.dockId, st.dockIndex);
        return {
          hubId: st.hubId,
          hubName: h.name,
          dockIndex: st.dockIndex,
          dockId: st.dockId ?? dock.id,
          operation: st.operation ?? 'unload',
          dock: st.label ? { ...dock, label: st.label } : dock,
        };
      });
    }

    const firstStop = resolvedStops?.[0];
    const targetDock = firstStop
      ? firstStop.dock
      : template.targetDockId
        ? garage.resolveLiveDock(template.targetHub, template.targetDockId, template.targetDockIndex)
        : garage.getHubDock(template.targetHub, template.targetDockIndex);

    const pickupDock =
      template.vehicleMode === 'rigid'
        ? garage.resolveLiveDock(
            template.originHub,
            template.pickupDockId,
            template.pickupDockIndex ?? 0,
          )
        : undefined;

    let distancePx = Math.round(
      Math.hypot(
        targetDock.x - (pickupDock?.x ?? originHubData.locationWorld.x),
        targetDock.y - (pickupDock?.y ?? originHubData.locationWorld.y),
      ),
    );
    if (resolvedStops && resolvedStops.length > 1) {
      for (let i = 1; i < resolvedStops.length; i++) {
        distancePx += Math.round(
          Math.hypot(
            resolvedStops[i].dock.x - resolvedStops[i - 1].dock.x,
            resolvedStops[i].dock.y - resolvedStops[i - 1].dock.y,
          ),
        );
      }
    }

    const riskMultiplier = this.computeRiskMultiplier(
      template,
      distancePx,
      garage.getActiveModifier(),
    );

    const estimatedRepByRating: Record<MissionRating, number> = {
      S: Math.round(template.baseReputation * RATING_MULTIPLIERS.S * riskMultiplier),
      A: Math.round(template.baseReputation * RATING_MULTIPLIERS.A * riskMultiplier),
      B: Math.round(template.baseReputation * RATING_MULTIPLIERS.B * riskMultiplier),
      C: Math.round(template.baseReputation * RATING_MULTIPLIERS.C * riskMultiplier),
    };
    const hubBonusMult = garage.getMissionPayoutMultiplier(template.originHub);
    const estimatedPayoutByRating = estimateMissionPayoutsByRating({
      baseReputation: template.baseReputation,
      distancePx,
      riskMultiplier,
      hubBonusMult,
    });

    return {
      ...template,
      distancePx,
      riskMultiplier,
      estimatedRepByRating,
      estimatedPayoutByRating,
      hubDominatedBonusActive: hubBonusMult > 1.0,
      targetDock,
      pickupDock,
      resolvedStops,
      originHubName: originHubData.name,
      targetHubName: firstStop ? firstStop.hubName : targetHubData.name,
    };
  }

  /**
   * Checks physical vehicle-type compatibility (enforced in BOTH Career AND Sandbox):
   * - Rigid missions require a matching rigid/vocational truck (e.g. concrete mixer, tipper, crane).
   * - Semi-trailer missions require a fifth-wheel tractor (never a rigid truck).
   */
  public isVehicleCompatibleWithMission(
    template: MissionTemplate,
    truckType?: TruckType,
  ): { compatible: boolean; reason?: string } {
    const resolvedType = truckType ?? ReputationSystem.getInstance().getActiveTruck().type;
    const truckSpec = TRUCK_CATALOG[resolvedType];
    if (!truckSpec) {
      return { compatible: false, reason: 'Veículo ativo inválido.' };
    }

    const isRigidMission = template.vehicleMode === 'rigid';
    if (isRigidMission) {
      const allowed = template.allowedRigidTypes ?? [];
      if (!truckSpec.isRigid || (allowed.length > 0 && !allowed.includes(truckSpec.id))) {
        const names =
          allowed.length > 0
            ? allowed.map((id) => TRUCK_CATALOG[id]?.name ?? id).join(' / ')
            : 'um camião rígido';
        return {
          compatible: false,
          reason: `Incompatível com ${truckSpec.name} — esta missão exige ${names}.`,
        };
      }
      return { compatible: true };
    }

    if (truckSpec.isRigid) {
      return {
        compatible: false,
        reason: `${truckSpec.name} é um camião rígido e não pode acoplar semi-reboques.`,
      };
    }

    return { compatible: true };
  }

  /**
   * Returns true when the current in-game clock (or forced night modifier) is inside
   * the official night operations window (22:00–06:00).
   */
  public isInNightMissionWindow(isNightWindowOverride?: boolean): boolean {
    if (typeof isNightWindowOverride === 'boolean') return isNightWindowOverride;
    const forceNight = GarageSystem.getInstance().getActiveModifier() === 'night';
    return TimeOfDaySystem.getInstance().isWithinNightWindow(forceNight);
  }

  /**
   * Checks whether a night-only mission is currently inside its permitted schedule window (22:00–06:00).
   * Enforced in BOTH Career and Sandbox modes so night missions can never be accepted outside hours.
   */
  public checkNightWindowRequirement(
    template: MissionTemplate,
    isNightWindowOverride?: boolean,
  ): { allowed: boolean; reason?: string } {
    if (!isNightMissionTemplate(template)) return { allowed: true };
    if (this.isInNightMissionWindow(isNightWindowOverride)) {
      return { allowed: true };
    }
    const clock = TimeOfDaySystem.getInstance().getClockText();
    const startTxt = `${String(NIGHT_WINDOW_START_HOUR).padStart(2, '0')}:00`;
    const endTxt = `${String(NIGHT_WINDOW_END_HOUR).padStart(2, '0')}:00`;
    return {
      allowed: false,
      reason: `Missão noturna disponível apenas entre ${startTxt} e ${endTxt} (agora são ${clock}).`,
    };
  }

  /** Checks whether the player currently meets all requirements for a mission template. */
  public canAccessMission(
    template: MissionTemplate,
    options?: { isNightNow?: boolean },
  ): boolean {
    // 1. Physical vehicle-type compatibility is ALWAYS enforced — even in Sandbox mode
    if (!this.isVehicleCompatibleWithMission(template).compatible) return false;

    // 2. Night mission schedule window (22:00–06:00) is ALWAYS enforced — even in Sandbox mode
    if (!this.checkNightWindowRequirement(template, options?.isNightNow).allowed) return false;

    const rep = ReputationSystem.getInstance();
    if (rep.isSandbox()) return true;

    const lic = LicenseSystem.getInstance();
    if (!lic.isUnlocked(template.requiredLicense)) return false;

    const activeTruck = rep.getActiveTruck();
    const truckSpec = TRUCK_CATALOG[activeTruck.type];
    if (!truckSpec) return false;

    if (truckSpec.axleRank < axleConfigRank(template.requiredAxleConfig)) return false;

    if (
      template.minOriginHubRep !== undefined &&
      rep.getHubReputation(template.originHub) < template.minOriginHubRep
    ) {
      return false;
    }

    for (const certId of template.requiredCertificates) {
      if (!rep.hasCertificate(certId)) return false;
    }

    return true;
  }

  /**
   * Returns only the missions available for `hubId` given current licenses, certificates,
   * hub reputation, active truck class, and time-of-day schedule window.
   */
  public getAvailableMissions(
    hubId?: HubId,
    options?: { isNightNow?: boolean },
  ): MissionOffer[] {
    return this.getAllTemplates().filter((t) => {
      if (hubId && t.originHub !== hubId) return false;
      return this.canAccessMission(t, options);
    }).map((t) => this.buildOffer(t));
  }

  /** Returns all templates for a hub (useful for Sandbox/debug inspection). */
  public getAllHubMissions(hubId: HubId): MissionOffer[] {
    return this.getAllTemplates().filter((t) => t.originHub === hubId).map((t) => this.buildOffer(t));
  }

  public getActiveMission(): ActiveMissionState | null {
    if (!this.activeMission) return null;
    return {
      ...this.activeMission,
      mission: { ...this.activeMission.mission, targetDock: { ...this.activeMission.mission.targetDock } },
    };
  }

  public getLastCompletion(): MissionCompletionResult | null {
    return this.lastCompletion;
  }

  public clearLastCompletion(): void {
    this.lastCompletion = null;
    this.notify();
  }

  public getCompletedMissionCount(): number {
    return this.completedMissionCount;
  }

  /**
   * Starts a mission by template ID. Rejects if requirements aren't met (unless Sandbox).
   * If the player already has the required trailer coupled (and pup for bitrem), starts directly in 'transit'.
   */
  public acceptMission(
    missionId: string,
    context: {
      coupledTrailerType?: TrailerType | null;
      hasPupTrailer?: boolean;
      isNightNow?: boolean;
    } = {},
  ): { ok: boolean; reason?: string; state?: ActiveMissionState } {
    if (this.activeMission) {
      return {
        ok: false,
        reason: 'Já existe uma missão ativa — cancele-a primeiro antes de aceitar outra.',
      };
    }
    const template = this.getAllTemplates().find((t) => t.id === missionId);
    if (!template) return { ok: false, reason: 'Missão não encontrada.' };
    const compat = this.isVehicleCompatibleWithMission(template);
    if (!compat.compatible) {
      return { ok: false, reason: compat.reason || 'Missão incompatível com o veículo atual.' };
    }
    const nightCheck = this.checkNightWindowRequirement(template, context.isNightNow);
    if (!nightCheck.allowed) {
      return { ok: false, reason: nightCheck.reason || 'Missão noturna fora de horário (22:00–06:00).' };
    }
    if (!this.canAccessMission(template, { isNightNow: context.isNightNow })) {
      return { ok: false, reason: 'Requisitos de licença, camião ou certificado não cumpridos.' };
    }

    const offer = this.buildOffer(template);
    const isRigidMission = offer.vehicleMode === 'rigid';
    const needsPup =
      !isRigidMission &&
      (offer.trailerType === 'bitrem_lead' || offer.trailerType === 'bitrem_tanker_lead');
    const hasRequiredTrailer =
      !isRigidMission &&
      context.coupledTrailerType === offer.trailerType &&
      (!needsPup || !!context.hasPupTrailer);
    const totalStops = offer.resolvedStops?.length || 1;

    this.activeMission = {
      mission: offer,
      phase: hasRequiredTrailer ? 'transit' : 'pickup',
      isRigidMission,
      hasPickedUpOnce: hasRequiredTrailer,
      elapsedSec: 0,
      collisions: 0,
      minCargoHealth: 100,
      peakGForce: 0,
      repairedDuringMission: false,
      hadJackknife: false,
      dirtDistancePx: 0,
      startedAtNight: !!context.isNightNow,
      dockApproachStarted: false,
      dockDurationSec: 0,
      dockHoldSec: 0,
      loadHoldSec: 0,
      loadRequiredSec: MissionSystem.RIGID_LOAD_REQUIRED_SEC,
      unloadRequiredSec: isRigidMission
        ? MissionSystem.RIGID_UNLOAD_REQUIRED_SEC
        : MissionSystem.DOCK_HOLD_REQUIRED_SEC,
      currentStopIndex: 0,
      totalStops,
      reversedForUnload: false,
      inPickupDock: false,
      inTargetDock: false,
      lastDockAlignDeg: 999,
      trafficViolations: 0,
      trafficFineEur: 0,
    };
    this.lastCompletion = null;
    this.notify();
    return { ok: true, state: this.getActiveMission()! };
  }

  public cancelActiveMission(): void {
    if (!this.activeMission) return;
    this.activeMission = null;
    this.notify();
  }

  /** Exports the active mission state as a compact serializable snapshot for continuous autosave. */
  public exportActiveMissionSnapshot(rigidCargoHealth?: number): PersistedActiveMissionSnapshot | null {
    const m = this.activeMission;
    if (!m) return null;
    return {
      missionId: m.mission.id,
      phase: m.phase,
      isRigidMission: m.isRigidMission,
      hasPickedUpOnce: m.hasPickedUpOnce,
      elapsedSec: m.elapsedSec,
      collisions: m.collisions,
      minCargoHealth: m.minCargoHealth,
      peakGForce: m.peakGForce,
      repairedDuringMission: m.repairedDuringMission,
      hadJackknife: m.hadJackknife,
      dirtDistancePx: m.dirtDistancePx,
      startedAtNight: m.startedAtNight,
      dockApproachStarted: m.dockApproachStarted,
      dockDurationSec: m.dockDurationSec,
      dockHoldSec: m.dockHoldSec,
      loadHoldSec: m.loadHoldSec,
      currentStopIndex: m.currentStopIndex,
      reversedForUnload: m.reversedForUnload,
      trafficViolations: m.trafficViolations,
      trafficFineEur: m.trafficFineEur,
      rigidCargoHealth:
        m.isRigidMission && typeof rigidCargoHealth === 'number' && Number.isFinite(rigidCargoHealth)
          ? Math.max(0, Math.min(100, rigidCargoHealth))
          : undefined,
    };
  }

  /**
   * Restores an interrupted active mission from a persisted snapshot on page reload.
   * Re-hydrates dynamic hubs, docks, stops, and payout estimates from the template definition.
   */
  public restoreActiveMissionSnapshot(
    snap: PersistedActiveMissionSnapshot,
  ): { ok: boolean; state?: ActiveMissionState; rigidCargoHealth?: number } {
    const template = this.getAllTemplates().find((t) => t.id === snap.missionId);
    if (!template) return { ok: false };

    let offer = this.buildOffer(template);
    const isRigidMission = offer.vehicleMode === 'rigid';
    const totalStops = offer.resolvedStops?.length || 1;
    const stopIdx = Math.max(0, Math.min(totalStops - 1, Math.floor(snap.currentStopIndex)));

    if (offer.resolvedStops && offer.resolvedStops[stopIdx]) {
      const activeStop = offer.resolvedStops[stopIdx];
      offer = {
        ...offer,
        targetHub: activeStop.hubId,
        targetHubName: activeStop.hubName,
        targetDockIndex: activeStop.dockIndex,
        targetDockId: activeStop.dockId ?? activeStop.dock.id,
        targetDock: { ...activeStop.dock },
      };
    }

    const loadRequiredSec = MissionSystem.RIGID_LOAD_REQUIRED_SEC;
    const unloadRequiredSec = isRigidMission
      ? MissionSystem.RIGID_UNLOAD_REQUIRED_SEC
      : MissionSystem.DOCK_HOLD_REQUIRED_SEC;

    this.activeMission = {
      mission: offer,
      phase: snap.phase === 'transit' ? 'transit' : 'pickup',
      isRigidMission,
      hasPickedUpOnce: Boolean(snap.hasPickedUpOnce || snap.phase === 'transit'),
      elapsedSec: Math.max(0, snap.elapsedSec),
      collisions: Math.max(0, Math.round(snap.collisions)),
      minCargoHealth: Math.max(0, Math.min(100, snap.minCargoHealth)),
      peakGForce: Math.max(0, snap.peakGForce),
      repairedDuringMission: Boolean(snap.repairedDuringMission),
      hadJackknife: Boolean(snap.hadJackknife),
      dirtDistancePx: Math.max(0, snap.dirtDistancePx),
      startedAtNight: Boolean(snap.startedAtNight),
      dockApproachStarted: Boolean(snap.dockApproachStarted),
      dockDurationSec: Math.max(0, snap.dockDurationSec),
      dockHoldSec: Math.max(0, Math.min(unloadRequiredSec, snap.dockHoldSec)),
      loadHoldSec: Math.max(0, Math.min(loadRequiredSec, snap.loadHoldSec)),
      loadRequiredSec,
      unloadRequiredSec,
      currentStopIndex: stopIdx,
      totalStops,
      reversedForUnload: Boolean(snap.reversedForUnload),
      inPickupDock: false,
      inTargetDock: false,
      lastDockAlignDeg: 999,
      trafficViolations: Math.max(0, Math.round(snap.trafficViolations)),
      trafficFineEur: Math.max(0, Math.round(snap.trafficFineEur)),
    };
    this.lastCompletion = null;
    this.notify();
    return {
      ok: true,
      state: this.getActiveMission()!,
      rigidCargoHealth:
        isRigidMission && typeof snap.rigidCargoHealth === 'number'
          ? Math.max(0, Math.min(100, snap.rigidCargoHealth))
          : undefined,
    };
  }

  /** Flags that the player repaired at a workshop during the current mission (disqualifies ADR_Basic). */
  public markRepairedDuringMission(): void {
    if (!this.activeMission) return;
    this.activeMission.repairedDuringMission = true;
    this.notify();
  }

  /** Records a red-light or traffic law violation during the active mission (forfeits clean bonus & caps rating). */
  public recordActiveMissionTrafficViolation(fineEur: number = 0): void {
    if (!this.activeMission) return;
    this.activeMission.trafficViolations += 1;
    this.activeMission.trafficFineEur += Math.max(0, Math.round(fineEur));
    this.notify();
  }

  /** Deterministic S / A / B / C rating from delivery metrics. */
  public calculateRating(metrics: MissionMetricsSnapshot): MissionRating {
    const trafficViolations = Math.max(0, Math.floor(metrics.trafficViolations ?? 0));
    let rating: MissionRating = 'C';
    if (
      metrics.collisions === 0 &&
      metrics.minCargoHealth >= 95 &&
      metrics.alignmentDeg <= 2.5 &&
      metrics.elapsedSec <= metrics.targetTimeSec
    ) {
      rating = 'S';
    } else if (
      metrics.collisions <= 1 &&
      metrics.minCargoHealth >= 85 &&
      metrics.alignmentDeg <= 5.5
    ) {
      rating = 'A';
    } else if (
      metrics.collisions <= 3 &&
      metrics.minCargoHealth >= 65 &&
      metrics.alignmentDeg <= 12
    ) {
      rating = 'B';
    }

    if (trafficViolations >= 3 && (rating === 'S' || rating === 'A')) {
      return 'B';
    }
    if (trafficViolations >= 1 && rating === 'S') {
      return 'A';
    }
    return rating;
  }

  /**
   * Advances active mission telemetry per frame.
   * Automatically completes the mission and awards reputation/certificates when the rig holds
   * inside the target dock for 1.5s while stopped.
   */
  public updateActiveMission(frame: MissionFrameUpdate): MissionCompletionResult | null {
    const m = this.activeMission;
    if (!m) return null;

    const dt = Math.max(0, Math.min(0.1, frame.dt));
    m.elapsedSec += dt;

    if (m.isRigidMission) {
      // ---- Rigid / Vocational Onboard-Payload Flow (Load → Transit → Unload [Multi-Stop]) ----
      if (m.phase === 'pickup') {
        const inLoadBay = Boolean(frame.inPickupDock);
        const alignOk = (frame.pickupAlignDeg ?? 0) <= 22;
        m.inPickupDock = inLoadBay;
        if (inLoadBay && alignOk && Math.abs(frame.speedKmh) <= 5) {
          m.loadHoldSec = Math.min(m.loadRequiredSec, m.loadHoldSec + dt);
          if (m.loadHoldSec >= m.loadRequiredSec) {
            m.phase = 'transit';
            m.hasPickedUpOnce = true;
            m.inPickupDock = false;
            this.notify();
          }
        } else {
          m.loadHoldSec = Math.max(0, m.loadHoldSec - dt * 1.5);
        }
        return null;
      }

      // Transit & unloading metrics
      if (frame.newCollisionsDelta > 0) {
        m.collisions += frame.newCollisionsDelta;
      }
      if (frame.cargoHealth < m.minCargoHealth) {
        m.minCargoHealth = frame.cargoHealth;
      }
      if (frame.currentGForce > m.peakGForce) {
        m.peakGForce = frame.currentGForce;
      }
      if (frame.onDirtOrOffroad && Math.abs(frame.speedPxS) > 2) {
        m.dirtDistancePx += Math.abs(frame.speedPxS) * dt;
      }

      if (frame.distToTargetDockPx <= 520) {
        m.dockApproachStarted = true;
        m.dockDurationSec += dt;
        if (m.mission.requireReverseUnload && frame.isReversing) {
          m.reversedForUnload = true;
        }
      } else if (frame.distToTargetDockPx > 600 && m.dockApproachStarted) {
        m.dockApproachStarted = false;
        m.dockDurationSec = 0;
      }

      m.inTargetDock = frame.inTargetDock;
      m.lastDockAlignDeg = frame.dockAlignDeg;

      const reverseSatisfied = !m.mission.requireReverseUnload || m.reversedForUnload;
      const alignedForUnload =
        frame.inTargetDock &&
        frame.dockAlignDeg <= 18 &&
        Math.abs(frame.speedKmh) <= 5 &&
        reverseSatisfied;

      if (alignedForUnload) {
        m.dockHoldSec += dt;
        if (m.dockHoldSec >= m.unloadRequiredSec) {
          const stops = m.mission.resolvedStops;
          if (stops && m.currentStopIndex + 1 < stops.length) {
            m.currentStopIndex += 1;
            const nextStop = stops[m.currentStopIndex];
            m.mission = {
              ...m.mission,
              targetHub: nextStop.hubId,
              targetHubName: nextStop.hubName,
              targetDockIndex: nextStop.dockIndex,
              targetDockId: nextStop.dockId ?? nextStop.dock.id,
              targetDock: { ...nextStop.dock },
            };
            m.dockHoldSec = 0;
            m.inTargetDock = false;
            m.dockApproachStarted = false;
            m.dockDurationSec = 0;
            m.reversedForUnload = false;
            this.notify();
            return null;
          }
          return this.completeActiveMission(frame.dockAlignDeg, frame.isNightNow);
        }
      } else {
        m.dockHoldSec = Math.max(0, m.dockHoldSec - dt * 1.5);
      }

      return null;
    }

    // ---- Classic Tractor + Semi-Trailer Flow ----
    const needsPup =
      m.mission.trailerType === 'bitrem_lead' || m.mission.trailerType === 'bitrem_tanker_lead';
    const hasRequiredTrailer =
      frame.coupledTrailerType === m.mission.trailerType && (!needsPup || frame.hasPupTrailer);

    if (m.phase === 'pickup') {
      if (hasRequiredTrailer) {
        m.phase = 'transit';
        m.hasPickedUpOnce = true;
        this.notify();
      }
      return null;
    }

    // Transit phase tracking — if the player decouples the mission trailer mid-route,
    // revert to 'pickup' so GPS/minimap/world-map guide them right back to re-couple it.
    if (!hasRequiredTrailer) {
      m.phase = 'pickup';
      m.dockHoldSec = 0;
      m.inTargetDock = false;
      m.dockApproachStarted = false;
      m.dockDurationSec = 0;
      this.notify();
      return null;
    }

    if (frame.newCollisionsDelta > 0) {
      m.collisions += frame.newCollisionsDelta;
    }
    if (frame.cargoHealth < m.minCargoHealth) {
      m.minCargoHealth = frame.cargoHealth;
    }
    if (frame.currentGForce > m.peakGForce) {
      m.peakGForce = frame.currentGForce;
    }
    if (frame.isJackknifed) {
      m.hadJackknife = true;
    }
    if (frame.onDirtOrOffroad && Math.abs(frame.speedPxS) > 2) {
      m.dirtDistancePx += Math.abs(frame.speedPxS) * dt;
    }

    // Precision_Dock apron timer: runs only while inside the target dock approach apron (<= 520 px)
    // and resets cleanly if the rig leaves the apron (> 600 px hysteresis).
    if (frame.distToTargetDockPx <= 520) {
      m.dockApproachStarted = true;
      m.dockDurationSec += dt;
    } else if (frame.distToTargetDockPx > 600 && m.dockApproachStarted) {
      m.dockApproachStarted = false;
      m.dockDurationSec = 0;
    }

    m.inTargetDock = frame.inTargetDock;
    m.lastDockAlignDeg = frame.dockAlignDeg;

    const alignedForDelivery =
      frame.inTargetDock &&
      frame.dockAlignDeg <= 15 &&
      Math.abs(frame.speedKmh) <= 5;

    if (alignedForDelivery) {
      m.dockHoldSec += dt;
      if (m.dockHoldSec >= MissionSystem.DOCK_HOLD_REQUIRED_SEC) {
        const stops = m.mission.resolvedStops;
        if (stops && m.currentStopIndex + 1 < stops.length) {
          m.currentStopIndex += 1;
          const nextStop = stops[m.currentStopIndex];
          m.mission = {
            ...m.mission,
            targetHub: nextStop.hubId,
            targetHubName: nextStop.hubName,
            targetDockIndex: nextStop.dockIndex,
            targetDockId: nextStop.dockId ?? nextStop.dock.id,
            targetDock: { ...nextStop.dock },
          };
          m.dockHoldSec = 0;
          m.inTargetDock = false;
          m.dockApproachStarted = false;
          m.dockDurationSec = 0;
          this.notify();
          return null;
        }
        return this.completeActiveMission(frame.dockAlignDeg, frame.isNightNow);
      }
    } else {
      m.dockHoldSec = 0;
    }

    return null;
  }

  /**
   * Finalizes the active mission, computes S/A/B/C rating, awards hub reputation,
   * updates all 6 specialization certificates, and evaluates truck unlocks.
   */
  public completeActiveMission(
    finalAlignmentDeg: number,
    isNightNow: boolean = false,
    overrideMetrics?: Partial<MissionMetricsSnapshot>,
  ): MissionCompletionResult | null {
    const active = this.activeMission;
    if (!active) return null;

    const metrics: MissionMetricsSnapshot = {
      elapsedSec: overrideMetrics?.elapsedSec ?? active.elapsedSec,
      targetTimeSec: active.mission.targetTimeSec,
      collisions: overrideMetrics?.collisions ?? active.collisions,
      minCargoHealth: overrideMetrics?.minCargoHealth ?? active.minCargoHealth,
      alignmentDeg: overrideMetrics?.alignmentDeg ?? finalAlignmentDeg,
      dockDurationSec:
        overrideMetrics?.dockDurationSec ??
        (active.dockApproachStarted ? active.dockDurationSec : Infinity),
      peakGForce: overrideMetrics?.peakGForce ?? active.peakGForce,
      repairedDuringMission:
        overrideMetrics?.repairedDuringMission ?? active.repairedDuringMission,
      hadJackknife: overrideMetrics?.hadJackknife ?? active.hadJackknife,
      dirtDistancePx: overrideMetrics?.dirtDistancePx ?? active.dirtDistancePx,
      isNightMission:
        overrideMetrics?.isNightMission ?? (active.startedAtNight || isNightNow),
      trafficViolations: overrideMetrics?.trafficViolations ?? active.trafficViolations,
    };

    const trafficViolations = Math.max(0, Math.floor(metrics.trafficViolations ?? 0));
    const rating = this.calculateRating(metrics);
    const ratingMultiplier = RATING_MULTIPLIERS[rating];
    const riskMultiplier = active.mission.riskMultiplier;
    const reputationAwarded = Math.round(
      active.mission.baseReputation * ratingMultiplier * riskMultiplier,
    );

    const repSys = ReputationSystem.getInstance();
    const garageSys = GarageSystem.getInstance();
    const trucksFromRep = repSys.addHubReputation(active.mission.originHub, reputationAwarded);
    const hubBonusMult = garageSys.getMissionPayoutMultiplier(active.mission.originHub);

    const payout = computeMissionPayoutEur({
      baseReputation: active.mission.baseReputation,
      distancePx: active.mission.distancePx,
      riskMultiplier,
      rating,
      minCargoHealth: metrics.minCargoHealth,
      collisions: metrics.collisions,
      hubBonusMult,
      trafficViolations,
    });
    const balanceAfterEur = repSys.addMoney(payout.netPayoutEur);

    const newlyDominatedHubs = garageSys.recordMissionProgress(
      active.mission.originHub,
      active.mission.targetHub,
      reputationAwarded,
    );

    repSys.recordMissionCompleted({
      rating,
      bonusEur: payout.hubBonusEur,
      penaltiesEur: payout.cargoPenaltyEur + payout.collisionPenaltyEur,
      minCargoHealth: metrics.minCargoHealth,
      collisions: metrics.collisions,
      trafficViolations,
    });

    const certInput: MissionCertificateInput = {
      trailerType: active.mission.trailerType,
      rating,
      repairedDuringMission: metrics.repairedDuringMission,
      alignmentDeg: metrics.alignmentDeg,
      dockDurationSec: metrics.dockDurationSec,
      isNightMission: metrics.isNightMission,
      isOffroadRoute: !!active.mission.isOffroadRoute,
      dirtDistancePx: metrics.dirtDistancePx,
      hadJackknife: metrics.hadJackknife,
      minCargoHealth: metrics.minCargoHealth,
    };
    const certRes = repSys.recordMissionForCertificates(certInput);

    const newlyUnlockedTrucks = Array.from(
      new Set<TruckType>([...trucksFromRep, ...certRes.newlyUnlockedTrucks]),
    );

    const result: MissionCompletionResult = {
      mission: active.mission,
      rating,
      baseReputation: active.mission.baseReputation,
      ratingMultiplier,
      riskMultiplier,
      reputationAwarded,
      hubReputationAfter: repSys.getHubReputation(active.mission.originHub),
      payoutEur: payout.netPayoutEur,
      grossPayoutEur: payout.afterRatingEur,
      hubBonusEur: payout.hubBonusEur,
      cleanBonusForfeitedEur: payout.cleanBonusForfeitedEur,
      cargoPenaltyEur: payout.cargoPenaltyEur,
      collisionPenaltyEur: payout.collisionPenaltyEur,
      trafficViolations,
      trafficFineEur: active.trafficFineEur,
      balanceAfterEur,
      newlyUnlockedCertificates: certRes.newlyUnlockedCertificates,
      newlyUnlockedTrucks,
      newlyDominatedHubs,
      metrics,
      completedAt: Date.now(),
    };

    const prevRecord = this.completedArchive[active.mission.id];
    const bestRating =
      prevRecord && RATING_RANK[prevRecord.bestRating] > RATING_RANK[rating]
        ? prevRecord.bestRating
        : rating;
    this.completedArchive[active.mission.id] = {
      missionId: active.mission.id,
      completions: (prevRecord?.completions ?? 0) + 1,
      bestRating,
      lastCompletedAt: result.completedAt,
    };
    this.saveCompletedArchive();

    this.activeMission = null;
    this.lastCompletion = result;
    this.completedMissionCount++;
    this.notify();
    return result;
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
}

export interface MissionBiomeCoverage {
  includesArctic: boolean;
  includesDesert: boolean;
}

export interface MissionBiomeAdvisory {
  id: 'arctic_ice' | 'desert_tires' | 'desert_cooling';
  biome: 'arctic' | 'desert';
  status: 'ready' | 'action_needed' | 'warning';
  label: string;
  message: string;
  action: 'mount_chains' | 'workshop' | null;
}

/**
 * Determines whether a mission route traverses the Arctic (Snow/Ice) and/or Desert biomes
 * based on origin hub, target hub, and any multi-stop waypoints.
 */
export function getMissionBiomeCoverage(
  mission: Pick<MissionOffer, 'originHub' | 'targetHub'> & {
    resolvedStops?: Array<{ hubId: HubId }>;
  },
): MissionBiomeCoverage {
  const stopHubs = mission.resolvedStops?.map((s) => s.hubId) ?? [];
  const allHubs: HubId[] = [mission.originHub, mission.targetHub, ...stopHubs];
  return {
    includesArctic: allHubs.includes('arctic') || allHubs.includes('cordilheira') || allHubs.includes('island_frost'),
    includesDesert: allHubs.includes('desert') || allHubs.includes('island_dunes'),
  };
}

/** Returns true whenever a mission requires a Ro-Ro Ferry sea crossing between landmasses. */
export function requiresFerryCrossing(
  mission: Pick<MissionTemplate, 'originHub' | 'targetHub'> & {
    resolvedStops?: Array<{ hubId: HubId }>;
  },
): boolean {
  const hubs: HubId[] = [
    mission.originHub,
    mission.targetHub,
    ...(mission.resolvedStops?.map((s) => s.hubId) ?? []),
  ];
  const originLand = isIslandHub(mission.originHub) ? mission.originHub : 'mainland';
  for (const h of hubs) {
    const land = isIslandHub(h) ? h : 'mainland';
    if (land !== originLand) return true;
  }
  return false;
}

/**
 * Builds clear, actionable equipment advisories for missions involving the Snow/Ice (Arctic)
 * and/or Desert biomes, evaluated against the player's currently active truck setup.
 */
export function getMissionBiomeAdvisories(
  mission: Pick<MissionOffer, 'originHub' | 'targetHub'> & {
    resolvedStops?: Array<{ hubId: HubId }>;
  },
  upgrades: TruckUpgrades,
  hasSnowChainsKit: boolean,
  hasDesertCoolingKit: boolean,
): MissionBiomeAdvisory[] {
  const { includesArctic, includesDesert } = getMissionBiomeCoverage(mission);
  const advisories: MissionBiomeAdvisory[] = [];

  if (includesArctic) {
    if (upgrades.tires === 'studded_chains') {
      advisories.push({
        id: 'arctic_ice',
        biome: 'arctic',
        status: 'ready',
        label: 'Neve & Gelo',
        message: 'Pronto para gelo — Pneus de Gelo com Cravos equipados.',
        action: null,
      });
    } else if (upgrades.snowChainsMounted) {
      advisories.push({
        id: 'arctic_ice',
        biome: 'arctic',
        status: 'ready',
        label: 'Neve & Gelo',
        message: 'Pronto para gelo — Correntes de Neve montadas (desmonte com N em asfalto seco).',
        action: null,
      });
    } else if (hasSnowChainsKit) {
      advisories.push({
        id: 'arctic_ice',
        biome: 'arctic',
        status: 'action_needed',
        label: 'Neve & Gelo',
        message: 'Correntes de Neve disponíveis mas desmontadas — ative com a tecla N (≤ 10 km/h) antes das estradas de gelo.',
        action: 'mount_chains',
      });
    } else {
      advisories.push({
        id: 'arctic_ice',
        biome: 'arctic',
        status: 'warning',
        label: 'Neve & Gelo',
        message: 'Estradas de gelo muito escorregadias — compre o Kit Correntes de Neve (1.450 €) ou equipe Pneus de Gelo na Oficina.',
        action: 'workshop',
      });
    }
  }

  if (includesDesert) {
    if (upgrades.tires === 'all_terrain' || upgrades.tires === 'offroad_mud') {
      advisories.push({
        id: 'desert_tires',
        biome: 'desert',
        status: 'ready',
        label: 'Deserto · Pneus',
        message:
          upgrades.tires === 'offroad_mud'
            ? 'Pronto para areia — Pneus Todo-o-Terreno equipados.'
            : 'Pronto para areia — Pneus Mistos (All-Terrain) equipados.',
        action: null,
      });
    } else if (upgrades.tires === 'studded_chains') {
      advisories.push({
        id: 'desert_tires',
        biome: 'desert',
        status: 'warning',
        label: 'Deserto · Pneus',
        message: 'Pneus de Gelo com Cravos têm má aderência e alto desgaste no deserto — troque na Oficina para Pneus Mistos ou Todo-o-Terreno.',
        action: 'workshop',
      });
    } else {
      advisories.push({
        id: 'desert_tires',
        biome: 'desert',
        status: 'warning',
        label: 'Deserto · Pneus',
        message: 'Estradas de areia solta — recomenda-se trocar na Oficina para Pneus Mistos (All-Terrain) ou Todo-o-Terreno.',
        action: 'workshop',
      });
    }

    if (upgrades.desertCooling) {
      advisories.push({
        id: 'desert_cooling',
        biome: 'desert',
        status: 'ready',
        label: 'Deserto · Calor',
        message: 'Motor protegido — Kit Refrigeração Deserto ativo.',
        action: null,
      });
    } else if (hasDesertCoolingKit) {
      advisories.push({
        id: 'desert_cooling',
        biome: 'desert',
        status: 'action_needed',
        label: 'Deserto · Calor',
        message: 'Kit Refrigeração Deserto já adquirido mas desativado — ative-o na Oficina contra sobreaquecimento.',
        action: 'workshop',
      });
    } else {
      advisories.push({
        id: 'desert_cooling',
        biome: 'desert',
        status: 'warning',
        label: 'Deserto · Calor',
        message: 'Calor extremo pode sobreaquecer o motor — instale o Kit Refrigeração Deserto na Oficina (3.200 €) ou modere o acelerador.',
        action: 'workshop',
      });
    }
  }

  return advisories;
}

