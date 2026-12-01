import type { LicenseId } from './LicenseSystem';
import type { HubId } from './GarageSystem';

export type TruckType =
  | 'iveco_daily_4x2'
  | 'scania_r_4x2'
  | 'man_tgx_6x4'
  | 'volvo_fh_6x4'
  | 'scania_r_8x4'
  | 'volvo_fh16_8x4'
  // Driving-school & specialized trucks (now fully drivable)
  | 'school_rigid_4x2'
  | 'tipper_6x4'
  | 'flatbed_crane_6x2'
  | 'concrete_mixer_8x4'
  | 'american_longnose_6x4'
  // 12 new distinct trucks
  | 'mercedes_actros_4x2'
  | 'daf_xg_4x2'
  | 'renault_t_high_4x2'
  | 'volvo_fh_aero_electric_4x2'
  | 'iveco_sway_6x2'
  | 'scania_s770_v8_6x4'
  | 'freightliner_cascadia_6x4'
  | 'mack_anthem_6x4'
  | 'kenworth_w900_6x4'
  | 'mercedes_arocs_8x4'
  | 'tatra_phoenix_8x8'
  | 'scania_torpedo_t730_6x4';

export type AxleConfig = '4x2' | '6x2' | '6x4' | '8x4';

export type DealershipId =
  | 'dealership_euro'
  | 'dealership_nordic'
  | 'dealership_american'
  | 'dealership_heavy'
  | 'dealership_custom';

export interface DealershipSpec {
  id: DealershipId;
  name: string;
  shortName: string;
  subtitle: string;
  description: string;
  accentColor: string;
  accentHex: number;
  buildingVariant: DealershipId;
  defaultHub: HubId;
}

export const DEALERSHIP_CATALOG: Record<DealershipId, DealershipSpec> = {
  dealership_euro: {
    id: 'dealership_euro',
    name: 'Stand Ibérico EuroTruck',
    shortName: 'EuroTruck',
    subtitle: 'Distribuição & Frota Europeia',
    description: 'Tratores 4×2 aerodinâmicos e rígidos de instrução ideais para logística urbana e nacional.',
    accentColor: '#3b82f6',
    accentHex: 0x3b82f6,
    buildingVariant: 'dealership_euro',
    defaultHub: 'harbor',
  },
  dealership_nordic: {
    id: 'dealership_nordic',
    name: 'Stand Nórdico Heavy',
    shortName: 'Nórdico',
    subtitle: 'Tratores Escandinavos & Elétricos',
    description: 'Engenharia nórdica de alto desempenho: desde elétricos silenciosos a potentes V8 6×4.',
    accentColor: '#ef4444',
    accentHex: 0xef4444,
    buildingVariant: 'dealership_nordic',
    defaultHub: 'shipyard',
  },
  dealership_american: {
    id: 'dealership_american',
    name: 'Stand Atlântico American',
    shortName: 'American',
    subtitle: 'Clássicos Long-Nose & Sleeper',
    description: 'Importação direta dos EUA com chassis longos, depósitos gigantes e cabines sleeper cromadas.',
    accentColor: '#f59e0b',
    accentHex: 0xf59e0b,
    buildingVariant: 'dealership_american',
    defaultHub: 'harbor',
  },
  dealership_heavy: {
    id: 'dealership_heavy',
    name: 'Stand Obras & Serra',
    shortName: 'Obras & Serra',
    subtitle: 'Pesados de Obra, Gruas & 8×4',
    description: 'Máquinas de construção, basculantes, betoneiras e tratores 8×4 preparados para cargas extremas.',
    accentColor: '#eab308',
    accentHex: 0xeab308,
    buildingVariant: 'dealership_heavy',
    defaultHub: 'industrial',
  },
  dealership_custom: {
    id: 'dealership_custom',
    name: 'Stand Clássicos & Especiais',
    shortName: 'Especiais',
    subtitle: 'Expedição, Torpedo & Topo de Gama',
    description: 'Série limitada para camionistas veteranos: expedição 8×8, Torpedo V8 e porta-estandartes 8×4.',
    accentColor: '#10b981',
    accentHex: 0x10b981,
    buildingVariant: 'dealership_custom',
    defaultHub: 'historic',
  },
};

export const DEALERSHIP_LIST: DealershipSpec[] = [
  DEALERSHIP_CATALOG.dealership_euro,
  DEALERSHIP_CATALOG.dealership_nordic,
  DEALERSHIP_CATALOG.dealership_american,
  DEALERSHIP_CATALOG.dealership_heavy,
  DEALERSHIP_CATALOG.dealership_custom,
];

export type CertificateId =
  | 'ADR_Basic'
  | 'Heavy_Combo'
  | 'Precision_Dock'
  | 'Night_Ops'
  | 'Offroad_Master'
  | 'Fragile_Expert';

export type EngineUpgradeId = 'stock' | 'stage1' | 'stage2';
export type BrakesUpgradeId = 'stock' | 'ceramic' | 'water_cooled';
export type SuspensionUpgradeId = 'stock' | 'heavy_duty' | 'air_ride';
export type TiresUpgradeId = 'highway' | 'all_terrain' | 'winter' | 'studded_chains' | 'offroad_mud';

export type UpgradeSlot = 'engine' | 'brakes' | 'suspension' | 'tires';

export interface TruckUpgrades {
  engine: EngineUpgradeId;
  brakes: BrakesUpgradeId;
  suspension: SuspensionUpgradeId;
  tires: TiresUpgradeId;
  /** Portable Snow Chains kit installed/mounted for icy roads (toggleable in HUD with key N). */
  snowChainsMounted?: boolean;
  /** Tropical / Desert Radiator Cooling Kit installed (reduces desert engine heat buildup). */
  desertCooling?: boolean;
}

export const DEFAULT_TRUCK_UPGRADES: TruckUpgrades = {
  engine: 'stock',
  brakes: 'stock',
  suspension: 'stock',
  tires: 'highway',
  snowChainsMounted: false,
  desertCooling: false,
};

export interface TruckUnlockRequirement {
  /** Minimum reputation required at a specific hub, or at any single hub ('any'). */
  minHubRep?: {
    hubId: HubId | 'any';
    amount: number;
  };
  /** Specialization certificates required in addition to reputation. */
  requiredCertificates: CertificateId[];
  /** Human-readable Portuguese summary for UI cards. */
  summary: string;
}

