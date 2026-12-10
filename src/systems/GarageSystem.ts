import type { TrailerType } from '../entities/Trailer';
import type { WorldObjects } from '../world/WorldObjects';
import { SaveManager, SAVE_KEYS } from './SaveManager';
import { ReputationSystem } from './ReputationSystem';

export const MAINLAND_HUB_IDS = [
  'harbor',
  'shipyard',
  'industrial',
  'historic',
  'serra',
  'quarry',
  'floresta',
  'planalto',
  'arctic',
  'desert',
  'chemical',
  'oilfield',
  'east_cove',
  'ribeira',
  'cordilheira',
  'savana_rancho',
  'savana_reserva',
] as const;

export const ISLAND_HUB_IDS = [
  'island_atlantic',
  'island_frost',
  'island_dunes',
  'island_emerald',
  'island_south',
] as const;
export type IslandHubId = (typeof ISLAND_HUB_IDS)[number];

export const OFFICIAL_HUB_IDS = [
  ...MAINLAND_HUB_IDS,
  ...ISLAND_HUB_IDS,
] as const;
export type OfficialHubId = (typeof OFFICIAL_HUB_IDS)[number];
export type HubId = string;
export type FutureHubId = HubId;
export type WeatherModifier = 'clear' | 'rain' | 'fog' | 'storm' | 'night';

const OFFICIAL_HUB_SET = new Set<string>(OFFICIAL_HUB_IDS);
const ISLAND_HUB_SET = new Set<string>(ISLAND_HUB_IDS);

export const HUB_DOMINANCE_REP_TARGET = 10000;
export const HUB_DOMINANCE_FREIGHT_BONUS = 0.15;
export const HUB_DOMINANCE_REPAIR_DISCOUNT = 0.25;
export const HUB_DOMINANCE_FUEL_DISCOUNT = 0.20;

export function isIslandHub(hubId: HubId): hubId is IslandHubId {
  return ISLAND_HUB_SET.has(hubId);
}

export function parseHexColor(color: string | undefined, fallback: number = 0x38bdf8): number {
  if (typeof color !== 'string') return fallback;
  const clean = color.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16);
}

export interface HubDockSpec {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  requiredAngleDeg: number;
}

export interface RegionalContract {
  id: string;
  title: string;
  sourceHub: HubId;
  targetHub: HubId;
  cargoDescription: string;
  rewardProgress: number;
  completed: boolean;
  targetX: number;
  targetY: number;
}

export interface HubData {
  id: HubId;
  name: string;
  badge: string;
  color: string;
  neonColorHex: number;
  locationWorld: { x: number; y: number };
  regionRadius: number;
  specialization: string;
  exclusiveTrailers: TrailerType[];
  garageIds: string[];
  docks: HubDockSpec[];
  progress: number; // 0 to 100
  isDominant: boolean; // true when progress == 100
  missionsCompleted?: number;
  unlockedBiomeTiles: string[];
  unlockedModifier: WeatherModifier;
  description: string;
  contracts: RegionalContract[];
  /** True for custom hubs created in the map editor via hub_sign objects. */
  isCustom?: boolean;
}

export interface HubWorldStats {
  docks: number;
  parkingPads: number;
  garages: number;
}

export class GarageSystem {
  private static instance: GarageSystem;
  private hubs: Record<HubId, HubData>;
  private defaultDocksByHub: Record<string, HubDockSpec[]> = {};
  private initialHubState: Record<string, { progress: number; isDominant: boolean; missionsCompleted: number; contracts: Array<{ id: string; completed: boolean }> }> = {};
  private knownDockLabels = new Map<string, string>();
  private allDocksById = new Map<string, HubDockSpec>();
  private savedHubState: Record<string, { progress: number; isDominant: boolean; missionsCompleted?: number; contracts?: Array<{ id: string; completed: boolean }> }> = {};
  private activeModifier: WeatherModifier = 'clear';
  private listeners: Array<() => void> = [];