export interface TruckSpec {
  id: TruckType;
  name: string;
  brand: string;
  axleConfig: AxleConfig;
  axleRank: 1 | 2 | 3; // 1 = 4x2, 2 = 6x2/6x4, 3 = 8x4
  requiredLicense: LicenseId;
  dealershipId: DealershipId;
  /** True for rigid/vocational chassis (school truck, tipper, crane, mixer, 8x8 expedition). */
  isRigid?: boolean;
  homeHub: HubId;
  /** True when intended for future Serra biome (currently parked on dirt-road outpost). */
  futureSerraOutpost?: boolean;
  locationLabel: string;
  defaultParkPos: {
    x: number;
    y: number;
    angle: number; // radians
    layer: 0 | 1;
  };
  unlockReq: TruckUnlockRequirement;
  /** Physical & handling specs */
  length: number;
  width: number;
  wheelbase: number;
  maxForwardSpeed: number;     // px/s
  maxReverseSpeed: number;     // px/s
  engineAccel: number;         // px/s^2
  brakeForce: number;          // px/s^2
  maxSteerAngleDeg: number;
  fuelCapacityL: number;
  fuelConsumptionScale: number;
  /** Realistic unloaded baseline consumption (L/100 km diesel, or kWh/100 km electric). */
  baseFuelL100Km: number;
  /** Purchase price in Euros (€) at the Dealership Stand in Career mode. */
  priceEur: number;
  /** True for battery-electric drivetrains (lower energy unit price & regenerative downhill). */
  isElectric?: boolean;
  /** Multiplier to heavy trailer drag (lower = handles heavy cargo better). */
  heavyLoadDragScale: number;
  /** Bonus grip multiplier on dirt/off-road surfaces (higher axle count = better traction). */
  dirtTractionBonus: number;
  /** Visual styling */
  cabColor: number;
  accentColor: number;
  description: string;
}

export interface EngineUpgradeSpec {
  id: EngineUpgradeId;
  name: string;
  torqueMult: number;
  topSpeedMult: number;
  fuelConsumptionMult: number;
  engineWearMult: number;
  pros: string;
  cons: string;
}

export interface BrakesUpgradeSpec {
  id: BrakesUpgradeId;
  name: string;
  /** Multiplier to thermal fade accumulation (lower = resists fade better). */
  fadeRateMult: number;
  /** Cooling rate multiplier (higher = cools down faster). */
  coolRateMult: number;
  /** Cold braking effectiveness multiplier (ceramic starts weaker when cold). */
  coldBrakeMult: number;
  /** Added mass penalty reducing acceleration slightly (water-cooled retarder/lines). */
  massAccelMult: number;
  /** Multiplier to brake pad wear rate. */
  brakeWearMult: number;
  /** Multiplier to tire wear rate under braking. */
  tireWearMult: number;
  pros: string;
  cons: string;
}

export interface SuspensionUpgradeSpec {
  id: SuspensionUpgradeId;
  name: string;
  /** Reduces trailer load penalty (higher = stronger under heavy load). */
  loadCapacityMult: number;
  /** Lateral stability when running solo/lightly loaded (lower = twitchier empty). */
  emptyStabilityMult: number;
  /** Grip adjustment when running solo/empty. */
  emptyGripMult: number;
  /** Chassis wear multiplier. */
  chassisWearMult: number;
  /** Off-road shock damping (reduces off-road cargo/chassis shake). */
  offroadDampingMult: number;
  pros: string;
  cons: string;
}

export interface TiresUpgradeSpec {
  id: TiresUpgradeId;
  name: string;
  asphaltGrip: number;
  dirtGrip: number;
  /** Grip multiplier under rain / wet conditions. */
  wetWinterGrip: number;
  /** Grip multiplier on compacted snow roads. */
  snowGrip: number;
  /** Grip multiplier on glacial ice roads (low without winter/studded tires or chains). */
  iceGrip: number;
  /** Grip multiplier on loose desert sand tracks & dunes. */
  sandGrip: number;
  offroadGrip: number;
  tireWearMult: number;
  pros: string;
  cons: string;
}

export const ENGINE_UPGRADES: Record<EngineUpgradeId, EngineUpgradeSpec> = {
  stock: {
    id: 'stock',
    name: 'Motor de Série',
    torqueMult: 1.0,
    topSpeedMult: 1.0,
    fuelConsumptionMult: 1.0,
    engineWearMult: 1.0,
    pros: 'Equilíbrio de fábrica e fiabilidade padrão',
    cons: 'Sem binário extra para cargas extremas',
  },
  stage1: {
    id: 'stage1',
    name: 'Reprogramação Stage 1',
    torqueMult: 1.12,
    topSpeedMult: 1.04,
    fuelConsumptionMult: 1.08,
    engineWearMult: 1.1,
    pros: '+12% binário, resposta mais viva em carga',
    cons: '+8% consumo de gasóleo, +10% desgaste motor',
  },
  stage2: {
    id: 'stage2',
    name: 'Turbo & Injeção Stage 2',
    torqueMult: 1.22,
    topSpeedMult: 1.08,
    fuelConsumptionMult: 1.18,
    engineWearMult: 1.25,
    pros: '+22% binário para bitrens e rampas íngremes',
    cons: '+18% consumo, +25% desgaste térmico do motor',
  },
};

export const BRAKES_UPGRADES: Record<BrakesUpgradeId, BrakesUpgradeSpec> = {
  stock: {
    id: 'stock',
    name: 'Travões Pneumáticos Stock',
    fadeRateMult: 1.0,
    coolRateMult: 1.0,
    coldBrakeMult: 1.0,
    massAccelMult: 1.0,
    brakeWearMult: 1.0,
    tireWearMult: 1.0,
    pros: 'Resposta previsível a frio e a quente',
    cons: 'Sofre fade térmico em descidas longas com peso',
  },
  ceramic: {
    id: 'ceramic',
    name: 'Discos Cerâmicos Ventilados',
    fadeRateMult: 0.7,
    coolRateMult: 1.2,
    coldBrakeMult: 0.86,
    massAccelMult: 1.0,
    brakeWearMult: 1.35,
    tireWearMult: 1.05,
    pros: '-30% fade térmico e arrefecimento rápido',
    cons: '-14% travagem a frio e +35% desgaste de pastilhas',
  },
  water_cooled: {
    id: 'water_cooled',
    name: 'Retarder Refrigerado a Água',
    fadeRateMult: 0.5,
    coolRateMult: 1.35,
    coldBrakeMult: 1.0,
    massAccelMult: 0.94,
    brakeWearMult: 0.85,
    tireWearMult: 1.2,
    pros: '-50% fade térmico em travagens pesadas contínuas',
    cons: '+15% peso no eixo (-6% aceleração) e +20% desgaste pneus',
  },
};

export const SUSPENSION_UPGRADES: Record<SuspensionUpgradeId, SuspensionUpgradeSpec> = {
  stock: {
    id: 'stock',
    name: 'Suspensão Standard',
    loadCapacityMult: 1.0,
    emptyStabilityMult: 1.0,
    emptyGripMult: 1.0,
    chassisWearMult: 1.0,
    offroadDampingMult: 1.0,
    pros: 'Comportamento neutro em vazio ou carregado',
    cons: 'Menor reserva em cargas muito pesadas',
  },
  heavy_duty: {
    id: 'heavy_duty',
    name: 'Feixe Reforçado Heavy Duty',
    loadCapacityMult: 1.2,
    emptyStabilityMult: 0.85,
    emptyGripMult: 0.96,
    chassisWearMult: 1.1,
    offroadDampingMult: 1.15,
    pros: '+20% capacidade sob carga pesada e menos rolamento',
    cons: '-15% estabilidade em vazio e +10% fadiga de chassis',
  },
  air_ride: {
    id: 'air_ride',
    name: 'Suspensão Pneumática Air-Ride',
    loadCapacityMult: 1.06,
    emptyStabilityMult: 1.05,
    emptyGripMult: 0.95,
    chassisWearMult: 0.88,
    offroadDampingMult: 1.3,
    pros: 'Absorve impactos (+30% amortecimento) e protege carga',
    cons: '-5% aderência direta quando circula em vazio',
  },
};

export const TIRES_UPGRADES: Record<TiresUpgradeId, TiresUpgradeSpec> = {
  highway: {
    id: 'highway',
    name: 'Pneus Autoestrada (Highway)',
    asphaltGrip: 1.0,
    dirtGrip: 0.5,
    wetWinterGrip: 0.85,
    snowGrip: 0.48,
    iceGrip: 0.16,
    sandGrip: 0.52,
    offroadGrip: 0.48,
    tireWearMult: 1.0,
    pros: 'Aderência máxima em asfalto (1.0) e menor desgaste',
    cons: 'Perigosos em gelo (0.16), fracos em neve, areia e terra',
  },
  all_terrain: {
    id: 'all_terrain',
    name: 'Pneus Mistos (All-Terrain)',
    asphaltGrip: 0.85,
    dirtGrip: 0.85,
    wetWinterGrip: 0.92,
    snowGrip: 0.68,
    iceGrip: 0.24,
    sandGrip: 0.86,
    offroadGrip: 0.78,
    tireWearMult: 1.15,
    pros: 'Equilíbrio versátil asfalto/terra/areia (0.85 / 0.86)',
    cons: 'Escorregam em gelo (0.24) sem correntes, +15% desgaste',
  },
  winter: {
    id: 'winter',
    name: 'Pneus Chuva / Inverno',
    asphaltGrip: 0.9,
    dirtGrip: 0.72,
    wetWinterGrip: 1.15,
    snowGrip: 0.9,
    iceGrip: 0.58,
    sandGrip: 0.68,
    offroadGrip: 0.68,
    tireWearMult: 1.3,
    pros: 'Excelente em neve (0.90) e chuva (1.15×); controlo moderado em gelo (0.58)',
    cons: '+30% desgaste em asfalto seco e calor',
  },
  studded_chains: {
    id: 'studded_chains',
    name: 'Pneus Pitonados + Correntes de Gelo',
    asphaltGrip: 0.72,
    dirtGrip: 0.82,
    wetWinterGrip: 1.12,
    snowGrip: 0.98,
    iceGrip: 0.92,
    sandGrip: 0.72,
    offroadGrip: 0.84,
    tireWearMult: 1.65,
    pros: 'Domínio total em estradas de gelo (0.92) e neve profunda (0.98)',
    cons: 'Aderência reduzida em asfalto (0.72) e +65% desgaste fora do gelo',
  },
  offroad_mud: {
    id: 'offroad_mud',
    name: 'Pneus Lama / Dunas (Off-Road)',
    asphaltGrip: 0.65,
    dirtGrip: 1.0,
    wetWinterGrip: 0.95,
    snowGrip: 0.74,
    iceGrip: 0.22,
    sandGrip: 0.98,
    offroadGrip: 0.95,
    tireWearMult: 1.4,
    pros: 'Tração total em dunas/areia (0.98) e terra/serra (1.0)',
    cons: 'Sem aderência em gelo (0.22), fraco em asfalto (0.65)',
  },
};