  constructor() {
    this.hubs = {
      harbor: {
        id: 'harbor',
        name: 'Porto Comercial',
        badge: 'PORT',
        color: '#06b6d4',
        neonColorHex: 0x06b6d4,
        locationWorld: { x: 1470, y: 1450 },
        regionRadius: 2400,
        specialization: 'Urbano / Portuário (Curto Curso)',
        exclusiveTrailers: ['standard', 'container', 'reefer', 'tanker_milk', 'livestock_equine'],
        garageIds: ['wo_73'],
        docks: [
          { id: 'wo_1', label: 'Cais Porto 1', x: 509, y: 795, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_2', label: 'Cais Porto 2', x: 632, y: 797, width: 102, height: 303, requiredAngleDeg: 0 },
          { id: 'wo_3', label: 'Cais Porto 3', x: 765, y: 798, width: 112, height: 306, requiredAngleDeg: 0 },
          { id: 'wo_4', label: 'Cais Porto 4', x: 897, y: 800, width: 119, height: 309, requiredAngleDeg: 0 },
          { id: 'wo_5', label: 'Cais Porto 5', x: 1022, y: 799, width: 113, height: 308, requiredAngleDeg: 0 },
          { id: 'wo_6', label: 'Cais Porto 6', x: 1306, y: 795, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 100, // Starting dominant hub
        isDominant: true,
        missionsCompleted: 2,
        unlockedBiomeTiles: ['port_crane', 'shipping_container_blue', 'shipping_container_red', 'dock_water_edge'],
        unlockedModifier: 'rain',
        description: 'Terminais de contentores oceânicos, distribuição urbana, frigoríficos e cisternas alimentares.',
        contracts: [
          {
            id: 'harbor_01',
            title: 'Contentor 40ft TEU para o Estaleiro',
            sourceHub: 'harbor',
            targetHub: 'shipyard',
            cargoDescription: 'Contentor marítimo refrigerado.',
            rewardProgress: 50,
            completed: true,
            targetX: 10880,
            targetY: 665,
          },
          {
            id: 'harbor_02',
            title: 'Maquinaria Náutica para a Zona Industrial',
            sourceHub: 'harbor',
            targetHub: 'industrial',
            cargoDescription: 'Gerador a diesel naval de 28 toneladas.',
            rewardProgress: 50,
            completed: true,
            targetX: 12288,
            targetY: 8650,
          },
        ],
      },
      shipyard: {
        id: 'shipyard',
        name: 'Estaleiro Logístico',
        badge: 'SHIP',
        color: '#f97316',
        neonColorHex: 0xf97316,
        locationWorld: { x: 11200, y: 1200 },
        regionRadius: 2400,
        specialization: 'Industrial / Pesado (Médio Curso)',
        exclusiveTrailers: ['long_cargo', 'flatbed_heavy', 'timber', 'tanker_fuel', 'bitrem_lead'],
        garageIds: ['wo_20', 'wo_77', 'wo_81'],
        docks: [
          { id: 'wo_17', label: 'Doca Estaleiro A', x: 10752, y: 665, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_18', label: 'Doca Estaleiro B', x: 10880, y: 665, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_19', label: 'Doca Estaleiro C', x: 11008, y: 665, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 40,
        isDominant: false,
        unlockedBiomeTiles: ['container_stack_high', 'gantry_rail', 'industrial_hazard_stripes'],
        unlockedModifier: 'fog',
        description: 'Pátio industrial de cargas indivisíveis, pás eólicas, pranchas pesadas, madeira e combustível.',
        contracts: [
          {
            id: 'shipyard_01',
            title: 'Vigas Estruturais para Centro Histórico',
            sourceHub: 'shipyard',
            targetHub: 'historic',
            cargoDescription: 'Perfis de aço carbono reforçado.',
            rewardProgress: 60,
            completed: false,
            targetX: 704,
            targetY: 9530,
          },
        ],
      },
      industrial: {
        id: 'industrial',
        name: 'Zona Industrial Sul',
        badge: 'IND',
        color: '#eab308',
        neonColorHex: 0xeab308,
        locationWorld: { x: 11470, y: 8310 },
        regionRadius: 2600,
        specialization: 'Petroquímico / Bitrem & ADR',
        exclusiveTrailers: ['bitrem_lead', 'bitrem_tanker_lead', 'tanker_fuel', 'tanker_hazmat', 'container'],
        garageIds: ['wo_97', 'wo_103', 'wo_94'],
        docks: [
          { id: 'wo_24', label: 'Terminal Sul 1', x: 12160, y: 8650, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_25', label: 'Terminal Sul 2', x: 12288, y: 8650, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_26', label: 'Terminal Sul 3', x: 12416, y: 8650, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 25,
        isDominant: false,
        unlockedBiomeTiles: ['chemical_silo', 'factory_dock', 'overhead_pipe'],
        unlockedModifier: 'night',
        description: 'Complexo petroquímico e silos com bitrens duplos, cisternas ADR e acessos pesados a sul.',
        contracts: [
          {
            id: 'ind_01',
            title: 'Polímeros para o Porto Comercial',
            sourceHub: 'industrial',
            targetHub: 'harbor',
            cargoDescription: 'Cisterna isotérmica pressurizada.',
            rewardProgress: 75,
            completed: false,
            targetX: 765,
            targetY: 798,
          },
        ],
      },
      historic: {
        id: 'historic',
        name: 'Centro Histórico',
        badge: 'HIST',
        color: '#ec4899',
        neonColorHex: 0xec4899,
        locationWorld: { x: 1510, y: 8770 },
        regionRadius: 2600,
        specialization: 'Sensível / Noturno & Transversal',
        exclusiveTrailers: ['fragile_glass', 'tanker_hazmat', 'reefer', 'bitrem_tanker_lead', 'timber'],
        garageIds: ['wo_99', 'wo_100', 'wo_82'],
        docks: [
          { id: 'wo_31', label: 'Doca Histórica 1', x: 576, y: 9530, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_32', label: 'Doca Histórica 2', x: 704, y: 9530, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_33', label: 'Doca Histórica 3', x: 832, y: 9530, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['cobblestone_narrow', 'granite_bollard', 'ancient_archway'],
        unlockedModifier: 'clear',
        description: 'Cais de alta precisão, operações noturnas, vidro óptico sensível e ligação à estrada de terra.',
        contracts: [
          {
            id: 'hist_01',
            title: 'Abastecimento Comercial Noturno',
            sourceHub: 'historic',
            targetHub: 'industrial',
            cargoDescription: 'Paletes mistas e carga sensível em entrega noturna.',
            rewardProgress: 100,
            completed: false,
            targetX: 12160,
            targetY: 8650,
          },
        ],
      },
      serra: {
        id: 'serra',
        name: 'Serra dos Ventos',
        badge: 'SERRA',
        color: '#10b981',
        neonColorHex: 0x10b981,
        locationWorld: { x: -2320, y: -600 },
        regionRadius: 3400,
        specialization: 'Montanha / Parque Eólico & Madeireiros',
        exclusiveTrailers: ['timber', 'long_cargo', 'flatbed_heavy', 'tanker_fuel', 'standard'],
        garageIds: ['wo_310'],
        docks: [
          { id: 'wo_301', label: 'Serraria — Pátio Madeireiro', x: -2520, y: -720, width: 108, height: 280, requiredAngleDeg: 0 },
          { id: 'wo_302', label: 'Parque Eólico — Cume Norte', x: -3500, y: -3050, width: 104, height: 320, requiredAngleDeg: 0 },
          { id: 'wo_303', label: 'Parque Eólico — Subestação', x: -3220, y: -3050, width: 100, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['wind_turbine', 'log_pile', 'rock_outcrop', 'pine_tree'],
        unlockedModifier: 'storm',
        description: 'Expansão montanhosa a noroeste com zona de madeireiros (210 m), curvas em serpentina e parque eólico no cume (640 m).',
        contracts: [
          {
            id: 'serra_01',
            title: 'Extração Florestal para o Porto Comercial',
            sourceHub: 'serra',
            targetHub: 'harbor',
            cargoDescription: 'Toros de pinheiro alpino cortados na serraria da serra.',
            rewardProgress: 50,
            completed: false,
            targetX: 509,
            targetY: 795,
          },
          {
            id: 'serra_02',
            title: 'Pá Eólica 62m para o Parque do Cume',
            sourceHub: 'serra',
            targetHub: 'serra',
            cargoDescription: 'Subida técnica pelas curvas em serpentina até aos 640 m de altitude.',
            rewardProgress: 50,
            completed: false,
            targetX: -3500,
            targetY: -3050,
          },
        ],
      },
      quarry: {
        id: 'quarry',
        name: 'Pedreira Vale da Rocha',
        badge: 'PEDR',
        color: '#f59e0b',
        neonColorHex: 0xf59e0b,
        locationWorld: { x: 57200, y: 6200 },
        regionRadius: 5800,
        specialization: 'Extração a Céu Aberto · Rampas 12% & Basculantes',
        exclusiveTrailers: ['flatbed_heavy', 'long_cargo', 'bitrem_lead', 'tanker_fuel', 'standard'],
        garageIds: ['wo_quarry_garage'],
        docks: [
          { id: 'wo_quarry_dock_1', label: 'Pedreira — Cais Superior', x: 57280, y: 5840, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_quarry_dock_2', label: 'Pedreira — Patamar Sul', x: 59400, y: 7450, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_quarry_dock_3', label: 'Pedreira — Fundo da Cava', x: 61500, y: 6200, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['rock_outcrop', 'silo'],
        unlockedModifier: 'rain',
        description: 'Grande pedreira calcária a céu aberto com cava escavada em socalcos, rampa espiral de 10–15% de inclinação e despacho industrial.',
        contracts: [
          {
            id: 'quarry_01',
            title: 'Brita Calcária para a Zona Industrial',
            sourceHub: 'quarry',
            targetHub: 'industrial',
            cargoDescription: 'Agregados pesados extraídos da cava da pedreira.',
            rewardProgress: 50,
            completed: false,
            targetX: 12288,
            targetY: 8650,
          },
          {
            id: 'quarry_02',
            title: 'Perfuradora de Bancada para o Fundo da Cava',
            sourceHub: 'quarry',
            targetHub: 'quarry',
            cargoDescription: 'Descida técnica pela rampa em espiral até aos 25 m de fundo.',
            rewardProgress: 50,
            completed: false,
            targetX: 61500,
            targetY: 6200,
          },
        ],
      },
      floresta: {
        id: 'floresta',
        name: 'Alto do Pinhal',
        badge: 'PINHO',
        color: '#22c55e',
        neonColorHex: 0x22c55e,
        locationWorld: { x: 48000, y: -13500 },
        regionRadius: 3400,
        specialization: 'Florestal & Mato · Subidas Serpentinas (265 m)',
        exclusiveTrailers: ['timber', 'long_cargo', 'flatbed_heavy', 'tanker_fuel', 'standard', 'livestock_equine'],
        garageIds: ['wo_floresta_garage'],
        docks: [
          { id: 'wo_floresta_dock_1', label: 'Alto do Pinhal — Cais 1', x: 47872, y: -13860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_floresta_dock_2', label: 'Alto do Pinhal — Cais 2', x: 48000, y: -13860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_floresta_dock_3', label: 'Alto do Pinhal — Cais 3', x: 48128, y: -13860, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['log_pile', 'pine_tree'],
        unlockedModifier: 'fog',
        description: 'Planalto florestal no coração do mato a 265 m de altitude, com subidas íngremes e ligação ao Passo Ártico a norte.',
        contracts: [
          {
            id: 'floresta_01',
            title: 'Madeira Serrada para o Porto Comercial',
            sourceHub: 'floresta',
            targetHub: 'harbor',
            cargoDescription: 'Toros de pinheiro bravo em transporte continental.',
            rewardProgress: 50,
            completed: false,
            targetX: 765,
            targetY: 798,
          },
          {
            id: 'floresta_02',
            title: 'Vigas para a Base Ártica',
            sourceHub: 'floresta',
            targetHub: 'arctic',
            cargoDescription: 'Travessia pelo Passo Ártico rumo ao extremo norte.',
            rewardProgress: 50,
            completed: false,
            targetX: 74000,
            targetY: -43360,
          },
        ],
      },
      planalto: {
        id: 'planalto',
        name: 'Miradouro do Planalto',
        badge: 'PLNT',
        color: '#14b8a6',
        neonColorHex: 0x14b8a6,
        locationWorld: { x: 96000, y: 2000 },
        regionRadius: 3600,
        specialization: 'Planalto Oriental · Subidas 14% & Eixo Norte-Sul (395 m)',
        exclusiveTrailers: ['bitrem_lead', 'long_cargo', 'flatbed_heavy', 'tanker_fuel', 'reefer'],
        garageIds: ['wo_planalto_garage'],
        docks: [
          { id: 'wo_planalto_dock_1', label: 'Planalto — Doca 1', x: 95872, y: 1640, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_planalto_dock_2', label: 'Planalto — Doca 2', x: 96000, y: 1640, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_planalto_dock_3', label: 'Planalto — Doca 3', x: 96128, y: 1640, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['wind_turbine', 'rock_outcrop'],
        unlockedModifier: 'storm',
        description: 'Plataforma logística a quase 100 km a leste e 395 m de altitude, ligando o eixo Ártico-Deserto através de serpentinas íngremes.',
        contracts: [
          {
            id: 'planalto_01',
            title: 'Componentes Eólicos para o Planalto',
            sourceHub: 'shipyard',
            targetHub: 'planalto',
            cargoDescription: 'Expedição de 100 km com subida final de 14%.',
            rewardProgress: 50,
            completed: false,
            targetX: 96000,
            targetY: 1640,
          },
          {
            id: 'planalto_02',
            title: 'Comboio Transcontinental para o Oásis',
            sourceHub: 'planalto',
            targetHub: 'desert',
            cargoDescription: 'Descida do maciço oriental até ao deserto profundo a sul.',
            rewardProgress: 50,
            completed: false,
            targetX: 74000,
            targetY: 43640,
          },
        ],
      },
      arctic: {
        id: 'arctic',
        name: 'Base Ártica — Pico Branco',
        badge: 'ÁRTICO',
        color: '#38bdf8',
        neonColorHex: 0x38bdf8,
        locationWorld: { x: 74000, y: -43000 },
        regionRadius: 5000,
        specialization: 'Neve & Estradas de Gelo (Extremo Norte)',
        exclusiveTrailers: ['reefer', 'tanker_fuel', 'timber', 'flatbed_heavy', 'container'],
        garageIds: ['wo_arctic_garage'],
        docks: [
          { id: 'wo_arctic_dock_1', label: 'Base Ártica — Doca 1', x: 73872, y: -43360, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_arctic_dock_2', label: 'Base Ártica — Doca 2', x: 74000, y: -43360, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_arctic_dock_3', label: 'Base Ártica — Doca 3', x: 74128, y: -43360, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['pine_snow', 'arctic_outpost'],
        unlockedModifier: 'storm',
        description: 'Terras Geladas no extremo norte além do mato, com passo alpino nevado e travessia sobre lago gelado que exige correntes.',
        contracts: [
          {
            id: 'arctic_01',
            title: 'Abastecimento Térmico da Base Ártica',
            sourceHub: 'shipyard',
            targetHub: 'arctic',
            cargoDescription: 'Combustível ártico e geradores para o extremo norte.',
            rewardProgress: 50,
            completed: false,
            targetX: 74000,
            targetY: -43360,
          },
          {
            id: 'arctic_02',
            title: 'Expedição Norte-Sul Ártico ao Deserto',
            sourceHub: 'arctic',
            targetHub: 'desert',
            cargoDescription: 'Travessia continental de ponta a ponta pelo mato e pedreira.',
            rewardProgress: 50,
            completed: false,
            targetX: 74000,
            targetY: 43640,
          },
        ],
      },
      desert: {
        id: 'desert',
        name: 'Oásis do Deserto',
        badge: 'DESERTO',
        color: '#f59e0b',
        neonColorHex: 0xf59e0b,
        locationWorld: { x: 74000, y: 44000 },
        regionRadius: 5000,
        specialization: 'Calor Extremo, Dunas & Cânions (Extremo Sul)',
        exclusiveTrailers: ['tanker_fuel', 'tanker_hazmat', 'flatbed_heavy', 'bitrem_lead', 'container'],
        garageIds: ['wo_desert_garage'],
        docks: [
          { id: 'wo_desert_dock_1', label: 'Oásis Sul — Doca 1', x: 73872, y: 43640, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_desert_dock_2', label: 'Oásis Sul — Doca 2', x: 74000, y: 43640, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_desert_dock_3', label: 'Oásis Sul — Doca 3', x: 74128, y: 43640, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['desert_rock_cactus', 'desert_oasis_palms', 'desert_outpost'],
        unlockedModifier: 'clear',
        description: 'Deserto Dourado e Cânion Vermelho no extremo sul após a savana, com calor extremo, areia solta e tempestades de areia.',
        contracts: [
          {
            id: 'desert_01',
            title: 'Cisterna de Água & Gasóleo para o Oásis',
            sourceHub: 'industrial',
            targetHub: 'desert',
            cargoDescription: 'Abastecimento vital através do mato e cânion quente.',
            rewardProgress: 50,
            completed: false,
            targetX: 74000,
            targetY: 43640,
          },
          {
            id: 'desert_02',
            title: 'Minério do Cânion para a Zona Industrial',
            sourceHub: 'desert',
            targetHub: 'industrial',
            cargoDescription: 'Carga pesada sob calor intenso e ventos laterais.',
            rewardProgress: 50,
            completed: false,
            targetX: 12288,
            targetY: 8650,
          },
        ],
      },
      chemical: {
        id: 'chemical',
        name: 'Fábrica Química de Valongo',
        badge: 'QUIM',
        color: '#38bdf8',
        neonColorHex: 0x38bdf8,
        locationWorld: { x: 162000, y: -14500 },
        regionRadius: 4200,
        specialization: 'Complexo Químico & ADR · Reatores, Ácidos & Polímeros',
        exclusiveTrailers: ['tanker_chemical', 'container_hazmat', 'tanker_hazmat', 'silo_bulk', 'tanker_fuel'],
        garageIds: ['wo_chemical_garage'],
        docks: [
          { id: 'wo_chemical_dock_1', label: 'Química — Cais ADR 1', x: 161872, y: -14860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_chemical_dock_2', label: 'Química — Cais ADR 2', x: 162000, y: -14860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_chemical_dock_3', label: 'Química — Cais Reatores', x: 162128, y: -14860, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['chemical_silo', 'overhead_pipe'],
        unlockedModifier: 'fog',
        description: 'Complexo químico de última geração na península nordeste do continente oriental, especializado em reagentes pressurizados e cisternas ADR.',
        contracts: [
          {
            id: 'chem_01',
            title: 'Reagentes para o Terminal da Enseada',
            sourceHub: 'chemical',
            targetHub: 'east_cove',
            cargoDescription: 'Cisterna química criogénica em rota pelas vilas.',
            rewardProgress: 50,
            completed: false,
            targetX: 225000,
            targetY: -5860,
          },
          {
            id: 'chem_02',
            title: 'Polímeros para a Zona Industrial',
            sourceHub: 'chemical',
            targetHub: 'industrial',
            cargoDescription: 'Travessia das pontes orientais em comboio químico.',
            rewardProgress: 50,
            completed: false,
            targetX: 12288,
            targetY: 8650,
          },
        ],
      },
      oilfield: {
        id: 'oilfield',
        name: 'Campos Petrolíferos Leste',
        badge: 'PETR',
        color: '#f97316',
        neonColorHex: 0xf97316,
        locationWorld: { x: 204000, y: 26500 },
        regionRadius: 4600,
        specialization: 'Extração Petrolífera · Crude, Tubagens & Bombas de Extração',
        exclusiveTrailers: ['tanker_crude', 'flatbed_pipes', 'tanker_fuel', 'flatbed_heavy', 'bitrem_tanker_lead'],
        garageIds: ['wo_oilfield_garage'],
        docks: [
          { id: 'wo_oilfield_dock_1', label: 'Poços — Cais Crude 1', x: 203872, y: 26140, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_oilfield_dock_2', label: 'Poços — Cais Crude 2', x: 204000, y: 26140, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_oilfield_dock_3', label: 'Poços — Parque Tubagens', x: 204128, y: 26140, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['silo', 'industrial_hazard_stripes'],
        unlockedModifier: 'night',
        description: 'Vasta bacia petrolífera a sudeste pontilhada por bombas de extração e pistas de terra, abastecendo refinarias e terminais marítimos.',
        contracts: [
          {
            id: 'oil_01',
            title: 'Crude Pesado para a Fábrica Química',
            sourceHub: 'oilfield',
            targetHub: 'chemical',
            cargoDescription: 'Transferência de rama petrolífera atravessando as vilas.',
            rewardProgress: 50,
            completed: false,
            targetX: 162000,
            targetY: -14860,
          },
          {
            id: 'oil_02',
            title: 'Tubagem de Perfuração para a Enseada',
            sourceHub: 'oilfield',
            targetHub: 'east_cove',
            cargoDescription: 'Prancha com condutas de aço pela estrada costeira.',
            rewardProgress: 50,
            completed: false,
            targetX: 225000,
            targetY: -5860,
          },
        ],
      },
      east_cove: {
        id: 'east_cove',
        name: 'Terminal da Enseada Leste',
        badge: 'ENS',
        color: '#22d3ee',
        neonColorHex: 0x22d3ee,
        locationWorld: { x: 225000, y: -5500 },
        regionRadius: 4200,
        specialization: 'Terminal Oceânico Leste · Exportação Química & Granéis',
        exclusiveTrailers: ['container_hazmat', 'tanker_chemical', 'tanker_crude', 'flatbed_pipes', 'container'],
        garageIds: ['wo_east_cove_garage'],
        docks: [
          { id: 'wo_east_cove_dock_1', label: 'Enseada Leste — Cais 1', x: 224872, y: -5860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_east_cove_dock_2', label: 'Enseada Leste — Cais 2', x: 225000, y: -5860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_east_cove_dock_3', label: 'Enseada Leste — Cais 3', x: 225128, y: -5860, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['port_crane', 'dock_water_edge'],
        unlockedModifier: 'rain',
        description: 'Terminal portuário no cabo mais oriental do continente, recebendo mercadorias químicas e petrolíferas para exportação marítima.',
        contracts: [
          {
            id: 'ecove_01',
            title: 'Contentores ADR para a Ribeira',
            sourceHub: 'east_cove',
            targetHub: 'ribeira',
            cargoDescription: 'Distribuição técnica pela serra leste sem atalhos.',
            rewardProgress: 100,
            completed: false,
            targetX: 178000,
            targetY: 3140,
          },
        ],
      },
      ribeira: {
        id: 'ribeira',
        name: 'Entreposto da Ribeira',
        badge: 'RIB',
        color: '#84cc16',
        neonColorHex: 0x84cc16,
        locationWorld: { x: 178000, y: 3500 },
        regionRadius: 4000,
        specialization: 'Entreposto Central Leste · Silos Agrícolas & Distribuição Urbana',
        exclusiveTrailers: ['silo_bulk', 'standard', 'reefer', 'flatbed_pipes', 'tanker_milk', 'livestock_cattle', 'livestock_equine'],
        garageIds: ['wo_ribeira_garage'],
        docks: [
          { id: 'wo_ribeira_dock_1', label: 'Ribeira — Cais 1', x: 177872, y: 3140, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_ribeira_dock_2', label: 'Ribeira — Cais 2', x: 178000, y: 3140, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_ribeira_dock_3', label: 'Ribeira — Cais 3', x: 178128, y: 3140, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['silo', 'farm_crops'],
        unlockedModifier: 'clear',
        description: 'Nó logístico agrícola e comercial no coração da região leste, articulando rotas pelas pequenas vilas de passagem obrigatória.',
        contracts: [
          {
            id: 'rib_01',
            title: 'Silo a Granel para o Porto Comercial',
            sourceHub: 'ribeira',
            targetHub: 'harbor',
            cargoDescription: 'Cereal e farinha industrial cruzando o continente.',
            rewardProgress: 100,
            completed: false,
            targetX: 765,
            targetY: 798,
          },
        ],
      },
      cordilheira: {
        id: 'cordilheira',
        name: 'Observatório da Cordilheira Norte',
        badge: 'CORD',
        color: '#818cf8',
        neonColorHex: 0x818cf8,
        locationWorld: { x: 80500, y: -96500 },
        regionRadius: 4600,
        specialization: 'Alta Montanha & Serpentine Alpina (Extremo Norte)',
        exclusiveTrailers: ['tanker_fuel', 'long_cargo', 'flatbed_heavy', 'reefer', 'bitrem_lead'],
        garageIds: ['wo_cordilheira_garage'],
        docks: [
          { id: 'wo_cordilheira_dock_1', label: 'Cordilheira Norte — Doca 1', x: 80372, y: -96860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_cordilheira_dock_2', label: 'Cordilheira Norte — Doca 2', x: 80500, y: -96860, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_cordilheira_dock_3', label: 'Cordilheira Norte — Doca 3', x: 80628, y: -96860, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['pine_snow', 'arctic_outpost'],
        unlockedModifier: 'storm',
        description: 'Continente alpino muito montanhoso ligado a norte da tundra, alcançado por ganchos serpenteantes até ao observatório de alta altitude.',
        contracts: [
          {
            id: 'cord_01',
            title: 'Cisterna Invernal — Base Ártica à Cordilheira',
            sourceHub: 'arctic',
            targetHub: 'cordilheira',
            cargoDescription: 'Subida pelos ganchos alpinos com gasóleo polar para o observatório.',
            rewardProgress: 50,
            completed: false,
            targetX: 80500,
            targetY: -96860,
          },
          {
            id: 'cord_02',
            title: 'Equipamento de Radar — Cordilheira ao Estaleiro',
            sourceHub: 'cordilheira',
            targetHub: 'shipyard',
            cargoDescription: 'Descida técnica da cordilheira norte até ao estaleiro marítimo.',
            rewardProgress: 50,
            completed: false,
            targetX: 10880,
            targetY: 665,
          },
        ],
      },
      savana_rancho: {
        id: 'savana_rancho',
        name: 'Rancho Pecuário da Savana',
        badge: 'SAV',
        color: '#f59e0b',
        neonColorHex: 0xf59e0b,
        locationWorld: { x: 174000, y: -68000 },
        regionRadius: 4400,
        specialization: 'Pecuária & Logística de Savana · Gado Bovino & Forragem',
        exclusiveTrailers: ['livestock_cattle', 'livestock_equine', 'silo_bulk', 'tanker_milk', 'standard'],
        garageIds: ['wo_savana_rancho_garage'],
        docks: [
          { id: 'wo_savana_rancho_dock_1', label: 'Rancho Savana — Cais Boiadeiro 1', x: 173872, y: -68360, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_savana_rancho_dock_2', label: 'Rancho Savana — Cais Boiadeiro 2', x: 174000, y: -68360, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_savana_rancho_dock_3', label: 'Rancho Savana — Cais Forragem', x: 174128, y: -68360, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['farm_pasture', 'silo'],
        unlockedModifier: 'clear',
        description: 'Grande rancho pecuário nas planícies douradas da Savana Norte, especializado no embarque de gado bovino em boiadeiros de dois pisos e abastecimento rural.',
        contracts: [
          {
            id: 'sav_rancho_01',
            title: 'Transporte Bovino — Rancho à Reserva Savana',
            sourceHub: 'savana_rancho',
            targetHub: 'savana_reserva',
            cargoDescription: 'Transferência de manada pela pista da Lagoa das Acácias.',
            rewardProgress: 50,
            completed: false,
            targetX: 212000,
            targetY: -92360,
          },
          {
            id: 'sav_rancho_02',
            title: 'Exportação Pecuária — Rancho ao Entreposto da Ribeira',
            sourceHub: 'savana_rancho',
            targetHub: 'ribeira',
            cargoDescription: 'Travessia sul pela Vila da Acácia e ponte da savana.',
            rewardProgress: 50,
            completed: false,
            targetX: 178000,
            targetY: 3140,
          },
        ],
      },
      savana_reserva: {
        id: 'savana_reserva',
        name: 'Entreposto Savana Norte / Reserva',
        badge: 'RESV',
        color: '#84cc16',
        neonColorHex: 0x84cc16,
        locationWorld: { x: 212000, y: -92000 },
        regionRadius: 4400,
        specialization: 'Reserva Ecológica & Fauna · Transporte Equestre, Água & Safari',
        exclusiveTrailers: ['livestock_equine', 'livestock_cattle', 'reefer', 'tanker_milk', 'flatbed_heavy'],
        garageIds: ['wo_savana_reserva_garage'],
        docks: [
          { id: 'wo_savana_reserva_dock_1', label: 'Reserva Savana — Cais Fauna 1', x: 211872, y: -92360, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_savana_reserva_dock_2', label: 'Reserva Savana — Cais Equestre 2', x: 212000, y: -92360, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_savana_reserva_dock_3', label: 'Reserva Savana — Cais Apoio 3', x: 212128, y: -92360, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['rock_outcrop', 'farm_pasture'],
        unlockedModifier: 'clear',
        description: 'Entreposto de conservação ambiental entre afloramentos rochosos de savana e palmeiras, focado no transporte delicado de cavalos, fauna e água potável.',
        contracts: [
          {
            id: 'sav_resv_01',
            title: 'Transporte Equestre — Reserva ao Porto Comercial',
            sourceHub: 'savana_reserva',
            targetHub: 'harbor',
            cargoDescription: 'Expedição de longo curso com condução suave de animais.',
            rewardProgress: 50,
            completed: false,
            targetX: 765,
            targetY: 798,
          },
          {
            id: 'sav_resv_02',
            title: 'Vacinas & Frio — Fábrica Química à Reserva',
            sourceHub: 'chemical',
            targetHub: 'savana_reserva',
            cargoDescription: 'Suprimento médico-veterinário pela Savana Norte.',
            rewardProgress: 50,
            completed: false,
            targetX: 212000,
            targetY: -92360,
          },
        ],
      },
      island_atlantic: {
        id: 'island_atlantic',
        name: 'Ilha Atlântica',
        badge: 'ATLÂNTICA',
        color: '#10b981',
        neonColorHex: 0x10b981,
        locationWorld: { x: -1240, y: 14780 },
        regionRadius: 2600,
        specialization: 'Ilha Oceânica · Abastecimento & Farol (Ferry)',
        exclusiveTrailers: ['standard', 'container', 'reefer', 'tanker_milk', 'fragile_glass'],
        garageIds: ['wo_island_garage'],
        docks: [
          { id: 'wo_island_dock_1', label: 'Ilha Atlântica — Cais 1', x: -1368, y: 14780, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_island_dock_2', label: 'Ilha Atlântica — Cais 2', x: -1240, y: 14780, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_island_dock_3', label: 'Ilha Atlântica — Cais 3', x: -1112, y: 14780, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['port_crane', 'dock_water_edge'],
        unlockedModifier: 'rain',
        description: 'Ilha costeira do Farol no Oceano Sudoeste, acessível exclusivamente por Ferry Ro-Ro.',
        contracts: [
          {
            id: 'isl_atl_01',
            title: 'Abastecimento do Farol da Ilha Atlântica',
            sourceHub: 'harbor',
            targetHub: 'island_atlantic',
            cargoDescription: 'Contentores e mantimentos transportados por ferry.',
            rewardProgress: 100,
            completed: false,
            targetX: -1240,
            targetY: 14780,
          },
        ],
      },
      island_frost: {
        id: 'island_frost',
        name: 'Ilha Glacial',
        badge: 'GLACIAL',
        color: '#7dd3fc',
        neonColorHex: 0x7dd3fc,
        locationWorld: { x: 8900, y: -9600 },
        regionRadius: 4600,
        specialization: 'Mega-Ilha Polar · Neve, Lago Gelado & Correntes (Ferry)',
        exclusiveTrailers: ['reefer', 'tanker_fuel', 'timber', 'flatbed_heavy', 'container', 'bitrem_lead'],
        garageIds: ['wo_isl_frost_garage'],
        docks: [
          { id: 'wo_isl_frost_dock_1', label: 'Ilha Glacial — Doca Polar 1', x: 8772, y: -9620, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_frost_dock_2', label: 'Ilha Glacial — Doca Polar 2', x: 8900, y: -9620, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_frost_dock_3', label: 'Ilha Glacial — Doca Polar 3', x: 9028, y: -9620, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['pine_snow', 'arctic_outpost'],
        unlockedModifier: 'storm',
        description: 'Grande ilha polar a norte com estradas de neve compacta, lago gelado atravessável e estação científica.',
        contracts: [
          {
            id: 'isl_frost_01',
            title: 'Expedição Polar da Ilha Glacial',
            sourceHub: 'shipyard',
            targetHub: 'island_frost',
            cargoDescription: 'Combustível ártico e equipamento científico via ferry norte.',
            rewardProgress: 100,
            completed: false,
            targetX: 8900,
            targetY: -9620,
          },
        ],
      },
      island_dunes: {
        id: 'island_dunes',
        name: 'Ilha do Saara',
        badge: 'SAARA',
        color: '#fbbf24',
        neonColorHex: 0xfbbf24,
        locationWorld: { x: 23500, y: 20600 },
        regionRadius: 4600,
        specialization: 'Mega-Ilha Desértica · Dunas, Cânion & Oásis (Ferry)',
        exclusiveTrailers: ['tanker_fuel', 'tanker_hazmat', 'flatbed_heavy', 'bitrem_lead', 'container', 'bitrem_tanker_lead'],
        garageIds: ['wo_isl_dunes_garage'],
        docks: [
          { id: 'wo_isl_dunes_dock_1', label: 'Ilha do Saara — Doca Dunas 1', x: 23372, y: 20620, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_dunes_dock_2', label: 'Ilha do Saara — Doca Dunas 2', x: 23500, y: 20620, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_dunes_dock_3', label: 'Ilha do Saara — Doca Dunas 3', x: 23628, y: 20620, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['desert_rock_cactus', 'desert_oasis_palms', 'desert_outpost'],
        unlockedModifier: 'clear',
        description: 'Vasta ilha desértica no oceano sudeste com dunas douradas, mesas de cânion vermelho, oásis e calor extremo.',
        contracts: [
          {
            id: 'isl_dunes_01',
            title: 'Comboio de Cisternas — Ilha do Saara',
            sourceHub: 'desert',
            targetHub: 'island_dunes',
            cargoDescription: 'Água dessalinizada e gasóleo para a refinaria insular.',
            rewardProgress: 100,
            completed: false,
            targetX: 23500,
            targetY: 20620,
          },
        ],
      },
      island_emerald: {
        id: 'island_emerald',
        name: 'Ilha Esmeralda',
        badge: 'ESMERALDA',
        color: '#34d399',
        neonColorHex: 0x34d399,
        locationWorld: { x: -8550, y: 4900 },
        regionRadius: 4600,
        specialization: 'Mega-Ilha Florestal · Serra, Madeireiros & Eólicas (Ferry)',
        exclusiveTrailers: ['timber', 'long_cargo', 'flatbed_heavy', 'standard', 'reefer', 'bitrem_lead'],
        garageIds: ['wo_isl_emerald_garage'],
        docks: [
          { id: 'wo_isl_emerald_dock_1', label: 'Ilha Esmeralda — Doca 1', x: -8678, y: 4920, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_emerald_dock_2', label: 'Ilha Esmeralda — Doca 2', x: -8550, y: 4920, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_emerald_dock_3', label: 'Ilha Esmeralda — Doca 3', x: -8422, y: 4920, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['wind_turbine', 'log_pile', 'pine_tree'],
        unlockedModifier: 'fog',
        description: 'Grande ilha atlântica de florestas densas, serras costeiras, trilhos de terra batida e parque eólico.',
        contracts: [
          {
            id: 'isl_emerald_01',
            title: 'Extração Madeireira da Ilha Esmeralda',
            sourceHub: 'serra',
            targetHub: 'island_emerald',
            cargoDescription: 'Maquinaria florestal e toros para exportação marítima.',
            rewardProgress: 100,
            completed: false,
            targetX: -8550,
            targetY: 4920,
          },
        ],
      },
      island_south: {
        id: 'island_south',
        name: 'Ilha Sul',
        badge: 'ILHA SUL',
        color: '#a78bfa',
        neonColorHex: 0xa78bfa,
        locationWorld: { x: 6300, y: 23600 },
        regionRadius: 4600,
        specialization: 'Mega-Ilha Austral · Porto, Indústria & Vale Agrícola (Ferry)',
        exclusiveTrailers: ['container', 'bitrem_lead', 'tanker_milk', 'fragile_glass', 'tanker_hazmat', 'standard'],
        garageIds: ['wo_isl_south_garage'],
        docks: [
          { id: 'wo_isl_south_dock_1', label: 'Ilha Sul — Terminal 1', x: 6172, y: 23620, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_south_dock_2', label: 'Ilha Sul — Terminal 2', x: 6300, y: 23620, width: 112, height: 300, requiredAngleDeg: 0 },
          { id: 'wo_isl_south_dock_3', label: 'Ilha Sul — Terminal 3', x: 6428, y: 23620, width: 112, height: 300, requiredAngleDeg: 0 },
        ],
        progress: 0,
        isDominant: false,
        unlockedBiomeTiles: ['port_crane', 'factory_dock', 'chemical_silo'],
        unlockedModifier: 'clear',
        description: 'Grande ilha do Arquipélago Sul com porto de águas profundas, avenida urbana, polo industrial e vale agrícola.',
        contracts: [
          {
            id: 'isl_south_01',
            title: 'Contentores Expressos para a Ilha Sul',
            sourceHub: 'industrial',
            targetHub: 'island_south',
            cargoDescription: 'Logística intermodal via Shuttle Sul de Downtown.',
            rewardProgress: 100,
            completed: false,
            targetX: 6300,
            targetY: 23620,
          },
        ],
      },
    };

    // Preserve official dock metadata & initial hub progression before any saved progress overrides it
    for (const hub of Object.values(this.hubs)) {
      if (typeof hub.missionsCompleted !== 'number') {
        hub.missionsCompleted = 0;
      }
      this.defaultDocksByHub[hub.id] = hub.docks.map((d) => ({ ...d }));
      this.initialHubState[hub.id] = {
        progress: hub.progress,
        isDominant: hub.isDominant,
        missionsCompleted: hub.missionsCompleted,
        contracts: hub.contracts.map((c) => ({ id: c.id, completed: c.completed })),
      };
      for (const d of hub.docks) {
        this.knownDockLabels.set(d.id, d.label);
        this.allDocksById.set(d.id, { ...d });
      }
    }
    const defaultTownDocks: HubDockSpec[] = [
      { id: 'wo_town_ponte_dock', label: 'Vila da Ponte — Baía Urbana', x: 141760, y: 2520, width: 112, height: 300, requiredAngleDeg: 0 },
      { id: 'wo_town_pinhal_dock', label: 'Vila do Pinhal Norte — Baía Urbana', x: 152740, y: -11020, width: 112, height: 300, requiredAngleDeg: 0 },
      { id: 'wo_town_vcentral_dock', label: 'Vila Central da Ribeira — Baía Urbana', x: 170260, y: 4020, width: 112, height: 300, requiredAngleDeg: 0 },
      { id: 'wo_town_serraleste_dock', label: 'Aldeia da Serra Leste — Baía Urbana', x: 197740, y: -3020, width: 112, height: 300, requiredAngleDeg: 0 },
      { id: 'wo_town_pocos_dock', label: 'Vila dos Poços — Baía Urbana', x: 186260, y: 22020, width: 112, height: 300, requiredAngleDeg: 0 },
      { id: 'wo_town_acacia_dock', label: 'Vila da Acácia — Baía Urbana', x: 184260, y: -52340, width: 112, height: 300, requiredAngleDeg: 0 },
    ];
    for (const td of defaultTownDocks) {
      this.knownDockLabels.set(td.id, td.label);
      this.allDocksById.set(td.id, { ...td });
    }

    this.loadProgress();
  }

  public static getInstance(): GarageSystem {
    if (!GarageSystem.instance) {
      GarageSystem.instance = new GarageSystem();
    }
    return GarageSystem.instance;
  }

  public getHubs(): HubData[] {
    return Object.values(this.hubs);
  }

  public getHub(id: HubId): HubData {
    return this.hubs[id] ?? this.hubs['harbor'] ?? Object.values(this.hubs)[0];
  }

  public hasHub(id: HubId): boolean {
    return id in this.hubs;
  }

  /**
   * Synchronizes all hubs (positions, metadata, newly added custom hubs, removed custom hubs,
   * and dynamically associated docks/garages) from the editable `hub_sign` objects in WorldObjects.
   */
  public syncFromWorld(objects: WorldObjects): void {
    const signs = objects.hubSigns;
    if (signs.length > 0) {
      const seenIds = new Set<string>();
      for (const sign of signs) {
        const rawId = typeof sign.params?.hubId === 'string' && sign.params.hubId.trim().length > 0
          ? sign.params.hubId.trim()
          : sign.id;
        // Defensive collision guard if two signs share the same hubId
        let hubId = rawId;
        if (seenIds.has(hubId)) {
          hubId = `${rawId}_${sign.id}`;
        }
        seenIds.add(hubId);

        const existing = this.hubs[hubId];
        const color =
          typeof sign.params?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(sign.params.color.trim())
            ? sign.params.color.trim()
            : existing?.color ?? '#38bdf8';
        const neonColorHex = parseHexColor(color, existing?.neonColorHex ?? 0x38bdf8);
        const name =
          typeof sign.params?.name === 'string' && sign.params.name.trim().length > 0
            ? sign.params.name.trim()
            : existing?.name ?? 'Novo HUB';
        const badge =
          typeof sign.params?.badge === 'string' && sign.params.badge.trim().length > 0
            ? sign.params.badge.trim().toUpperCase().slice(0, 8)
            : existing?.badge ?? 'HUB';
        const regionRadius = Math.max(
          400,
          Math.min(8000, Math.round(Number(sign.params?.regionRadius) || existing?.regionRadius || 2200)),
        );
        const specialization =
          typeof sign.params?.specialization === 'string' && sign.params.specialization.trim().length > 0
            ? sign.params.specialization.trim()
            : existing?.specialization ?? 'HUB Personalizado (Editor)';
        const description =
          typeof sign.params?.description === 'string' && sign.params.description.trim().length > 0
            ? sign.params.description.trim()
            : existing?.description ?? 'HUB criado no editor de mapas. Associe docas, baías e oficinas nas proximidades.';

        if (existing) {
          existing.name = name;
          existing.badge = badge;
          existing.color = color;
          existing.neonColorHex = neonColorHex;
          existing.locationWorld = { x: Math.round(sign.x), y: Math.round(sign.y) };
          existing.regionRadius = regionRadius;
          existing.specialization = specialization;
          existing.description = description;
        } else {
          const saved = this.savedHubState[hubId];
          this.hubs[hubId] = {
            id: hubId,
            name,
            badge,
            color,
            neonColorHex,
            locationWorld: { x: Math.round(sign.x), y: Math.round(sign.y) },
            regionRadius,
            specialization,
            exclusiveTrailers: ['standard', 'container', 'reefer'],
            garageIds: [],
            docks: [],
            progress: saved?.progress ?? 0,
            isDominant: saved?.isDominant ?? false,
            missionsCompleted: saved?.missionsCompleted ?? 0,
            unlockedBiomeTiles: [],
            unlockedModifier: 'clear',
            description,
            contracts: [],
            isCustom: !OFFICIAL_HUB_SET.has(hubId),
          };
        }
      }

      // Remove deleted custom hubs (keep the 5 official hubs registered so Career saves never break)
      for (const id of Object.keys(this.hubs)) {
        if (!OFFICIAL_HUB_SET.has(id) && !seenIds.has(id)) {
          delete this.hubs[id];
        }
      }
    }

    // Dynamically bind docks & garages to their nearest qualifying hub (within regionRadius)
    const allHubs = Object.values(this.hubs);
    const docksByHub = new Map<string, HubDockSpec[]>();
    const garagesByHub = new Map<string, string[]>();
    for (const hub of allHubs) {
      docksByHub.set(hub.id, []);
      garagesByHub.set(hub.id, []);
    }

    for (const o of objects.objects) {
      if (o.type !== 'dock') continue;
      let bestHub: HubData | null = null;
      let bestDist = Infinity;
      for (const hub of allHubs) {
        const d = Math.hypot(o.x - hub.locationWorld.x, o.y - hub.locationWorld.y);
        if (d <= hub.regionRadius && d < bestDist) {
          bestDist = d;
          bestHub = hub;
        }
      }
      const paramLabel = typeof o.params?.label === 'string' && o.params.label.trim().length > 0 ? o.params.label.trim() : null;
      const spec: HubDockSpec = {
        id: o.id,
        label: paramLabel ?? this.knownDockLabels.get(o.id) ?? (bestHub ? `Doca ${bestHub.badge}` : 'Baía de Entrega'),
        x: Math.round(o.x),
        y: Math.round(o.y),
        width: Math.round(o.w),
        height: Math.round(o.h),
        requiredAngleDeg: Math.round(((o.angle || 0) * 180) / Math.PI),
      };
      this.allDocksById.set(o.id, spec);
      if (bestHub) {
        const list = docksByHub.get(bestHub.id)!;
        if (!paramLabel && !this.knownDockLabels.has(o.id)) {
          spec.label = `Doca ${bestHub.badge} ${list.length + 1}`;
        }
        list.push(spec);
      }
    }

    for (const bay of objects.repairBays) {
      if (bay.isBaseGarage) continue;
      let bestHub: HubData | null = null;
      let bestDist = Infinity;
      for (const hub of allHubs) {
        const d = Math.hypot(bay.x - hub.locationWorld.x, bay.y - hub.locationWorld.y);
        if (d <= hub.regionRadius && d < bestDist) {
          bestDist = d;
          bestHub = hub;
        }
      }
      if (bestHub) {
        const gList = garagesByHub.get(bestHub.id)!;
        if (!gList.includes(bay.garageId)) gList.push(bay.garageId);
      }
    }

    for (const hub of allHubs) {
      hub.docks = docksByHub.get(hub.id) ?? [];
      hub.garageIds = garagesByHub.get(hub.id) ?? [];
    }

    ReputationSystem.getInstance().ensureHubIds(Object.keys(this.hubs));
    this.notify();
  }

  /** Live counts of docks, universal parking pads, and repair garages inside a hub's region. */
  public getHubStats(hubId: HubId, objects: WorldObjects): HubWorldStats {
    const hub = this.hubs[hubId];
    if (!hub) return { docks: 0, parkingPads: 0, garages: 0 };
    const allHubs = Object.values(this.hubs);
    let parkingPads = 0;
    for (const pad of objects.parkingPads) {
      let bestHub: HubData | null = null;
      let bestDist = Infinity;
      for (const h of allHubs) {
        const d = Math.hypot(pad.x - h.locationWorld.x, pad.y - h.locationWorld.y);
        if (d <= h.regionRadius && d < bestDist) {
          bestDist = d;
          bestHub = h;
        }
      }
      if (bestHub?.id === hubId) parkingPads++;
    }
    return {
      docks: hub.docks.length,
      parkingPads,
      garages: hub.garageIds.length,
    };
  }

  /** Resolves the nearest hub to any world position (used by workshops, parked trucks, and telemetry). */
  public findHubForPosition(x: number, y: number): HubId {
    let bestId: HubId = 'harbor';
    let bestDist = Infinity;
    for (const hub of Object.values(this.hubs)) {
      const d = Math.hypot(x - hub.locationWorld.x, y - hub.locationWorld.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = hub.id;
      }
    }
    return bestId;
  }

  /** Returns the primary delivery dock spec for a hub (or index modulo available docks, with safe fallback). */
  public getHubDock(id: HubId, index: number = 0): HubDockSpec {
    const hub = this.getHub(id);
    const docks = hub.docks.length > 0 ? hub.docks : (this.defaultDocksByHub[hub.id] ?? []);
    if (docks.length > 0) {
      return docks[Math.abs(index) % docks.length];
    }
    return {
      id: `${hub.id}_virtual_dock`,
      label: `Zona ${hub.name}`,
      x: hub.locationWorld.x,
      y: hub.locationWorld.y,
      width: 112,
      height: 300,
      requiredAngleDeg: 0,
    };
  }

  /** Resolves the freshest live world geometry for a hub dock (tracks editor edits or world reloads). */
  public resolveLiveDock(hubId: HubId, dockId: string | undefined, fallbackIndex: number = 0, fallback?: HubDockSpec): HubDockSpec {
    const hub = this.getHub(hubId);
    if (dockId) {
      const exact = hub.docks.find((d) => d.id === dockId);
      if (exact) return exact;
      for (const h of Object.values(this.hubs)) {
        const match = h.docks.find((d) => d.id === dockId);
        if (match) return match;
      }
      const globalDock = this.allDocksById.get(dockId);
      if (globalDock) return globalDock;
    }
    if (hub.docks.length > 0) {
      return hub.docks[Math.abs(fallbackIndex) % hub.docks.length];
    }
    return fallback ?? this.getHubDock(hubId, fallbackIndex);
  }

  /** Convenience delegate to ReputationSystem for current reputation in a hub. */
  public getHubReputation(id: HubId): number {
    return ReputationSystem.getInstance().getHubReputation(id);
  }

  /** Returns true when a hub has reached 100% dominance (or 1000+ Career reputation). */
  public isHubDominated(hubId: HubId): boolean {
    const hub = this.hubs[hubId];
    if (!hub) return false;
    if (hub.isDominant || hub.progress >= 100) return true;
    const repSys = ReputationSystem.getInstance();
    return !repSys.isSandbox() && repSys.getHubReputation(hubId) >= HUB_DOMINANCE_REP_TARGET;
  }

  /** Freight payout multiplier for missions originating at `originHub` (+15% when dominated). */
  public getMissionPayoutMultiplier(originHub: HubId): number {
    return this.isHubDominated(originHub) ? 1 + HUB_DOMINANCE_FREIGHT_BONUS : 1.0;
  }

  /** Workshop repair discount rate for garages inside `hubId` (-25% when dominated in Career). */
  public getRepairDiscountRate(hubId: HubId): number {
    if (ReputationSystem.getInstance().isSandbox()) return 0;
    return this.isHubDominated(hubId) ? HUB_DOMINANCE_REPAIR_DISCOUNT : 0;
  }

  /** Fuel station discount rate for pumps inside `hubId` (-20% when dominated in Career). */
  public getFuelDiscountRate(hubId: HubId): number {
    if (ReputationSystem.getInstance().isSandbox()) return 0;
    return this.isHubDominated(hubId) ? HUB_DOMINANCE_FUEL_DISCOUNT : 0;
  }

  /**
   * Advances real regional dominance when completing an actual driving mission in Career mode.
   * Returns any HUB IDs that transitioned to dominated (100%) on this delivery.
   */
  public recordMissionProgress(
    originHub: HubId,
    targetHub: HubId,
    reputationAwarded: number,
  ): HubId[] {
    const repSys = ReputationSystem.getInstance();
    if (repSys.isSandbox()) return [];

    const newlyDominated: HubId[] = [];
    const originGain = Math.max(12, Math.round((Math.max(0, reputationAwarded) / HUB_DOMINANCE_REP_TARGET) * 100));

    const applyToHub = (hubId: HubId, gainPct: number) => {
      const hub = this.hubs[hubId];
      if (!hub) return;
      const wasDominant = this.isHubDominated(hubId);
      hub.missionsCompleted = (hub.missionsCompleted ?? 0) + 1;
      const repReached = repSys.getHubReputation(hubId) >= HUB_DOMINANCE_REP_TARGET;
      hub.progress = repReached ? 100 : Math.min(100, hub.progress + gainPct);
      if (hub.progress >= 100 || repReached) {
        hub.progress = 100;
        hub.isDominant = true;
        hub.contracts.forEach((c) => {
          c.completed = true;
        });
      }
      if (!wasDominant && hub.isDominant) {
        newlyDominated.push(hubId);
      }
    };

    applyToHub(originHub, originGain);
    if (targetHub && targetHub !== originHub) {
      applyToHub(targetHub, Math.max(6, Math.round(originGain * 0.5)));
    }

    this.saveProgress();
    this.notify();
    return newlyDominated;
  }

  public completeContract(contractId: string) {
    for (const hub of Object.values(this.hubs)) {
      const contract = hub.contracts.find((c) => c.id === contractId);
      if (contract && !contract.completed) {
        contract.completed = true;
        this.addProgress(hub.id, contract.rewardProgress);
        break;
      }
    }
  }

  public addProgress(hubId: HubId, amount: number) {
    const hub = this.hubs[hubId];
    if (!hub) return;

    hub.progress = Math.min(100, hub.progress + amount);
    if (hub.progress >= 100) {
      hub.isDominant = true;
    }
    this.saveProgress();
    this.notify();
  }

  public getUnlockedModifiers(): WeatherModifier[] {
    if (ReputationSystem.getInstance().isSandbox()) {
      return ['clear', 'rain', 'fog', 'storm', 'night'];
    }
    const modifiers: WeatherModifier[] = ['clear'];
    const repSys = ReputationSystem.getInstance();
    for (const hub of Object.values(this.hubs)) {
      const dominantByRep = repSys.getHubReputation(hub.id) >= HUB_DOMINANCE_REP_TARGET;
      if ((hub.isDominant || dominantByRep) && hub.unlockedModifier !== 'clear') {
        if (!modifiers.includes(hub.unlockedModifier)) {
          modifiers.push(hub.unlockedModifier);
        }
      }
    }
    return modifiers;
  }

  public setActiveModifier(modifier: WeatherModifier) {
    this.activeModifier = modifier;
    this.notify();
  }

  public getActiveModifier(): WeatherModifier {
    return this.activeModifier;
  }

  public getSurfaceGrip(): number {
    switch (this.activeModifier) {
      case 'storm':
        return 0.40; // Heavy storm downpour & standing water!
      case 'rain':
        return 0.45; // Wet slippery surface!
      case 'fog':
        return 0.85;
      case 'night':
        return 0.95;
      case 'clear':
      default:
        return 1.0;
    }
  }

  public dominateAllHubs() {
    for (const hub of Object.values(this.hubs)) {
      hub.progress = 100;
      hub.isDominant = true;
      hub.contracts.forEach((c) => (c.completed = true));
    }
    this.saveProgress();
    this.notify();
  }

  public resetAllHubs() {
    for (const hub of Object.values(this.hubs)) {
      const initial = this.initialHubState[hub.id];
      if (initial) {
        hub.progress = initial.progress;
        hub.isDominant = initial.isDominant;
        hub.missionsCompleted = initial.missionsCompleted;
        for (const c of hub.contracts) {
          const orig = initial.contracts.find((ic) => ic.id === c.id);
          c.completed = orig ? orig.completed : false;
        }
      } else {
        hub.progress = 0;
        hub.isDominant = false;
        hub.missionsCompleted = 0;
        hub.contracts.forEach((c) => (c.completed = false));
      }
    }
    this.saveProgress();
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }

  private saveProgress() {
    const merged: Record<string, any> = { ...this.savedHubState };
    for (const [k, v] of Object.entries(this.hubs)) {
      merged[k] = {
        progress: v.progress,
        isDominant: v.isDominant,
        missionsCompleted: v.missionsCompleted ?? 0,
        contracts: v.contracts.map((c) => ({ id: c.id, completed: c.completed })),
      };
    }
    this.savedHubState = merged;
    SaveManager.writeJson(SAVE_KEYS.garages, { hubs: merged });
  }

  private loadProgress() {
    try {
      const state = SaveManager.readJson<{ hubs?: unknown }>(SAVE_KEYS.garages);
      if (!state || typeof state !== 'object' || !state.hubs || typeof state.hubs !== 'object' || Array.isArray(state.hubs)) {
        return;
      }
      const sanitizedSaved: Record<string, { progress: number; isDominant: boolean; missionsCompleted: number; contracts: Array<{ id: string; completed: boolean }> }> = {};
      for (const [k, rawVal] of Object.entries(state.hubs as Record<string, unknown>)) {
        if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) continue;
        const v = rawVal as Record<string, unknown>;
        const rawProgress = Number(v.progress);
        const progress = Number.isFinite(rawProgress) ? Math.max(0, Math.min(100, rawProgress)) : 0;
        const isDominant = typeof v.isDominant === 'boolean' ? v.isDominant : progress >= 100;
        const rawMissions = Number(v.missionsCompleted);
        const missionsCompleted = Number.isFinite(rawMissions) ? Math.max(0, Math.round(rawMissions)) : 0;
        const contracts: Array<{ id: string; completed: boolean }> = Array.isArray(v.contracts)
          ? v.contracts
              .filter((c): c is { id: string; completed: boolean } =>
                Boolean(c) && typeof c === 'object' && typeof (c as Record<string, unknown>).id === 'string',
              )
              .map((c) => ({ id: c.id, completed: Boolean(c.completed) }))
          : [];
        sanitizedSaved[k] = { progress, isDominant, missionsCompleted, contracts };

        const hub = this.hubs[k as HubId];
        if (hub) {
          hub.progress = progress;
          hub.isDominant = isDominant;
          hub.missionsCompleted = Math.max(hub.missionsCompleted ?? 0, missionsCompleted);
          for (const savedC of contracts) {
            const targetC = hub.contracts.find((c) => c.id === savedC.id);
            if (targetC) targetC.completed = savedC.completed;
          }
        }
      }
      this.savedHubState = sanitizedSaved;
    } catch {
      // Ignore corrupted storage
    }
  }
}