export const TRUCK_CATALOG: Record<TruckType, TruckSpec> = {
  iveco_daily_4x2: {
    id: 'iveco_daily_4x2',
    name: 'Iveco Daily 4×2',
    brand: 'Iveco',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_euro',
    homeHub: 'harbor',
    locationLabel: 'Garagem Central / Porto Comercial',
    defaultParkPos: { x: 5760, y: 4700, angle: 0, layer: 0 },
    unlockReq: {
      requiredCertificates: [],
      summary: 'Camião base disponível desde o início',
    },
    length: 76,
    width: 36,
    wheelbase: 56,
    maxForwardSpeed: 190,
    maxReverseSpeed: 48,
    engineAccel: 55,
    brakeForce: 154,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 500,
    fuelConsumptionScale: 1.0,
    baseFuelL100Km: 19,
    priceEur: 42_000,
    heavyLoadDragScale: 1.08,
    dirtTractionBonus: 1.0,
    cabColor: 0x3b82f6,
    accentColor: 0x93c5fd,
    description: 'Compacto e ágil em manobras urbanas e cais estreitos; económico mas limitado com cargas muito pesadas.',
  },
  scania_r_4x2: {
    id: 'scania_r_4x2',
    name: 'Scania R 4×2',
    brand: 'Scania',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_nordic',
    homeHub: 'shipyard',
    locationLabel: 'Stand Nórdico Heavy · Estaleiro Logístico',
    defaultParkPos: { x: 10220, y: 2400, angle: -Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'shipyard', amount: 1000 },
      requiredCertificates: [],
      summary: '1.000 rep no Estaleiro Logístico',
    },
    length: 82,
    width: 38,
    wheelbase: 60,
    maxForwardSpeed: 196,
    maxReverseSpeed: 48,
    engineAccel: 60,
    brakeForce: 160,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 540,
    fuelConsumptionScale: 1.02,
    baseFuelL100Km: 25,
    priceEur: 78_000,
    heavyLoadDragScale: 1.0,
    dirtTractionBonus: 1.02,
    cabColor: 0xe11d48,
    accentColor: 0xfda4af,
    description: 'Trator rodoviário versátil para médio curso, equilibrando binário, conforto e precisão em docas.',
  },
  man_tgx_6x4: {
    id: 'man_tgx_6x4',
    name: 'MAN TGX 6×4',
    brand: 'MAN',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_heavy',
    homeHub: 'industrial',
    locationLabel: 'Stand Obras & Serra · Zona Industrial Sul',
    defaultParkPos: { x: 11180, y: 7040, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'industrial', amount: 2500 },
      requiredCertificates: ['Heavy_Combo'],
      summary: '2.500 rep na Zona Industrial Sul + Certificado Heavy Combo',
    },
    length: 88,
    width: 40,
    wheelbase: 64,
    maxForwardSpeed: 202,
    maxReverseSpeed: 46,
    engineAccel: 66,
    brakeForce: 170,
    maxSteerAngleDeg: 36,
    fuelCapacityL: 620,
    fuelConsumptionScale: 1.12,
    baseFuelL100Km: 31,
    priceEur: 118_000,
    heavyLoadDragScale: 0.88,
    dirtTractionBonus: 1.1,
    cabColor: 0xeab308,
    accentColor: 0xfef08a,
    description: 'Trator 6×4 de duplo eixo motriz concebido para cargas pesadas, pranchas industriais e bitrens.',
  },
  volvo_fh_6x4: {
    id: 'volvo_fh_6x4',
    name: 'Volvo FH 6×4',
    brand: 'Volvo',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_nordic',
    homeHub: 'historic',
    locationLabel: 'Stand Nórdico Heavy · Estaleiro Logístico',
    defaultParkPos: { x: 10220, y: 2440, angle: -Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'historic', amount: 3000 },
      requiredCertificates: ['Night_Ops'],
      summary: '3.000 rep no Centro Histórico + Certificado Night Ops',
    },
    length: 90,
    width: 40,
    wheelbase: 66,
    maxForwardSpeed: 208,
    maxReverseSpeed: 46,
    engineAccel: 66,
    brakeForce: 175,
    maxSteerAngleDeg: 36,
    fuelCapacityL: 700,
    fuelConsumptionScale: 1.08,
    baseFuelL100Km: 30,
    priceEur: 126_000,
    heavyLoadDragScale: 0.85,
    dirtTractionBonus: 1.08,
    cabColor: 0x0ea5e9,
    accentColor: 0xbae6fd,
    description: 'Estradista 6×4 de longo curso com autonomia alargada, estabilidade superior à noite e binário linear.',
  },
  scania_r_8x4: {
    id: 'scania_r_8x4',
    name: 'Scania R 8×4',
    brand: 'Scania',
    axleConfig: '8x4',
    axleRank: 3,
    requiredLicense: 'H',
    dealershipId: 'dealership_custom',
    homeHub: 'industrial',
    futureSerraOutpost: true,
    locationLabel: 'Stand Clássicos & Especiais · Centro Histórico',
    defaultParkPos: { x: 3580, y: 8280, angle: Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 5000 },
      requiredCertificates: ['Offroad_Master', 'Heavy_Combo'],
      summary: '5.000 rep (qualquer hub) + Offroad Master + Heavy Combo',
    },
    length: 96,
    width: 42,
    wheelbase: 70,
    maxForwardSpeed: 192,
    maxReverseSpeed: 44,
    engineAccel: 73,
    brakeForce: 186,
    maxSteerAngleDeg: 34,
    fuelCapacityL: 760,
    fuelConsumptionScale: 1.24,
    baseFuelL100Km: 40,
    priceEur: 212_000,
    heavyLoadDragScale: 0.74,
    dirtTractionBonus: 1.24,
    cabColor: 0xa855f7,
    accentColor: 0xe9d5ff,
    description: 'Pesado 8×4 de tração reforçada para bitrens cisterna, madeira e rotas de terra com baixa aderência.',
  },
  volvo_fh16_8x4: {
    id: 'volvo_fh16_8x4',
    name: 'Volvo FH16 8×4',
    brand: 'Volvo',
    axleConfig: '8x4',
    axleRank: 3,
    requiredLicense: 'X',
    dealershipId: 'dealership_custom',
    homeHub: 'historic',
    futureSerraOutpost: true,
    locationLabel: 'Stand Clássicos & Especiais · Centro Histórico',
    defaultParkPos: { x: 3580, y: 8320, angle: Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 8000 },
      requiredCertificates: ['ADR_Basic', 'Fragile_Expert', 'Offroad_Master'],
      summary: '8.000 rep (qualquer hub) + ADR Basic + Fragile Expert + Offroad Master',
    },
    length: 98,
    width: 42,
    wheelbase: 72,
    maxForwardSpeed: 202,
    maxReverseSpeed: 44,
    engineAccel: 80,
    brakeForce: 196,
    maxSteerAngleDeg: 34,
    fuelCapacityL: 820,
    fuelConsumptionScale: 1.32,
    baseFuelL100Km: 44,
    priceEur: 235_000,
    heavyLoadDragScale: 0.68,
    dirtTractionBonus: 1.28,
    cabColor: 0x10b981,
    accentColor: 0xa7f3d0,
    description: 'Topo de gama 8×4 de 750 cv para operações ADR extremas, cargas indivisíveis e subidas de serra.',
  },

  // ---- 5 Driving-School Specialized Trucks (now fully drivable) ----
  school_rigid_4x2: {
    id: 'school_rigid_4x2',
    name: 'Camião Escola 4×2',
    brand: 'RigSchool',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_euro',
    isRigid: true,
    homeHub: 'harbor',
    locationLabel: 'Stand Ibérico EuroTruck',
    defaultParkPos: { x: 2600, y: 3205, angle: Math.PI, layer: 0 },
    unlockReq: {
      requiredCertificates: [],
      summary: 'Disponível de imediato no Stand Ibérico EuroTruck',
    },
    length: 102,
    width: 38,
    wheelbase: 70,
    maxForwardSpeed: 184,
    maxReverseSpeed: 50,
    engineAccel: 56,
    brakeForce: 162,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 440,
    fuelConsumptionScale: 0.94,
    baseFuelL100Km: 20,
    priceEur: 34_000,
    heavyLoadDragScale: 1.1,
    dirtTractionBonus: 1.0,
    cabColor: 0x0284c7,
    accentColor: 0xfacc15,
    description: 'Rígido escolar 4×2 com caixa fechada e sinalização de instrução; visibilidade exemplar e travagem dócil.',
  },
  tipper_6x4: {
    id: 'tipper_6x4',
    name: 'Basculante Obra 6×4',
    brand: 'MAN',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'C',
    dealershipId: 'dealership_heavy',
    isRigid: true,
    homeHub: 'industrial',
    locationLabel: 'Stand Obras & Serra',
    defaultParkPos: { x: 11180, y: 7060, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 300 },
      requiredCertificates: [],
      summary: '300 rep em qualquer hub',
    },
    length: 100,
    width: 40,
    wheelbase: 68,
    maxForwardSpeed: 182,
    maxReverseSpeed: 46,
    engineAccel: 64,
    brakeForce: 168,
    maxSteerAngleDeg: 36,
    fuelCapacityL: 520,
    fuelConsumptionScale: 1.1,
    baseFuelL100Km: 33,
    priceEur: 84_000,
    heavyLoadDragScale: 0.92,
    dirtTractionBonus: 1.18,
    cabColor: 0xeab308,
    accentColor: 0xfef08a,
    description: 'Basculante 6×4 de caixa metálica reforçada com tração dupla para estaleiros, pedreiras e terra batida.',
  },
  flatbed_crane_6x2: {
    id: 'flatbed_crane_6x2',
    name: 'Plataforma c/ Grua 6×2',
    brand: 'DAF',
    axleConfig: '6x2',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_heavy',
    isRigid: true,
    homeHub: 'industrial',
    locationLabel: 'Stand Obras & Serra',
    defaultParkPos: { x: 11220, y: 7060, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 900 },
      requiredCertificates: [],
      summary: '900 rep em qualquer hub',
    },
    length: 106,
    width: 40,
    wheelbase: 72,
    maxForwardSpeed: 186,
    maxReverseSpeed: 46,
    engineAccel: 62,
    brakeForce: 168,
    maxSteerAngleDeg: 36,
    fuelCapacityL: 540,
    fuelConsumptionScale: 1.08,
    baseFuelL100Km: 31,
    priceEur: 98_000,
    heavyLoadDragScale: 0.94,
    dirtTractionBonus: 1.08,
    cabColor: 0xea580c,
    accentColor: 0xfdba74,
    description: 'Camião plataforma 6×2 equipado com grua hidráulica articulada para apoio logístico e obra.',
  },
  concrete_mixer_8x4: {
    id: 'concrete_mixer_8x4',
    name: 'Betoneira Pesada 8×4',
    brand: 'Mercedes-Benz',
    axleConfig: '8x4',
    axleRank: 3,
    requiredLicense: 'H',
    dealershipId: 'dealership_heavy',
    isRigid: true,
    homeHub: 'industrial',
    locationLabel: 'Stand Obras & Serra',
    defaultParkPos: { x: 11140, y: 7060, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 2000 },
      requiredCertificates: [],
      summary: '2.000 rep em qualquer hub',
    },
    length: 104,
    width: 42,
    wheelbase: 70,
    maxForwardSpeed: 178,
    maxReverseSpeed: 44,
    engineAccel: 70,
    brakeForce: 182,
    maxSteerAngleDeg: 34,
    fuelCapacityL: 600,
    fuelConsumptionScale: 1.2,
    baseFuelL100Km: 40,
    priceEur: 148_000,
    heavyLoadDragScale: 0.82,
    dirtTractionBonus: 1.2,
    cabColor: 0xf8fafc,
    accentColor: 0xef4444,
    description: 'Chassi 8×4 de quatro eixos com tambor misturador rotativo; peso imponente e aderência sólida em piso irregular.',
  },
  american_longnose_6x4: {
    id: 'american_longnose_6x4',
    name: 'Peterbilt 389 Long-Nose 6×4',
    brand: 'Peterbilt',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_american',
    homeHub: 'harbor',
    locationLabel: 'Stand Atlântico American',
    defaultParkPos: { x: 8500, y: 5035, angle: 0, layer: 0 },
    unlockReq: {
      requiredCertificates: [],
      summary: 'Disponível de imediato no Stand Atlântico American',
    },
    length: 102,
    width: 40,
    wheelbase: 72,
    maxForwardSpeed: 206,
    maxReverseSpeed: 46,
    engineAccel: 67,
    brakeForce: 172,
    maxSteerAngleDeg: 35,
    fuelCapacityL: 780,
    fuelConsumptionScale: 1.15,
    baseFuelL100Km: 35,
    priceEur: 132_000,
    heavyLoadDragScale: 0.86,
    dirtTractionBonus: 1.06,
    cabColor: 0xb91c1c,
    accentColor: 0xfef08a,
    description: 'Ícone americano de capô comprido, escapes verticais cromados e cabine sleeper de grande autonomia.',
  },

  // ---- 12 Brand-New Trucks ----
  mercedes_actros_4x2: {
    id: 'mercedes_actros_4x2',
    name: 'Mercedes Actros L 4×2',
    brand: 'Mercedes-Benz',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_euro',
    homeHub: 'harbor',
    locationLabel: 'Stand Ibérico EuroTruck',
    defaultParkPos: { x: 2640, y: 3205, angle: Math.PI, layer: 0 },
    unlockReq: {
      requiredCertificates: [],
      summary: 'Disponível de imediato no Stand Ibérico EuroTruck',
    },
    length: 82,
    width: 38,
    wheelbase: 60,
    maxForwardSpeed: 198,
    maxReverseSpeed: 48,
    engineAccel: 61,
    brakeForce: 164,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 580,
    fuelConsumptionScale: 0.96,
    baseFuelL100Km: 23.5,
    priceEur: 74_000,
    heavyLoadDragScale: 0.99,
    dirtTractionBonus: 1.02,
    cabColor: 0x94a3b8,
    accentColor: 0xe2e8f0,
    description: 'Trator 4×2 aerodinâmico com espelhos digitais MirrorCam, consumo reduzido e resposta suave em autoestrada.',
  },
  daf_xg_4x2: {
    id: 'daf_xg_4x2',
    name: 'DAF XG+ 4×2',
    brand: 'DAF',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_euro',
    homeHub: 'harbor',
    locationLabel: 'Stand Ibérico EuroTruck',
    defaultParkPos: { x: 2560, y: 3205, angle: Math.PI, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 500 },
      requiredCertificates: [],
      summary: '500 rep em qualquer hub',
    },
    length: 84,
    width: 38,
    wheelbase: 62,
    maxForwardSpeed: 200,
    maxReverseSpeed: 48,
    engineAccel: 62,
    brakeForce: 165,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 640,
    fuelConsumptionScale: 0.95,
    baseFuelL100Km: 23,
    priceEur: 86_000,
    heavyLoadDragScale: 0.97,
    dirtTractionBonus: 1.02,
    cabColor: 0xc29b48,
    accentColor: 0xfde68a,
    description: 'Cabine alongada de nova geração com pintura bronze champanhe, autonomia líder nos 4×2 e ótima visibilidade.',
  },
  renault_t_high_4x2: {
    id: 'renault_t_high_4x2',
    name: 'Renault T High 4×2',
    brand: 'Renault',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_euro',
    homeHub: 'harbor',
    locationLabel: 'Stand Ibérico EuroTruck',
    defaultParkPos: { x: 2680, y: 3205, angle: Math.PI, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 800 },
      requiredCertificates: [],
      summary: '800 rep em qualquer hub',
    },
    length: 82,
    width: 38,
    wheelbase: 60,
    maxForwardSpeed: 197,
    maxReverseSpeed: 49,
    engineAccel: 61,
    brakeForce: 166,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 600,
    fuelConsumptionScale: 0.98,
    baseFuelL100Km: 24,
    priceEur: 82_000,
    heavyLoadDragScale: 0.98,
    dirtTractionBonus: 1.03,
    cabColor: 0x475569,
    accentColor: 0xef4444,
    description: 'Edição grafite com detalhes carmesim; equilíbrio exemplar em rotas mistas e travagem precisa em cidade.',
  },
  volvo_fh_aero_electric_4x2: {
    id: 'volvo_fh_aero_electric_4x2',
    name: 'Volvo FH Aero Electric 4×2',
    brand: 'Volvo',
    axleConfig: '4x2',
    axleRank: 1,
    requiredLicense: 'C',
    dealershipId: 'dealership_nordic',
    homeHub: 'shipyard',
    locationLabel: 'Stand Nórdico Heavy',
    defaultParkPos: { x: 10235, y: 2360, angle: -Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 400 },
      requiredCertificates: [],
      summary: '400 rep em qualquer hub',
    },
    length: 82,
    width: 38,
    wheelbase: 60,
    maxForwardSpeed: 195,
    maxReverseSpeed: 50,
    engineAccel: 68,
    brakeForce: 170,
    maxSteerAngleDeg: 38,
    fuelCapacityL: 560,
    fuelConsumptionScale: 0.78,
    baseFuelL100Km: 16,
    priceEur: 108_000,
    isElectric: true,
    heavyLoadDragScale: 0.94,
    dirtTractionBonus: 1.03,
    cabColor: 0xe2e8f0,
    accentColor: 0x06b6d4,
    description: 'Propulsão elétrica de binário instantâneo, travagem regenerativa eficaz e eficiência energética imbatível.',
  },
  iveco_sway_6x2: {
    id: 'iveco_sway_6x2',
    name: 'Iveco S-Way 6×2',
    brand: 'Iveco',
    axleConfig: '6x2',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_nordic',
    homeHub: 'shipyard',
    locationLabel: 'Stand Nórdico Heavy',
    defaultParkPos: { x: 10235, y: 2480, angle: -Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 1200 },
      requiredCertificates: [],
      summary: '1.200 rep em qualquer hub',
    },
    length: 86,
    width: 39,
    wheelbase: 63,
    maxForwardSpeed: 202,
    maxReverseSpeed: 47,
    engineAccel: 64,
    brakeForce: 168,
    maxSteerAngleDeg: 37,
    fuelCapacityL: 650,
    fuelConsumptionScale: 1.04,
    baseFuelL100Km: 28,
    priceEur: 104_000,
    heavyLoadDragScale: 0.91,
    dirtTractionBonus: 1.06,
    cabColor: 0x14b8a6,
    accentColor: 0x99f6e4,
    description: 'Trator 6×2 de eixo auxiliar com pintura turquesa metálica; estabilidade extra sob semirreboques pesados.',
  },
  scania_s770_v8_6x4: {
    id: 'scania_s770_v8_6x4',
    name: 'Scania S770 V8 6×4',
    brand: 'Scania',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_nordic',
    homeHub: 'shipyard',
    locationLabel: 'Stand Nórdico Heavy',
    defaultParkPos: { x: 10235, y: 2320, angle: -Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 2200 },
      requiredCertificates: [],
      summary: '2.200 rep em qualquer hub',
    },
    length: 90,
    width: 40,
    wheelbase: 66,
    maxForwardSpeed: 212,
    maxReverseSpeed: 46,
    engineAccel: 74,
    brakeForce: 180,
    maxSteerAngleDeg: 36,
    fuelCapacityL: 740,
    fuelConsumptionScale: 1.18,
    baseFuelL100Km: 36,
    priceEur: 158_000,
    heavyLoadDragScale: 0.81,
    dirtTractionBonus: 1.12,
    cabColor: 0x1e293b,
    accentColor: 0xf59e0b,
    description: 'Lendário V8 de 770 cv em preto brilhante com riscas douradas e barra de faróis; força bruta em qualquer subida.',
  },
  freightliner_cascadia_6x4: {
    id: 'freightliner_cascadia_6x4',
    name: 'Freightliner Cascadia 6×4',
    brand: 'Freightliner',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_american',
    homeHub: 'harbor',
    locationLabel: 'Stand Atlântico American',
    defaultParkPos: { x: 8540, y: 5035, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 1500 },
      requiredCertificates: [],
      summary: '1.500 rep em qualquer hub',
    },
    length: 100,
    width: 40,
    wheelbase: 72,
    maxForwardSpeed: 208,
    maxReverseSpeed: 46,
    engineAccel: 68,
    brakeForce: 174,
    maxSteerAngleDeg: 35,
    fuelCapacityL: 820,
    fuelConsumptionScale: 1.1,
    baseFuelL100Km: 32,
    priceEur: 138_000,
    heavyLoadDragScale: 0.85,
    dirtTractionBonus: 1.07,
    cabColor: 0xea580c,
    accentColor: 0xfed7aa,
    description: 'Sleeper americano aerodinâmico cor cobre metálico; depósito gigante de 820 L para travessias sem paragens.',
  },
  mack_anthem_6x4: {
    id: 'mack_anthem_6x4',
    name: 'Mack Anthem 6×4',
    brand: 'Mack',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_american',
    homeHub: 'harbor',
    locationLabel: 'Stand Atlântico American',
    defaultParkPos: { x: 8460, y: 5035, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 2000 },
      requiredCertificates: [],
      summary: '2.000 rep em qualquer hub',
    },
    length: 98,
    width: 40,
    wheelbase: 70,
    maxForwardSpeed: 204,
    maxReverseSpeed: 46,
    engineAccel: 70,
    brakeForce: 176,
    maxSteerAngleDeg: 35,
    fuelCapacityL: 780,
    fuelConsumptionScale: 1.13,
    baseFuelL100Km: 34,
    priceEur: 142_000,
    heavyLoadDragScale: 0.83,
    dirtTractionBonus: 1.12,
    cabColor: 0x4d7c0f,
    accentColor: 0xd9f99d,
    description: 'Capô anguloso em verde tático escuro; construção robusta para cargas industriais pesadas de longo curso.',
  },
  kenworth_w900_6x4: {
    id: 'kenworth_w900_6x4',
    name: 'Kenworth W900 6×4',
    brand: 'Kenworth',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'CE',
    dealershipId: 'dealership_american',
    homeHub: 'harbor',
    locationLabel: 'Stand Atlântico American',
    defaultParkPos: { x: 8580, y: 5035, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 2800 },
      requiredCertificates: ['Night_Ops'],
      summary: '2.800 rep (qualquer hub) + Certificado Night Ops',
    },
    length: 104,
    width: 40,
    wheelbase: 74,
    maxForwardSpeed: 210,
    maxReverseSpeed: 45,
    engineAccel: 72,
    brakeForce: 178,
    maxSteerAngleDeg: 34,
    fuelCapacityL: 860,
    fuelConsumptionScale: 1.18,
    baseFuelL100Km: 37,
    priceEur: 164_000,
    heavyLoadDragScale: 0.82,
    dirtTractionBonus: 1.09,
    cabColor: 0x1d4ed8,
    accentColor: 0x93c5fd,
    description: 'Clássico absoluto das autoestradas em azul cobalto profundo; maior depósito da frota (860 L) e presença inconfundível.',
  },
  mercedes_arocs_8x4: {
    id: 'mercedes_arocs_8x4',
    name: 'Mercedes Arocs SLT 8×4',
    brand: 'Mercedes-Benz',
    axleConfig: '8x4',
    axleRank: 3,
    requiredLicense: 'H',
    dealershipId: 'dealership_heavy',
    homeHub: 'industrial',
    locationLabel: 'Stand Obras & Serra',
    defaultParkPos: { x: 11260, y: 7060, angle: 0, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 3800 },
      requiredCertificates: ['Heavy_Combo'],
      summary: '3.800 rep (qualquer hub) + Certificado Heavy Combo',
    },
    length: 100,
    width: 42,
    wheelbase: 72,
    maxForwardSpeed: 194,
    maxReverseSpeed: 44,
    engineAccel: 78,
    brakeForce: 192,
    maxSteerAngleDeg: 34,
    fuelCapacityL: 800,
    fuelConsumptionScale: 1.28,
    baseFuelL100Km: 42,
    priceEur: 198_000,
    heavyLoadDragScale: 0.7,
    dirtTractionBonus: 1.26,
    cabColor: 0xf97316,
    accentColor: 0xfde047,
    description: 'Trator SLT 8×4 de transportes excecionais com torre de refrigeração traseira e pirilampos âmbar duplos.',
  },
  tatra_phoenix_8x8: {
    id: 'tatra_phoenix_8x8',
    name: 'Tatra Phoenix 8×8',
    brand: 'Tatra',
    axleConfig: '8x4',
    axleRank: 3,
    requiredLicense: 'H',
    dealershipId: 'dealership_custom',
    isRigid: true,
    homeHub: 'historic',
    locationLabel: 'Stand Clássicos & Especiais',
    defaultParkPos: { x: 3560, y: 8240, angle: Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 3500 },
      requiredCertificates: ['Offroad_Master'],
      summary: '3.500 rep (qualquer hub) + Certificado Offroad Master',
    },
    length: 102,
    width: 42,
    wheelbase: 72,
    maxForwardSpeed: 188,
    maxReverseSpeed: 45,
    engineAccel: 76,
    brakeForce: 188,
    maxSteerAngleDeg: 35,
    fuelCapacityL: 760,
    fuelConsumptionScale: 1.25,
    baseFuelL100Km: 41,
    priceEur: 188_000,
    heavyLoadDragScale: 0.72,
    dirtTractionBonus: 1.35,
    cabColor: 0x15803d,
    accentColor: 0x86efac,
    description: 'Monstro de expedição serrana com tração integral, grade de tejadilho e a melhor aderência em terra do jogo.',
  },
  scania_torpedo_t730_6x4: {
    id: 'scania_torpedo_t730_6x4',
    name: 'Scania Torpedo T730 V8',
    brand: 'Scania',
    axleConfig: '6x4',
    axleRank: 2,
    requiredLicense: 'X',
    dealershipId: 'dealership_custom',
    homeHub: 'historic',
    locationLabel: 'Stand Clássicos & Especiais',
    defaultParkPos: { x: 3560, y: 8360, angle: Math.PI / 2, layer: 0 },
    unlockReq: {
      minHubRep: { hubId: 'any', amount: 4500 },
      requiredCertificates: ['Precision_Dock'],
      summary: '4.500 rep (qualquer hub) + Certificado Precision Dock',
    },
    length: 102,
    width: 40,
    wheelbase: 72,
    maxForwardSpeed: 214,
    maxReverseSpeed: 46,
    engineAccel: 77,
    brakeForce: 186,
    maxSteerAngleDeg: 35,
    fuelCapacityL: 800,
    fuelConsumptionScale: 1.22,
    baseFuelL100Km: 38,
    priceEur: 176_000,
    heavyLoadDragScale: 0.78,
    dirtTractionBonus: 1.14,
    cabColor: 0x4f46e5,
    accentColor: 0xfbbf24,
    description: 'Edição especial europeia de capô longo em azul safira e ouro; o mais rápido da frota com alma V8.',
  },
};

export const TRUCK_LIST: TruckSpec[] = [
  // Stand Ibérico EuroTruck (5)
  TRUCK_CATALOG.iveco_daily_4x2,
  TRUCK_CATALOG.school_rigid_4x2,
  TRUCK_CATALOG.mercedes_actros_4x2,
  TRUCK_CATALOG.daf_xg_4x2,
  TRUCK_CATALOG.renault_t_high_4x2,
  // Stand Nórdico Heavy (5)
  TRUCK_CATALOG.volvo_fh_aero_electric_4x2,
  TRUCK_CATALOG.scania_r_4x2,
  TRUCK_CATALOG.iveco_sway_6x2,
  TRUCK_CATALOG.scania_s770_v8_6x4,
  TRUCK_CATALOG.volvo_fh_6x4,
  // Stand Atlântico American (4)
  TRUCK_CATALOG.american_longnose_6x4,
  TRUCK_CATALOG.freightliner_cascadia_6x4,
  TRUCK_CATALOG.mack_anthem_6x4,
  TRUCK_CATALOG.kenworth_w900_6x4,
  // Stand Obras & Serra (5)
  TRUCK_CATALOG.tipper_6x4,
  TRUCK_CATALOG.flatbed_crane_6x2,
  TRUCK_CATALOG.concrete_mixer_8x4,
  TRUCK_CATALOG.man_tgx_6x4,
  TRUCK_CATALOG.mercedes_arocs_8x4,
  // Stand Clássicos & Especiais (4)
  TRUCK_CATALOG.tatra_phoenix_8x8,
  TRUCK_CATALOG.scania_torpedo_t730_6x4,
  TRUCK_CATALOG.scania_r_8x4,
  TRUCK_CATALOG.volvo_fh16_8x4,
];

export function getTrucksForDealership(dealershipId: DealershipId): TruckSpec[] {
  return TRUCK_LIST.filter((spec) => spec.dealershipId === dealershipId);
}

/**
 * Map-scale speedometer conversion: 2.45 px/s per displayed km/h.
 * Adapted to the world scale so stock cruising (190-208 px/s) reads ~78-85 km/h
 * (~80 km/h highway baseline, up to ~84-92 km/h with Stage 2 tuning).
 */
export const SPEED_PX_PER_KMH = 2.45;

export function pxPerSecToKmh(pxPerSec: number): number {
  return Math.round(Math.abs(pxPerSec) / SPEED_PX_PER_KMH);
}

export function axleConfigRank(cfg: AxleConfig): 1 | 2 | 3 {
  if (cfg === '8x4') return 3;
  if (cfg === '6x4' || cfg === '6x2') return 2;
  return 1;
}

export interface EffectiveTruckStats {
  truckType: TruckType;
  maxForwardSpeed: number;
  maxReverseSpeed: number;
  engineAccel: number;
  brakeForce: number;
  /** Brake thermal fade build-up multiplier (lower is better). */
  brakeFadeRateMult: number;
  brakeCoolRateMult: number;
  coldBrakeMult: number;
  fuelCapacityL: number;
  fuelConsumptionScale: number;
  heavyLoadDragScale: number;
  /** Effective grip multipliers by surface kind. */
  asphaltGrip: number;
  dirtGrip: number;
  wetWinterGrip: number;
  snowGrip: number;
  iceGrip: number;
  sandGrip: number;
  offroadGrip: number;
  /** Biome accessory capabilities. */
  snowChainsMounted: boolean;
  desertCooling: boolean;
  /** Wear rate multipliers. */
  engineWearMult: number;
  brakeWearMult: number;
  tireWearMult: number;
  chassisWearMult: number;
  /** Empty-truck handling modifiers from suspension. */
  emptyStabilityMult: number;
  emptyGripMult: number;
  offroadDampingMult: number;
}

/**
 * Pure calculator combining a TruckSpec with its installed sidegrade upgrades.
 * Shared by Truck physics (Phase 2), Garage UI comparator (Phase 3), and telemetry/tests.
 */
export function computeEffectiveTruckStats(
  type: TruckType,
  upgrades: TruckUpgrades = DEFAULT_TRUCK_UPGRADES,
): EffectiveTruckStats {
  const spec = TRUCK_CATALOG[type];
  const eng = ENGINE_UPGRADES[upgrades.engine] ?? ENGINE_UPGRADES.stock;
  const brk = BRAKES_UPGRADES[upgrades.brakes] ?? BRAKES_UPGRADES.stock;
  const sus = SUSPENSION_UPGRADES[upgrades.suspension] ?? SUSPENSION_UPGRADES.stock;
  const tir = TIRES_UPGRADES[upgrades.tires] ?? TIRES_UPGRADES.highway;

  const snowChainsMounted = Boolean(upgrades.snowChainsMounted);
  const desertCooling = Boolean(upgrades.desertCooling);
  const loadScale = Math.max(0.5, spec.heavyLoadDragScale / sus.loadCapacityMult);

  // Mounted portable snow chains dramatically boost ice & snow grip on any tire,
  // at the cost of reduced asphalt grip and higher dry wear (managed in Truck physics).
  const effSnowGrip = snowChainsMounted ? Math.max(tir.snowGrip, 0.94) : tir.snowGrip;
  const effIceGrip = snowChainsMounted ? Math.max(tir.iceGrip, 0.88) : tir.iceGrip;
  const effAsphaltGrip = snowChainsMounted ? Math.min(tir.asphaltGrip, 0.72) : tir.asphaltGrip;

  return {
    truckType: type,
    maxForwardSpeed: +(spec.maxForwardSpeed * eng.topSpeedMult).toFixed(2),
    maxReverseSpeed: spec.maxReverseSpeed,
    engineAccel: +(spec.engineAccel * eng.torqueMult * brk.massAccelMult).toFixed(2),
    brakeForce: spec.brakeForce,
    brakeFadeRateMult: brk.fadeRateMult,
    brakeCoolRateMult: brk.coolRateMult,
    coldBrakeMult: brk.coldBrakeMult,
    fuelCapacityL: spec.fuelCapacityL,
    fuelConsumptionScale: +(spec.fuelConsumptionScale * eng.fuelConsumptionMult).toFixed(3),
    heavyLoadDragScale: +loadScale.toFixed(3),
    asphaltGrip: effAsphaltGrip,
    dirtGrip: +(Math.min(1.15, tir.dirtGrip * spec.dirtTractionBonus)).toFixed(3),
    wetWinterGrip: tir.wetWinterGrip,
    snowGrip: +(Math.min(1.05, effSnowGrip * (0.94 + spec.dirtTractionBonus * 0.06))).toFixed(3),
    iceGrip: effIceGrip,
    sandGrip: +(Math.min(1.08, tir.sandGrip * spec.dirtTractionBonus)).toFixed(3),
    offroadGrip: +(Math.min(1.1, tir.offroadGrip * spec.dirtTractionBonus)).toFixed(3),
    snowChainsMounted,
    desertCooling,
    engineWearMult: eng.engineWearMult,
    brakeWearMult: brk.brakeWearMult,
    tireWearMult: +(tir.tireWearMult * brk.tireWearMult * (snowChainsMounted ? 1.35 : 1.0)).toFixed(3),
    chassisWearMult: sus.chassisWearMult,
    emptyStabilityMult: sus.emptyStabilityMult,
    emptyGripMult: sus.emptyGripMult,
    offroadDampingMult: sus.offroadDampingMult,
  };
}
