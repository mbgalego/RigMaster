import Phaser from 'phaser';
import { RoadNetwork, SURFACE_GRIP } from '../systems/RoadNetwork';
import { WorldTerrain } from './WorldTerrain';
import { COLLISION_CAT, COLLISION_MASK } from '../physics/CollisionLayers';
import type { FlatSpriteImages, FlatSurfacePatterns, SolidSpriteImages } from './StaticWorldChunks';
import { SpriteRegistry } from '../systems/SpriteRegistry';
import { DEALERSHIP_CATALOG, type DealershipId } from '../systems/TruckCatalog';
import { getSchoolTruckSpec } from '../systems/SchoolTruckCatalog';
import { IntersectionSystem } from '../systems/IntersectionSystem';
import {
  SPRITE_FLIP_PRESETS,
  SPRITE_SHADOW_PRESETS,
  SPRITE_TONE_PRESETS,
  blendRgbTint,
  readSpriteVisualStyle,
  type RoofDetailId,
} from '../systems/SpriteStylePresets';
import {
  FERRY_TERMINAL_CATALOG,
  computeFerryApproachCoords,
  isFerryTerminalId,
  type FerryBerthZone,
} from '../systems/FerrySystem';
import {
  TL_ALL_RED_MS,
  TL_FULL_CYCLE_MS,
  TL_GREEN_MS,
  TL_HALF_CYCLE_MS,
  TL_YELLOW_MS,
  resolveTrafficLightStopLine,
  type StopLineGeometry,
} from '../systems/TrafficEnforcementMath';

export interface FlatSurfaceTarget {
  ctx: CanvasRenderingContext2D;
  patterns: FlatSurfacePatterns;
  images?: FlatSpriteImages;
  markUsed: () => void;
}

export interface SolidSpriteTarget {
  ctx: CanvasRenderingContext2D;
  images: SolidSpriteImages;
  markUsed: () => void;
}

/**
 * Vector prefab layer — every man-made thing in the world is an object here:
 * buildings, docks, parking pads, barriers, lights, pumps, cranes, silos.
 * Fully editable (select / move / rotate / delete), streamed physics per
 * chunk, deterministic seed for the default island. No tiles anywhere.
 */

export type ParkingPadStyle = 'asphalt' | 'concrete' | 'hazard' | 'clean';

export interface ParkingPadSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  variant: ParkingPadStyle;
}

export type WObjType =
  | 'dock'            // flat loading platform (hub docks, factory docks)
  | 'parking_pad'     // universal flat trailer parking bay (pure visual variant; missions spawn into free bays)
  | 'trailer'        // DATA-ONLY: editor-placed loose trailer (params.trailer → live entity, no static body)
  | 'pad_asphalt'     // flat asphalt base pad (yard ground, no collision)
  | 'pad_dirt'        // flat dirt/gravel base pad (yard ground, no collision)
  | 'dock_wall'       // solid wall with loading-dock bays (params.docks)
  | 'parking_lot'     // flat car/truck parking area with painted slots + parked cars
  | 'entrance'        // flat concrete apron in front of a building/garage
  | 'entrance_y'      // Y-fork driveway: two lanes converging into one, chevron-marked
  | 'entrance_gas'    // fuel-station entrance lane with pump island(s) + arrows
  | 'road_entry'      // road-coloured straight entrance tying cleanly into road edge (1 or 2 lanes)
  | 'road_entry_y'    // road-coloured Y-fork entrance tying cleanly into road edge (1 or 2 lanes)
  | 'road_turnout'    // road-coloured roadside bay (layby, parallel, perpendicular, diagonal, diagonal_truck)
  | 'roundabout'      // circular island with circulating lane (solid centre island)
  | 'crosswalk'       // flat zebra crossing (stripes along w, spans h)
  | 'wall'            // solid wall/fence (variant: concrete|brick|stone|whitewash|iron_fence|sound_barrier|hedge|wood_fence|chain_fence)
  | 'jersey_barrier'  // solid road barrier (variant: concrete|guardrail|water_red_white|hazard_striped|bollards)
  | 'building'        // solid box with roof detail (variant: 'warehouse'|'warehouse_big'|'warehouse_docks'|'shed'|'garage'|'gabled'|'church'|'archway'|'convenience_store'|'restaurant')
  | 'container_stack' // solid stack of shipping containers (variant: colour)
  | 'crane'           // port gantry crane (decor)
  | 'silo'            // industrial silo (solid)
  | 'gas_pump'        // solid fuel pump island
  | 'gas_canopy'      // asphalt station forecourt apron with fueling-zone markings (flat)
  | 'air_water'       // tyre-air, water & vacuum service island (solid)
  | 'price_sign'      // fuel price totem (solid)
  | 'lamp'            // street lamp & yard floodlight (variant: street|double|historic|solar|floodlight)
  | 'sign'            // traffic sign (stop|yield|speed|speed_30|speed_80|speed_120|no_parking|no_entry|no_trucks|trucks_only|pedestrian|roundabout|mandatory_straight|mandatory_right|mandatory_left|keep_right|priority_road|one_way|parking|steep_uphill|steep_downhill|danger_curve|danger_roundabout|danger_work)
  | 'traffic_light'   // signal head (params: dir 'n'|'s'|'e'|'w', group 0|1)
  | 'wind_turbine'    // alpine wind turbine (solid mast base + animated spinning 3-blade rotor)
  | 'log_pile'        // stacked timber logs at logging yard (solid)
  | 'rock_outcrop'    // alpine granite boulder formation (solid)
  | 'pine_tree'       // alpine conifer tree (small solid trunk)
  | 'garden_bench'    // park bench / picnic table (variant: wood|stone|picnic)
  | 'garden_fountain' // ornamental stone fountain (variant: round|octagonal)
  | 'garden_playground' // children's playground (variant: classic|mini)
  | 'garden_flowerbed'  // decorative flowerbed planter (variant: roses_rect|lavender_rect|mixed_round|sunflower_oval|spring_parterre)
  | 'garden_tree'       // large ornamental park tree (variant: oak|jacaranda|willow|cherry|palm|cypress; solid trunk + overhead canopy)
  | 'ferry_pedestrian_boarding' // covered pedestrian boarding terminal / gangway (variant: covered_pier|gangway)
  | 'ferry_vehicle_ramp'        // drivable Ro-Ro vehicle loading bridge (variant: roro_heavy|roro_double)
  | 'ferry_berth'               // interactive Ro-Ro ferry ship with drivable interior car deck & solid hull walls
  | 'ferry_staging_area'        // drivable vehicle & truck waiting marshalling lanes (variant: trucks_4|mixed_6)
  | 'mooring_bollard'           // marine ship mooring bollard(s) (variant: single|double|row)
  | 'quay_fender'               // marine quay rubber tire / block fenders (variant: tires_strip|tires_cluster|rubber_block)
  | 'hub_sign'        // editable HUB neon/totem marker (params: hubId, name, badge, color, regionRadius, specialization?, description?)
  | 'static_truck'    // solid parked specialized truck (variant: school_rigid_4x2|tipper_6x4|flatbed_crane_6x2|concrete_mixer_8x4|american_longnose_6x4)
  | 'exam_dock'       // TEMP exam target platform (never serialized)
  | 'compound';       // composto: agrupa vários sub-objetos com posições relativas (params.parts)

export interface HubSignParams {
  hubId: string;
  name: string;
  badge: string;
  color: string;
  regionRadius: number;
  specialization?: string;
  description?: string;
}

export interface WorldObject {
  id: string;
  type: WObjType;
  x: number;
  y: number;
  angle: number; // radians
  w: number;
  h: number;
  variant?: string;
  params?: Record<string, any>;
  temp?: boolean;
}

/** Um sub-objeto dentro de um composto, com posição/ângulo relativos à âncora do composto. */
export interface CompoundPart {
  type: WObjType;
  x: number; // relativo ao âncora do composto
  y: number;
  angle: number; // radians
  w: number;
  h: number;
  variant?: string;
  params?: Record<string, any>;
}

/**
 * Um objeto composto agrupa vários sub-objetos num único prefab reutilizável.
 * As partes têm posição/ângulo RELATIVOS ao centro do composto, no referencial
 * local (não rodado) — rodar/mover o composto transforma as partes em bloco.
 */
export interface CompoundObject extends WorldObject {
  type: 'compound';
  parts: CompoundPart[];
}

/** Devolve as partes de um objeto composto, ou [] se não for composto ou não tiver partes. */
export function compoundParts(o: WorldObject): CompoundPart[] {
  if (o.type !== 'compound') return [];
  return Array.isArray(o.params?.parts) ? o.params.parts : [];
}

/** Verifica se um objeto é um composto válido com pelo menos uma parte. */
export function isCompound(o: WorldObject): boolean {
  return o.type === 'compound' && compoundParts(o).length > 0;
}

/**
 * Caixa delimitadora (referencial local do composto) de um conjunto de partes.
 * Cada parte contribui com os seus cantos rodados pelo próprio ângulo relativo.
 */
export function compoundBoundsFromParts(parts: CompoundPart[]): { w: number; h: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of parts) {
    const c = Math.abs(Math.cos(p.angle)), s = Math.abs(Math.sin(p.angle));
    const ex = c * p.w / 2 + s * p.h / 2;
    const ey = s * p.w / 2 + c * p.h / 2;
    minX = Math.min(minX, p.x - ex); maxX = Math.max(maxX, p.x + ex);
    minY = Math.min(minY, p.y - ey); maxY = Math.max(maxY, p.y + ey);
  }
  if (!isFinite(minX)) return { w: 20, h: 20 };
  return { w: Math.max(20, Math.ceil(maxX - minX)), h: Math.max(20, Math.ceil(maxY - minY)) };
}

/**
 * Converte uma parte num WorldObject sintético com posição/ângulo ABSOLUTOS no
 * mundo — pronto para desenhar (drawSolid/drawFlat) e para criar colliders.
 */
export function compoundPartWorldObject(compound: WorldObject, index: number): WorldObject | null {
  const part = compoundParts(compound)[index];
  if (!part) return null;
  const c = Math.cos(compound.angle), s = Math.sin(compound.angle);
  return {
    id: `${compound.id}#p${index}`,
    type: part.type,
    x: Math.round(compound.x + c * part.x - s * part.y),
    y: Math.round(compound.y + s * part.x + c * part.y),
    angle: compound.angle + part.angle,
    w: part.w, h: part.h,
    variant: part.variant,
    params: part.params ? { ...part.params } : undefined,
  };
}

interface DockZone { x: number; y: number; width: number; height: number; requiredAngle: number; id: string; }
export interface RepairBay { x: number; y: number; width: number; height: number; angle: number; garageId: string; isBaseGarage?: boolean; }
export interface DrivingSchoolZone {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  buildingId: string;
  buildingX: number;
  buildingY: number;
  buildingW: number;
  buildingH: number;
  examSpawnX: number;
  examSpawnY: number;
  /** Spawn heading in degrees (matching World.spawnPoint.angle). */
  examSpawnAngleDeg: number;
}

export const HUB_HQ_VARIANTS = [
  'hub_hq_harbor',
  'hub_hq_shipyard',
  'hub_hq_industrial',
  'hub_hq_historic',
  'hub_hq_serra',
  'hub_hq_quarry',
  'hub_hq_floresta',
  'hub_hq_planalto',
  'hub_hq_arctic',
  'hub_hq_desert',
  'hub_hq_chemical',
  'hub_hq_oilfield',
  'hub_hq_east_cove',
  'hub_hq_ribeira',
  'hub_hq_cordilheira',
  'hub_hq_savana_rancho',
  'hub_hq_savana_reserva',
] as const;

export type HubHqVariant = (typeof HUB_HQ_VARIANTS)[number];

export function isHubHqVariant(variant?: string): variant is HubHqVariant {
  return (
    variant === 'hub_hq_harbor' ||
    variant === 'hub_hq_shipyard' ||
    variant === 'hub_hq_industrial' ||
    variant === 'hub_hq_historic' ||
    variant === 'hub_hq_serra' ||
    variant === 'hub_hq_quarry' ||
    variant === 'hub_hq_floresta' ||
    variant === 'hub_hq_planalto' ||
    variant === 'hub_hq_arctic' ||
    variant === 'hub_hq_desert' ||
    variant === 'hub_hq_chemical' ||
    variant === 'hub_hq_oilfield' ||
    variant === 'hub_hq_east_cove' ||
    variant === 'hub_hq_ribeira' ||
    variant === 'hub_hq_cordilheira' ||
    variant === 'hub_hq_savana_rancho' ||
    variant === 'hub_hq_savana_reserva'
  );
}

const HUB_HQ_DEFAULTS: Record<
  HubHqVariant,
  { hubId: string; name: string; color: string; colorHex: number }
> = {
  hub_hq_harbor: { hubId: 'harbor', name: 'Porto Comercial', color: '#38bdf8', colorHex: 0x38bdf8 },
  hub_hq_shipyard: { hubId: 'shipyard', name: 'Estaleiro Logístico', color: '#fb923c', colorHex: 0xfb923c },
  hub_hq_industrial: { hubId: 'industrial', name: 'Zona Industrial Sul', color: '#facc15', colorHex: 0xfacc15 },
  hub_hq_historic: { hubId: 'historic', name: 'Centro Histórico', color: '#f472b6', colorHex: 0xf472b6 },
  hub_hq_serra: { hubId: 'serra', name: 'Serra dos Ventos', color: '#34d399', colorHex: 0x34d399 },
  hub_hq_quarry: { hubId: 'quarry', name: 'Pedreira Vale da Rocha', color: '#f59e0b', colorHex: 0xf59e0b },
  hub_hq_floresta: { hubId: 'floresta', name: 'Alto do Pinhal', color: '#22c55e', colorHex: 0x22c55e },
  hub_hq_planalto: { hubId: 'planalto', name: 'Miradouro do Planalto', color: '#14b8a6', colorHex: 0x14b8a6 },
  hub_hq_arctic: { hubId: 'arctic', name: 'Base Ártica — Pico Branco', color: '#38bdf8', colorHex: 0x38bdf8 },
  hub_hq_desert: { hubId: 'desert', name: 'Oásis do Deserto', color: '#f59e0b', colorHex: 0xf59e0b },
  hub_hq_chemical: { hubId: 'chemical', name: 'Fábrica Química de Valongo', color: '#38bdf8', colorHex: 0x38bdf8 },
  hub_hq_oilfield: { hubId: 'oilfield', name: 'Campos Petrolíferos Leste', color: '#f97316', colorHex: 0xf97316 },
  hub_hq_east_cove: { hubId: 'east_cove', name: 'Terminal da Enseada Leste', color: '#22d3ee', colorHex: 0x22d3ee },
  hub_hq_ribeira: { hubId: 'ribeira', name: 'Entreposto da Ribeira', color: '#84cc16', colorHex: 0x84cc16 },
  hub_hq_cordilheira: { hubId: 'cordilheira', name: 'Observatório da Cordilheira Norte', color: '#818cf8', colorHex: 0x818cf8 },
  hub_hq_savana_rancho: { hubId: 'savana_rancho', name: 'Rancho Pecuário da Savana', color: '#f59e0b', colorHex: 0xf59e0b },
  hub_hq_savana_reserva: { hubId: 'savana_reserva', name: 'Entreposto Savana Norte / Reserva', color: '#84cc16', colorHex: 0x84cc16 },
};

function parseHexColorInt(hex: string | undefined, fallback: number): number {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  const n = Number.parseInt(cleaned, 16);
  return Number.isFinite(n) ? n : fallback;
}

export interface HubDispatchZone {
  hubId: string;
  hubName: string;
  hubColor: string;
  hubColorHex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  buildingId: string;
  buildingX: number;
  buildingY: number;
  buildingW: number;
  buildingH: number;
  variant: HubHqVariant;
}

export const DEALERSHIP_VARIANTS = [
  'dealership_euro',
  'dealership_nordic',
  'dealership_american',
  'dealership_heavy',
  'dealership_custom',
] as const;

export type DealershipVariant = (typeof DEALERSHIP_VARIANTS)[number];

export function isDealershipVariant(variant?: string): variant is DealershipVariant {
  return (
    variant === 'dealership_euro' ||
    variant === 'dealership_nordic' ||
    variant === 'dealership_american' ||
    variant === 'dealership_heavy' ||
    variant === 'dealership_custom'
  );
}

export interface DealershipZone {
  dealershipId: DealershipId;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
  accentHex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  /** Safe delivery bay beside the reception pad where acquired trucks are parked/spawned. */
  deliveryX: number;
  deliveryY: number;
  deliveryAngle: number;
  buildingId: string;
  buildingX: number;
  buildingY: number;
  buildingW: number;
  buildingH: number;
  variant: DealershipVariant;
}

const OBJ_CELL = 1024;
const CHUNK_PX = 2048;

const SOLID_TYPES = new Set<WObjType>([
  'wall', 'jersey_barrier', 'building', 'container_stack', 'silo',
  'gas_pump', 'air_water', 'price_sign', 'hub_sign', 'lamp', 'sign', 'traffic_light', 'roundabout',
  'dock_wall', 'wind_turbine', 'log_pile', 'rock_outcrop', 'pine_tree', 'static_truck', 'compound',
  'garden_bench', 'garden_fountain', 'garden_playground', 'garden_tree',
  'ferry_pedestrian_boarding', 'ferry_berth', 'mooring_bollard', 'quay_fender',
]);

/** Tipos desenhados na camada FLATS (sob os sólidos) — ver render(). */
const FLAT_TYPES = new Set<WObjType>([
  'gas_canopy', 'parking_pad', 'parking_lot', 'entrance', 'exam_dock',
  'entrance_y', 'entrance_gas',
  'road_entry', 'road_entry_y', 'road_turnout',
  'dock', 'pad_asphalt', 'pad_dirt',
]);

/** Tipos de piso com cor de estrada — renderizados logo ACIMA das estradas (depth 2.4)
 *  para cobrir limpos os rebordos da via ao ligar à berma, mantendo-se abaixo de
 *  passadeiras, edifícios (depth 3) e veículos (depth 10+). */
const ROAD_OVERLAY_TYPES = new Set<WObjType>([
  'road_entry', 'road_entry_y', 'road_turnout', 'gas_canopy',
]);

/** Superfícies pavimentadas que oferecem aderência de asfalto fora da estrada principal. */
const PAVED_SURFACE_TYPES = new Set<WObjType>([
  'road_entry', 'road_entry_y', 'road_turnout',
  'pad_asphalt', 'parking_pad', 'parking_lot',
  'entrance', 'entrance_y', 'entrance_gas',
  'gas_canopy', 'dock', 'exam_dock', 'crosswalk',
  'ferry_vehicle_ramp', 'ferry_berth', 'ferry_staging_area',
]);

function isFlatType(t: WObjType): boolean { return FLAT_TYPES.has(t); }
function isRoadOverlayType(t: WObjType): boolean { return ROAD_OVERLAY_TYPES.has(t); }

/** Variantes urbanas que suportam acesso a garagem (driveway residencial ou rampa subterrânea). */
export const RESIDENTIAL_GARAGE_VARIANTS = new Set<string>([
  'house_traditional',
  'house_townhouse',
  'house_urban_corner',
  'house_duplex',
  'villa_classic',
  'villa_modern',
  'apartment_block',
  'apartment_modern',
  'apartment_2f',
  'apartment_4f',
  'apartment_10f',
  'skyscraper_glass',
  'skyscraper_artdeco',
  'skyscraper_twin',
  'skyscraper_helipad',
  'downtown_office_midrise',
  'downtown_commercial_block',
  'downtown_apartments_2',
  'downtown_office_modern',
]);

/** Variantes urbanas/cívicas que suportam parque de estacionamento exterior integrado. */
export const EXTERIOR_PARKING_VARIANTS = new Set<string>([
  'apartment_block',
  'apartment_modern',
  'apartment_2f',
  'apartment_4f',
  'apartment_10f',
  'skyscraper_glass',
  'skyscraper_artdeco',
  'skyscraper_twin',
  'skyscraper_helipad',
  'downtown_office_midrise',
  'downtown_commercial_block',
  'downtown_apartments_2',
  'downtown_office_modern',
  'downtown_library',
  'villa_classic',
  'villa_modern',
  'supermarket',
  'hypermarket',
  'hospital',
  'school',
  'town_hall',
  'police_station',
  'fire_station',
]);

/** Edifícios cívicos/de emergência com placa frontal funcional dedicada. */
export const EMERGENCY_FORECOURT_VARIANTS = new Set<string>([
  'fire_station',
  'police_station',
  'hospital',
]);

/** Variantes de edifício/estrutura transitáveis (sem colisão estática — docas marítimas e campos agrícolas). */
export const DRIVABLE_BUILDING_VARIANTS = new Set<string>([
  'sea_pier',
  'crop_field',
  'crop_wheat',
]);

export interface BuildingApronExtent {
  front: number;
  side: number;
  back: number;
}

/**
 * Computes the drivable front apron extent (garage driveway/ramp, exterior parking lot,
 * or emergency forecourt) attached to the local +y entrance face of an urban/civic building.
 */
export function getBuildingApronExtent(o: WorldObject): BuildingApronExtent {
  if (o.type !== 'building') return { front: 0, side: 0, back: 0 };
  const v = o.variant ?? '';
  const hasGarage = Boolean(o.params?.garageAccess) && RESIDENTIAL_GARAGE_VARIANTS.has(v);
  const hasParking = Boolean(o.params?.exteriorParking) && EXTERIOR_PARKING_VARIANTS.has(v);
  const isEmergency = EMERGENCY_FORECOURT_VARIANTS.has(v);

  if (!hasGarage && !hasParking && !isEmergency) {
    return { front: 0, side: 0, back: 0 };
  }

  if (v === 'fire_station') {
    return { front: hasParking ? 164 : 96, side: 14, back: 6 };
  }
  if (v === 'police_station') {
    return { front: hasParking ? 160 : 94, side: 14, back: 6 };
  }
  if (v === 'hospital') {
    return { front: hasParking ? 180 : 98, side: 18, back: 6 };
  }
  if (v === 'hypermarket') {
    return { front: 214, side: 32, back: 10 };
  }
  if (
    v === 'apartment_block' ||
    v === 'apartment_modern' ||
    v === 'apartment_2f' ||
    v === 'apartment_4f' ||
    v === 'apartment_10f' ||
    v === 'skyscraper_glass' ||
    v === 'skyscraper_artdeco' ||
    v === 'skyscraper_twin' ||
    v === 'skyscraper_helipad' ||
    v === 'downtown_office_midrise' ||
    v === 'downtown_commercial_block' ||
    v === 'downtown_apartments_2' ||
    v === 'downtown_office_modern' ||
    v === 'downtown_library'
  ) {
    if (hasGarage && hasParking) return { front: 158, side: 20, back: 8 };
    if (hasParking) return { front: 150, side: 18, back: 8 };
    return { front: 98, side: 12, back: 6 };
  }
  if (
    v === 'house_traditional' ||
    v === 'house_townhouse' ||
    v === 'house_urban_corner' ||
    v === 'house_duplex' ||
    v === 'villa_classic' ||
    v === 'villa_modern'
  ) {
    if (hasParking) return { front: 138, side: 16, back: 8 };
    return { front: 88, side: 12, back: 6 };
  }
  // supermarket, school, town_hall with exteriorParking
  return { front: 154, side: 22, back: 8 };
}

export type GasStationStyle = 'highway' | 'secondary';
export type GasAccessSide = 'right' | 'left' | 'top' | 'bottom' | 'through';

export interface GasCanopyCoreInfo {
  style: GasStationStyle;
  accessSide: GasAccessSide;
  /** World center of the pump deck / overhead canopy roof. */
  cx: number;
  cy: number;
  /** World rotation of canonical frame (lanes run along local Y; for side-access, road is at +X). */
  frameAngle: number;
  /** Canonical bounding dimensions inside frameAngle. */
  uW: number;
  uH: number;
  /** Local pump deck bounds inside canonical frame. */
  deckLeft: number;
  deckRight: number;
  deckTop: number;
  deckBottom: number;
  deckW: number;
  deckH: number;
  deckCx: number;
  /** Single-lane entry/exit road access mouth width. */
  neckW: number;
  /** Splitter island width between deckRight and road edge (+uW/2); 0 for 'through'. */
  splitterBand: number;
  /** Lane partitions across [0..1] of deckW. */
  lanes: Array<{ startF: number; endF: number; heavy: boolean }>;
  /** Recommended overhead roof sprite display size. */
  roofW: number;
  roofH: number;
}

/**
 * Single source of truth for the pump-deck geometry, funnelled road-access frame,
 * overhead canopy alignment, and night-light pool placement of any `gas_canopy` object.
 */
export function getGasCanopyCore(o: WorldObject): GasCanopyCoreInfo {
  const rawStyle = o.params?.stationStyle;
  const style: GasStationStyle = rawStyle === 'secondary' ? 'secondary' : 'highway';
  const rawSide = o.params?.accessSide;
  const accessSide: GasAccessSide =
    rawSide === 'right' || rawSide === 'left' || rawSide === 'top' || rawSide === 'bottom' || rawSide === 'through'
      ? rawSide
      : 'through';

  let sideRot = 0;
  let uW = o.w;
  let uH = o.h;
  if (accessSide === 'bottom') {
    sideRot = Math.PI / 2;
    uW = o.h;
    uH = o.w;
  } else if (accessSide === 'left') {
    sideRot = Math.PI;
  } else if (accessSide === 'top') {
    sideRot = -Math.PI / 2;
    uW = o.h;
    uH = o.w;
  }
  const frameAngle = o.angle + sideRot;

  let splitterBand = 0;
  let deckW: number;
  let deckLeft: number;
  let deckRight: number;
  let deckCx: number;
  let deckH: number;
  let neckW: number;

  if (accessSide === 'through') {
    const pad = style === 'secondary' ? 10 : 12;
    deckW = Math.max(style === 'secondary' ? 160 : 260, uW - pad * 2);
    deckLeft = -deckW * 0.5;
    deckRight = deckW * 0.5;
    deckCx = 0;
    deckH =
      style === 'secondary'
        ? Math.min(200, Math.max(144, uH * 0.42))
        : Math.min(280, Math.max(190, uH * 0.40));
    neckW =
      style === 'secondary'
        ? Math.min(92, Math.max(72, deckW * 0.38))
        : Math.min(116, Math.max(92, deckW * 0.26));
  } else {
    const leftPad = style === 'secondary' ? 12 : 14;
    splitterBand =
      style === 'secondary'
        ? Math.max(72, Math.min(110, uW * 0.26))
        : Math.max(96, Math.min(144, uW * 0.21));
    deckW = Math.max(style === 'secondary' ? 170 : 260, uW - leftPad - splitterBand);
    deckLeft = -uW * 0.5 + leftPad;
    deckRight = deckLeft + deckW;
    deckCx = (deckLeft + deckRight) * 0.5;
    deckH =
      style === 'secondary'
        ? Math.min(200, Math.max(146, uH * 0.36))
        : Math.min(280, Math.max(190, uH * 0.33));
    neckW =
      style === 'secondary'
        ? Math.min(86, Math.max(66, (uH - deckH) * 0.44))
        : Math.min(106, Math.max(84, (uH - deckH) * 0.36));
  }

  const deckTop = -deckH * 0.5;
  const deckBottom = deckH * 0.5;

  const customHeavy = typeof o.params?.heavyLanes === 'number' ? o.params.heavyLanes : null;
  const lanes: Array<{ startF: number; endF: number; heavy: boolean }> =
    style === 'secondary'
      ? [
          { startF: 0.0, endF: 0.54, heavy: customHeavy !== null ? customHeavy >= 1 : true },
          { startF: 0.54, endF: 1.0, heavy: customHeavy !== null ? customHeavy >= 2 : false },
        ]
      : deckW >= 420
        ? [
            { startF: 0.0, endF: 0.374, heavy: customHeavy !== null ? customHeavy >= 1 : true },
            { startF: 0.374, endF: 0.74, heavy: customHeavy !== null ? customHeavy >= 2 : true },
            { startF: 0.74, endF: 1.0, heavy: customHeavy !== null ? customHeavy >= 3 : false },
          ]
        : [
            { startF: 0.0, endF: 0.52, heavy: customHeavy !== null ? customHeavy >= 1 : true },
            { startF: 0.52, endF: 1.0, heavy: customHeavy !== null ? customHeavy >= 2 : false },
          ];

  const cos = Math.cos(frameAngle);
  const sin = Math.sin(frameAngle);
  const cx = o.x + deckCx * cos;
  const cy = o.y + deckCx * sin;

  const roofW = deckW * (style === 'secondary' ? 0.90 : 0.94);
  const roofH =
    style === 'secondary'
      ? Math.min(deckH * 0.56, 114)
      : Math.min(deckH * 0.54, Math.max(134, roofW / 3.1));

  return {
    style,
    accessSide,
    cx,
    cy,
    frameAngle,
    uW,
    uH,
    deckLeft,
    deckRight,
    deckTop,
    deckBottom,
    deckW,
    deckH,
    deckCx,
    neckW,
    splitterBand,
    lanes,
    roofW,
    roofH,
  };
}

/** Marking colours for the driveway entrances (`params.mark`). */
const ENTRANCE_MARKS: Record<string, number> = {
  green: 0x4ade80, blue: 0x60a5fa, red: 0xf87171, yellow: 0xfacc15,
};

// Traffic light cycle (ms) — coordinated 2-axis cycle with 1s ALL-RED safety buffer
const TL_GREEN = TL_GREEN_MS;
const TL_YELLOW = TL_YELLOW_MS;
const TL_ALL_RED = TL_ALL_RED_MS;
const TL_HALF = TL_HALF_CYCLE_MS; // 9000ms per axis
const TL_CYCLE = TL_FULL_CYCLE_MS; // 18000ms full cycle

export class WorldObjects {
  private scene: Phaser.Scene;
  public objects: WorldObject[] = [];
  public version: number = 0;

  private grid = new Map<string, WorldObject[]>();
  private bodiesByChunk = new Map<string, MatterJS.BodyType[]>();
  private activeChunks = new Set<string>();
  private lastCX = NaN;
  private lastCY = NaN;
  private nextId = 1;
  private deferIndexRebuild = false;
  private lightClock = 0;
  private totalLightClockMs = 0;
  private cachedTrafficStopLines: StopLineGeometry[] = [];
  private cachedTrafficStopLinesVersion = -1;
  private cachedRepairBays: RepairBay[] = [];
  private cachedRepairBaysVersion = -1;
  private cachedDrivingSchoolZones: DrivingSchoolZone[] = [];
  private cachedDrivingSchoolZonesVersion = -1;
  private cachedHubDispatchZones: HubDispatchZone[] = [];
  private cachedHubDispatchZonesVersion = -1;
  private cachedDealershipZones: DealershipZone[] = [];
  private cachedDealershipZonesVersion = -1;
  private cachedFerryBerths: FerryBerthZone[] = [];
  private cachedFerryBerthsVersion = -1;
  private cachedHubSigns: WorldObject[] = [];
  private cachedHubSignsVersion = -1;
  private cachedGasPumps: WorldObject[] = [];
  private cachedGasPumpsVersion = -1;
  private lightingEnabled = false;
  private containerTintCache = new Map<string, HTMLCanvasElement>();
  private tintedFlatCache = new Map<string, HTMLCanvasElement>();
  private turbineSprites = new Map<
    string,
    { shadow: Phaser.GameObjects.Image; rotor: Phaser.GameObjects.Image }
  >();
  private gasCanopySprites = new Map<
    string,
    { shadow: Phaser.GameObjects.Image; roof: Phaser.GameObjects.Image; alpha: number }
  >();
  private pineCanopySprites = new Map<
    string,
    { canopy: Phaser.GameObjects.Image; alpha: number }
  >();
  private streetLampSprites = new Map<string, Phaser.GameObjects.Image>();
  private trafficLightSprites = new Map<string, Phaser.GameObjects.Image>();
  private static streetLampSpriteLoaded = false;
  private static doubleLampSpriteLoaded = false;
  private static solarLampSpriteLoaded = false;
  private static floodlightLampSpriteLoaded = false;

  /** World position of the streetlamp luminaire head. */
  public static getLampBulbPos(o: WorldObject): { x: number; y: number } {
    return WorldObjects.getLampLightProfile(o).occluderPos;
  }

  /**
   * Returns calibrated lighting geometry, color, intensity, and multi-bulb cores
   * for all 5 lamp variants (`street`, `double`, `historic`, `solar`, `floodlight`).
   */
  public static getLampLightProfile(o: WorldObject): {
    variant: 'street' | 'double' | 'historic' | 'solar' | 'floodlight';
    occluderPos: { x: number; y: number };
    poolPos: { x: number; y: number };
    poolRadius: number;
    poolColor: number;
    baseAlpha: number;
    overheadRadius: number;
    overheadAlpha: number;
    bulbRadius: number;
    bulbColor: number;
    bulbCoreColor: number;
    bulbs: Array<{ x: number; y: number }>;
  } {
    const v = (o.variant || 'street') as 'street' | 'double' | 'historic' | 'solar' | 'floodlight';
    const cos = Math.cos(o.angle);
    const sin = Math.sin(o.angle);
    const rot = (lx: number, ly: number) => ({
      x: o.x + lx * cos - ly * sin,
      y: o.y + lx * sin + ly * cos,
    });

    switch (v) {
      case 'double': {
        const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
        const reach = WorldObjects.doubleLampSpriteLoaded ? 62.2 * s : 20;
        return {
          variant: 'double',
          occluderPos: { x: o.x, y: o.y },
          poolPos: { x: o.x, y: o.y },
          poolRadius: 335,
          poolColor: 0xffd98a,
          baseAlpha: 0.54,
          overheadRadius: 170,
          overheadAlpha: 0.17,
          bulbRadius: 8.5,
          bulbColor: 0xffebb8,
          bulbCoreColor: 0xfff8df,
          bulbs: [rot(-reach, 0), rot(reach, 0)],
        };
      }
      case 'historic': {
        return {
          variant: 'historic',
          occluderPos: { x: o.x, y: o.y },
          poolPos: { x: o.x, y: o.y },
          poolRadius: 215,
          poolColor: 0xffb347,
          baseAlpha: 0.46,
          overheadRadius: 115,
          overheadAlpha: 0.13,
          bulbRadius: 8.5,
          bulbColor: 0xffc66e,
          bulbCoreColor: 0xfff2cc,
          bulbs: [{ x: o.x, y: o.y }],
        };
      }
      case 'solar': {
        const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
        const reach = WorldObjects.solarLampSpriteLoaded ? 71.4 * s : 20;
        const head = rot(reach, 0);
        return {
          variant: 'solar',
          occluderPos: head,
          poolPos: head,
          poolRadius: 255,
          poolColor: 0xdbeafe,
          baseAlpha: 0.48,
          overheadRadius: 135,
          overheadAlpha: 0.15,
          bulbRadius: 8.5,
          bulbColor: 0xdbeafe,
          bulbCoreColor: 0xf8fafc,
          bulbs: [head],
        };
      }
      case 'floodlight': {
        const s = Math.max(0.7, Math.min(2.5, Math.max(o.w, o.h) / 22));
        const loaded = WorldObjects.floodlightLampSpriteLoaded;
        const headX = loaded ? 46.2 * s : 16;
        const headDy = loaded ? 11.7 * s : 7;
        const poolX = loaded ? 135 * s : 135;
        return {
          variant: 'floodlight',
          occluderPos: rot(headX, 0),
          poolPos: rot(poolX, 0),
          poolRadius: 520,
          poolColor: 0xeef6ff,
          baseAlpha: 0.76,
          overheadRadius: 270,
          overheadAlpha: 0.25,
          bulbRadius: 13,
          bulbColor: 0xdbeafe,
          bulbCoreColor: 0xffffff,
          bulbs: [rot(headX, -headDy), rot(headX, headDy)],
        };
      }
      case 'street':
      default: {
        const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
        const reach = WorldObjects.streetLampSpriteLoaded ? 66.4 * s : 22;
        const head = rot(reach, 0);
        return {
          variant: 'street',
          occluderPos: head,
          poolPos: head,
          poolRadius: 265,
          poolColor: 0xffc966,
          baseAlpha: 0.48,
          overheadRadius: 135,
          overheadAlpha: 0.15,
          bulbRadius: 9,
          bulbColor: 0xffe7a8,
          bulbCoreColor: 0xfff6d6,
          bulbs: [head],
        };
      }
    }
  }

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  private ambientTint = 0xffffff;

  public setLightingEnabled(enabled: boolean) {
    if (this.lightingEnabled === enabled) return;
    this.lightingEnabled = enabled;
    // Overhead roofs (gas canopies), tall wind turbine rotors (80m), and high pine canopies
    // sit far above ground-level truck headlights — they follow ambient sky tint instead of ConeLight.
    for (const pair of this.turbineSprites.values()) {
      pair.rotor.setLighting(false).setTint(this.ambientTint);
    }
    for (const pair of this.gasCanopySprites.values()) {
      pair.roof.setLighting(false).setTint(this.ambientTint);
    }
    for (const entry of this.pineCanopySprites.values()) {
      entry.canopy.setLighting(false).setTint(this.ambientTint);
    }
    for (const img of this.streetLampSprites.values()) {
      img.setLighting(false).setTint(this.ambientTint);
    }
    for (const img of this.trafficLightSprites.values()) {
      img.setLighting(false).setTint(this.ambientTint);
    }
  }

  /** Applies time-of-day / weather ambient color to overhead roofs, turbine rotors, streetlamps, signals, and treetops. */
  public setAmbientTint(ambientHex: number) {
    const quantized =
      ambientHex === 0xffffff
        ? 0xffffff
        : ((((ambientHex >> 16) & 0xfc) << 16) | (((ambientHex >> 8) & 0xfc) << 8) | (ambientHex & 0xfc));
    if (this.ambientTint === quantized) return;
    this.ambientTint = quantized;
    for (const pair of this.turbineSprites.values()) {
      pair.rotor.setTint(quantized);
    }
    for (const pair of this.gasCanopySprites.values()) {
      pair.roof.setTint(quantized);
    }
    for (const entry of this.pineCanopySprites.values()) {
      entry.canopy.setTint(quantized);
    }
    for (const img of this.streetLampSprites.values()) {
      img.setTint(quantized);
    }
    for (const img of this.trafficLightSprites.values()) {
      img.setTint(quantized);
    }
  }

  public hideOverheadSprites() {
    for (const img of this.streetLampSprites.values()) {
      img.setVisible(false);
    }
    for (const img of this.trafficLightSprites.values()) {
      img.setVisible(false);
    }
  }

  public hideDynamicSprites() {
    for (const pair of this.turbineSprites.values()) {
      pair.shadow.setVisible(false);
      pair.rotor.setVisible(false);
    }
    for (const pair of this.gasCanopySprites.values()) {
      pair.shadow.setVisible(false);
      pair.roof.setVisible(false);
    }
    for (const entry of this.pineCanopySprites.values()) {
      entry.canopy.setVisible(false);
    }
    this.hideOverheadSprites();
  }

  // ======================================================================
  // DATA
  // ======================================================================

  public add(type: WObjType, x: number, y: number, w: number, h: number, opts: Partial<WorldObject> = {}): WorldObject {
    const o: WorldObject = {
      id: `wo_${this.nextId++}`,
      type, x: Math.round(x), y: Math.round(y),
      angle: opts.angle ?? 0, w, h,
      variant: opts.variant,
      params: opts.params,
      temp: opts.temp,
    };
    this.objects.push(o);
    if (!this.deferIndexRebuild) {
      this.rebuildIndex();
      this.refreshSolidBodiesAround(o.x, o.y, o);
    }
    return o;
  }

  public remove(id: string): boolean {
    const victim = this.objects.find((o) => o.id === id);
    const before = this.objects.length;
    this.objects = this.objects.filter((o) => o.id !== id);
    if (this.objects.length !== before) {
      this.rebuildIndex();
      if (victim) this.refreshSolidBodiesAround(victim.x, victim.y, victim);
      return true;
    }
    return false;
  }

  public get(id: string): WorldObject | null {
    return this.objects.find((o) => o.id === id) || null;
  }

  public moveObject(id: string, x: number, y: number) {
    const o = this.get(id);
    if (!o) return;
    const oldX = o.x, oldY = o.y;
    o.x = Math.round(x);
    o.y = Math.round(y);
    this.rebuildIndex();
    // Physics: the collider must follow the object to its new position
    this.refreshSolidBodiesAround(oldX, oldY, o);
    this.refreshSolidBodiesAround(o.x, o.y, o);
  }

  public rotateObject(id: string, deltaRad: number) {
    const o = this.get(id);
    if (!o) return;
    o.angle = Phaser.Math.Wrap(o.angle + deltaRad, -Math.PI, Math.PI);
    this.rebuildIndex();
    this.refreshSolidBodiesAround(o.x, o.y, o);
  }

  /** Absolute rotation (free rotate handle) */
  public setObjectAngle(id: string, angleRad: number) {
    const o = this.get(id);
    if (!o) return;
    o.angle = Phaser.Math.Wrap(angleRad, -Math.PI, Math.PI);
    this.rebuildIndex();
    this.refreshSolidBodiesAround(o.x, o.y, o);
  }

  /** Free resizing from the corner handles (min 20px, keeps position/angle) */
  public resizeObject(id: string, w: number, h: number) {
    const o = this.get(id);
    if (!o) return;
    const oldW = o.w, oldH = o.h;
    o.w = Phaser.Math.Clamp(Math.round(w), 20, 2400);
    o.h = Phaser.Math.Clamp(Math.round(h), 20, 2400);
    if (o.w === oldW && o.h === oldH) return;
    this.rebuildIndex();
    // Refresh both the old (smaller/larger) and new footprints
    this.refreshSolidBodiesAround(o.x, o.y, { ...o, w: oldW, h: oldH });
    this.refreshSolidBodiesAround(o.x, o.y, o);
  }

  /** Substitui as partes de um composto existente (e opcionalmente o tamanho da caixa). */
  public setCompoundParts(id: string, parts: CompoundPart[], size?: { w: number; h: number }) {
    const o = this.get(id);
    if (!o || o.type !== 'compound') return;
    o.params = { ...(o.params || {}), parts };
    if (size) { o.w = size.w; o.h = size.h; }
    this.rebuildIndex();
    this.refreshSolidBodiesAround(o.x, o.y, o);
  }

  public clear() {
    this.objects = [];
    this.nextId = 1;
    this.dematerializeAll();
    this.rebuildIndex();
  }

  public rebuildIndex() {
    this.grid.clear();
    for (const o of this.objects) {
      const c = Math.abs(Math.cos(o.angle)), s = Math.abs(Math.sin(o.angle));
      let minX = o.x - (c * o.w + s * o.h) / 2;
      let maxX = o.x + (c * o.w + s * o.h) / 2;
      let minY = o.y - (s * o.w + c * o.h) / 2;
      let maxY = o.y + (s * o.w + c * o.h) / 2;
      if (o.type === 'building') {
        const apron = getBuildingApronExtent(o);
        if (apron.front > 0) {
          const cosA = Math.cos(o.angle), sinA = Math.sin(o.angle);
          const lx0 = -o.w / 2 - apron.side;
          const lx1 = o.w / 2 + apron.side;
          const ly0 = -o.h / 2 - apron.back;
          const ly1 = o.h / 2 + apron.front;
          for (const [lx, ly] of [[lx0, ly0], [lx1, ly0], [lx0, ly1], [lx1, ly1]]) {
            const wx = o.x + lx * cosA - ly * sinA;
            const wy = o.y + lx * sinA + ly * cosA;
            if (wx < minX) minX = wx;
            if (wx > maxX) maxX = wx;
            if (wy < minY) minY = wy;
            if (wy > maxY) maxY = wy;
          }
        }
      }
      if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          const p = compoundPartWorldObject(o, i);
          if (!p) continue;
          const pc = Math.abs(Math.cos(p.angle)), ps = Math.abs(Math.sin(p.angle));
          const apronP = p.type === 'building' ? getBuildingApronExtent(p) : { front: 0, side: 0, back: 0 };
          const pw = p.w + apronP.side * 2;
          const ph = p.h + apronP.front + apronP.back;
          const phx = (pc * pw + ps * ph) / 2;
          const phy = (ps * pw + pc * ph) / 2;
          minX = Math.min(minX, p.x - phx); maxX = Math.max(maxX, p.x + phx);
          minY = Math.min(minY, p.y - phy); maxY = Math.max(maxY, p.y + phy);
        }
      }
      const x0 = Math.floor(minX / OBJ_CELL), x1 = Math.floor(maxX / OBJ_CELL);
      const y0 = Math.floor(minY / OBJ_CELL), y1 = Math.floor(maxY / OBJ_CELL);
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const key = `${cx}_${cy}`;
          let list = this.grid.get(key);
          if (!list) { list = []; this.grid.set(key, list); }
          list.push(o);
        }
      }
    }
    this.version++;
  }

  // ======================================================================
  // QUERIES
  // ======================================================================

  public get dockZones(): DockZone[] {
    const zones: DockZone[] = this.objects
      .filter((o) => o.type === 'dock' || o.type === 'exam_dock')
      .map((o) => ({
        x: o.x,
        y: o.y,
        width: o.w,
        height: o.h,
        requiredAngle: Math.round(((o.angle || 0) * 180) / Math.PI),
        id: o.id,
      }));
    // Buildings with functional dock doors ('warehouse_docks'): one virtual dock
    // zone in front of each door (local +y / south wall). These behave exactly
    // like plain docks — capture triggers for coupling / exam logic later.
    for (const o of this.objects) {
      if (o.type !== 'building' || o.variant !== 'warehouse_docks') continue;
      const nd = Math.max(1, Math.floor(Number(o.params?.docks) || 5));
      const spacing = o.w / nd;
      const c = Math.cos(o.angle), s = Math.sin(o.angle);
      const depth = 100;
      for (let i = 0; i < nd; i++) {
        const lx = -o.w / 2 + (i + 0.5) * spacing;
        const ly = o.h / 2 + depth / 2;
        zones.push({
          x: Math.round(o.x + c * lx - s * ly),
          y: Math.round(o.y + s * lx + c * ly),
          width: Math.min(spacing - 16, 120),
          height: depth,
          requiredAngle: 0,
          id: `${o.id}_dock${i}`,
        });
      }
    }
    return zones;
  }

  /** Service / repair bay centered in front of every 'garage' building's roller doors (+y local face). */
  public get repairBays(): RepairBay[] {
    if (this.cachedRepairBaysVersion === this.version) {
      return this.cachedRepairBays;
    }
    const bays: RepairBay[] = [];
    const pushGarage = (gObj: WorldObject) => {
      if (gObj.type !== 'building' || gObj.variant !== 'garage') return;
      const c = Math.cos(gObj.angle), s = Math.sin(gObj.angle);
      const bayDepth = 115;
      const ly = gObj.h / 2 + bayDepth * 0.5 + 10;
      bays.push({
        x: Math.round(gObj.x - s * ly),
        y: Math.round(gObj.y + c * ly),
        width: Math.min(Math.max(120, gObj.w - 20), 230),
        height: bayDepth,
        angle: gObj.angle,
        garageId: gObj.id,
        isBaseGarage: Boolean(gObj.params?.isBaseGarage),
      });
    };
    for (const o of this.objects) {
      if (o.type === 'building' && o.variant === 'garage') {
        pushGarage(o);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type === 'building' && parts[i].variant === 'garage') {
            const partObj = compoundPartWorldObject(o, i);
            if (partObj) pushGarage(partObj);
          }
        }
      }
    }
    this.cachedRepairBays = bays;
    this.cachedRepairBaysVersion = this.version;
    return bays;
  }

  /** Reception & exam-departure zones anchored to every 'driving_school' headquarters building. */
  public get drivingSchoolZones(): DrivingSchoolZone[] {
    if (this.cachedDrivingSchoolZonesVersion === this.version) {
      return this.cachedDrivingSchoolZones;
    }
    const zones: DrivingSchoolZone[] = [];
    const pushSchool = (sObj: WorldObject) => {
      if (sObj.type !== 'building' || sObj.variant !== 'driving_school') return;
      const c = Math.cos(sObj.angle);
      const s = Math.sin(sObj.angle);
      const bayDepth = 126;
      const ly = sObj.h / 2 + bayDepth * 0.5 + 12;
      const spawnLx = 90;
      const spawnLy = sObj.h / 2 + 605;
      const examAngleDeg = Math.round(Phaser.Math.RadToDeg(sObj.angle + Math.PI) * 10) / 10;
      zones.push({
        x: Math.round(sObj.x - s * ly),
        y: Math.round(sObj.y + c * ly),
        width: Math.min(Math.max(180, sObj.w - 40), 280),
        height: bayDepth,
        angle: sObj.angle,
        buildingId: sObj.id,
        buildingX: sObj.x,
        buildingY: sObj.y,
        buildingW: sObj.w,
        buildingH: sObj.h,
        examSpawnX: Math.round(sObj.x + c * spawnLx - s * spawnLy),
        examSpawnY: Math.round(sObj.y + s * spawnLx + c * spawnLy),
        examSpawnAngleDeg: examAngleDeg,
      });
    };
    for (const o of this.objects) {
      if (o.type === 'building' && o.variant === 'driving_school') {
        pushSchool(o);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type === 'building' && parts[i].variant === 'driving_school') {
            const partObj = compoundPartWorldObject(o, i);
            if (partObj) pushSchool(partObj);
          }
        }
      }
    }
    this.cachedDrivingSchoolZones = zones;
    this.cachedDrivingSchoolZonesVersion = this.version;
    return zones;
  }

  /**
   * Mission dispatch reception zones anchored to every regional HUB headquarters building (`hub_hq_*`).
   * Automatically links to the enclosing `hub_sign` (via its `regionRadius`) so custom or repositioned
   * HUB signs keep working with zero changes to the HUB sign system.
   */
  public get hubDispatchZones(): HubDispatchZone[] {
    if (this.cachedHubDispatchZonesVersion === this.version) {
      return this.cachedHubDispatchZones;
    }
    const zones: HubDispatchZone[] = [];
    const signs = this.hubSigns;

    const pushHubHq = (hObj: WorldObject) => {
      if (hObj.type !== 'building' || !isHubHqVariant(hObj.variant)) return;
      const fallback = HUB_HQ_DEFAULTS[hObj.variant];

      // Resolve enclosing hub_sign via regionRadius (nearest containing sign wins)
      let matchedSign: WorldObject | null = null;
      let bestDist = Infinity;
      for (const sign of signs) {
        const radius = Number(sign.params?.regionRadius) || 2400;
        const d = Math.hypot(hObj.x - sign.x, hObj.y - sign.y);
        if (d <= radius && d < bestDist) {
          bestDist = d;
          matchedSign = sign;
        }
      }

      const hubId =
        (typeof matchedSign?.params?.hubId === 'string' && matchedSign.params.hubId) ||
        (typeof hObj.params?.hubId === 'string' && hObj.params.hubId) ||
        fallback.hubId;
      const hubName =
        (typeof matchedSign?.params?.name === 'string' && matchedSign.params.name) ||
        fallback.name;
      const hubColor =
        (typeof matchedSign?.params?.color === 'string' && matchedSign.params.color) ||
        fallback.color;
      const hubColorHex = parseHexColorInt(hubColor, fallback.colorHex);

      const c = Math.cos(hObj.angle);
      const s = Math.sin(hObj.angle);
      const bayDepth = 126;
      const ly = hObj.h / 2 + bayDepth * 0.5 + 12;
      zones.push({
        hubId,
        hubName,
        hubColor,
        hubColorHex,
        x: Math.round(hObj.x - s * ly),
        y: Math.round(hObj.y + c * ly),
        width: Math.min(Math.max(180, hObj.w - 40), 270),
        height: bayDepth,
        angle: hObj.angle,
        buildingId: hObj.id,
        buildingX: hObj.x,
        buildingY: hObj.y,
        buildingW: hObj.w,
        buildingH: hObj.h,
        variant: hObj.variant,
      });
    };

    for (const o of this.objects) {
      if (o.type === 'building' && isHubHqVariant(o.variant)) {
        pushHubHq(o);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type === 'building' && isHubHqVariant(parts[i].variant)) {
            const partObj = compoundPartWorldObject(o, i);
            if (partObj) pushHubHq(partObj);
          }
        }
      }
    }

    this.cachedHubDispatchZones = zones;
    this.cachedHubDispatchZonesVersion = this.version;
    return zones;
  }

  /**
   * Truck Dealership ("Stand") reception & delivery zones anchored to every `dealership_*` building.
   */
  public get dealershipZones(): DealershipZone[] {
    if (this.cachedDealershipZonesVersion === this.version) {
      return this.cachedDealershipZones;
    }
    const zones: DealershipZone[] = [];

    const pushDealership = (dObj: WorldObject) => {
      if (dObj.type !== 'building' || !isDealershipVariant(dObj.variant)) return;
      const spec = DEALERSHIP_CATALOG[dObj.variant];
      const c = Math.cos(dObj.angle);
      const s = Math.sin(dObj.angle);
      const bayDepth = 128;
      const ly = dObj.h / 2 + bayDepth * 0.5 + 14;
      const bayW = Math.min(Math.max(200, dObj.w - 36), 300);

      // Delivery spot sits cleanly beside the reception bay along local +X (facing out toward the road)
      const delivLx = Math.min(dObj.w * 0.34, 128);
      const delivLy = ly;
      zones.push({
        dealershipId: spec.id,
        name: spec.name,
        shortName: spec.shortName,
        subtitle: spec.subtitle,
        accentColor: spec.accentColor,
        accentHex: spec.accentHex,
        x: Math.round(dObj.x - s * ly),
        y: Math.round(dObj.y + c * ly),
        width: bayW,
        height: bayDepth,
        angle: dObj.angle,
        deliveryX: Math.round(dObj.x + c * delivLx - s * delivLy),
        deliveryY: Math.round(dObj.y + s * delivLx + c * delivLy),
        deliveryAngle: dObj.angle + Math.PI,
        buildingId: dObj.id,
        buildingX: dObj.x,
        buildingY: dObj.y,
        buildingW: dObj.w,
        buildingH: dObj.h,
        variant: dObj.variant,
      });
    };

    for (const o of this.objects) {
      if (o.type === 'building' && isDealershipVariant(o.variant)) {
        pushDealership(o);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type === 'building' && isDealershipVariant(parts[i].variant)) {
            const partObj = compoundPartWorldObject(o, i);
            if (partObj) pushDealership(partObj);
          }
        }
      }
    }

    this.cachedDealershipZones = zones;
    this.cachedDealershipZonesVersion = this.version;
    return zones;
  }

  /** Interactive Ro-Ro Ferry ship boarding decks anchored to every `ferry_berth` object in the world. */
  public get ferryBerths(): FerryBerthZone[] {
    if (this.cachedFerryBerthsVersion === this.version) {
      return this.cachedFerryBerths;
    }
    const zones: FerryBerthZone[] = [];
    const pushBerth = (o: WorldObject) => {
      if (o.type !== 'ferry_berth') return;
      const rawId = o.params?.terminalId;
      const terminalId = isFerryTerminalId(rawId) ? rawId : 'shipyard_north';
      const spec = FERRY_TERMINAL_CATALOG[terminalId];
      const angleDeg = Phaser.Math.RadToDeg(o.angle);
      const computedApproach = computeFerryApproachCoords({ x: o.x, y: o.y, angleDeg });
      const rawAx = Number(o.params?.approachX);
      const rawAy = Number(o.params?.approachY);
      zones.push({
        objectId: o.id,
        terminalId,
        name: typeof o.params?.name === 'string' && o.params.name.trim() ? o.params.name.trim() : spec.name,
        color: spec.color,
        x: o.x,
        y: o.y,
        w: o.w,
        h: o.h,
        angleDeg,
        approachX: Number.isFinite(rawAx) ? Math.round(rawAx) : computedApproach.x,
        approachY: Number.isFinite(rawAy) ? Math.round(rawAy) : computedApproach.y,
      });
    };

    for (const o of this.objects) {
      if (o.type === 'ferry_berth') {
        pushBerth(o);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type === 'ferry_berth') {
            const partObj = compoundPartWorldObject(o, i);
            if (partObj) pushBerth(partObj);
          }
        }
      }
    }

    this.cachedFerryBerths = zones;
    this.cachedFerryBerthsVersion = this.version;
    return zones;
  }

  public get parkingPads(): ParkingPadSpec[] {
    const pads: ParkingPadSpec[] = [];
    const pushPad = (o: WorldObject) => {
      if (o.type !== 'parking_pad' || o.params?.isBaseSlot) return;
      const raw = o.variant;
      const variant: ParkingPadStyle =
        raw === 'concrete' || raw === 'hazard' || raw === 'clean' ? raw : 'asphalt';
      pads.push({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, angle: o.angle, variant });
    };
    for (const o of this.objects) {
      if (o.type === 'parking_pad') {
        pushPad(o);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type === 'parking_pad') {
            const partObj = compoundPartWorldObject(o, i);
            if (partObj) pushPad(partObj);
          }
        }
      }
    }
    return pads;
  }

  /** All editable HUB marker signs currently placed in the world (version-cached). */
  public get hubSigns(): WorldObject[] {
    if (this.cachedHubSignsVersion !== this.version) {
      this.cachedHubSigns = this.objects.filter((o) => o.type === 'hub_sign');
      this.cachedHubSignsVersion = this.version;
    }
    return this.cachedHubSigns;
  }

  /** All gas pumps currently placed in the world (top-level and inside compound objects, version-cached). */
  public get gasPumps(): WorldObject[] {
    if (this.cachedGasPumpsVersion !== this.version) {
      const pumps: WorldObject[] = [];
      for (const o of this.objects) {
        if (o.type === 'gas_pump') {
          pumps.push(o);
        } else if (o.type === 'compound') {
          const parts = compoundParts(o);
          for (let i = 0; i < parts.length; i++) {
            if (parts[i].type === 'gas_pump') {
              const partObj = compoundPartWorldObject(o, i);
              if (partObj) pumps.push(partObj);
            }
          }
        }
      }
      this.cachedGasPumps = pumps;
      this.cachedGasPumpsVersion = this.version;
    }
    return this.cachedGasPumps;
  }

  /** Finds the player Base compound object if present in the current world. */
  public findPlayerBaseObject(objectId: string = 'wo_player_base'): WorldObject | null {
    return (
      this.objects.find((o) => o.id === objectId) ??
      this.objects.find((o) => o.type === 'compound' && o.params?.isPlayerBase === true) ??
      null
    );
  }

  /** Creates or swaps in-place the progressive player Base compound and refreshes physics bodies. */
  public upsertPlayerBaseObject(
    spec: {
      x: number;
      y: number;
      w: number;
      h: number;
      angle: number;
      parts: CompoundPart[];
      params: Record<string, unknown>;
    },
    objectId: string = 'wo_player_base',
  ): WorldObject {
    const existing = this.findPlayerBaseObject(objectId);
    let target: WorldObject;
    let prevPos: { x: number; y: number; rObj: WorldObject } | null = null;

    if (existing) {
      prevPos = {
        x: existing.x,
        y: existing.y,
        rObj: { ...existing },
      };
      existing.type = 'compound';
      existing.x = spec.x;
      existing.y = spec.y;
      existing.w = spec.w;
      existing.h = spec.h;
      existing.angle = spec.angle;
      existing.variant = 'player_base';
      existing.params = {
        ...(existing.params ?? {}),
        ...spec.params,
        isPlayerBase: true,
        parts: spec.parts,
      };
      target = existing;
    } else {
      target = {
        id: objectId,
        type: 'compound',
        x: spec.x,
        y: spec.y,
        w: spec.w,
        h: spec.h,
        angle: spec.angle,
        variant: 'player_base',
        params: {
          ...spec.params,
          isPlayerBase: true,
          parts: spec.parts,
        },
      };
      this.objects.push(target);
    }

    this.rebuildIndex();
    if (prevPos) {
      this.refreshSolidBodiesAround(prevPos.x, prevPos.y, prevPos.rObj);
    }
    this.refreshSolidBodiesAround(target.x, target.y, target);
    return target;
  }

  /** Rotated-rect hit test for the object editor (padded for easy grabbing) */
  public hitTest(x: number, y: number, pad = 8): WorldObject | null {
    let best: WorldObject | null = null;
    let bestArea = Infinity;
    for (const o of this.objects) {
      const dx = x - o.x, dy = y - o.y;
      const cos = Math.cos(-o.angle), sin = Math.sin(-o.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= o.w / 2 + pad && Math.abs(ly) <= o.h / 2 + pad) {
        const area = o.w * o.h;
        if (area < bestArea) { best = o; bestArea = area; }
      }
    }
    return best;
  }

  /** Returns surface grip at (x,y) for yard pads & road prefabs (1.0 asphalt, 0.68 dirt, 0 none). */
  public pavedGripAt(x: number, y: number): number {
    const cx = Math.floor(x / OBJ_CELL);
    const cy = Math.floor(y / OBJ_CELL);
    const list = this.grid.get(`${cx}_${cy}`);
    if (!list) return 0;

    const testRect = (o: WorldObject): boolean => {
      const dx = x - o.x, dy = y - o.y;
      const cos = Math.cos(-o.angle), sin = Math.sin(-o.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      return Math.abs(lx) <= o.w / 2 && Math.abs(ly) <= o.h / 2;
    };

    const gripOf = (o: WorldObject): number => {
      if (PAVED_SURFACE_TYPES.has(o.type) && testRect(o)) return SURFACE_GRIP.asphalt;
      if (o.type === 'building') {
        if (o.variant === 'sea_pier' && testRect(o)) return SURFACE_GRIP.asphalt;
        if ((o.variant === 'crop_field' || o.variant === 'crop_wheat') && testRect(o)) return SURFACE_GRIP.dirt;
        const apron = getBuildingApronExtent(o);
        if (apron.front > 0) {
          const dx = x - o.x, dy = y - o.y;
          const cos = Math.cos(-o.angle), sin = Math.sin(-o.angle);
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          if (Math.abs(lx) <= o.w / 2 + apron.side && ly >= o.h / 2 - 4 && ly <= o.h / 2 + apron.front) {
            return SURFACE_GRIP.asphalt;
          }
        }
      }
      if (o.type === 'roundabout') {
        const d = Math.hypot(x - o.x, y - o.y);
        if (d <= o.w / 2 && d >= o.w * 0.18) return SURFACE_GRIP.asphalt;
      }
      if (o.type === 'pad_dirt' && testRect(o)) return SURFACE_GRIP.dirt;
      return 0;
    };

    let best = 0;
    for (const o of list) {
      if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          const p = compoundPartWorldObject(o, i);
          if (p) best = Math.max(best, gripOf(p));
        }
      } else {
        best = Math.max(best, gripOf(o));
      }
      if (best >= SURFACE_GRIP.asphalt) return SURFACE_GRIP.asphalt;
    }
    return best;
  }

  /**
   * Returns true if world position (x, y) within `pad` overlaps any world object
   * (buildings, paved pads, docks, roundabouts, parking, fuel stations, placed props, etc.)
   * so procedural overhead terrain trees never sprout over yards, docks, roads, or roofs.
   */
  public hasTreeBlockerAt(x: number, y: number, pad = 28): boolean {
    const x0 = Math.floor((x - pad) / OBJ_CELL);
    const x1 = Math.floor((x + pad) / OBJ_CELL);
    const y0 = Math.floor((y - pad) / OBJ_CELL);
    const y1 = Math.floor((y + pad) / OBJ_CELL);

    const hits = (o: WorldObject): boolean => {
      if (o.type === 'roundabout') {
        return Math.hypot(x - o.x, y - o.y) <= o.w * 0.5 + pad;
      }
      const dx = x - o.x;
      const dy = y - o.y;
      const cos = Math.cos(-o.angle);
      const sin = Math.sin(-o.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (o.type === 'building') {
        const apron = getBuildingApronExtent(o);
        if (apron.front > 0) {
          return (
            Math.abs(lx) <= o.w * 0.5 + apron.side + pad &&
            ly >= -(o.h * 0.5 + apron.back + pad) &&
            ly <= o.h * 0.5 + apron.front + pad
          );
        }
      }
      return Math.abs(lx) <= o.w * 0.5 + pad && Math.abs(ly) <= o.h * 0.5 + pad;
    };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (o.type === 'compound') {
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              const p = compoundPartWorldObject(o, i);
              if (p && hits(p)) return true;
            }
          } else if (hits(o)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  // ======================================================================
  // PHYSICS STREAMING (chunk-based, like the old tile chunks)
  // ======================================================================

  public updateActiveChunks(centerX: number, centerY: number) {
    const cx = Math.floor(centerX / CHUNK_PX);
    const cy = Math.floor(centerY / CHUNK_PX);
    if (cx === this.lastCX && cy === this.lastCY) return;
    this.lastCX = cx;
    this.lastCY = cy;

    const wanted = new Set<string>();
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        wanted.add(`${cx + dx}_${cy + dy}`);
      }
    }

    for (const key of Array.from(this.activeChunks)) {
      if (!wanted.has(key)) {
        const bodies = this.bodiesByChunk.get(key);
        if (bodies) {
          for (const b of bodies) this.scene.matter.world.remove(b);
          this.bodiesByChunk.delete(key);
        }
        this.activeChunks.delete(key);
      }
    }

    for (const key of wanted) {
      if (this.activeChunks.has(key)) continue;
      this.activeChunks.add(key);
      this.buildChunkBodies(key);
    }
  }

  /**
   * Dock bay geometry shared by the chunk physics and the dock-capture assist:
   * local-x centres of the bays + bay width. Empty list = solid wall fallback.
   */
  public dockWallBays(o: WorldObject): { centres: number[]; gap: number } {
    const gap = 76;
    const maxN = Math.floor((o.w - 14) / (gap + 14));
    const n = maxN < 1 ? 0 : Math.min(Math.max(1, Math.floor(Number(o.params?.docks) || 3)), maxN);
    if (n < 1) return { centres: [], gap };
    const pier = (o.w - n * gap) / (n + 1);
    const centres: number[] = [];
    for (let i = 0; i < n; i++) centres.push(-o.w / 2 + pier + gap / 2 + i * (pier + gap));
    return { centres, gap };
  }

  /** Builds (or rebuilds) the static colliders of one active chunk from the object data */
  private buildChunkBodies(key: string) {
    const bodies: MatterJS.BodyType[] = [];
    const [ccx, ccy] = key.split('_').map(Number);
    const x0 = ccx * CHUNK_PX, x1 = x0 + CHUNK_PX;
    const y0 = ccy * CHUNK_PX, y1 = y0 + CHUNK_PX;
    for (const o of this.objects) {
      if (!SOLID_TYPES.has(o.type)) continue;
      if (o.type === 'building' && DRIVABLE_BUILDING_VARIANTS.has(o.variant ?? '')) continue;
      const r = Math.max(o.w, o.h) / 2 + 8;
      if (o.x + r < x0 || o.x - r > x1 || o.y + r < y0 || o.y - r > y1) continue;
      let body: MatterJS.BodyType | undefined;
      if (o.type === 'compound') {
        // Um collider por parte SÓLIDA do composto (flats como pads/docas não
        // colidem). As posições/ângulos das partes seguem a transformação do
        // composto — mover/rodar o composto move todos os colliders.
        const c = Math.cos(o.angle), s = Math.sin(o.angle);
        const staticOpts = {
          isStatic: true, friction: 0.8, restitution: 0.1,
          label: `obstacle_${o.type}`, collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        };
        for (const part of compoundParts(o)) {
          if (part.type === 'compound' || !SOLID_TYPES.has(part.type)) continue;
          if (part.type === 'building' && DRIVABLE_BUILDING_VARIANTS.has(part.variant ?? '')) continue;
          const px = o.x + c * part.x - s * part.y;
          const py = o.y + s * part.x + c * part.y;
          const pa = o.angle + part.angle;
          if (part.type === 'roundabout') {
            // Só a ilha central é sólida (igual a uma rotunda solta)
            bodies.push(this.scene.matter.add.circle(px, py, Math.min(part.w, part.h) * 0.225, {
              ...staticOpts, angle: pa,
            }) as unknown as MatterJS.BodyType);
          } else if (part.type === 'pine_tree' || part.type === 'garden_tree') {
            // Apenas o tronco central é sólido (a copa passa por cima dos veículos)
            const trunkScale = part.type === 'garden_tree' ? 0.12 : 0.14;
            bodies.push(this.scene.matter.add.circle(px, py, Math.max(7, Math.min(part.w, part.h) * trunkScale), {
              ...staticOpts,
              label: `obstacle_${part.type}`,
            }) as unknown as MatterJS.BodyType);
          } else if (part.type === 'garden_fountain') {
            bodies.push(this.scene.matter.add.circle(px, py, Math.max(14, Math.min(part.w, part.h) * 0.48), {
              ...staticOpts,
              label: 'obstacle_garden_fountain',
            }) as unknown as MatterJS.BodyType);
          } else if (part.type === 'mooring_bollard' && (part.variant ?? 'single') === 'single') {
            bodies.push(this.scene.matter.add.circle(px, py, Math.max(6, Math.min(part.w, part.h) * 0.36), {
              ...staticOpts,
              label: 'obstacle_mooring_bollard',
            }) as unknown as MatterJS.BodyType);
          } else if (part.type === 'wind_turbine') {
            bodies.push(this.scene.matter.add.circle(px, py, Math.max(18, Math.min(part.w, part.h) * 0.22), {
              ...staticOpts,
              label: 'obstacle_wind_turbine',
            }) as unknown as MatterJS.BodyType);
          } else if (part.type === 'rock_outcrop') {
            bodies.push(this.scene.matter.add.circle(px, py, Math.max(16, Math.min(part.w, part.h) * 0.42), {
              ...staticOpts,
              label: 'obstacle_rock_outcrop',
            }) as unknown as MatterJS.BodyType);
          } else {
            bodies.push(this.scene.matter.add.rectangle(px, py, part.w, part.h, {
              ...staticOpts, angle: pa,
            }) as unknown as MatterJS.BodyType);
          }
        }
      } else if (o.type === 'roundabout') {
        // Only the central island is solid — the circulating lane stays drivable
        body = this.scene.matter.add.circle(o.x, o.y, Math.min(o.w, o.h) * 0.225, {
          isStatic: true,
          friction: 0.8,
          restitution: 0.1,
          label: `obstacle_${o.type}`,
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else if (o.type === 'dock_wall') {
        // Multi-body: solid piers between the dock bays + a stop bumper inside
        // each bay (the bay mouth stays open so trucks can reverse into it).
        const { centres, gap } = this.dockWallBays(o);
        if (centres.length === 0) {
          body = this.scene.matter.add.rectangle(o.x, o.y, o.w, o.h, {
            angle: o.angle, isStatic: true, friction: 0.8, restitution: 0.1,
            label: `obstacle_${o.type}`, collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
          }) as unknown as MatterJS.BodyType;
        } else {
          const n = centres.length;
          const pier = (o.w - n * gap) / (n + 1);
          const c = Math.cos(o.angle), s = Math.sin(o.angle);
          const staticOpts = {
            isStatic: true, friction: 0.8, restitution: 0.1,
            label: `obstacle_${o.type}`, collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
          };
          for (let i = 0; i <= n; i++) {
            const lx = -o.w / 2 + pier / 2 + i * (pier + gap);
            bodies.push(this.scene.matter.add.rectangle(o.x + c * lx, o.y + s * lx, pier, o.h, {
              angle: o.angle, ...staticOpts,
            }) as unknown as MatterJS.BodyType);
          }
          for (const cx of centres) {
            const ly = -o.h / 2 + 10;
            bodies.push(this.scene.matter.add.rectangle(o.x + c * cx - s * ly, o.y + s * cx + c * ly, gap - 14, 8, {
              angle: o.angle, ...staticOpts,
            }) as unknown as MatterJS.BodyType);
          }
        }
      } else if (o.type === 'ferry_berth') {
        // Multi-body Ro-Ro Ferry hull: solid port wall, starboard wall, and bow stop bulkhead.
        // Leaves the stern (-X) loading mouth and entire interior car deck completely open & drivable!
        const c = Math.cos(o.angle);
        const s = Math.sin(o.angle);
        const sideThick = Math.max(20, Math.min(30, o.h * 0.13));
        const sideLen = o.w * 0.94;
        const sideOffsetY = o.h * 0.5 - sideThick * 0.5;
        const bowThick = Math.max(24, o.w * 0.08);
        const bowOffsetX = o.w * 0.5 - bowThick * 0.5 - 10;
        const innerH = Math.max(40, o.h - sideThick * 2);
        const hullOpts = {
          angle: o.angle,
          isStatic: true,
          friction: 0.7,
          restitution: 0.08,
          label: 'obstacle_ferry_hull',
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        };
        const toWorld = (lx: number, ly: number) => ({
          wx: o.x + c * lx - s * ly,
          wy: o.y + s * lx + c * ly,
        });
        const portPos = toWorld(0, -sideOffsetY);
        const stbdPos = toWorld(0, sideOffsetY);
        const bowPos = toWorld(bowOffsetX, 0);
        bodies.push(
          this.scene.matter.add.rectangle(portPos.wx, portPos.wy, sideLen, sideThick, hullOpts) as unknown as MatterJS.BodyType,
          this.scene.matter.add.rectangle(stbdPos.wx, stbdPos.wy, sideLen, sideThick, hullOpts) as unknown as MatterJS.BodyType,
          this.scene.matter.add.rectangle(bowPos.wx, bowPos.wy, bowThick, innerH, hullOpts) as unknown as MatterJS.BodyType,
        );
      } else if (o.type === 'wind_turbine') {
        // Only the central steel tower mast is solid — trucks can maneuver on the apron under the sweeping blades
        body = this.scene.matter.add.circle(o.x, o.y, Math.max(18, Math.min(o.w, o.h) * 0.22), {
          isStatic: true,
          friction: 0.8,
          restitution: 0.1,
          label: `obstacle_${o.type}`,
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else if (o.type === 'rock_outcrop') {
        body = this.scene.matter.add.circle(o.x, o.y, Math.max(16, Math.min(o.w, o.h) * 0.42), {
          isStatic: true,
          friction: 0.9,
          restitution: 0.1,
          label: `obstacle_${o.type}`,
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else if (o.type === 'pine_tree' || o.type === 'garden_tree') {
        // Only the narrow trunk is solid (canopy overhangs naturally above trucks)
        const trunkScale = o.type === 'garden_tree' ? 0.12 : 0.14;
        body = this.scene.matter.add.circle(o.x, o.y, Math.max(7, Math.min(o.w, o.h) * trunkScale), {
          isStatic: true,
          friction: 0.8,
          restitution: 0.1,
          label: `obstacle_${o.type}`,
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else if (o.type === 'garden_fountain') {
        body = this.scene.matter.add.circle(o.x, o.y, Math.max(14, Math.min(o.w, o.h) * 0.48), {
          isStatic: true,
          friction: 0.85,
          restitution: 0.1,
          label: 'obstacle_garden_fountain',
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else if (o.type === 'mooring_bollard' && (o.variant ?? 'single') === 'single') {
        body = this.scene.matter.add.circle(o.x, o.y, Math.max(6, Math.min(o.w, o.h) * 0.36), {
          isStatic: true,
          friction: 0.9,
          restitution: 0.1,
          label: 'obstacle_mooring_bollard',
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else if (o.type === 'hub_sign') {
        // Compact steel totem mast collider (leaves full visual panel & pedestal easy to maneuver around)
        body = this.scene.matter.add.circle(o.x, o.y, 12, {
          isStatic: true,
          friction: 0.8,
          restitution: 0.1,
          label: `obstacle_${o.type}`,
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      } else {
        body = this.scene.matter.add.rectangle(o.x, o.y, o.w, o.h, {
          angle: o.angle,
          isStatic: true,
          friction: 0.8,
          restitution: 0.1,
          label: `obstacle_${o.type}`,
          collisionFilter: { category: COLLISION_CAT.GROUND_OBS, mask: COLLISION_MASK.GROUND_OBS },
        }) as unknown as MatterJS.BodyType;
      }
      if (body) bodies.push(body);
    }
    // Replace any previous body set for this chunk
    const old = this.bodiesByChunk.get(key);
    if (old) {
      for (const b of old) this.scene.matter.world.remove(b);
    }
    this.bodiesByChunk.set(key, bodies);
  }

  /**
   * Rebuilds the colliders of every ACTIVE chunk the object's bounding box
   * touches — called after any object mutation so the physical hitbox always
   * matches what you see (including big objects spanning chunk borders).
   */
  private refreshSolidBodiesAround(x: number, y: number, o?: WorldObject) {
    const r = o ? Math.max(o.w, o.h) / 2 + 16 : 0;
    const keys = new Set<string>();
    for (const [px, py] of [
      [x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r],
    ]) {
      keys.add(`${Math.floor(px / CHUNK_PX)}_${Math.floor(py / CHUNK_PX)}`);
    }
    for (const key of keys) {
      if (this.activeChunks.has(key)) this.buildChunkBodies(key);
    }
  }

  private dematerializeAll() {
    for (const bodies of this.bodiesByChunk.values()) {
      for (const b of bodies) this.scene.matter.world.remove(b);
    }
    this.bodiesByChunk.clear();
    this.activeChunks.clear();
    this.lastCX = NaN;
    this.lastCY = NaN;
  }

  /** Coordinated 2-axis signal cycle — Group 0 & Group 1 are strictly opposite with a 1s all-red clearance. */
  public update(delta: number) {
    this.totalLightClockMs += delta;
    this.lightClock = (this.lightClock + delta) % TL_CYCLE;
  }

  /** Monotonic elapsed signal clock in ms (never wraps, safe for red-light epoch & grace tracking). */
  public getTotalLightClockMs(): number {
    return this.totalLightClockMs;
  }

  /** Version-cached stop-bar geometries for all standalone & compound traffic lights. */
  public getTrafficStopLines(): StopLineGeometry[] {
    if (this.cachedTrafficStopLinesVersion === this.version) {
      return this.cachedTrafficStopLines;
    }
    const lines: StopLineGeometry[] = [];
    for (const o of this.objects) {
      if (o.type === 'traffic_light') {
        const sl = resolveTrafficLightStopLine(o);
        if (sl) lines.push(sl);
      } else if (o.type === 'compound') {
        const parts = compoundParts(o);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type !== 'traffic_light') continue;
          const p = compoundPartWorldObject(o, i);
          if (!p) continue;
          const sl = resolveTrafficLightStopLine(p);
          if (sl) lines.push(sl);
        }
      }
    }
    this.cachedTrafficStopLines = lines;
    this.cachedTrafficStopLinesVersion = this.version;
    return lines;
  }

  public lightState(group: 0 | 1): { red: boolean; amber: boolean; green: boolean } {
    const t = group === 0 ? this.lightClock : (this.lightClock + TL_HALF) % TL_CYCLE;
    if (t < TL_GREEN) return { red: false, amber: false, green: true };
    if (t < TL_GREEN + TL_YELLOW) return { red: false, amber: true, green: false };
    return { red: true, amber: false, green: false };
  }

  // ======================================================================
  // EDITOR HELPERS (exam dock)
  // ======================================================================

  public addExamDock(x: number, y: number, w: number, h: number, angle: number): WorldObject {
    this.removeExamDock();
    return this.add('exam_dock', x, y, w, h, { angle, temp: true });
  }

  public removeExamDock() {
    const temps = this.objects.filter((o) => o.temp);
    if (temps.length) {
      this.objects = this.objects.filter((o) => !o.temp);
      this.rebuildIndex();
    }
  }

  // ======================================================================
  // SERIALIZATION
  // ======================================================================

  public toJSON(): Array<Record<string, unknown>> {
    return this.objects
      .filter((o) => !o.temp)
      .map((o) => ({
        id: o.id, type: o.type, x: o.x, y: o.y, angle: Math.round(Phaser.Math.RadToDeg(o.angle) * 10) / 10,
        w: o.w, h: o.h, variant: o.variant, params: o.params,
      }));
  }

  public fromJSON(data: unknown) {
    this.clear();
    if (!Array.isArray(data)) return;
    this.deferIndexRebuild = true;
    try {
      for (const entry of data) {
        if (!entry || typeof entry !== 'object') continue;
        const raw = entry as Record<string, unknown>;
        if (typeof raw.type !== 'string') continue;
        const type = raw.type as WObjType;
        const x = typeof raw.x === 'number' ? raw.x : Number.NaN;
        const y = typeof raw.y === 'number' ? raw.y : Number.NaN;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        this.add(type, x, y, Number(raw.w) || 128, Number(raw.h) || 128, {
          angle: Phaser.Math.DegToRad(Number(raw.angle) || 0),
          variant: typeof raw.variant === 'string' ? raw.variant : undefined,
          params:
            raw.params && typeof raw.params === 'object'
              ? (raw.params as Record<string, unknown>)
              : undefined,
        });
        if (typeof raw.id === 'string') {
          const o = this.objects[this.objects.length - 1];
          o.id = raw.id;
          const num = parseInt(raw.id.replace(/^wo_/, ''), 10);
          if (Number.isFinite(num) && num >= this.nextId) this.nextId = num + 1;
        }
      }
    } finally {
      this.deferIndexRebuild = false;
      this.rebuildIndex();
    }
  }

  // ======================================================================
  // DEFAULT ISLAND CONTENT (deterministic)
  // ======================================================================

  private rand(seed: number): number {
    let h = seed * 2654435761;
    h = (h ^ (h >>> 15)) * 2246822519;
    h = (h ^ (h >>> 13)) * 3266489917;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  /**
   * Rebuilds the island content: 4 regional hubs, trailer parks, exam
   * practice courses, gas stations, urban buildings, street furniture and
   * coordinated traffic lights at the arterial grid intersections.
   */
  public seedWorld(terrain: WorldTerrain) {
    this.clear();
    this.deferIndexRebuild = true;
    try {
      this.seedWorldContents(terrain);
    } finally {
      this.deferIndexRebuild = false;
      this.rebuildIndex();
    }
  }

  private seedWorldContents(terrain: WorldTerrain) {

    // ---- Hub 1: Porto (NW coast) ----
    for (let i = 0; i < 5; i++) this.add('dock', 509 + i * 128, 798, 112, 304, { variant: 'port' });
    this.add('dock', 1306, 795, 112, 300, { variant: 'port' });
    this.add('crane', 448, 230, 110, 280);
    this.add('crane', 896, 230, 110, 280);
    this.add('crane', 1344, 230, 110, 280);
    this.add('container_stack', 450, 560, 110, 64, { variant: 'blue' });
    this.add('container_stack', 585, 560, 110, 64, { variant: 'blue' });
    this.add('container_stack', 900, 560, 110, 64, { variant: 'red' });
    this.add('container_stack', 1035, 560, 110, 64, { variant: 'red' });
    this.add('building', 1400, 640, 300, 190, { variant: 'warehouse' });

    // ---- Hub 2: Estaleiro (NE) ----
    this.add('pad_asphalt', 10860, 730, 780, 500);
    this.add('container_stack', 11064, 340, 200, 150, { variant: 'blue' });
    this.add('container_stack', 11330, 340, 200, 150, { variant: 'rust' });
    for (let i = 0; i < 3; i++) this.add('dock', 10752 + i * 128, 665, 112, 300, { variant: 'port' });
    this.add('building', 11400, 850, 320, 200, { variant: 'garage' });
    // Dirt staging yard for the construction site
    this.add('pad_dirt', 10900, 1250, 420, 300);

    // ---- Hub 3: Zona Industrial (SE) ----
    this.add('pad_asphalt', 12295, 8810, 630, 720);
    this.add('silo', 11840, 8512, 128, 128);
    this.add('silo', 11840, 8896, 128, 128);
    for (let i = 0; i < 3; i++) this.add('dock', 12160 + i * 128, 8650, 112, 300, { variant: 'factory' });
    this.add('building', 10900, 8000, 420, 180, { variant: 'warehouse' });
    this.add('building', 11380, 8000, 300, 180, { variant: 'warehouse' });

    // ---- Hub 4: Centro Histórico (SW) ----
    this.add('pad_asphalt', 780, 9520, 720, 480);
    this.add('building', 512, 9100, 220, 170, { variant: 'church' });
    this.add('building', 900, 9250, 260, 160, { variant: 'archway' });
    for (let i = 0; i < 3; i++) this.add('dock', 576 + i * 128, 9530, 112, 300, { variant: 'port' });

    // ---- Universal trailer parking bays (agnostic of license/trailer type) ----
    // Nose faces SOUTH (angle PI) — the classic depot posture.
    // Free bays are automatically used by missions when spawning pickup trailers;
    // independent 'trailer' objects below provide parked free-drive variety.
    const pad = (x: number, y: number, w: number, h: number, variant: ParkingPadStyle = 'asphalt') =>
      this.add('parking_pad', x, y, w, h, { variant, angle: Math.PI });
    const parkedTrailer = (x: number, y: number, w: number, h: number, trailer: string, angle = Math.PI) =>
      this.add('trailer', x, y, w, h, { params: { trailer }, angle });

    // Porto — 2 free bays for missions + 2 parked free-drive trailers
    pad(1950, 2050, 130, 300, 'asphalt');
    pad(2100, 2050, 130, 300, 'clean');
    pad(2250, 2050, 130, 300, 'asphalt');
    pad(2400, 2050, 130, 300, 'clean');
    parkedTrailer(2250, 2050, 46, 220, 'container');
    parkedTrailer(2400, 2050, 46, 220, 'reefer');

    // Estaleiro — 1 free long bay for missions + 3 parked free-drive trailers
    pad(10900, 1650, 170, 420, 'concrete');
    pad(11080, 1650, 170, 420, 'concrete');
    pad(11260, 1650, 170, 700, 'concrete');
    pad(11450, 1650, 170, 700, 'concrete');
    parkedTrailer(10900, 1650, 46, 248, 'tanker_fuel');
    parkedTrailer(11080, 1650, 46, 255, 'timber');
    parkedTrailer(11450, 1650, 48, 275, 'flatbed_heavy');

    // Zona Industrial — 1 free hazard bay for missions + 2 parked bitrem pairs
    pad(12020, 7680, 140, 420, 'hazard');
    pad(12170, 7680, 140, 420, 'hazard');
    pad(12320, 7680, 140, 420, 'hazard');
    parkedTrailer(12170, 7680, 46, 155, 'bitrem_lead');
    parkedTrailer(12170, 7680 - 167, 46, 155, 'bitrem_pup');
    parkedTrailer(12320, 7680, 46, 155, 'bitrem_tanker_lead');
    parkedTrailer(12320, 7680 - 167, 46, 155, 'bitrem_tanker_pup');

    // Centro Histórico — 1 free bay for missions + 1 parked hazmat tanker
    pad(1500, 8300, 140, 300, 'asphalt');
    pad(1650, 8300, 140, 300, 'hazard');
    parkedTrailer(1650, 8300, 46, 225, 'tanker_hazmat');

    // ---- Exam practice courses (jersey lanes near the exam sites) ----
    // C exam (1920,1400): flanked approach lane
    this.add('jersey_barrier', 1800, 1700, 26, 180, { angle: Math.PI / 2 });
    this.add('jersey_barrier', 2040, 1700, 26, 180, { angle: Math.PI / 2 });
    // CE exam (2300,640): slalom corridor
    this.add('jersey_barrier', 2150, 480, 140, 26);
    this.add('jersey_barrier', 2040, 720, 140, 26);
    this.add('jersey_barrier', 2150, 960, 140, 26);
    // H exam (1400,1680): narrow bay walls
    this.add('jersey_barrier', 1270, 1680, 26, 360, { angle: Math.PI / 2 });
    this.add('jersey_barrier', 1530, 1680, 26, 360, { angle: Math.PI / 2 });
    // X exam (700,700): wet run — open approach, no barriers

    // ---- Áreas de Serviço de Autoestrada (acessos em funil 1 via -> múltiplas bombas -> 1 via) ----
    // Estação 1 (junto à arterial x=3456, estrada à DIREITA; bomba 2 em 3140,2350)
    this.add('pad_asphalt', 2480, 2480, 630, 860);
    this.add('gas_canopy', 3082, 2350, 640, 880, { params: { stationStyle: 'highway', accessSide: 'right' } });
    this.add('gas_pump', 2960, 2350, 48, 116);
    this.add('gas_pump', 3140, 2350, 48, 116);
    this.add('price_sign', 3330, 1840, 56, 120);
    this.add('building', 2615, 2245, 210, 124, { variant: 'convenience_store', angle: -Math.PI / 2 });
    this.add('building', 2610, 2500, 250, 144, { variant: 'restaurant', angle: -Math.PI / 2 });
    this.add('parking_lot', 2610, 2835, 320, 136);
    this.add('parking_pad', 2260, 2445, 128, 340, { variant: 'asphalt' });
    this.add('parking_pad', 2410, 2445, 128, 340, { variant: 'asphalt' });
    this.add('air_water', 2730, 2680, 84, 42);
    this.add('lamp', 2705, 2195, 14, 14, { angle: Math.PI / 2 });
    this.add('lamp', 2705, 2505, 14, 14, { angle: Math.PI / 2 });
    this.add('lamp', 2495, 2240, 14, 14);
    this.add('lamp', 2495, 2650, 14, 14);

    // Estação 2 (Área de Serviço Sul paralela à arterial y=7168, estrada ACIMA)
    this.add('pad_asphalt', 9160, 8170, 1420, 690);
    this.add('gas_canopy', 9040, 7542, 920, 640, { params: { stationStyle: 'highway', accessSide: 'top' } });
    this.add('gas_pump', 9040, 7664, 48, 116, { angle: Math.PI / 2 });
    this.add('gas_pump', 9040, 7484, 48, 116, { angle: Math.PI / 2 });
    this.add('price_sign', 8470, 7310, 56, 120);
    this.add('building', 9020, 7965, 240, 136, { variant: 'convenience_store', angle: Math.PI });
    this.add('building', 9315, 7970, 280, 154, { variant: 'restaurant', angle: Math.PI });
    this.add('parking_lot', 9655, 7965, 340, 136);
    this.add('parking_lot', 8695, 7965, 280, 136);
    this.add('parking_pad', 8730, 8375, 128, 260, { variant: 'asphalt' });
    this.add('parking_pad', 8880, 8375, 128, 260, { variant: 'asphalt' });
    this.add('parking_pad', 9030, 8375, 128, 260, { variant: 'asphalt' });
    this.add('parking_pad', 9180, 8375, 128, 260, { variant: 'asphalt' });
    this.add('parking_pad', 9330, 8375, 128, 260, { variant: 'asphalt' });
    this.add('parking_pad', 9640, 8375, 136, 320, { variant: 'asphalt', angle: Math.PI / 2 });
    this.add('air_water', 9565, 8135, 84, 42);
    this.add('lamp', 8870, 7875, 14, 14, { angle: Math.PI / 2 });
    this.add('lamp', 9200, 7875, 14, 14, { angle: Math.PI / 2 });
    this.add('lamp', 8520, 8165, 14, 14);
    this.add('lamp', 9860, 8165, 14, 14);

    // ---- Postos de Estradas Secundárias (1 bomba + pequena casa de apoio + acesso em funil) ----
    // Posto Secundário Oeste (estrada rd_1 à ESQUERDA)
    this.add('pad_asphalt', 1645, 6150, 175, 165);
    this.add('gas_canopy', 1396, 6150, 380, 520, { params: { stationStyle: 'secondary', accessSide: 'left' } });
    this.add('gas_pump', 1429, 6150, 48, 116);
    this.add('building', 1665, 6150, 128, 84, { variant: 'fuel_kiosk', angle: Math.PI / 2 });
    this.add('price_sign', 1272, 6455, 52, 112);
    this.add('lamp', 1588, 6035, 14, 14, { angle: Math.PI });

    // Posto Secundário Centro (estrada rd_9 ABAIXO)
    this.add('pad_asphalt', 6780, 4630, 175, 155);
    this.add('gas_canopy', 6780, 4876, 520, 380, { params: { stationStyle: 'secondary', accessSide: 'bottom' } });
    this.add('gas_pump', 6780, 4843, 48, 116, { angle: Math.PI / 2 });
    this.add('building', 6780, 4612, 128, 84, { variant: 'fuel_kiosk', angle: 0 });
    this.add('price_sign', 7085, 5000, 52, 112);
    this.add('lamp', 6665, 4685, 14, 14, { angle: Math.PI / 2 });

    // ---- Demo industrial business park (SE, south of the arterial y=9216) ----
    {
      const rnp = RoadNetwork.getInstance();
      // Access connectors from the arterial + interior street + west arm (all 140px)
      rnp.addRoad('asphalt', [{ x: 10900, y: 9216, w: 140 }, { x: 10900, y: 9600, w: 140 }]);
      rnp.addRoad('asphalt', [{ x: 12300, y: 9216, w: 140 }, { x: 12300, y: 9600, w: 140 }]);
      rnp.addRoad('asphalt', [{ x: 10900, y: 9600, w: 140 }, { x: 12300, y: 9600, w: 140 }]);
      rnp.addRoad('asphalt', [{ x: 10900, y: 9600, w: 120 }, { x: 10520, y: 9600, w: 120 }]);
      // Roundabout at the west junction (420 — islands sized for articulated trucks)
      this.add('roundabout', 10900, 9600, 420, 420);
      // Big logistics warehouse + ribbed industrial shed (south of the street)
      this.add('building', 11650, 9950, 900, 420, { variant: 'warehouse_big' });
      this.add('building', 12360, 9950, 400, 360, { variant: 'shed' });
      // Staff/customer car parks (100px slots)
      this.add('parking_lot', 11370, 9400, 460, 240);
      this.add('parking_lot', 12060, 9400, 300, 240);
      this.add('parking_lot', 10600, 9960, 300, 240);
      // Zebra crossings on the arterial, at the junctions
      this.add('crosswalk', 10900, 9280, 36, 170);
      this.add('crosswalk', 12300, 9280, 36, 170);
      // ---- Dock yard on the asphalt base: dock wall with 3 bays + trailer
      //      pads (nose north, toward the docks) — future capture points ----
      this.add('pad_asphalt', 10840, 10050, 460, 360);
      this.add('dock_wall', 10840, 9898, 420, 56, { params: { docks: 3 } });
      for (let i = 0; i < 3; i++) {
        this.add('parking_pad', 10720 + i * 120, 10080, 110, 300, { variant: 'concrete' });
      }
    }

    // ---- Urban buildings (deterministic scatter, road-aware) ----
    const rn = RoadNetwork.getInstance();
    let bseed = 77;
    for (let by = 1400; by < WorldTerrain.WORLD_H - 1400; by += 1050) {
      for (let bx = 1400; bx < WorldTerrain.WORLD_W - 1400; bx += 1150) {
        bseed++;
        if (this.rand(bseed) > 0.42) continue;
        const jx = bx + (this.rand(bseed * 3) - 0.5) * 300;
        const jy = by + (this.rand(bseed * 7) - 0.5) * 260;
        if (terrain.isWater(jx, jy) || terrain.isBeach(jx, jy)) continue;
        const q = rn.query(jx, jy, 900);
        if (q && q.dist < q.width / 2 + 150) continue; // keep roads clear
        const w = 240 + Math.floor(this.rand(bseed * 11) * 220);
        const h = 180 + Math.floor(this.rand(bseed * 13) * 160);
        const variant = this.rand(bseed * 17) < 0.35 ? 'garage' : 'warehouse';
        this.add('building', jx, jy, w, h, { variant, angle: (this.rand(bseed * 19) - 0.5) * 0.2 });
      }
    }

    // ---- Street lamps along the arterial grid (clear of intersections, arm angled toward road) ----
    const vCols = [1152, 3456, 5760, 8064, 10368, 12672];
    const hRows = [1024, 3072, 5120, 7168, 9216];
    for (const x of vCols) {
      for (let y = 900; y < 9600; y += 900) {
        if (hRows.some((ry) => Math.abs(y - ry) < 220)) continue;
        if (terrain.isWater(x - 98, y) || terrain.isBeach(x - 98, y)) continue;
        this.add('lamp', x - 98, y, 14, 14, { angle: 0 });
      }
    }
    for (const y of hRows) {
      for (let x = 900; x < 13200; x += 900) {
        if (vCols.some((cx) => Math.abs(x - cx) < 220)) continue;
        if (terrain.isWater(x, y - 98) || terrain.isBeach(x, y - 98)) continue;
        this.add('lamp', x, y - 98, 14, 14, { angle: Math.PI / 2 });
      }
    }

    // ---- Traffic lights ONLY at select major arterial intersections (opposite N/S vs E/W phases) ----
    const signalizedIntersections = new Set(['1,1', '2,1', '2,2', '3,2', '1,3', '3,3', '4,2']);
    for (let r = 0; r < hRows.length; r++) {
      for (let c = 0; c < vCols.length; c++) {
        if (!signalizedIntersections.has(`${c},${r}`)) continue;
        const x = vCols[c];
        const y = hRows[r];
        const nsGroup = ((c + r) % 2) as 0 | 1;
        const ewGroup = (1 - nsGroup) as 0 | 1;
        if (!terrain.isWater(x + 92, y + 132)) {
          this.add('traffic_light', x + 92, y + 132, 22, 22, { angle: 0, params: { dir: 'n', group: nsGroup } });
        }
        if (!terrain.isWater(x - 92, y - 132)) {
          this.add('traffic_light', x - 92, y - 132, 22, 22, { angle: Math.PI, params: { dir: 's', group: nsGroup } });
        }
        if (!terrain.isWater(x - 132, y + 92)) {
          this.add('traffic_light', x - 132, y + 92, 22, 22, { angle: Math.PI / 2, params: { dir: 'e', group: ewGroup } });
        }
        if (!terrain.isWater(x + 132, y - 92)) {
          this.add('traffic_light', x + 132, y - 92, 22, 22, { angle: -Math.PI / 2, params: { dir: 'w', group: ewGroup } });
        }
      }
    }

    // ---- Stop signs near select unsignalized junctions ----
    for (let i = 0; i < 8; i++) {
      const c = i % vCols.length;
      const r = (i + 1) % hRows.length;
      if (signalizedIntersections.has(`${c},${r}`)) continue;
      const x = vCols[c] - 110;
      const y = hRows[r] + 135;
      if (!terrain.isWater(x, y)) this.add('sign', x, y, 18, 18, { variant: 'stop' });
    }

    // ---- Garage depot (just above the spawn area, east of arterial x=5760) ----
    {
      const rnp = RoadNetwork.getInstance();
      // Access spur from the y=3072 arterial down into the depot yard
      rnp.addRoad('asphalt', [
        { x: 6998, y: 3129, w: 193 }, { x: 6998, y: 3185, w: 128 },
        { x: 6995, y: 3348, w: 128 }, { x: 6997, y: 3456, w: 261 },
      ]);
      const deg = Phaser.Math.DegToRad;
      this.add('building', 7258, 3857, 217, 265, { variant: 'warehouse' });
      this.add('pad_asphalt', 6890, 3778, 1085, 645);
      this.add('container_stack', 6740, 3773, 103, 240);
      this.add('jersey_barrier', 6922, 3267, 164, 20, { angle: deg(-89.7) });
      this.add('wall', 6891, 4094, 1109, 20);
      this.add('parking_pad', 6611, 3994, 130, 420, { angle: deg(-90.6), variant: 'clean' });
      this.add('container_stack', 6605, 3771, 110, 226);
      this.add('wall', 6342, 3775, 643, 20, { angle: deg(89.8) });
      this.add('container_stack', 6466, 3776, 109, 225);
      this.add('wall', 6608, 3441, 532, 20);
      this.add('wall', 7449, 3774, 638, 20, { angle: deg(-90.2) });
      this.add('wall', 7289, 3442, 329, 20);
      this.add('jersey_barrier', 7070, 3264, 161, 20, { angle: deg(89.8) });
      this.add('trailer', 6535, 3995, 46, 220, { angle: deg(89.4), params: { trailer: 'standard' } });
      this.add('trailer', 7262, 3667, 46, 220, { angle: deg(-89.9), params: { trailer: 'fragile_glass' } });
      this.add('trailer', 6549, 3501, 46, 310, { angle: deg(89.6), params: { trailer: 'long_cargo' } });
      this.add('trailer', 7269, 3576, 46, 220, { angle: deg(-90.4), params: { trailer: 'tanker_milk' } });
      this.add('dock', 7252, 3580, 66, 286, { angle: deg(-90.1) });
      this.add('dock', 7253, 3664, 70, 284, { angle: deg(-90.5) });
    }
  }

  // ======================================================================
  // RENDERING (flats under roads, solids above)
  // ======================================================================

  public render(
    flats: Phaser.GameObjects.Graphics,
    solids: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    overhead?: Phaser.GameObjects.Graphics,
    roadFlats?: Phaser.GameObjects.Graphics,
    flatTex?: FlatSurfaceTarget | null,
    solidTex?: SolidSpriteTarget | null,
    roadFlatTex?: FlatSurfaceTarget | null,
  ) {
    const M = 180;
    const x0 = Math.floor((view.x - M) / OBJ_CELL), x1 = Math.floor((view.x + view.width + M) / OBJ_CELL);
    const y0 = Math.floor((view.y - M) / OBJ_CELL), y1 = Math.floor((view.y + view.height + M) / OBJ_CELL);
    const drawn = new Set<string>();
    const flatObjs: WorldObject[] = [];
    const roadFlatObjs: WorldObject[] = [];
    const buildingApronObjs: WorldObject[] = [];
    const signRoadMarkings: WorldObject[] = [];
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (drawn.has(o.id)) continue;
          drawn.add(o.id);
          if (o.type === 'traffic_light') {
            // Static STOP line & pavement lettering bake ONCE into StaticWorldChunks;
            // only the animated LED housing renders dynamically in renderTrafficLights().
            signRoadMarkings.push(o);
            continue;
          }

          // COMPOUND: desenhado por decomposição — cada parte é renderizada
          // como um objecto normal (flats ordenados por z, sólidos por cima).
          // O composto em si não desenha nada (a caixa w/h é só para hit-test
          // e contorno de seleção no editor).
          if (o.type === 'compound') {
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              const pApron = p.type === 'building' ? getBuildingApronExtent(p) : { front: 0, side: 0, back: 0 };
              const padM = M + Math.max(pApron.front, pApron.side);
              // Culling por parte (compostos podem ser muito extensos)
              if (p.x + p.w / 2 < view.x - padM || p.x - p.w / 2 > view.x + view.width + padM) continue;
              if (p.y + p.h / 2 < view.y - padM || p.y - p.h / 2 > view.y + view.height + padM) continue;
              if (p.type === 'traffic_light') {
                signRoadMarkings.push(p);
                continue;
              }
              if (isRoadOverlayType(p.type) && roadFlats) {
                roadFlatObjs.push(p);
              } else if (isFlatType(p.type)) {
                flatObjs.push(p);
              } else {
                if (pApron.front > 0) buildingApronObjs.push(p);
                if (
                  p.type === 'sign' &&
                  (p.variant === 'stop' || p.variant === 'yield') &&
                  p.params?.approachAngle !== undefined
                ) {
                  signRoadMarkings.push(p);
                }
                this.drawSolid(solids, p, solidTex);
                if (p.type === 'lamp' && overhead) this.drawOverhead(overhead, p);
              }
            }
            continue;
          }

          // NOTE: roundabout renders in the SOLIDS layer (depth 3) so the
          // island sits above the road ribbons at a junction.
          // Crosswalks too — road paint belongs above the asphalt (see drawSolid).
          if (isRoadOverlayType(o.type) && roadFlats) {
            roadFlatObjs.push(o);
          } else if (isFlatType(o.type)) {
            // Flats are collected and drawn in z order below so a base pad
            // painted after (or in a later grid cell than) a decorated floor
            // can never cover it — parking lots always sit on top of pads.
            flatObjs.push(o);
          } else {
            if (o.type === 'building' && getBuildingApronExtent(o).front > 0) {
              buildingApronObjs.push(o);
            }
            if (
              o.type === 'sign' &&
              (o.variant === 'stop' || o.variant === 'yield') &&
              o.params?.approachAngle !== undefined
            ) {
              signRoadMarkings.push(o);
            }
            this.drawSolid(solids, o, solidTex);
            if (o.type === 'lamp' && overhead) {
              this.drawOverhead(overhead, o);
            }
          }
        }
      }
    }
    // Base pads first, painted floors on top (Array.sort is stable, so
    // objects with the same z keep their original insertion order).
    flatObjs.sort((a, b) => this.flatZ(a) - this.flatZ(b));
    for (const o of flatObjs) this.drawFlat(flats, o, flatTex);
    for (const o of buildingApronObjs) this.drawBuildingApron(flats, o, flatTex);
    if (roadFlats && roadFlatObjs.length > 0) {
      roadFlatObjs.sort((a, b) => this.flatZ(a) - this.flatZ(b));
      for (const o of roadFlatObjs) this.drawFlat(roadFlats, o, roadFlatTex ?? null);
    }
    if (signRoadMarkings.length > 0) {
      const markingTarget = roadFlats ?? solids;
      for (const o of signRoadMarkings) {
        const kind: 'traffic_light' | 'stop' | 'yield' =
          o.type === 'traffic_light' ? 'traffic_light' : (o.variant as 'stop' | 'yield');
        this.drawApproachRoadMarking(markingTarget, o, kind);
      }
    }
  }

  /**
   * Auto-aligns pre-existing STOP / Yield signs (and traffic lights missing alignment)
   * against the nearest road in `roadNetwork` so asphalt stop/yield lines and 'STOP'
   * pavement markings appear automatically across the entire map.
   */
  public syncRoadMarkingsFromNetwork(roadNetwork: RoadNetwork): number {
    let updated = 0;
    for (const o of this.objects) {
      if (o.type === 'sign' && (o.variant === 'stop' || o.variant === 'yield')) {
        if (o.params?.approachAngle !== undefined) continue;
        const resolved = IntersectionSystem.resolveRoadMarkingParams(o.x, o.y, roadNetwork);
        if (!resolved) continue;
        o.params = {
          ...(o.params || {}),
          approachAngle: resolved.approachAngle,
          roadWidth: resolved.roadWidth,
          shoulderMargin: resolved.shoulderMargin,
          stopLineOffset: resolved.stopLineOffset,
          stopLineWidth: resolved.stopLineWidth,
          ...(resolved.oneWay ? { oneWay: true } : {}),
        };
        updated++;
      } else if (o.type === 'traffic_light' && o.params?.approachAngle === undefined && !o.params?.dir) {
        const resolved = IntersectionSystem.resolveRoadMarkingParams(o.x, o.y, roadNetwork);
        if (!resolved) continue;
        o.params = {
          ...(o.params || {}),
          dir: resolved.dir,
          approachAngle: resolved.approachAngle,
          roadWidth: resolved.roadWidth,
          shoulderMargin: resolved.shoulderMargin,
          stopLineOffset: resolved.stopLineOffset,
          stopLineWidth: resolved.stopLineWidth,
          ...(resolved.oneWay ? { oneWay: true } : {}),
        };
        updated++;
      }
    }
    if (updated > 0) this.version++;
    return updated;
  }

  /** Paint order within the FLATS layer — lower = drawn first (underneath). */
  private flatZ(o: WorldObject): number {
    switch (o.type) {
      case 'pad_dirt': return 0;
      case 'pad_asphalt': return 1;
      case 'dock':
      case 'exam_dock': return 2;
      case 'parking_lot': return 3;
      case 'parking_pad': return 4;
      case 'road_turnout':
      case 'road_entry':
      case 'road_entry_y':
      case 'entrance':
      case 'entrance_y':
      case 'entrance_gas': return 5;
      case 'gas_canopy': return 6;
      default: return 3;
    }
  }

  /** Short key describing the current traffic-light phase (changes only every few seconds). */
  public getTrafficLightPhaseKey(): string {
    const s0 = this.lightState(0);
    const s1 = this.lightState(1);
    const c0 = s0.red ? 'R' : s0.amber ? 'A' : 'G';
    const c1 = s1.red ? 'R' : s1.amber ? 'A' : 'G';
    return `${c0}_${c1}`;
  }

  /** Renders only overhead cantilevered streetlamp arms/luminaires intersecting `view + margin`. */
  public renderOverhead(
    overhead: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    margin = 420,
  ) {
    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const drawn = new Set<string>();
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (drawn.has(o.id)) continue;
          if (o.type === 'lamp') {
            drawn.add(o.id);
            this.drawOverhead(overhead, o);
          } else if (o.type === 'compound') {
            drawn.add(o.id);
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'lamp') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + p.w / 2 < view.x - margin || p.x - p.w / 2 > view.x + view.width + margin) continue;
              if (p.y + p.h / 2 < view.y - margin || p.y - p.h / 2 > view.y + view.height + margin) continue;
              this.drawOverhead(overhead, p);
            }
          }
        }
      }
    }
  }

  /** Draws a single oriented rectangle via two triangles (works identically in WebGL & Canvas2D chunk baker). */
  private fillOrientedRect(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    perpX: number,
    perpY: number,
    cosA: number,
    sinA: number,
    hw: number,
    hh: number,
  ) {
    const c1x = cx + perpX * hw + cosA * hh;
    const c1y = cy + perpY * hw + sinA * hh;
    const c2x = cx - perpX * hw + cosA * hh;
    const c2y = cy - perpY * hw + sinA * hh;
    const c3x = cx - perpX * hw - cosA * hh;
    const c3y = cy - perpY * hw - sinA * hh;
    const c4x = cx + perpX * hw - cosA * hh;
    const c4y = cy + perpY * hw - sinA * hh;
    g.fillTriangle(c1x, c1y, c2x, c2y, c3x, c3y);
    g.fillTriangle(c1x, c1y, c3x, c3y, c4x, c4y);
  }

  /**
   * Paints elongated European asphalt 'STOP' lettering centered at (mcx, mcy),
   * oriented upright for drivers approaching along (cosA, sinA).
   */
  private drawPavementStopText(
    g: Phaser.GameObjects.Graphics,
    mcx: number,
    mcy: number,
    perpX: number,
    perpY: number,
    cosA: number,
    sinA: number,
    maxLaneWidth: number,
  ) {
    const totalW = Math.min(34, Math.max(18, maxLaneWidth - 8));
    const totalH = Math.round(totalW * 0.48);
    const gapW = totalW * 0.08;
    const charW = (totalW - gapW * 3) / 4;
    const strokeU = Math.max(1.4, charW * 0.27);
    const strokeV = Math.max(1.6, totalH * 0.21);

    // Helper: emits a rect defined in normalized glyph coordinates u0..u1 (left→right), v0..v1 (bottom→top)
    const rects: Array<{ u: number; v: number; hw: number; hh: number }> = [];
    const addGlyphRect = (glyphIdx: number, u0: number, u1: number, v0: number, v1: number) => {
      const gx0 = -totalW / 2 + glyphIdx * (charW + gapW);
      const x0 = gx0 + u0 * charW;
      const x1 = gx0 + u1 * charW;
      const y0 = -totalH / 2 + v0 * totalH;
      const y1 = -totalH / 2 + v1 * totalH;
      rects.push({
        u: (x0 + x1) * 0.5,
        v: (y0 + y1) * 0.5,
        hw: (x1 - x0) * 0.5,
        hh: (y1 - y0) * 0.5,
      });
    };

    const tU = strokeU / charW;
    const tV = strokeV / totalH;

    // 0: 'S'
    addGlyphRect(0, 0, 1, 1 - tV, 1);
    addGlyphRect(0, 0, tU, 0.5 - tV * 0.5, 1);
    addGlyphRect(0, 0, 1, 0.5 - tV * 0.5, 0.5 + tV * 0.5);
    addGlyphRect(0, 1 - tU, 1, 0, 0.5 + tV * 0.5);
    addGlyphRect(0, 0, 1, 0, tV);

    // 1: 'T'
    addGlyphRect(1, 0, 1, 1 - tV, 1);
    addGlyphRect(1, 0.5 - tU * 0.5, 0.5 + tU * 0.5, 0, 1);

    // 2: 'O'
    addGlyphRect(2, 0, 1, 1 - tV, 1);
    addGlyphRect(2, 0, 1, 0, tV);
    addGlyphRect(2, 0, tU, 0, 1);
    addGlyphRect(2, 1 - tU, 1, 0, 1);

    // 3: 'P'
    addGlyphRect(3, 0, tU, 0, 1);
    addGlyphRect(3, 0, 1, 1 - tV, 1);
    addGlyphRect(3, 0, 1, 0.44, 0.44 + tV);
    addGlyphRect(3, 1 - tU, 1, 0.44, 1);

    // Subtle asphalt shadow pass
    g.fillStyle(0x000000, 0.20);
    for (const r of rects) {
      const rx = mcx + perpX * r.u + cosA * r.v + 0.9;
      const ry = mcy + perpY * r.u + sinA * r.v + 0.9;
      this.fillOrientedRect(g, rx, ry, perpX, perpY, cosA, sinA, r.hw, r.hh);
    }
    // Crisp road-paint white pass
    g.fillStyle(0xe6ebf1, 0.86);
    for (const r of rects) {
      const rx = mcx + perpX * r.u + cosA * r.v;
      const ry = mcy + perpY * r.u + sinA * r.v;
      this.fillOrientedRect(g, rx, ry, perpX, perpY, cosA, sinA, r.hw, r.hh);
    }
  }

  /**
   * Paints the European/Portuguese inverted hollow white yield triangle (M12)
   * on the asphalt, pointing upstream toward approaching vehicles.
   */
  private drawPavementYieldTriangle(
    g: Phaser.GameObjects.Graphics,
    mcx: number,
    mcy: number,
    perpX: number,
    perpY: number,
    cosA: number,
    sinA: number,
    maxLaneWidth: number,
  ) {
    const triW = Math.min(26, Math.max(15, maxLaneWidth * 0.48));
    const triH = Math.round(triW * 1.18);
    const halfW = triW * 0.5;
    const halfH = triH * 0.5;
    const inset = Math.max(3.2, triW * 0.21);

    const toWorld = (u: number, v: number, ox = 0, oy = 0) => ({
      x: mcx + perpX * u + cosA * v + ox,
      y: mcy + perpY * u + sinA * v + oy,
    });

    const drawHollowTri = (ox: number, oy: number) => {
      // Outer triangle: base at +halfH (nearest yield line), apex at -halfH (toward approaching driver)
      const oL = toWorld(-halfW, halfH, ox, oy);
      const oR = toWorld(halfW, halfH, ox, oy);
      const oB = toWorld(0, -halfH, ox, oy);
      // Inner triangle scaled inward so all 3 legs have balanced visual thickness
      const iScale = Math.max(0.35, 1 - (inset * 2.1) / triW);
      const iL = toWorld(-halfW * iScale, halfH - inset * 0.85, ox, oy);
      const iR = toWorld(halfW * iScale, halfH - inset * 0.85, ox, oy);
      const iB = toWorld(0, -halfH + inset * 1.45, ox, oy);

      // 3 crisp border quads (top base, left leg, right leg)
      const fillQuad = (
        a: { x: number; y: number },
        b: { x: number; y: number },
        c: { x: number; y: number },
        d: { x: number; y: number },
      ) => {
        g.fillTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
        g.fillTriangle(a.x, a.y, c.x, c.y, d.x, d.y);
      };
      fillQuad(oL, oR, iR, iL); // top base bar
      fillQuad(oL, iL, iB, oB); // left diagonal leg
      fillQuad(oR, oB, iB, iR); // right diagonal leg
    };

    g.fillStyle(0x000000, 0.20);
    drawHollowTri(1, 1);
    g.fillStyle(0xe6ebf1, 0.86);
    drawHollowTri(0, 0);
  }

  /**
   * Paints transverse road markings on the approach lane for traffic lights,
   * STOP signs, and Yield (Cedência) signs:
   *  - `traffic_light` & `stop`: solid white transverse stop line + 'STOP' pavement stencil.
   *  - `yield`: broken/dashed European transverse yield line + inverted hollow yield triangle.
   */
  private drawApproachRoadMarking(
    g: Phaser.GameObjects.Graphics,
    o: WorldObject,
    mode: 'traffic_light' | 'stop' | 'yield',
  ) {
    const dir = o.params?.dir as 'n' | 's' | 'e' | 'w' | undefined;
    const approachAngle = o.params?.approachAngle as number | undefined;
    if (!dir && approachAngle === undefined) return;

    const inset = 4; // keep clear of the kerb and the centre line
    const gap = 6; // stop just behind the post
    let cosA: number;
    let sinA: number;
    let perpX: number;
    let perpY: number;
    let cx: number;
    let cy: number;
    let stopLineWidth: number;

    if (approachAngle !== undefined) {
      // Modern diagonal / curved / variable-width / manually road-aligned sign or signal
      cosA = Math.cos(approachAngle);
      sinA = Math.sin(approachAngle);
      perpX = -sinA;
      perpY = cosA;

      const roadHalf = ((o.params?.roadWidth as number) ?? 128) / 2;
      const shoulderMargin = (o.params?.shoulderMargin as number) ?? 28;
      const stopLineOffset = (o.params?.stopLineOffset as number) ?? (roadHalf / 2);
      stopLineWidth = (o.params?.stopLineWidth as number) ?? Math.max(12, roadHalf - inset * 2);

      const offsetFromPost = roadHalf + shoulderMargin - stopLineOffset;
      cx = o.x - perpX * offsetFromPost - cosA * gap;
      cy = o.y - perpY * offsetFromPost - sinA * gap;
    } else {
      // Legacy axis-aligned intersection (rigworld.json traffic lights with ±92/±132 offsets)
      const halfRoad = 64;
      stopLineWidth = halfRoad - inset * 2;
      const jcx = o.x + (dir === 'n' ? -92 : dir === 's' ? 92 : dir === 'e' ? 132 : -132);
      const jcy = o.y + (dir === 'n' ? -132 : dir === 's' ? 132 : dir === 'e' ? -92 : 92);

      if (dir === 'n') {
        cosA = 0; sinA = -1; perpX = 1; perpY = 0;
        cx = jcx + halfRoad / 2;
        cy = o.y + gap;
      } else if (dir === 's') {
        cosA = 0; sinA = 1; perpX = -1; perpY = 0;
        cx = jcx - halfRoad / 2;
        cy = o.y - gap;
      } else if (dir === 'e') {
        cosA = 1; sinA = 0; perpX = 0; perpY = 1;
        cx = o.x - gap;
        cy = jcy + halfRoad / 2;
      } else {
        cosA = -1; sinA = 0; perpX = 0; perpY = -1;
        cx = o.x + gap;
        cy = jcy - halfRoad / 2;
      }
    }

    if (mode === 'yield') {
      // Broken transverse yield line (European M9 / shark-tooth blocks)
      const thick = 7;
      const hh = thick / 2;
      const dashCount = Math.max(3, Math.min(6, Math.round(stopLineWidth / 12)));
      const step = stopLineWidth / dashCount;
      const dashHalfW = Math.max(2.4, step * 0.30);
      for (let i = 0; i < dashCount; i++) {
        const u = -stopLineWidth / 2 + step * (i + 0.5);
        const dx = cx + perpX * u;
        const dy = cy + perpY * u;
        g.fillStyle(0x000000, 0.22);
        this.fillOrientedRect(g, dx + 1, dy + 1, perpX, perpY, cosA, sinA, dashHalfW, hh);
        g.fillStyle(0xe6ebf1, 0.88);
        this.fillOrientedRect(g, dx, dy, perpX, perpY, cosA, sinA, dashHalfW, hh);
        g.fillStyle(0xffffff, 0.55);
        this.fillOrientedRect(g, dx, dy, perpX, perpY, cosA, sinA, Math.max(1, dashHalfW - 1), Math.max(1, hh - 1));
      }
      // Inverted white yield triangle upstream of the dashed line
      const triCx = cx - cosA * 26;
      const triCy = cy - sinA * 26;
      this.drawPavementYieldTriangle(g, triCx, triCy, perpX, perpY, cosA, sinA, stopLineWidth);
      return;
    }

    // Solid thick transverse stop bar (`traffic_light` & `stop`)
    const thick = 6;
    const hw = stopLineWidth / 2;
    const hh = thick / 2;
    g.fillStyle(0x000000, 0.22);
    this.fillOrientedRect(g, cx + 1, cy + 1, perpX, perpY, cosA, sinA, hw, hh);
    g.fillStyle(0xe6ebf1, 0.88);
    this.fillOrientedRect(g, cx, cy, perpX, perpY, cosA, sinA, hw, hh);
    g.fillStyle(0xffffff, 0.55);
    this.fillOrientedRect(g, cx, cy, perpX, perpY, cosA, sinA, Math.max(1, hw - 1.5), Math.max(1, hh - 1));

    // Painted 'STOP' pavement lettering centered upstream behind the stop line
    const textCx = cx - cosA * 21;
    const textCy = cy - sinA * 21;
    this.drawPavementStopText(g, textCx, textCy, perpX, perpY, cosA, sinA, stopLineWidth);
  }

  /** Renders only animated traffic-light LEDs intersecting `view + margin`. */
  public renderTrafficLights(
    lights: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    margin = 360,
  ) {
    lights.clear();
    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const drawn = new Set<string>();
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (drawn.has(o.id)) continue;
          if (o.type === 'traffic_light') {
            drawn.add(o.id);
            this.drawSolid(lights, o);
          } else if (o.type === 'compound') {
            drawn.add(o.id);
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'traffic_light') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + p.w / 2 < view.x - margin || p.x - p.w / 2 > view.x + view.width + margin) continue;
              if (p.y + p.h / 2 < view.y - margin || p.y - p.h / 2 > view.y + view.height + margin) continue;
              this.drawSolid(lights, p);
            }
          }
        }
      }
    }
  }

  /**
   * Renders glowing streetlamp bulb cores at base opacity (1.0) so callers can
   * modulate brightness via `overheadLights.setAlpha(lampFactor)` without
   * clearing and redrawing every frame.
   */
  public renderLampBulbs(
    overheadLights: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    margin = 420,
  ) {
    overheadLights.clear();
    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const drawn = new Set<string>();
    const drawBulb = (o: WorldObject) => {
      const prof = WorldObjects.getLampLightProfile(o);
      for (const bulb of prof.bulbs) {
        overheadLights.fillStyle(prof.bulbColor, 0.42);
        overheadLights.fillCircle(bulb.x, bulb.y, prof.bulbRadius);
        overheadLights.fillStyle(prof.bulbCoreColor, 0.96);
        overheadLights.fillCircle(bulb.x, bulb.y, prof.bulbRadius * 0.46);
      }
    };
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (drawn.has(o.id)) continue;
          if (o.type === 'lamp') {
            drawn.add(o.id);
            drawBulb(o);
          } else if (o.type === 'compound') {
            drawn.add(o.id);
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'lamp') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + p.w / 2 < view.x - margin || p.x - p.w / 2 > view.x + view.width + margin) continue;
              if (p.y + p.h / 2 < view.y - margin || p.y - p.h / 2 > view.y + view.height + margin) continue;
              drawBulb(p);
            }
          }
        }
      }
    }
  }

  /**
   * Renders animated 3-blade wind turbine rotors, translucent ground shadows,
   * nacelles, and pulsing red aviation warning beacons above vehicles & roads.
   * Uses the hub-centered `prop_wind_turbine_rotor` sprite when loaded, falling back to vector blades.
   */
  public renderWindTurbines(
    g: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    timeMs: number,
    nightAlpha: number = 0,
    margin = 520,
  ) {
    g.clear();
    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const drawn = new Set<string>();
    const hasRotorSprite = SpriteRegistry.hasTexture(this.scene, 'prop_wind_turbine_rotor');
    const seenSpriteIds = new Set<string>();

    const drawRotor = (o: WorldObject) => {
      const bladeLen = Math.max(135, Math.max(o.w, o.h) * 1.45);
      // Deterministic phase & wind speed per turbine so neighbouring rotors don't spin in robotic lockstep
      const idHash = o.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
      const phaseOffset = (Math.abs(idHash) % 628) / 100;
      const rpmRad = 0.00085 + ((Math.abs(idHash) % 7) * 0.00005);
      const rotorAng = timeMs * rpmRad + phaseOffset;
      const yaw = o.angle || -0.55; // Nacelle facing prevailing NW mountain wind

      // Hub center slightly offset along nacelle yaw
      const hubX = o.x + Math.cos(yaw) * 26;
      const hubY = o.y + Math.sin(yaw) * 26;

      const tintCol = (hex: number): number => {
        if (this.ambientTint === 0xffffff) return hex;
        const ar = (this.ambientTint >> 16) & 0xff;
        const ag = (this.ambientTint >> 8) & 0xff;
        const ab = this.ambientTint & 0xff;
        const r = Math.round((((hex >> 16) & 0xff) * ar) / 255);
        const gr = Math.round((((hex >> 8) & 0xff) * ag) / 255);
        const b = Math.round(((hex & 0xff) * ab) / 255);
        return (r << 16) | (gr << 8) | b;
      };

      // 1. Nacelle housing (elongated white aerodynamic pod rotated to wind yaw, shaded by sky ambient)
      const nx = Math.cos(yaw);
      const ny = Math.sin(yaw);
      const lx = -ny;
      const ly = nx;
      const nacBack = -28;
      const nacFront = 28;
      const nacHalfW = 13;
      g.fillStyle(tintCol(0xe2e8f0), 1);
      g.beginPath();
      g.moveTo(o.x + nx * nacBack + lx * nacHalfW, o.y + ny * nacBack + ly * nacHalfW);
      g.lineTo(o.x + nx * nacFront + lx * (nacHalfW * 0.72), o.y + ny * nacFront + ly * (nacHalfW * 0.72));
      g.lineTo(o.x + nx * nacFront - lx * (nacHalfW * 0.72), o.y + ny * nacFront - ly * (nacHalfW * 0.72));
      g.lineTo(o.x + nx * nacBack - lx * nacHalfW, o.y + ny * nacBack - ly * nacHalfW);
      g.closePath();
      g.fillPath();
      g.lineStyle(1.5, tintCol(0x64748b), 0.9);
      g.strokePath();

      // Cooling vent grille on rear of nacelle
      g.fillStyle(tintCol(0x475569), 0.85);
      g.fillCircle(o.x + nx * -16, o.y + ny * -16, 6);

      if (hasRotorSprite) {
        seenSpriteIds.add(o.id);
        let pair = this.turbineSprites.get(o.id);
        if (!pair) {
          const shadow = this.scene.add
            .image(hubX + 36, hubY + 42, 'prop_wind_turbine_rotor')
            .setOrigin(0.5, 0.5)
            .setDepth(23.5)
            .setTint(0x020617)
            .setAlpha(0.18)
            .setLighting(false);
          const rotor = this.scene.add
            .image(hubX, hubY, 'prop_wind_turbine_rotor')
            .setOrigin(0.5, 0.5)
            .setDepth(24.2)
            .setTint(this.ambientTint)
            .setLighting(false);
          pair = { shadow, rotor };
          this.turbineSprites.set(o.id, pair);
        }
        const diam = bladeLen * 2.04;
        pair.shadow
          .setPosition(hubX + 36, hubY + 42)
          .setDisplaySize(diam, diam)
          .setRotation(rotorAng)
          .setVisible(true);
        pair.rotor
          .setPosition(hubX, hubY)
          .setDisplaySize(diam, diam)
          .setRotation(rotorAng)
          .setTint(this.ambientTint)
          .setVisible(true);
      } else {
        // Vector fallback: translucent SE shadow + 3 aerodynamic blades + spinner
        const shX = hubX + 36;
        const shY = hubY + 42;
        g.fillStyle(0x020617, 0.16);
        for (let i = 0; i < 3; i++) {
          const a = rotorAng + (i * Math.PI * 2) / 3;
          const tipX = shX + Math.cos(a) * bladeLen;
          const tipY = shY + Math.sin(a) * bladeLen;
          const px = -Math.sin(a);
          const py = Math.cos(a);
          g.beginPath();
          g.moveTo(shX + px * 6, shY + py * 6);
          g.lineTo(shX + Math.cos(a) * bladeLen * 0.25 + px * 11, shY + Math.sin(a) * bladeLen * 0.25 + py * 11);
          g.lineTo(tipX + px * 2, tipY + py * 2);
          g.lineTo(tipX - px * 2, tipY - py * 2);
          g.lineTo(shX + Math.cos(a) * bladeLen * 0.25 - px * 6, shY + Math.sin(a) * bladeLen * 0.25 - py * 6);
          g.lineTo(shX - px * 6, shY - py * 6);
          g.closePath();
          g.fillPath();
        }
        for (let i = 0; i < 3; i++) {
          const a = rotorAng + (i * Math.PI * 2) / 3;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const px = -sa;
          const py = ca;
          const tipX = hubX + ca * bladeLen;
          const tipY = hubY + sa * bladeLen;
          const midX = hubX + ca * bladeLen * 0.24;
          const midY = hubY + sa * bladeLen * 0.24;
          g.fillStyle(tintCol(0xf8fafc), 0.98);
          g.beginPath();
          g.moveTo(hubX + px * 5.5, hubY + py * 5.5);
          g.lineTo(midX + px * 11, midY + py * 11);
          g.lineTo(tipX + px * 2.2, tipY + py * 2.2);
          g.lineTo(tipX - px * 2.2, tipY - py * 2.2);
          g.lineTo(midX - px * 5.5, midY - py * 5.5);
          g.lineTo(hubX - px * 5.5, hubY - py * 5.5);
          g.closePath();
          g.fillPath();
          g.lineStyle(1, 0x94a3b8, 0.8);
          g.strokePath();
          const r0X = hubX + ca * bladeLen * 0.82;
          const r0Y = hubY + sa * bladeLen * 0.82;
          g.fillStyle(0xdc2626, 0.95);
          g.beginPath();
          g.moveTo(r0X + px * 4.6, r0Y + py * 4.6);
          g.lineTo(tipX + px * 2.2, tipY + py * 2.2);
          g.lineTo(tipX - px * 2.2, tipY - py * 2.2);
          g.lineTo(r0X - px * 3.0, r0Y - py * 3.0);
          g.closePath();
          g.fillPath();
        }
        g.fillStyle(0xf1f5f9, 1);
        g.fillCircle(hubX, hubY, 12);
        g.lineStyle(1.5, 0x64748b, 0.9);
        g.strokeCircle(hubX, hubY, 12);
      }

      // 2. Pulsing red aviation obstruction beacon on rear top of nacelle
      const blink = Math.sin(timeMs * 0.004 + phaseOffset) > -0.15 ? 1 : 0.2;
      const beaconX = o.x + nx * -6;
      const beaconY = o.y + ny * -6;
      const glowAlpha = Math.max(0.28, nightAlpha * 0.7) * blink;
      g.fillStyle(0xef4444, glowAlpha);
      g.fillCircle(beaconX, beaconY, 13 + nightAlpha * 6);
      g.fillStyle(0xfca5a5, 0.95 * blink);
      g.fillCircle(beaconX, beaconY, 3.6);
    };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (drawn.has(o.id)) continue;
          if (o.type === 'wind_turbine') {
            drawn.add(o.id);
            drawRotor(o);
          } else if (o.type === 'compound') {
            drawn.add(o.id);
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'wind_turbine') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + margin < view.x || p.x - margin > view.x + view.width) continue;
              if (p.y + margin < view.y || p.y - margin > view.y + view.height) continue;
              drawRotor(p);
            }
          }
        }
      }
    }

    for (const [id, pair] of this.turbineSprites.entries()) {
      if (!seenSpriteIds.has(id)) {
        pair.shadow.setVisible(false);
        pair.rotor.setVisible(false);
      }
    }
  }

  /**
   * Renders overhead fuel station canopy roofs (`prop_gas_canopy`) above vehicles & pumps,
   * with smooth proximity translucency when the player drives beneath so pumps & lanes stay 100% readable.
   */
  public renderGasCanopies(
    view: Phaser.Geom.Rectangle,
    focusX: number,
    focusY: number,
    isEditorMode: boolean,
    dtSec: number,
    margin = 440,
  ) {
    if (!SpriteRegistry.hasTexture(this.scene, 'prop_gas_canopy')) return;
    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const seen = new Set<string>();
    const lerpK = Math.min(1, Math.max(0.08, dtSec * 8));

    const updateCanopy = (o: WorldObject) => {
      if (seen.has(o.id)) return;
      seen.add(o.id);

      const core = getGasCanopyCore(o);
      let targetAlpha = 0.96;
      if (isEditorMode) {
        targetAlpha = 0.42;
      } else {
        const dx = focusX - core.cx;
        const dy = focusY - core.cy;
        const cos = Math.cos(-core.frameAngle);
        const sin = Math.sin(-core.frameAngle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        if (Math.abs(lx) < core.deckW * 0.56 && Math.abs(ly) < core.deckH * 0.58) {
          targetAlpha = 0.22;
        }
      }

      let entry = this.gasCanopySprites.get(o.id);
      if (!entry) {
        const shadow = this.scene.add
          .image(core.cx + 10, core.cy + 14, 'prop_gas_canopy')
          .setOrigin(0.5, 0.5)
          .setDepth(17.2)
          .setTint(0x020617)
          .setAlpha(targetAlpha * 0.34)
          .setLighting(false);
        const roof = this.scene.add
          .image(core.cx, core.cy, 'prop_gas_canopy')
          .setOrigin(0.5, 0.5)
          .setDepth(17.5)
          .setAlpha(targetAlpha)
          .setTint(this.ambientTint)
          .setLighting(false);
        entry = { shadow, roof, alpha: targetAlpha };
        this.gasCanopySprites.set(o.id, entry);
      } else {
        entry.alpha += (targetAlpha - entry.alpha) * lerpK;
      }

      const style = readSpriteVisualStyle(o.params);
      const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
      const tonePreset = SPRITE_TONE_PRESETS[style.tone];
      const finalTint = blendRgbTint(this.ambientTint, tonePreset.phaserTint);
      const shPreset = style.shadow !== 'auto' ? SPRITE_SHADOW_PRESETS[style.shadow] : null;
      const shOx = shPreset ? shPreset.offsetX : 10;
      const shOy = shPreset ? shPreset.offsetY : 14;
      const shAlphaMul = shPreset ? shPreset.alpha * 0.72 : 0.34;

      // Canopy roof spans cleanly across the pump deck core (never stretched across the entry/exit funnels)
      entry.shadow
        .setPosition(core.cx + shOx, core.cy + shOy)
        .setDisplaySize(core.roofW, core.roofH)
        .setRotation(core.frameAngle)
        .setFlip(flipPreset.scaleX < 0, flipPreset.scaleY < 0)
        .setAlpha(entry.alpha * shAlphaMul)
        .setVisible(true);
      entry.roof
        .setPosition(core.cx, core.cy)
        .setDisplaySize(core.roofW, core.roofH)
        .setRotation(core.frameAngle)
        .setFlip(flipPreset.scaleX < 0, flipPreset.scaleY < 0)
        .setTint(finalTint)
        .setAlpha(entry.alpha)
        .setVisible(true);
    };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (o.type === 'gas_canopy') {
            updateCanopy(o);
          } else if (o.type === 'compound') {
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'gas_canopy') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + margin < view.x || p.x - margin > view.x + view.width) continue;
              if (p.y + margin < view.y || p.y - margin > view.y + view.height) continue;
              updateCanopy(p);
            }
          }
        }
      }
    }

    for (const [id, entry] of this.gasCanopySprites.entries()) {
      if (!seen.has(id)) {
        entry.shadow.setVisible(false);
        entry.roof.setVisible(false);
      }
    }
  }

  /**
   * Renders overhead alpine pine canopies (`prop_pine_alpine_1` / `prop_pine_alpine_2`)
   * ABOVE ground trucks & trailers (depth 13.9, below bridges at 16) so overhanging boughs
   * give unmistakable vertical height while ground shadows & solid trunks remain on the ground.
   */
  /** Lazily generates and caches crisp top-down CanvasTextures for ornamental garden tree canopies. */
  private ensureGardenTreeTexture(variant: string): string | null {
    const key = `garden_canopy_${variant}`;
    if (this.scene.textures.exists(key)) return key;

    const size = 256;
    const cx = size / 2;
    const cy = size / 2;
    const tex = this.scene.textures.createCanvas(key, size, size);
    if (!tex) return null;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, size, size);

    // Deterministic pseudo-random helper for repeatable organic foliage clusters
    const hash = (n: number) => {
      const s = Math.sin(n * 127.1 + variant.charCodeAt(0) * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };

    if (variant === 'palm') {
      // Ornamental park palm: 11 long radiating arched feathery fronds
      const fronds = 11;
      for (let i = 0; i < fronds; i++) {
        const a = (i / fronds) * Math.PI * 2 + (hash(i) - 0.5) * 0.16;
        const len = 94 + hash(i + 31) * 20;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(a);
        // Frond shadow
        ctx.fillStyle = 'rgba(8, 28, 14, 0.34)';
        ctx.beginPath();
        ctx.ellipse(len * 0.52, 4, len * 0.52, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        // Leaflets along frond spine
        for (let t = 0.18; t <= 0.96; t += 0.085) {
          const lx = t * len;
          const span = Math.sin(t * Math.PI) * 24;
          ctx.fillStyle = t > 0.65 ? '#4c9a3e' : '#2f722c';
          ctx.beginPath();
          ctx.moveTo(lx, 0);
          ctx.quadraticCurveTo(lx + 7, -span * 0.65, lx + 14, -span);
          ctx.quadraticCurveTo(lx + 4, -span * 0.28, lx - 3, 0);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(lx, 0);
          ctx.quadraticCurveTo(lx + 7, span * 0.65, lx + 14, span);
          ctx.quadraticCurveTo(lx + 4, span * 0.28, lx - 3, 0);
          ctx.fill();
        }
        // Central pale rib
        ctx.strokeStyle = '#8cc760';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * 0.94, 0);
        ctx.stroke();
        ctx.restore();
      }
      // Crown core + coconuts
      ctx.fillStyle = '#4e331c';
      for (let i = 0; i < 4; i++) {
        const a = i * (Math.PI / 2) + 0.4;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#79b84a';
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      tex.refresh();
      return key;
    }

    if (variant === 'cypress') {
      // Mediterranean stone-pine / cypress: rich dense concentric evergreen crown
      const rings: Array<{ r: number; col: string; spikes: number }> = [
        { r: 108, col: '#122f22', spikes: 18 },
        { r: 92, col: '#1c4732', spikes: 16 },
        { r: 72, col: '#286043', spikes: 14 },
        { r: 50, col: '#387d56', spikes: 12 },
        { r: 28, col: '#54a06f', spikes: 10 },
      ];
      for (let ri = 0; ri < rings.length; ri++) {
        const ring = rings[ri];
        ctx.fillStyle = ring.col;
        ctx.beginPath();
        for (let i = 0; i < ring.spikes * 2; i++) {
          const a = (i / (ring.spikes * 2)) * Math.PI * 2 + ri * 0.25;
          const jitter = 0.9 + hash(ri * 41 + i) * 0.16;
          const rad = (i % 2 === 0 ? ring.r : ring.r * 0.78) * jitter;
          const px = cx - ri * 2.5 + Math.cos(a) * rad;
          const py = cy - ri * 2.5 + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      tex.refresh();
      return key;
    }

    // Lush clustered broadleaf canopies: jacaranda (purple), cherry (sakura pink), willow (weeping emerald-lime), oak fallback
    const palettes: Record<string, [string, string, string, string, string]> = {
      jacaranda: ['#3b2466', '#5b3c9e', '#7c5cd1', '#a78bfa', '#ddd6fe'],
      cherry: ['#6b2747', '#b4487a', '#e37ba9', '#f9a8d4', '#fce7f3'],
      willow: ['#1b4728', '#2c6e3b', '#4d9646', '#7ec152', '#b8e07c'],
      oak: ['#183a20', '#25572c', '#367536', '#509441', '#7ab556'],
    };
    const pal = palettes[variant] ?? palettes.oak;

    // Outer shadow-tinted base foliage lobes
    const drawClusterLayer = (count: number, minDist: number, maxDist: number, minR: number, maxR: number, col: string, offsetX: number, offsetY: number, seedBase: number) => {
      ctx.fillStyle = col;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (hash(seedBase + i) - 0.5) * 0.55;
        const d = minDist + hash(seedBase + i + 97) * (maxDist - minDist);
        const rad = minR + hash(seedBase + i + 193) * (maxR - minR);
        ctx.beginPath();
        ctx.arc(cx + offsetX + Math.cos(a) * d, cy + offsetY + Math.sin(a) * d, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawClusterLayer(22, 42, 74, 24, 38, pal[0], 3, 4, 10);
    drawClusterLayer(26, 26, 70, 20, 34, pal[1], 0, 1, 200);
    drawClusterLayer(26, 12, 62, 16, 28, pal[2], -4, -4, 400);
    drawClusterLayer(22, 6, 48, 12, 22, pal[3], -7, -7, 600);
    // Sunlit blossom/leaf speckles on top-left
    drawClusterLayer(34, 4, 60, 4, 9, pal[4], -9, -9, 800);

    // Extra cascading weeping tendrils for willow
    if (variant === 'willow') {
      ctx.strokeStyle = 'rgba(146, 212, 106, 0.55)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * Math.PI * 2 + hash(i + 900) * 0.18;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
        ctx.lineTo(cx + Math.cos(a) * (96 + hash(i + 940) * 18), cy + Math.sin(a) * (96 + hash(i + 940) * 18));
        ctx.stroke();
      }
    }

    tex.refresh();
    return key;
  }

  public renderPineCanopies(
    view: Phaser.Geom.Rectangle,
    focusX: number,
    focusY: number,
    isEditorMode: boolean,
    dtSec: number,
    margin = 220,
    timeSec = 0,
    windVx = 22,
    windVy = 9,
    windSpeedKmh = 18,
    rainIntensity = 0,
  ) {
    const hasP1 = SpriteRegistry.hasTexture(this.scene, 'prop_pine_alpine_1');
    const hasP2 = SpriteRegistry.hasTexture(this.scene, 'prop_pine_alpine_2');
    const hasSnow1 = SpriteRegistry.hasTexture(this.scene, 'prop_pine_snow_1');
    const hasSnow2 = SpriteRegistry.hasTexture(this.scene, 'prop_pine_snow_2');
    const hasOasisPalms = SpriteRegistry.hasTexture(this.scene, 'prop_desert_oasis_palms');
    const hasD1 = SpriteRegistry.hasTexture(this.scene, 'prop_tree_deciduous_1');
    const hasD2 = SpriteRegistry.hasTexture(this.scene, 'prop_tree_deciduous_2');
    const hasJacaranda = SpriteRegistry.hasTexture(this.scene, 'prop_tree_jacaranda');
    const hasWillow = SpriteRegistry.hasTexture(this.scene, 'prop_tree_willow');
    const hasCherry = SpriteRegistry.hasTexture(this.scene, 'prop_tree_cherry');
    const hasPalm = SpriteRegistry.hasTexture(this.scene, 'prop_tree_palm');
    const hasCypress = SpriteRegistry.hasTexture(this.scene, 'prop_tree_cypress');

    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const seen = new Set<string>();
    const lerpK = Math.min(1, Math.max(0.1, dtSec * 9));

    // Precompute normalized wind direction & gentle sway amplitude once per frame (0 allocations)
    const windMag = Math.hypot(windVx, windVy);
    const wDirX = windMag > 0.01 ? windVx / windMag : 0.92;
    const wDirY = windMag > 0.01 ? windVy / windMag : 0.39;
    const wPerpX = -wDirY;
    const wPerpY = wDirX;
    const windNorm = Phaser.Math.Clamp((windSpeedKmh - 6) / 34, 0, 1);
    const swayPx = isEditorMode ? 0 : Phaser.Math.Clamp(1.4 + windNorm * 1.3 + rainIntensity * 0.75, 0, 3.4);
    const rotAmp = isEditorMode ? 0 : Phaser.Math.Clamp(0.024 + windNorm * 0.024 + rainIntensity * 0.016, 0, 0.068);

    const resolveCanopyTexKey = (o: WorldObject, idHash: number): string | null => {
      if (o.type === 'pine_tree') {
        if (o.variant === 'snow' && (hasSnow1 || hasSnow2)) {
          return hasSnow1 && hasSnow2
            ? (idHash % 2 === 0 ? 'prop_pine_snow_1' : 'prop_pine_snow_2')
            : (hasSnow1 ? 'prop_pine_snow_1' : 'prop_pine_snow_2');
        }
        if (!hasP1 && !hasP2) return null;
        return hasP1 && hasP2
          ? (idHash % 2 === 0 ? 'prop_pine_alpine_1' : 'prop_pine_alpine_2')
          : (hasP1 ? 'prop_pine_alpine_1' : 'prop_pine_alpine_2');
      }
      // garden_tree ornamental species — prefer detailed RGBA sprites, fallback to procedural canopy
      const variant = o.variant ?? 'oak';
      if (variant === 'oasis_palms' && hasOasisPalms) return 'prop_desert_oasis_palms';
      if (variant === 'oak' && (hasD1 || hasD2)) {
        return hasD1 && hasD2
          ? (idHash % 2 === 0 ? 'prop_tree_deciduous_1' : 'prop_tree_deciduous_2')
          : (hasD1 ? 'prop_tree_deciduous_1' : 'prop_tree_deciduous_2');
      }
      if (variant === 'jacaranda' && hasJacaranda) return 'prop_tree_jacaranda';
      if (variant === 'willow' && hasWillow) return 'prop_tree_willow';
      if (variant === 'cherry' && hasCherry) return 'prop_tree_cherry';
      if (variant === 'palm' && hasPalm) return 'prop_tree_palm';
      if (variant === 'cypress' && hasCypress) return 'prop_tree_cypress';
      return this.ensureGardenTreeTexture(variant);
    };

    const updateCanopy = (o: WorldObject) => {
      if (seen.has(o.id)) return;
      const idHash = Math.abs(o.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 19));
      const texKey = resolveCanopyTexKey(o, idHash);
      if (!texKey) return;
      seen.add(o.id);

      const canopySize = Math.max(o.w, o.h) * (o.type === 'garden_tree' ? 1.12 : 1.18);
      const baseRot = o.angle + ((idHash % 360) * Math.PI) / 180;

      // Deterministic spatially-phased breeze & gust wave (keeps crowns anchored over their trunks)
      let ox = o.x;
      let oy = o.y;
      let rot = baseRot;
      let sizeScale = 1;
      if (swayPx > 0.01) {
        const gustPhase = (o.x * wDirX + o.y * wDirY) * 0.0075 - timeSec * 1.95;
        const gust = 0.55 + 0.45 * Math.sin(gustPhase + Math.sin((o.x * wPerpX + o.y * wPerpY) * 0.0045 + timeSec * 0.65));
        const treePhase = timeSec * (2.25 + (idHash % 7) * 0.14) + o.x * 0.036 + o.y * 0.029 + (idHash % 19) * 0.37;
        const primary = Math.sin(treePhase);
        const flutter = Math.sin(treePhase * 1.73 + 1.1);
        const along = (0.34 * gust + 0.66 * primary * (0.65 + 0.35 * gust)) * swayPx;
        const across = flutter * swayPx * 0.28;
        ox += wDirX * along + wPerpX * across;
        oy += wDirY * along + wPerpY * across;
        rot += (primary * 0.72 + flutter * 0.28) * rotAmp * (0.65 + 0.35 * gust);
        sizeScale = 1 + primary * 0.013 * (0.6 + 0.4 * windNorm);
      }

      // Keep branches vividly overhanging over the truck, with gentle translucency only when
      // the cab itself slides directly beneath the boughs so the player never loses orientation.
      let targetAlpha = 1.0;
      if (isEditorMode) {
        targetAlpha = 0.86;
      } else {
        const d = Math.hypot(focusX - o.x, focusY - o.y);
        if (d < canopySize * 0.44) {
          targetAlpha = 0.68;
        }
      }

      let entry = this.pineCanopySprites.get(o.id);
      if (!entry) {
        const canopy = this.scene.add
          .image(ox, oy, texKey)
          .setOrigin(0.5, 0.5)
          .setDepth(13.9)
          .setAlpha(targetAlpha)
          .setTint(this.ambientTint)
          .setLighting(false);
        entry = { canopy, alpha: targetAlpha };
        this.pineCanopySprites.set(o.id, entry);
      } else {
        if (entry.canopy.texture.key !== texKey) {
          entry.canopy.setTexture(texKey);
        }
        entry.alpha += (targetAlpha - entry.alpha) * lerpK;
      }

      const style = readSpriteVisualStyle(o.params);
      const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
      const tonePreset = SPRITE_TONE_PRESETS[style.tone];
      const finalTint = blendRgbTint(this.ambientTint, tonePreset.phaserTint);

      const drawSize = canopySize * sizeScale;
      entry.canopy
        .setPosition(ox, oy)
        .setDisplaySize(drawSize, drawSize)
        .setRotation(rot)
        .setFlip(flipPreset.scaleX < 0, flipPreset.scaleY < 0)
        .setTint(finalTint)
        .setAlpha(entry.alpha)
        .setVisible(true);
    };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (o.type === 'pine_tree' || o.type === 'garden_tree') {
            updateCanopy(o);
          } else if (o.type === 'compound') {
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'pine_tree' && parts[i].type !== 'garden_tree') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + margin < view.x || p.x - margin > view.x + view.width) continue;
              if (p.y + margin < view.y || p.y - margin > view.y + view.height) continue;
              updateCanopy(p);
            }
          }
        }
      }
    }

    for (const [id, entry] of this.pineCanopySprites.entries()) {
      if (!seen.has(id)) {
        entry.canopy.setVisible(false);
      }
    }
  }

  /**
   * Renders overhead lamp sprites (`prop_lamp_street`, `prop_lamp_double`, `prop_lamp_historic`,
   * `prop_lamp_solar`, `prop_lamp_floodlight`) above vehicles (depth 14).
   * Each variant anchors cleanly at its base/plinth so luminaire heads align with `getLampLightProfile`.
   */
  public renderOverheadLamps(view: Phaser.Geom.Rectangle, margin = 420) {
    const hasStreet = SpriteRegistry.hasTexture(this.scene, 'prop_lamp_street');
    const hasDouble = SpriteRegistry.hasTexture(this.scene, 'prop_lamp_double');
    const hasHistoric = SpriteRegistry.hasTexture(this.scene, 'prop_lamp_historic');
    const hasSolar = SpriteRegistry.hasTexture(this.scene, 'prop_lamp_solar');
    const hasFloodlight = SpriteRegistry.hasTexture(this.scene, 'prop_lamp_floodlight');

    WorldObjects.streetLampSpriteLoaded = hasStreet;
    WorldObjects.doubleLampSpriteLoaded = hasDouble;
    WorldObjects.solarLampSpriteLoaded = hasSolar;
    WorldObjects.floodlightLampSpriteLoaded = hasFloodlight;

    if (!hasStreet && !hasDouble && !hasHistoric && !hasSolar && !hasFloodlight) {
      for (const img of this.streetLampSprites.values()) img.setVisible(false);
      return;
    }

    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const seen = new Set<string>();

    const updateLamp = (o: WorldObject) => {
      const v = o.variant || 'street';
      let texKey: 'prop_lamp_street' | 'prop_lamp_double' | 'prop_lamp_historic' | 'prop_lamp_solar' | 'prop_lamp_floodlight';
      let originX = 0.057;
      let originY = 0.5;
      let baseRef = 14;
      let maxScale = 2.2;
      let wMult = 80;
      let hMult = 9.25;
      let hasVariantTex = false;

      switch (v) {
        case 'double':
          texKey = 'prop_lamp_double';
          hasVariantTex = hasDouble;
          originX = 0.5;
          originY = 0.5;
          wMult = 148;
          hMult = 12.54;
          break;
        case 'historic':
          texKey = 'prop_lamp_historic';
          hasVariantTex = hasHistoric;
          originX = 0.5;
          originY = 0.5;
          wMult = 22;
          hMult = 22;
          break;
        case 'solar':
          texKey = 'prop_lamp_solar';
          hasVariantTex = hasSolar;
          originX = 0.05;
          originY = 0.5;
          wMult = 86;
          hMult = 26.88;
          break;
        case 'floodlight':
          texKey = 'prop_lamp_floodlight';
          hasVariantTex = hasFloodlight;
          originX = 0.175;
          originY = 0.494;
          baseRef = 22;
          maxScale = 2.5;
          wMult = 66;
          hMult = 41.4;
          break;
        case 'street':
        default:
          texKey = 'prop_lamp_street';
          hasVariantTex = hasStreet;
          break;
      }

      if (!hasVariantTex) return;
      if (seen.has(o.id)) return;
      seen.add(o.id);

      const s = Math.max(0.7, Math.min(maxScale, Math.max(o.w, o.h) / baseRef));
      let img = this.streetLampSprites.get(o.id);
      if (!img) {
        img = this.scene.add
          .image(o.x, o.y, texKey)
          .setOrigin(originX, originY)
          .setDepth(14)
          .setLighting(false);
        this.streetLampSprites.set(o.id, img);
      } else if (img.texture.key !== texKey) {
        img.setTexture(texKey);
      }
      img
        .setOrigin(originX, originY)
        .setPosition(o.x, o.y)
        .setDisplaySize(wMult * s, hMult * s)
        .setRotation(o.angle)
        .setTint(this.ambientTint)
        .setVisible(true);
    };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (o.type === 'lamp') {
            updateLamp(o);
          } else if (o.type === 'compound') {
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'lamp') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + margin < view.x || p.x - margin > view.x + view.width) continue;
              if (p.y + margin < view.y || p.y - margin > view.y + view.height) continue;
              updateLamp(p);
            }
          }
        }
      }
    }

    for (const [id, img] of this.streetLampSprites.entries()) {
      if (!seen.has(id)) img.setVisible(false);
    }
  }

  /**
   * Renders overhead cantilevered European traffic signal housings (`prop_traffic_light`) at depth 14
   * so vehicles pass beneath the arm while glowing LED lenses render on top at depth 14.5.
   */
  public renderOverheadTrafficLights(view: Phaser.Geom.Rectangle, margin = 380) {
    if (!SpriteRegistry.hasTexture(this.scene, 'prop_traffic_light')) {
      for (const img of this.trafficLightSprites.values()) img.setVisible(false);
      return;
    }

    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const seen = new Set<string>();

    const updateSignal = (o: WorldObject) => {
      if (seen.has(o.id)) return;
      seen.add(o.id);

      let img = this.trafficLightSprites.get(o.id);
      if (!img) {
        img = this.scene.add
          .image(o.x, o.y, 'prop_traffic_light')
          .setOrigin(0.985, 0.469)
          .setDepth(14)
          .setLighting(false);
        this.trafficLightSprites.set(o.id, img);
      }
      img
        .setPosition(o.x, o.y)
        .setDisplaySize(72, 20.1)
        .setRotation(o.angle)
        .setTint(this.ambientTint)
        .setVisible(true);
    };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (o.type === 'traffic_light') {
            updateSignal(o);
          } else if (o.type === 'compound') {
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].type !== 'traffic_light') continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x + margin < view.x || p.x - margin > view.x + view.width) continue;
              if (p.y + margin < view.y || p.y - margin > view.y + view.height) continue;
              updateSignal(p);
            }
          }
        }
      }
    }

    for (const [id, img] of this.trafficLightSprites.entries()) {
      if (!seen.has(id)) img.setVisible(false);
    }
  }

  /**
   * Traffic lights + glowing streetlamp bulbs — unlit emissive layer.
   * Actual ground/building illumination is handled by WorldLightPools + Phaser 4 WebGL Lights.
   */
  public renderLights(
    lights: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    lampFactor = 0,
    overheadLights?: Phaser.GameObjects.Graphics,
  ) {
    this.renderTrafficLights(lights, view, 160);
    if (overheadLights) {
      if (lampFactor > 0.04) {
        this.renderLampBulbs(overheadLights, view, 160);
        overheadLights.setAlpha(lampFactor);
      } else {
        overheadLights.clear();
      }
    }
  }

  /** Fast spatial-grid lookup of light-emitting prefabs intersecting the view (including compound parts). */
  public getEmittersInView(view: Phaser.Geom.Rectangle, margin = 400): WorldObject[] {
    const x0 = Math.floor((view.x - margin) / OBJ_CELL), x1 = Math.floor((view.x + view.width + margin) / OBJ_CELL);
    const y0 = Math.floor((view.y - margin) / OBJ_CELL), y1 = Math.floor((view.y + view.height + margin) / OBJ_CELL);
    const seen = new Set<string>();
    const out: WorldObject[] = [];
    const isEmitter = (t: WorldObject['type']) =>
      t === 'lamp' || t === 'traffic_light' || t === 'gas_canopy' || t === 'gas_pump' || t === 'price_sign';
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.grid.get(`${cx}_${cy}`);
        if (!list) continue;
        for (const o of list) {
          if (seen.has(o.id)) continue;
          if (isEmitter(o.type)) {
            seen.add(o.id);
            out.push(o);
          } else if (o.type === 'compound') {
            seen.add(o.id);
            const parts = compoundParts(o);
            for (let i = 0; i < parts.length; i++) {
              if (!isEmitter(parts[i].type)) continue;
              const p = compoundPartWorldObject(o, i);
              if (!p) continue;
              if (p.x < view.x - margin || p.x > view.x + view.width + margin) continue;
              if (p.y < view.y - margin || p.y > view.y + view.height + margin) continue;
              out.push(p);
            }
          }
        }
      }
    }
    return out;
  }

  private rotated(g: Phaser.GameObjects.Graphics, o: WorldObject, fn: () => void) {
    if (o.angle === 0) { fn(); return; }
    g.save();
    g.translateCanvas(o.x, o.y);
    g.rotateCanvas(o.angle);
    g.translateCanvas(-o.x, -o.y);
    fn();
    g.restore();
  }

  private fillTexturedFlatRect(
    flatTex: FlatSurfaceTarget,
    o: WorldObject,
    pattern: CanvasPattern,
    glazeColor: string,
    borderColor?: string,
    borderWidth = 2,
  ) {
    const ctx = flatTex.ctx;
    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.angle !== 0) ctx.rotate(o.angle);
    const hw = o.w / 2;
    const hh = o.h / 2;
    ctx.fillStyle = pattern;
    ctx.fillRect(-hw, -hh, o.w, o.h);
    if (glazeColor) {
      ctx.fillStyle = glazeColor;
      ctx.fillRect(-hw, -hh, o.w, o.h);
    }
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = borderWidth;
      ctx.strokeRect(-hw, -hh, o.w, o.h);
    }
    ctx.restore();
    flatTex.markUsed();
  }

  private drawFlat(g: Phaser.GameObjects.Graphics, o: WorldObject, flatTex?: FlatSurfaceTarget | null) {
    this.rotated(g, o, () => {
      const x0 = o.x - o.w / 2, y0 = o.y - o.h / 2;
      switch (o.type) {
        case 'dock': {
          // Cais portuário/industrial: sprite dedicado (`prop_dock`) com extensão em betão para docas alongadas
          const dockImg = flatTex?.images?.prop_dock;
          if (flatTex && dockImg) {
            const ctx = flatTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            const hw = o.w / 2;
            const hh = o.h / 2;
            if (o.h > o.w * 1.25) {
              // Baía profunda de reboque (ex. 112x300): laje de betão a toda a altura + cabeça da doca sem distorção no topo (-Y)
              if (flatTex.patterns.concrete) {
                ctx.fillStyle = flatTex.patterns.concrete;
                ctx.fillRect(-hw, -hh, o.w, o.h);
                ctx.fillStyle = 'rgba(24, 30, 42, 0.34)';
                ctx.fillRect(-hw, -hh, o.w, o.h);
              } else {
                ctx.fillStyle = '#475569';
                ctx.fillRect(-hw, -hh, o.w, o.h);
              }
              const headH = Math.min(o.h, Math.max(o.w, 96));
              ctx.drawImage(dockImg, -hw, -hh, o.w, headH);
              // Guias amarelas discretas a prolongar a baía até à traseira
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
              ctx.lineWidth = 2;
              ctx.strokeRect(-hw + 4, -hh + headH - 2, o.w - 8, o.h - headH - 2);
              ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
              ctx.lineWidth = 2;
              ctx.strokeRect(-hw, -hh, o.w, o.h);
            } else if (o.w > o.h * 1.25) {
              // Cais largo horizontal: repete módulos lado a lado proporcionalmente
              const natAspect = dockImg.width > 0 && dockImg.height > 0 ? dockImg.width / dockImg.height : 1;
              const tiles = Math.max(1, Math.round((o.w / Math.max(1, o.h)) / natAspect));
              const tileW = o.w / tiles;
              for (let i = 0; i < tiles; i++) {
                ctx.drawImage(dockImg, -hw + i * tileW, -hh, tileW, o.h);
              }
            } else {
              ctx.drawImage(dockImg, -hw, -hh, o.w, o.h);
            }
            ctx.restore();
            flatTex.markUsed();
            break;
          }
          // Vector fallback when sprite is unavailable
          if (flatTex?.patterns.concrete) {
            this.fillTexturedFlatRect(
              flatTex,
              o,
              flatTex.patterns.concrete,
              'rgba(24, 30, 42, 0.46)',
              'rgba(18, 24, 34, 0.85)',
              2,
            );
          } else {
            g.fillStyle(0x475569, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0x3b4252, 1);
            g.fillRect(x0 + 3, y0 + 10, o.w - 6, o.h - 13);
            // Juntas da laje
            g.lineStyle(1, 0x2a303c, 0.7);
            g.lineBetween(o.x, y0 + 12, o.x, y0 + o.h - 4);
            g.lineBetween(x0 + 4, o.y + 4, x0 + o.w - 4, o.y + 4);
          }
          // Rebordo do lado da água / encosto + defensas pretas
          g.fillStyle(0x1e222a, 1);
          g.fillRect(x0, y0, o.w, 10);
          g.fillStyle(0x0f1217, 1);
          for (const fx of [x0 + o.w * 0.22, x0 + o.w * 0.78]) {
            g.fillRoundedRect(fx - 10, y0 - 2, 20, 7, 2);
          }
          // Faixa amarela de segurança junto ao cais
          g.lineStyle(2.5, 0xfacc15, 0.85);
          g.strokeRect(x0 + 5, y0 + 13, o.w - 10, o.h - 18);
          // Plataforma niveladora metálica + batentes
          g.fillStyle(0x64748b, 1);
          g.fillRect(o.x - 16, y0 + 16, 32, 22);
          g.lineStyle(1.5, 0x1e293b, 0.9);
          g.strokeRect(o.x - 16, y0 + 16, 32, 22);
          g.fillStyle(0x11151d, 1);
          g.fillRect(o.x - 22, y0 + 14, 5, 16);
          g.fillRect(o.x + 17, y0 + 14, 5, 16);
          // Cabeços de amarração em ferro fundido nos cantos frontais
          for (const bx of [x0 + 12, x0 + o.w - 12]) {
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(bx, y0 + 18, 5);
            g.fillStyle(0xfacc15, 0.9);
            g.fillCircle(bx, y0 + 18, 2.2);
          }
          break;
        }
        case 'exam_dock': {
          const examImg = flatTex?.images?.prop_exam_dock;
          if (flatTex && examImg) {
            const ctx = flatTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            ctx.drawImage(examImg, -o.w / 2, -o.h / 2, o.w, o.h);
            ctx.restore();
            flatTex.markUsed();
            break;
          }
          g.fillStyle(0x1d3b45, 1);
          g.fillRect(x0, y0, o.w, o.h);
          g.lineStyle(3, 0x22d3ee, 0.95);
          g.strokeRect(x0 + 3, y0 + 3, o.w - 6, o.h - 6);
          g.lineStyle(2, 0x22d3ee, 0.5);
          for (let yy = y0 + 14; yy < y0 + o.h - 8; yy += 22) {
            g.lineBetween(x0 + 8, yy, x0 + o.w - 8, yy);
          }
          break;
        }
        case 'parking_pad': {
          // Universal trailer parking bay — pure visual variants (asphalt, concrete,
          // hazard, clean) with zero link to any license or trailer type.
          const style: ParkingPadStyle =
            o.variant === 'concrete' || o.variant === 'hazard' || o.variant === 'clean'
              ? o.variant
              : 'asphalt';

          const padImg = flatTex?.images?.[SpriteRegistry.getParkingPadPropKey(style)];
          if (flatTex && padImg && padImg.width > 0 && padImg.height > 0) {
            const ctx = flatTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            const natAspect = padImg.height / padImg.width;
            const worldAspect = o.h / Math.max(1, o.w);
            if (Math.abs(worldAspect - natAspect) > 0.85) {
              this.drawVerticalSlicedFlatSprite(ctx, padImg, o.w, o.h, 0.22, 0.14);
            } else {
              ctx.drawImage(padImg, -o.w / 2, -o.h / 2, o.w, o.h);
            }
            ctx.restore();
            flatTex.markUsed();
            break;
          }

          const palette = {
            asphalt:  { bg: 0x1c2027, border: 0xfacc15, corner: 0xfde047, stop: 0xe2e8f0, guide: 0x64748b },
            concrete: { bg: 0x353d49, border: 0xe2e8f0, corner: 0xfacc15, stop: 0xf8fafc, guide: 0x94a3b8 },
            hazard:   { bg: 0x1e232b, border: 0xf59e0b, corner: 0xfacc15, stop: 0xfacc15, guide: 0x94a3b8 },
            clean:    { bg: 0x222934, border: 0xcbd5e1, corner: 0x38bdf8, stop: 0xf1f5f9, guide: 0x64748b },
          }[style];

          // Base slab (seamless concrete/asphalt texture when available, procedural fallback otherwise)
          const padPattern =
            style === 'concrete'
              ? flatTex?.patterns.concrete ?? null
              : flatTex?.patterns.asphalt ?? null;
          if (flatTex && padPattern) {
            const glaze = style === 'concrete'
              ? 'rgba(26, 32, 44, 0.48)'
              : style === 'clean'
              ? 'rgba(18, 24, 34, 0.42)'
              : 'rgba(14, 18, 26, 0.44)';
            this.fillTexturedFlatRect(flatTex, o, padPattern, glaze);
          } else {
            g.fillStyle(palette.bg, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Concrete expansion joints & subtle tire wear tracks
            if (style === 'concrete') {
              g.lineStyle(1.5, 0x28303b, 0.85);
              for (let sy = y0 + 84; sy < y0 + o.h - 24; sy += 84) {
                g.lineBetween(x0 + 3, sy, x0 + o.w - 3, sy);
              }
            }
          }
          if (style === 'concrete') {
            g.fillStyle(0x2a313c, 0.28);
            const trackW = Math.min(18, o.w * 0.14);
            g.fillRect(o.x - o.w * 0.24 - trackW / 2, y0 + 26, trackW, o.h - 58);
            g.fillRect(o.x + o.w * 0.24 - trackW / 2, y0 + 26, trackW, o.h - 58);
          }

          // Hazard side stripes along left & right edges
          if (style === 'hazard') {
            g.fillStyle(0x11151b, 0.9);
            g.fillRect(x0 + 3, y0 + 3, 9, o.h - 6);
            g.fillRect(x0 + o.w - 12, y0 + 3, 9, o.h - 6);
            g.fillStyle(0xfacc15, 0.78);
            for (let sy = y0 + 6; sy < y0 + o.h - 14; sy += 24) {
              g.fillRect(x0 + 4, sy, 7, 11);
              g.fillRect(x0 + o.w - 11, sy, 7, 11);
            }
          }

          // Bay boundary outline + high-contrast corner brackets
          const inset = style === 'hazard' ? 14 : 4;
          g.lineStyle(2, palette.border, 0.55);
          g.strokeRect(x0 + inset, y0 + 4, o.w - inset * 2, o.h - 8);
          g.lineStyle(3, palette.corner, 0.9);
          const b = 22;
          for (const [cx, cy, dx, dy] of [
            [x0 + inset, y0 + 4, 1, 1], [x0 + o.w - inset, y0 + 4, -1, 1],
            [x0 + inset, y0 + o.h - 4, 1, -1], [x0 + o.w - inset, y0 + o.h - 4, -1, -1],
          ]) {
            g.lineBetween(cx, cy, cx + dx * b, cy);
            g.lineBetween(cx, cy, cx, cy + dy * b);
          }

          // Subtle center alignment guide dashes (helps reversing any trailer straight in)
          g.lineStyle(2, palette.guide, 0.42);
          for (let gy = y0 + 34; gy < y0 + o.h - 76; gy += 32) {
            g.lineBetween(o.x, gy, o.x, Math.min(gy + 16, y0 + o.h - 76));
          }

          // Wheel-stop bar at the nose end (local -y)
          g.fillStyle(palette.stop, 0.78);
          g.fillRect(x0 + inset + 10, y0 + 10, o.w - (inset + 10) * 2, 6);

          // Entry apron + chevrons pointing into the bay (local +y end)
          if (style !== 'clean') {
            g.lineStyle(2, palette.border, 0.36);
            for (let hx = x0 + inset + 4; hx < x0 + o.w - inset - 4; hx += 24) {
              g.lineBetween(hx, y0 + o.h - 4, Math.min(hx + 20, x0 + o.w - inset - 4), y0 + o.h - 26);
            }
          }
          const chevY = y0 + o.h - 42;
          g.lineStyle(2.2, palette.corner, 0.65);
          for (let k = 0; k < 3; k++) {
            const cy = chevY - k * 16;
            if (cy < y0 + 36) break;
            const s = 10;
            g.beginPath();
            g.moveTo(o.x - s, cy + s);
            g.lineTo(o.x, cy);
            g.lineTo(o.x + s, cy + s);
            g.strokePath();
          }
          break;
        }
        case 'pad_asphalt': {
          // Industrial yard apron — brushed concrete slabs when textured, procedural dark asphalt fallback
          if (flatTex?.patterns.concrete) {
            this.fillTexturedFlatRect(
              flatTex,
              o,
              flatTex.patterns.concrete,
              'rgba(18, 22, 30, 0.58)',
              'rgba(14, 18, 24, 0.82)',
              2,
            );
            break;
          }
          g.fillStyle(0x262b33, 1);
          g.fillRect(x0, y0, o.w, o.h);
          const num = parseInt(o.id.replace(/\D/g, ''), 10) || 0;
          for (let i = 0; i < 26; i++) {
            const r = Math.sin(num * 13.7 + i * 91.7) * 43758.5453;
            const f = r - Math.floor(r);
            const r2 = Math.sin(num * 7.3 + i * 57.1) * 24634.63;
            const f2 = r2 - Math.floor(r2);
            g.fillStyle(0x2e343d, 0.5);
            g.fillRect(x0 + 4 + f * (o.w - 14), y0 + 4 + f2 * (o.h - 14), 6, 6);
          }
          g.lineStyle(1.5, 0x1e232a, 0.9);
          if (o.w >= o.h) {
            for (let sx = x0 + 110; sx < x0 + o.w - 40; sx += 220) g.lineBetween(sx, y0 + 3, sx, y0 + o.h - 3);
          } else {
            for (let sy = y0 + 110; sy < y0 + o.h - 40; sy += 220) g.lineBetween(x0 + 3, sy, x0 + o.w - 3, sy);
          }
          g.lineStyle(2, 0x14181e, 0.8);
          g.strokeRect(x0, y0, o.w, o.h);
          break;
        }
        case 'pad_dirt': {
          // Dirt/gravel yard base — seamless gravel texture when available, procedural earth fallback
          if (flatTex?.patterns.dirt) {
            this.fillTexturedFlatRect(
              flatTex,
              o,
              flatTex.patterns.dirt,
              'rgba(38, 26, 14, 0.16)',
              'rgba(42, 30, 18, 0.78)',
              2,
            );
            break;
          }
          g.fillStyle(0x54452e, 1);
          g.fillRect(x0, y0, o.w, o.h);
          const num = parseInt(o.id.replace(/\D/g, ''), 10) || 0;
          const horiz = o.w >= o.h;
          g.lineStyle(3, 0x483b27, 0.55);
          for (const frac of [0.22, 0.5, 0.78]) {
            const off = (horiz ? o.h : o.w) * frac;
            if (horiz) g.lineBetween(x0 + 10, y0 + off - 5, x0 + o.w - 10, y0 + off - 5);
            else g.lineBetween(x0 + off - 5, y0 + 10, x0 + off - 5, y0 + o.h - 10);
            g.lineBetween(
              horiz ? x0 + 10 : x0 + off + 5, horiz ? y0 + off + 5 : y0 + 10,
              horiz ? x0 + o.w - 10 : x0 + off + 5, horiz ? y0 + off + 5 : y0 + o.h - 10,
            );
          }
          for (let i = 0; i < 20; i++) {
            const r = Math.sin(num * 17.3 + i * 71.3) * 43758.5453;
            const f = r - Math.floor(r);
            const r2 = Math.sin(num * 5.9 + i * 33.7) * 15463.25;
            const f2 = r2 - Math.floor(r2);
            g.fillStyle(0x63523a, 0.7);
            g.fillRect(x0 + 4 + f * (o.w - 12), y0 + 4 + f2 * (o.h - 12), 4, 4);
          }
          g.lineStyle(2, 0x3e321f, 0.9);
          g.strokeRect(x0, y0, o.w, o.h);
          break;
        }
        case 'parking_lot': {
          if (flatTex?.patterns.asphalt) {
            this.fillTexturedFlatRect(flatTex, o, flatTex.patterns.asphalt, 'rgba(14, 18, 26, 0.44)');
          } else {
            g.fillStyle(0x1c2027, 1);
            g.fillRect(x0, y0, o.w, o.h);
          }
          g.lineStyle(2, 0xe2e8f0, 0.5);
          g.strokeRect(x0 + 3, y0 + 3, o.w - 6, o.h - 6);
          // Slot rows painted along the short axis, aisle down the middle
          g.lineStyle(2, 0xe2e8f0, 0.38);
          const along = Math.max(o.w, o.h);
          const depth = Math.min(o.w, o.h);
          const horizontal = o.w >= o.h;
          const slot = 100;
          const slots = Math.floor(along / slot);
          const start = -along / 2 + (along - slots * slot) / 2 + slot;
          for (let i = 0; i < slots - 1; i++) {
            const pos = start + i * slot;
            if (horizontal) {
              g.lineBetween(o.x + pos, y0 + 6, o.x + pos, y0 + depth / 2 - 14);
              g.lineBetween(o.x + pos, y0 + depth / 2 + 14, o.x + pos, y0 + depth - 6);
            } else {
              g.lineBetween(x0 + 6, o.y + pos, x0 + depth / 2 - 14, o.y + pos);
              g.lineBetween(x0 + depth / 2 + 14, o.y + pos, x0 + depth - 6, o.y + pos);
            }
          }
          g.lineStyle(2, 0xfacc15, 0.25);
          if (horizontal) g.lineBetween(x0 + 6, o.y, x0 + o.w - 6, o.y);
          else g.lineBetween(o.x, y0 + 6, o.x, y0 + o.h - 6);

          // Parked cars (deterministic per object + slot, ~75% occupancy)
          if (o.params?.cars !== false && depth / 2 - 14 >= 72) {
            const num = parseInt(o.id.replace(/\D/g, ''), 10) || 0;
            const palette = [0xd8dde3, 0x9aa2ac, 0x2b3440, 0x3a5a8c, 0x8c3a3a, 0x3a6b4f, 0xc9a227];
            const spritePalette = ['#f8fafc', '#b8c2ce', '#4b5563', '#5b8fd9', '#d15454', '#529b70', '#eab840'];
            const carImg = flatTex?.images?.prop_parking_lot_car;
            const drawCar = (cx: number, cy: number, vert: boolean, r: number, flipDir: boolean) => {
              const colorIdx = Math.floor(r * palette.length) % palette.length;
              const L = 64, W = 28;
              if (flatTex && carImg && carImg.width > 0 && carImg.height > 0) {
                const tinted = this.getTintedFlatImage(carImg, spritePalette[colorIdx], 'parking_car');
                const ctx = flatTex.ctx;
                ctx.save();
                ctx.translate(o.x, o.y);
                if (o.angle !== 0) ctx.rotate(o.angle);
                ctx.translate(cx - o.x, cy - o.y);
                const carAngle = vert
                  ? (flipDir ? Math.PI : 0)
                  : (flipDir ? -Math.PI / 2 : Math.PI / 2);
                ctx.rotate(carAngle);
                ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
                ctx.fillRect(-W / 2 + 2, -L / 2 + 3, W, L);
                ctx.drawImage(tinted, -W / 2, -L / 2, W, L);
                ctx.restore();
                flatTex.markUsed();
                return;
              }
              const col = palette[colorIdx];
              g.fillStyle(0x000000, 0.3);
              if (vert) g.fillRect(cx - W / 2 + 2, cy - L / 2 + 3, W, L);
              else g.fillRect(cx - L / 2 + 2, cy - W / 2 + 3, L, W);
              g.fillStyle(col, 1);
              if (vert) {
                g.fillRect(cx - W / 2, cy - L / 2, W, L);
                g.fillStyle(0x1e242e, 1);
                g.fillRect(cx - W / 2 + 3, cy - L / 2 + 16, W - 6, 9);
                g.fillRect(cx - W / 2 + 3, cy + L / 2 - 16, W - 6, 9);
              } else {
                g.fillRect(cx - L / 2, cy - W / 2, L, W);
                g.fillStyle(0x1e242e, 1);
                g.fillRect(cx - L / 2 + 16, cy - W / 2 + 3, 9, W - 6);
                g.fillRect(cx + L / 2 - 16, cy - W / 2 + 3, 9, W - 6);
              }
            };
            const rnd = (k: number) => {
              const s = Math.sin(num * 12.9898 + k * 78.233) * 43758.5453;
              return s - Math.floor(s);
            };
            for (let k = 0; k < slots; k++) {
              const centre = start + k * slot - slot / 2;
              const fillRoll = rnd(k * 3 + 1);
              if (fillRoll < 0.28) continue; // empty slot
              const col = rnd(k * 3 + 2);
              const jit = (rnd(k * 3 + 3) - 0.5) * 8;
              if (horizontal) {
                drawCar(o.x + centre + jit, y0 + depth * 0.27, false, col, rnd(k * 3 + 7) > 0.5);
                if (rnd(k * 3 + 5) > 0.3) {
                  drawCar(o.x + centre + jit, y0 + depth * 0.73, false, rnd(k * 3 + 6), rnd(k * 3 + 8) > 0.5);
                }
              } else {
                drawCar(x0 + depth * 0.27, o.y + centre + jit, true, col, rnd(k * 3 + 7) > 0.5);
                if (rnd(k * 3 + 5) > 0.3) {
                  drawCar(x0 + depth * 0.73, o.y + centre + jit, true, rnd(k * 3 + 6), rnd(k * 3 + 8) > 0.5);
                }
              }
            }
          }
          break;
        }
        case 'entrance': {
          const apronPat = flatTex?.patterns.concrete ?? flatTex?.patterns.asphalt ?? null;
          if (flatTex && apronPat) {
            this.fillTexturedFlatRect(flatTex, o, apronPat, 'rgba(20, 25, 34, 0.44)');
          } else {
            g.fillStyle(0x2e333d, 1);
            g.fillRect(x0, y0, o.w, o.h);
          }
          g.lineStyle(2, 0xe2e8f0, 0.45);
          g.strokeRect(x0 + 3, y0 + 3, o.w - 6, o.h - 6);
          // Door sill stripes on the far edge + centre guide dashes
          g.fillStyle(0xe2e8f0, 0.5);
          g.fillRect(x0 + 10, y0 + o.h - 10, o.w - 20, 5);
          g.lineStyle(2, 0xe2e8f0, 0.3);
          for (let yy = y0 + 24; yy < y0 + o.h - 20; yy += 34) {
            g.lineBetween(o.x - 5, yy, o.x + 5, yy + 16);
          }
          break;
        }
        case 'entrance_y': {
          // Y-fork driveway — two lanes open onto the yard (local +y mouth)
          // and converge into a single stem leading to the building door
          // (local -y). Green fork pad + chevrons, like a haulier entrance.
          const mark = ENTRANCE_MARKS[String(o.params?.mark || 'green')] || ENTRANCE_MARKS.green;
          const half = Math.max(26, o.w * 0.16); // stem half-width
          const yj = y0 + o.h * 0.46;            // fork junction
          const texPat = flatTex?.patterns.concrete ?? flatTex?.patterns.asphalt ?? null;
          const entrySprite = flatTex?.images?.prop_road_entry_access;
          let texturedFill = false;
          if (flatTex && (texPat || entrySprite)) {
            const ctx = flatTex.ctx;
            const hw = o.w / 2;
            const hh = o.h / 2;
            const lyj = -hh + o.h * 0.46;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            ctx.beginPath();
            ctx.moveTo(-hw, hh);
            ctx.lineTo(-half, lyj);
            ctx.lineTo(-half, -hh);
            ctx.lineTo(half, -hh);
            ctx.lineTo(half, lyj);
            ctx.lineTo(hw, hh);
            ctx.closePath();
            ctx.clip();
            if (texPat) {
              ctx.fillStyle = texPat;
              ctx.fillRect(-hw, -hh, o.w, o.h);
              ctx.fillStyle = 'rgba(20, 25, 34, 0.44)';
              ctx.fillRect(-hw, -hh, o.w, o.h);
            } else if (entrySprite) {
              ctx.filter = 'brightness(0.84) contrast(1.04)';
              ctx.drawImage(entrySprite, -hw, -hh, o.w, o.h);
            }
            ctx.restore();
            flatTex.markUsed();
            texturedFill = true;
          }
          // Y-shaped apron (mouth spans the full bottom edge)
          if (!texturedFill) {
            g.fillStyle(0x2e333d, 1);
          }
          g.beginPath();
          g.moveTo(x0, y0 + o.h);
          g.lineTo(o.x - half, yj);
          g.lineTo(o.x - half, y0);
          g.lineTo(o.x + half, y0);
          g.lineTo(o.x + half, yj);
          g.lineTo(x0 + o.w, y0 + o.h);
          g.closePath();
          if (!texturedFill) {
            g.fillPath();
          }
          g.lineStyle(2, 0xe2e8f0, 0.45);
          g.strokePath();
          // Stop bar + door sill at the stem top (building side)
          g.fillStyle(0xe2e8f0, 0.5);
          g.fillRect(o.x - half, y0 + 8, half * 2, 5);
          // Fork pad — hatched triangle filling the junction
          const tipY = yj - (yj - y0) * 0.62;
          g.fillStyle(mark, 0.5);
          g.beginPath();
          g.moveTo(o.x - half, yj);
          g.lineTo(o.x + half, yj);
          g.lineTo(o.x, tipY);
          g.closePath();
          g.fillPath();
          g.lineStyle(1.5, mark, 0.8);
          g.strokePath();
          g.lineStyle(2, mark, 0.45);
          for (let i = 1; i <= 3; i++) {
            const t = i / 4;
            const ly = yj + (tipY - yj) * t;
            const lw = half * (1 - t);
            g.lineBetween(o.x - lw, ly, o.x + lw, ly);
          }
          // Chevrons on each branch pointing into the fork
          const chev = (px: number, py: number) => {
            const s = 9;
            g.beginPath();
            g.moveTo(px - s, py + s);
            g.lineTo(px, py);
            g.lineTo(px + s, py + s);
            g.strokePath();
          };
          g.lineStyle(2.5, mark, 0.75);
          for (const side of [-1, 1]) {
            const bx = o.x + side * o.w * 0.28;
            chev(bx, yj + o.h * 0.26);
            chev(o.x + side * o.w * 0.13, yj + o.h * 0.4);
          }
          break;
        }
        case 'entrance_gas': {
          // Entrada de posto de combustível — pista em alcatrão com ilhas de abastecimento e setas
          const pumps = Math.max(1, Math.min(2, Number(o.params?.pumps ?? 1) || 1));
          const gasPat = flatTex?.patterns.asphalt ?? null;
          if (flatTex && gasPat) {
            this.fillTexturedFlatRect(flatTex, o, gasPat, 'rgba(13, 18, 26, 0.36)');
          } else {
            g.fillStyle(0x1e2634, 1);
            g.fillRect(x0, y0, o.w, o.h);
          }
          g.lineStyle(2, 0x3a4457, 0.9);
          g.strokeRect(x0 + 2, y0 + 2, o.w - 4, o.h - 4);
          // Juntas e faixa de saída/entrada
          g.fillStyle(0xe2e8f0, 0.65);
          g.fillRect(x0 + 10, y0 + o.h - 10, o.w - 20, 5);
          g.lineStyle(2, 0x10b981, 0.75);
          g.lineBetween(x0 + 8, y0 + 6, x0 + o.w - 8, y0 + 6);
          // Ilhas de bombas — lancil arredondado, pilaretes amarelos, corpo branco/esmeralda e ecrã digital
          const iw = Math.max(24, o.w * 0.18);
          const iy0 = y0 + o.h * 0.18, ih = o.h * 0.56;
          const cxL = x0 + iw * 0.72, cxR = x0 + o.w - iw * 0.72;
          for (const cx of pumps === 2 ? [cxL, cxR] : [cxL]) {
            g.fillStyle(0x334155, 1);
            g.fillRoundedRect(cx - iw / 2, iy0, iw, ih, 6);
            g.lineStyle(2, 0xfacc15, 0.7);
            g.strokeRoundedRect(cx - iw / 2, iy0, iw, ih, 6);
            const pw = iw * 0.62;
            g.fillStyle(0xe2e8f0, 1);
            g.fillRoundedRect(cx - pw / 2, iy0 + 10, pw, ih - 20, 3);
            g.fillStyle(0x10b981, 1);
            g.fillRect(cx - pw / 2, iy0 + 10, pw, 6);
            g.fillStyle(0x0b1016, 1);
            g.fillRect(cx - pw / 2 + 3, iy0 + 20, pw - 6, 18);
            g.fillStyle(0x22c55e, 0.95);
            g.fillRect(cx - pw / 2 + 6, iy0 + 24, pw - 12, 4);
            g.fillStyle(0xf59e0b, 0.95);
            g.fillRect(cx - pw / 2 + 6, iy0 + 31, pw - 16, 3);
            g.fillStyle(0xfacc15, 1);
            g.fillCircle(cx, iy0 + 4, 2.5);
            g.fillCircle(cx, iy0 + ih - 4, 2.5);
          }
          // Setas de circulação na faixa de passagem
          const acx = pumps === 2 ? o.x : x0 + o.w * 0.62;
          for (let k = 0; k < 2; k++) {
            const ay = y0 + o.h * (0.58 + k * 0.2);
            const s = 9;
            g.fillStyle(0xf87171, 0.9);
            g.beginPath();
            g.moveTo(acx - s, ay - s);
            g.lineTo(acx + s, ay - s);
            g.lineTo(acx, ay + s);
            g.closePath();
            g.fillPath();
          }
          break;
        }
        case 'road_entry': {
          // Road-coloured entrance apron with flared mouth (local +y meets the road,
          // local -y meets building/yard). Matches asphalt 0x1e2634 & edge 0x3a4457.
          const lanes = Number(o.params?.lanes ?? 1) === 2 ? 2 : 1;
          const island = !!o.params?.island;
          const entryImg = flatTex?.images?.prop_road_entry_access;
          if (flatTex && entryImg && entryImg.width > 0 && entryImg.height > 0) {
            const ctx = flatTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            ctx.filter = 'brightness(0.78) contrast(1.06)';
            ctx.drawImage(entryImg, -o.w / 2, -o.h / 2, o.w, o.h);
            ctx.filter = 'none';
            if (lanes === 2) {
              const flare = Math.min(o.w * 0.22, 44);
              const stemW = o.w - flare * 2;
              if (island) {
                const iw = Math.min(22, Math.max(12, stemW * 0.14));
                const iy0 = -o.h / 2 + 16;
                const ih = Math.max(24, o.h - 46);
                ctx.fillStyle = '#283140';
                ctx.beginPath();
                ctx.roundRect(-iw / 2, iy0, iw, ih, iw / 2);
                ctx.fill();
                ctx.strokeStyle = 'rgba(58, 68, 87, 0.95)';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
                ctx.lineWidth = 1.5;
                for (let hy = iy0 + 10; hy < iy0 + ih - 8; hy += 12) {
                  ctx.beginPath();
                  ctx.moveTo(-iw * 0.28, hy);
                  ctx.lineTo(iw * 0.28, hy - 4);
                  ctx.stroke();
                }
              } else {
                ctx.strokeStyle = 'rgba(250, 204, 21, 0.88)';
                ctx.lineWidth = 3.5;
                for (let yy = -o.h / 2 + 10; yy < o.h / 2 - 28; yy += 30) {
                  ctx.beginPath();
                  ctx.moveTo(0, yy);
                  ctx.lineTo(0, Math.min(yy + 16, o.h / 2 - 26));
                  ctx.stroke();
                }
              }
            }
            ctx.restore();
            flatTex.markUsed();
            break;
          }

          const flare = Math.min(o.w * 0.22, lanes === 2 ? 44 : 34);
          const flareH = Math.min(o.h * 0.42, 68);
          const sx0 = x0 + flare;
          const sx1 = x0 + o.w - flare;
          const jy = y0 + o.h - flareH;

          // Asphalt polygon (covers road border cleanly at local +y)
          g.fillStyle(0x1e2634, 1);
          g.beginPath();
          g.moveTo(sx0, y0);
          g.lineTo(sx1, y0);
          g.lineTo(sx1, jy);
          g.lineTo(x0 + o.w, y0 + o.h);
          g.lineTo(x0, y0 + o.h);
          g.lineTo(sx0, jy);
          g.closePath();
          g.fillPath();

          // Side edge curbs (left & right only — both ends stay open)
          g.lineStyle(3, 0x3a4457, 0.9);
          g.beginPath();
          g.moveTo(sx0 + 4, y0);
          g.lineTo(sx0 + 4, jy);
          g.lineTo(x0 + 5, y0 + o.h - 2);
          g.strokePath();
          g.beginPath();
          g.moveTo(sx1 - 4, y0);
          g.lineTo(sx1 - 4, jy);
          g.lineTo(x0 + o.w - 5, y0 + o.h - 2);
          g.strokePath();

          const drawArrow = (ax: number, ay: number, dirY: number) => {
            const s = 7;
            g.lineStyle(2.5, 0xe2e8f0, 0.55);
            g.lineBetween(ax, ay - dirY * s * 1.2, ax, ay + dirY * s * 1.2);
            g.beginPath();
            g.moveTo(ax - s, ay + dirY * 2);
            g.lineTo(ax, ay + dirY * s * 1.2);
            g.lineTo(ax + s, ay + dirY * 2);
            g.strokePath();
          };

          if (lanes === 1) {
            // Threshold yield dashes near road mouth + subtle entry arrow
            const ty = y0 + o.h - 18;
            g.lineStyle(3, 0xe2e8f0, 0.72);
            for (let lx = sx0 + 10; lx < sx1 - 12; lx += 18) {
              g.lineBetween(lx, ty, Math.min(lx + 10, sx1 - 10), ty);
            }
            drawArrow(o.x, y0 + o.h * 0.45, -1);
          } else {
            const stemW = sx1 - sx0;
            if (island) {
              // Central painted/curbed refuge island dividing entry & exit lanes
              const iw = Math.min(22, Math.max(12, stemW * 0.14));
              const iy0 = y0 + 16;
              const ih = Math.max(24, o.h - 46);
              g.fillStyle(0x283140, 1);
              g.fillRoundedRect(o.x - iw / 2, iy0, iw, ih, iw / 2);
              g.lineStyle(2, 0x3a4457, 0.95);
              g.strokeRoundedRect(o.x - iw / 2, iy0, iw, ih, iw / 2);
              g.lineStyle(1.5, 0xfacc15, 0.65);
              for (let hy = iy0 + 10; hy < iy0 + ih - 8; hy += 12) {
                g.lineBetween(o.x - iw * 0.28, hy, o.x + iw * 0.28, hy - 4);
              }
            } else {
              // Yellow dashed centreline matching arterial roads
              g.lineStyle(4, 0xfacc15, 0.88);
              for (let yy = y0 + 10; yy < y0 + o.h - 28; yy += 32) {
                g.lineBetween(o.x, yy, o.x, Math.min(yy + 18, y0 + o.h - 26));
              }
            }
            // Right-hand outgoing stop line (left side when heading +y toward main road)
            const stopY = y0 + o.h - 18;
            g.lineStyle(4, 0xe2e8f0, 0.85);
            g.lineBetween(sx0 + 10, stopY, o.x - (island ? 14 : 6), stopY);
            // Directional arrows (exit +y on left half, entry -y on right half)
            const laneOffset = stemW * 0.27;
            drawArrow(o.x - laneOffset, y0 + o.h * 0.46, 1);
            drawArrow(o.x + laneOffset, y0 + o.h * 0.46, -1);
          }
          break;
        }
        case 'road_entry_y': {
          // Road-coloured Y-fork junction: two slip lanes at local +y merge into a
          // single 1- or 2-lane stem at local -y.
          const lanes = Number(o.params?.lanes ?? 1) === 2 ? 2 : 1;
          const stemHalf = lanes === 2
            ? Math.max(48, Math.min(o.w * 0.2, 82))
            : Math.max(28, Math.min(o.w * 0.13, 48));
          const armW = lanes === 2 ? stemHalf * 1.65 : stemHalf * 1.85;
          const yj = y0 + o.h * 0.44;
          const splitX = Math.max(stemHalf * 0.72, o.w * 0.14);
          const botY = y0 + o.h;

          let texturedFill = false;
          const yPat = flatTex?.patterns.asphalt ?? null;
          const yImg = flatTex?.images?.prop_road_entry_access;
          if (flatTex && (yPat || yImg)) {
            const ctx = flatTex.ctx;
            const hw = o.w / 2;
            const hh = o.h / 2;
            const lyj = -hh + o.h * 0.44;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            ctx.beginPath();
            ctx.moveTo(-stemHalf, -hh);
            ctx.lineTo(stemHalf, -hh);
            ctx.lineTo(stemHalf, lyj);
            ctx.lineTo(hw, hh);
            ctx.lineTo(-hw, hh);
            ctx.lineTo(-stemHalf, lyj);
            ctx.closePath();
            ctx.clip();
            if (yPat) {
              ctx.fillStyle = yPat;
              ctx.fillRect(-hw, -hh, o.w, o.h);
              ctx.fillStyle = 'rgba(13, 18, 26, 0.36)';
              ctx.fillRect(-hw, -hh, o.w, o.h);
            } else if (yImg) {
              ctx.filter = 'brightness(0.78) contrast(1.06)';
              ctx.drawImage(yImg, -hw, -hh, o.w, o.h);
            }
            ctx.restore();
            flatTex.markUsed();
            texturedFill = true;
          }

          // Outer Y asphalt fill (procedural fallback)
          if (!texturedFill) {
            g.fillStyle(0x1e2634, 1);
            g.beginPath();
            g.moveTo(o.x - stemHalf, y0);
            g.lineTo(o.x + stemHalf, y0);
            g.lineTo(o.x + stemHalf, yj);
            g.lineTo(x0 + o.w, botY);
            g.lineTo(x0, botY);
            g.lineTo(o.x - stemHalf, yj);
            g.closePath();
            g.fillPath();
          }

          // Central triangular curbed splitter island between the two branches
          const islandTopY = yj + 14;
          const islandBotY = botY;
          const islandHalf = Math.max(18, o.w / 2 - armW);
          if (islandHalf > 12) {
            g.fillStyle(0x283140, 1);
            g.beginPath();
            g.moveTo(o.x, islandTopY);
            g.lineTo(o.x + islandHalf, islandBotY);
            g.lineTo(o.x - islandHalf, islandBotY);
            g.closePath();
            g.fillPath();
            g.lineStyle(3, 0x3a4457, 0.95);
            g.strokePath();
            // Subtle yellow chevron stripes inside island nose
            g.lineStyle(2, 0xfacc15, 0.55);
            for (let k = 1; k <= 3; k++) {
              const t = k / 4;
              const cy = islandTopY + (islandBotY - islandTopY) * t;
              const hw = islandHalf * t * 0.72;
              g.lineBetween(o.x - hw, cy, o.x + hw, cy);
            }
          } else if (splitX > 0) {
            g.lineStyle(2, 0xfacc15, 0.7);
            g.lineBetween(o.x, islandTopY, o.x, botY - 8);
          }

          // Outer side kerbs (left & right)
          g.lineStyle(3, 0x3a4457, 0.9);
          g.beginPath();
          g.moveTo(o.x - stemHalf + 4, y0);
          g.lineTo(o.x - stemHalf + 4, yj);
          g.lineTo(x0 + 5, botY - 2);
          g.strokePath();
          g.beginPath();
          g.moveTo(o.x + stemHalf - 4, y0);
          g.lineTo(o.x + stemHalf - 4, yj);
          g.lineTo(x0 + o.w - 5, botY - 2);
          g.strokePath();

          if (lanes === 2) {
            // Yellow dashed centrelines along stem and both Y branches
            g.lineStyle(4, 0xfacc15, 0.85);
            for (let yy = y0 + 10; yy < yj - 6; yy += 30) {
              g.lineBetween(o.x, yy, o.x, Math.min(yy + 16, yj - 4));
            }
            const lStartX = o.x, lStartY = yj + 4;
            const lEndX = x0 + armW * 0.5, lEndY = botY - 18;
            const rEndX = x0 + o.w - armW * 0.5, rEndY = botY - 18;
            for (const [ex, ey] of [[lEndX, lEndY], [rEndX, rEndY]]) {
              const dist = Math.hypot(ex - lStartX, ey - lStartY);
              for (let s = 8; s < dist - 14; s += 30) {
                const t0 = s / dist, t1 = Math.min((s + 16) / dist, 1);
                g.lineBetween(
                  Phaser.Math.Linear(lStartX, ex, t0), Phaser.Math.Linear(lStartY, ey, t0),
                  Phaser.Math.Linear(lStartX, ex, t1), Phaser.Math.Linear(lStartY, ey, t1),
                );
              }
            }
          }

          // Yield/stop threshold dashes across left and right road mouths
          const mouthY = botY - 16;
          g.lineStyle(3, 0xe2e8f0, 0.78);
          const drawMouthDash = (mx0: number, mx1: number) => {
            for (let lx = mx0; lx < mx1 - 10; lx += 18) {
              g.lineBetween(lx, mouthY, Math.min(lx + 10, mx1), mouthY);
            }
          };
          drawMouthDash(x0 + 14, o.x - islandHalf - 8);
          drawMouthDash(o.x + islandHalf + 8, x0 + o.w - 14);
          break;
        }
        case 'road_turnout': {
          // Road-coloured roadside turnout / parking bay (local +y is the open edge
          // abutting the main road, with diagonal tapers on both ends).
          const layout = String(o.params?.layout || 'layby');
          const turnoutImg = flatTex?.images?.[SpriteRegistry.getRoadTurnoutPropKey(layout)];
          if (flatTex && turnoutImg && turnoutImg.width > 0 && turnoutImg.height > 0) {
            const ctx = flatTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            ctx.filter = 'brightness(0.78) contrast(1.06)';
            ctx.drawImage(turnoutImg, -o.w / 2, -o.h / 2, o.w, o.h);
            ctx.filter = 'none';
            ctx.restore();
            flatTex.markUsed();
            break;
          }

          const taper = Math.min(o.w * 0.16, layout === 'layby' || layout === 'parallel' ? 76 : 64);

          // Trapezoidal asphalt apron (matching road colour 0x1e2634)
          g.fillStyle(0x1e2634, 1);
          g.beginPath();
          g.moveTo(x0 + taper, y0);
          g.lineTo(x0 + o.w - taper, y0);
          g.lineTo(x0 + o.w, y0 + o.h);
          g.lineTo(x0, y0 + o.h);
          g.closePath();
          g.fillPath();

          // Outer edge kerb along left taper, back edge, and right taper (road edge stays open)
          g.lineStyle(3, 0x3a4457, 0.92);
          g.beginPath();
          g.moveTo(x0 + 4, y0 + o.h - 2);
          g.lineTo(x0 + taper + 2, y0 + 4);
          g.lineTo(x0 + o.w - taper - 2, y0 + 4);
          g.lineTo(x0 + o.w - 4, y0 + o.h - 2);
          g.strokePath();

          // Dashed shoulder separator along the road mouth (local +y)
          const sepY = y0 + o.h - 10;
          g.lineStyle(2.5, 0xe2e8f0, 0.6);
          for (let lx = x0 + 18; lx < x0 + o.w - 22; lx += 28) {
            g.lineBetween(lx, sepY, Math.min(lx + 15, x0 + o.w - 18), sepY);
          }

          const innerX0 = x0 + taper + 10;
          const innerX1 = x0 + o.w - taper - 10;
          const innerW = Math.max(40, innerX1 - innerX0);

          if (layout === 'layby') {
            // Parallel hatched yellow safety chevrons tucked inside the taper triangles
            g.lineStyle(2, 0xfacc15, 0.45);
            for (let k = 1; k <= 3; k++) {
              const frac = k / 4;
              const bx = x0 + taper * frac;
              const by = y0 + o.h - 14;
              const tx = x0 + taper + 6;
              const ty = y0 + 12 + (o.h - 26) * (1 - frac);
              g.lineBetween(bx + 8, by, tx, ty);
              g.lineBetween(x0 + o.w - (bx - x0) - 8, by, x0 + o.w - taper - 6, ty);
            }
            g.lineStyle(2.5, 0xfacc15, 0.65);
            g.lineBetween(innerX0, y0 + 14, innerX0 + 24, y0 + 14);
            g.lineBetween(innerX1 - 24, y0 + 14, innerX1, y0 + 14);
          } else if (layout === 'parallel') {
            // Parallel parking stalls along the back kerb
            const bayLen = innerW >= 290 ? 150 : Math.max(95, innerW / 2);
            const count = Math.max(1, Math.floor(innerW / bayLen));
            const actualLen = innerW / count;
            const bayDepth = Math.min(o.h - 22, 62);
            g.lineStyle(2.5, 0xe2e8f0, 0.78);
            for (let i = 0; i <= count; i++) {
              const bx = innerX0 + i * actualLen;
              g.lineBetween(bx, y0 + 8, bx, y0 + 8 + bayDepth);
              // T-tick at road side of stall line
              const tx0 = Math.max(innerX0, bx - 10);
              const tx1 = Math.min(innerX1, bx + 10);
              g.lineBetween(tx0, y0 + 8 + bayDepth, tx1, y0 + 8 + bayDepth);
            }
          } else if (layout === 'perpendicular') {
            // 90-degree perpendicular parking bays anchored at back kerb (y0)
            const stallW = 58;
            const count = Math.max(2, Math.floor(innerW / stallW));
            const usedW = count * stallW;
            const startX = o.x - usedW / 2;
            const stallD = Math.min(o.h * 0.56, 108);
            g.lineStyle(2.5, 0xe2e8f0, 0.8);
            for (let i = 0; i <= count; i++) {
              const bx = startX + i * stallW;
              g.lineBetween(bx, y0 + 8, bx, y0 + 8 + stallD);
            }
            // Wheel stops inside each stall
            g.fillStyle(0x64748b, 0.9);
            for (let i = 0; i < count; i++) {
              const bx = startX + i * stallW + 10;
              g.fillRoundedRect(bx, y0 + 15, stallW - 20, 6, 2);
            }
          } else {
            // 45-degree diagonal parking bays ('diagonal' for cars, 'diagonal_truck' for trucks)
            const isTruck = layout === 'diagonal_truck';
            const pitch = isTruck ? 112 : 66;
            const stallD = Math.min(o.h * (isTruck ? 0.62 : 0.56), isTruck ? 168 : 98);
            const skewX = stallD * 0.82; // ~40–45° pull-in angle
            // Ensure top ends (innerX0..innerX1) AND bottom-left edge stay cleanly inside the trapezoid
            const botLeftMin = x0 + taper * (1 - (8 + stallD) / o.h) + 12;
            const minStart = Math.max(botLeftMin, innerX0 - skewX);
            const maxEnd = innerX1 - skewX;
            const usable = Math.max(pitch, maxEnd - minStart);
            const count = Math.max(2, Math.floor(usable / pitch));
            const totalSpan = count * pitch;
            const startX = (minStart + maxEnd - totalSpan) / 2;

            g.lineStyle(isTruck ? 3 : 2.5, isTruck ? 0xfacc15 : 0xe2e8f0, 0.82);
            for (let i = 0; i <= count; i++) {
              const bx = startX + i * pitch;
              g.lineBetween(bx + skewX, y0 + 8, bx, y0 + 8 + stallD);
            }
            // Angled wheel stops near the back of each bay
            g.lineStyle(isTruck ? 5 : 4, 0x64748b, 0.92);
            for (let i = 0; i < count; i++) {
              const cx = startX + (i + 0.5) * pitch + skewX * 0.78;
              const cy = y0 + 18;
              const stopHalf = isTruck ? 24 : 13;
              g.lineBetween(cx - stopHalf, cy, cx + stopHalf, cy);
            }
          }
          break;
        }
        case 'gas_canopy': {
          // Base paramétrica de estação de serviço com acessos em funil (1 via -> múltiplas pistas -> 1 via),
          // adaptável a estradas à direita, esquerda, acima, abaixo ou passante, nos formatos Autoestrada e Secundário 1 Bomba.
          const core = getGasCanopyCore(o);
          const {
            style,
            accessSide,
            frameAngle,
            uW,
            uH,
            deckLeft,
            deckRight,
            deckTop,
            deckBottom,
            deckW,
            deckH,
            deckCx,
            neckW,
            splitterBand,
            lanes,
          } = core;
          const isSecondary = style === 'secondary';
          const isThrough = accessSide === 'through';
          const halfW = uW * 0.5;
          const halfH = uH * 0.5;
          const roadLip = 16; // cobre limpo a linha de berma da estrada adjacente
          const mouthInset = 6;
          const mouthFlare = isSecondary ? 22 : 30;
          const funnelSpan = Math.max(40, halfH - deckH * 0.5);

          // ---- 1. Caminho Canvas2D de alta fidelidade (alcatrão texturado sem costuras + curvas Bézier + marcações) ----
          if (flatTex?.ctx) {
            const ctx = flatTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (frameAngle !== 0) ctx.rotate(frameAngle);

            const traceFunnelPath = (c: CanvasRenderingContext2D) => {
              c.beginPath();
              if (isThrough) {
                const nHalf = neckW * 0.5;
                // Boca norte (saída/entrada superior) -> alarga para a pista -> converge para boca sul
                c.moveTo(-nHalf, -halfH - roadLip);
                c.lineTo(nHalf, -halfH - roadLip);
                c.lineTo(nHalf, -halfH + mouthInset);
                c.bezierCurveTo(
                  nHalf, -halfH + funnelSpan * 0.45,
                  deckRight, deckTop - funnelSpan * 0.42,
                  deckRight, deckTop,
                );
                c.lineTo(deckRight, deckBottom);
                c.bezierCurveTo(
                  deckRight, deckBottom + funnelSpan * 0.42,
                  nHalf, halfH - funnelSpan * 0.45,
                  nHalf, halfH - mouthInset,
                );
                c.lineTo(nHalf, halfH + roadLip);
                c.lineTo(-nHalf, halfH + roadLip);
                c.lineTo(-nHalf, halfH - mouthInset);
                c.bezierCurveTo(
                  -nHalf, halfH - funnelSpan * 0.45,
                  deckLeft, deckBottom + funnelSpan * 0.42,
                  deckLeft, deckBottom,
                );
                c.lineTo(deckLeft, deckTop);
                c.bezierCurveTo(
                  deckLeft, deckTop - funnelSpan * 0.42,
                  -nHalf, -halfH + funnelSpan * 0.45,
                  -nHalf, -halfH + mouthInset,
                );
                c.closePath();
              } else {
                // Acesso lateral pela estrada em +X: 1 via entra no topo-direita -> abre em funil para todas as pistas -> converge para 1 via na base-direita
                const roadX = halfW;
                const mouthX = halfW + roadLip;
                const topOuterY = -halfH + mouthInset;
                const topInnerY = Math.min(deckTop - 18, topOuterY + neckW + mouthFlare);
                const botOuterY = halfH - mouthInset;
                const botInnerY = Math.max(deckBottom + 18, botOuterY - neckW - mouthFlare);

                c.moveTo(mouthX, topOuterY);
                c.lineTo(roadX, topOuterY);
                // Curva exterior superior: entrada única abre suavemente até à faixa mais externa (PESADOS)
                c.bezierCurveTo(
                  deckLeft + deckW * 0.34, topOuterY,
                  deckLeft, -halfH + funnelSpan * 0.44,
                  deckLeft, deckTop,
                );
                // Borda exterior reta ao longo da zona das bombas
                c.lineTo(deckLeft, deckBottom);
                // Curva exterior inferior: faixa externa converge suavemente até à saída única na estrada
                c.bezierCurveTo(
                  deckLeft, halfH - funnelSpan * 0.44,
                  deckLeft + deckW * 0.34, botOuterY,
                  roadX, botOuterY,
                );
                c.lineTo(mouthX, botOuterY);
                // Boca inferior de saída (aberta sobre a estrada)
                c.lineTo(mouthX, botInnerY);
                c.lineTo(roadX, botInnerY);
                // Curva interior inferior contornando o separador verde
                c.bezierCurveTo(
                  deckRight + splitterBand * 0.36, botInnerY - 6,
                  deckRight, deckBottom + funnelSpan * 0.34,
                  deckRight, deckBottom,
                );
                // Borda interior reta das bombas junto ao separador
                c.lineTo(deckRight, deckTop);
                // Curva interior superior contornando o separador verde até à boca superior
                c.bezierCurveTo(
                  deckRight, deckTop - funnelSpan * 0.34,
                  deckRight + splitterBand * 0.36, topInnerY + 6,
                  roadX, topInnerY,
                );
                c.lineTo(mouthX, topInnerY);
                c.closePath();
              }
            };

            // 1a. Preenchimento em alcatrão texturado (alinhado ao mundo = 0 costuras com a estrada)
            traceFunnelPath(ctx);
            if (flatTex.patterns.asphalt) {
              ctx.fillStyle = flatTex.patterns.asphalt;
              ctx.fill();
              ctx.fillStyle = 'rgba(14, 20, 30, 0.28)';
              ctx.fill();
            } else {
              ctx.fillStyle = '#1e2634';
              ctx.fill();
            }

            // 1b. Ilha separadora ajardinada entre a estrada (+X) e as pistas das bombas (apenas acessos laterais)
            if (!isThrough && splitterBand >= 60) {
              const topOuterY = -halfH + mouthInset;
              const topInnerY = Math.min(deckTop - 18, topOuterY + neckW + mouthFlare);
              const botOuterY = halfH - mouthInset;
              const botInnerY = Math.max(deckBottom + 18, botOuterY - neckW - mouthFlare);
              const islPad = 7;
              const islRight = halfW - 6;

              ctx.save();
              ctx.beginPath();
              ctx.moveTo(islRight, topInnerY + 10);
              ctx.bezierCurveTo(
                deckRight + splitterBand * 0.36 + islPad, topInnerY + 12,
                deckRight + islPad, deckTop - funnelSpan * 0.30,
                deckRight + islPad, deckTop + 4,
              );
              ctx.lineTo(deckRight + islPad, deckBottom - 4);
              ctx.bezierCurveTo(
                deckRight + islPad, deckBottom + funnelSpan * 0.30,
                deckRight + splitterBand * 0.36 + islPad, botInnerY - 12,
                islRight, botInnerY - 10,
              );
              ctx.closePath();

              // Sombra + lancil em betão claro + relvado paisagístico estilo Brisa A1
              ctx.fillStyle = '#254229';
              ctx.fill();
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.92)';
              ctx.lineWidth = 4;
              ctx.stroke();
              ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
              ctx.lineWidth = 1.5;
              ctx.stroke();

              // Arbustos / canteiros subtis no interior da ilha separadora
              const bushX = deckRight + islPad + (islRight - (deckRight + islPad)) * 0.52;
              const bushCount = isSecondary ? 2 : 3;
              for (let b = 0; b < bushCount; b++) {
                const frac = (b / (bushCount - 1)) * 2 - 1;
                const by = frac * (deckH * 0.32);
                ctx.fillStyle = 'rgba(20, 48, 26, 0.72)';
                ctx.beginPath();
                ctx.arc(bushX + 2, by + 3, isSecondary ? 14 : 18, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = 'rgba(46, 102, 54, 0.88)';
                ctx.beginPath();
                ctx.arc(bushX, by, isSecondary ? 13 : 17, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = 'rgba(74, 140, 78, 0.55)';
                ctx.beginPath();
                ctx.arc(bushX - 3, by - 3, isSecondary ? 6 : 8, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.restore();
            }

            // 1c. Lancis exteriores em betão (apenas nas bordas fechadas — bocas de entrada/saída ficam 100% abertas!)
            ctx.save();
            ctx.lineCap = 'round';
            const strokeCurb = (drawCurve: (c: CanvasRenderingContext2D) => void) => {
              ctx.strokeStyle = 'rgba(13, 18, 26, 0.55)';
              ctx.lineWidth = 6.5;
              ctx.beginPath();
              drawCurve(ctx);
              ctx.stroke();
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.88)';
              ctx.lineWidth = 3;
              ctx.beginPath();
              drawCurve(ctx);
              ctx.stroke();
            };

            if (isThrough) {
              const nHalf = neckW * 0.5;
              strokeCurb((c) => {
                c.moveTo(nHalf, -halfH + mouthInset);
                c.bezierCurveTo(nHalf, -halfH + funnelSpan * 0.45, deckRight, deckTop - funnelSpan * 0.42, deckRight, deckTop);
                c.lineTo(deckRight, deckBottom);
                c.bezierCurveTo(deckRight, deckBottom + funnelSpan * 0.42, nHalf, halfH - funnelSpan * 0.45, nHalf, halfH - mouthInset);
              });
              strokeCurb((c) => {
                c.moveTo(-nHalf, -halfH + mouthInset);
                c.bezierCurveTo(-nHalf, -halfH + funnelSpan * 0.45, deckLeft, deckTop - funnelSpan * 0.42, deckLeft, deckTop);
                c.lineTo(deckLeft, deckBottom);
                c.bezierCurveTo(deckLeft, deckBottom + funnelSpan * 0.42, -nHalf, halfH - funnelSpan * 0.45, -nHalf, halfH - mouthInset);
              });
            } else {
              const roadX = halfW;
              const topOuterY = -halfH + mouthInset;
              const botOuterY = halfH - mouthInset;
              strokeCurb((c) => {
                c.moveTo(roadX, topOuterY);
                c.bezierCurveTo(deckLeft + deckW * 0.34, topOuterY, deckLeft, -halfH + funnelSpan * 0.44, deckLeft, deckTop);
                c.lineTo(deckLeft, deckBottom);
                c.bezierCurveTo(deckLeft, halfH - funnelSpan * 0.44, deckLeft + deckW * 0.34, botOuterY, roadX, botOuterY);
              });
            }
            ctx.restore();

            // 1d. Guias tracejadas curvas no funil de entrada (1 via -> pistas) e no funil de saída (pistas -> 1 via)
            ctx.save();
            ctx.setLineDash([12, 10]);
            ctx.lineCap = 'round';
            const topOuterY = -halfH + mouthInset;
            const topInnerY = Math.min(deckTop - 18, topOuterY + neckW + mouthFlare);
            const botOuterY = halfH - mouthInset;
            const botInnerY = Math.max(deckBottom + 18, botOuterY - neckW - mouthFlare);
            const entryStemY = (topOuterY + topInnerY) * 0.5;
            const exitStemY = (botOuterY + botInnerY) * 0.5;

            for (let i = 1; i < lanes.length; i++) {
              const divX = deckLeft + lanes[i].startF * deckW;
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.74)';
              ctx.lineWidth = 2.4;
              if (isThrough) {
                const frac = lanes[i].startF - 0.5;
                const stemX = frac * (neckW * 0.42);
                const stemInset = isSecondary ? 42 : 52;
                // Funil norte (converge para a via única de saída)
                ctx.beginPath();
                ctx.moveTo(stemX, -halfH + stemInset);
                ctx.bezierCurveTo(stemX, -halfH + funnelSpan * 0.62, divX, deckTop - funnelSpan * 0.44, divX, deckTop - 4);
                ctx.stroke();
                // Funil sul (via única de entrada abre para as pistas)
                ctx.beginPath();
                ctx.moveTo(divX, deckBottom + 4);
                ctx.bezierCurveTo(divX, deckBottom + funnelSpan * 0.44, stemX, halfH - funnelSpan * 0.62, stemX, halfH - stemInset);
                ctx.stroke();
              } else {
                const stemX = halfW - (isSecondary ? 56 : 74);
                const tOff = (i / lanes.length - 0.5) * (neckW * 0.34);
                // Funil de entrada (via única entra limpa e depois abre em leque até às divisórias das bombas)
                ctx.beginPath();
                ctx.moveTo(stemX, entryStemY + tOff);
                ctx.bezierCurveTo(
                  divX + (stemX - divX) * 0.46, entryStemY + tOff,
                  divX, deckTop - funnelSpan * 0.48,
                  divX, deckTop - 4,
                );
                ctx.stroke();
                // Funil de saída (pistas convergem suavemente para a via única de saída)
                ctx.beginPath();
                ctx.moveTo(divX, deckBottom + 4);
                ctx.bezierCurveTo(
                  divX, deckBottom + funnelSpan * 0.48,
                  divX + (stemX - divX) * 0.46, exitStemY - tOff,
                  stemX, exitStemY - tOff,
                );
                ctx.stroke();
              }
            }

            // Linhas contínuas de berma interior nas bocas de acesso
            ctx.setLineDash([]);
            ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
            ctx.lineWidth = 2;
            const drawArrow2D = (ax: number, ay: number, dirAngle: number, color: string, scale = 1) => {
              ctx.save();
              ctx.translate(ax, ay);
              ctx.rotate(dirAngle);
              ctx.strokeStyle = color;
              ctx.lineWidth = 2.8 * scale;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.beginPath();
              ctx.moveTo(0, -10 * scale);
              ctx.lineTo(0, 9 * scale);
              ctx.moveTo(-7 * scale, 2 * scale);
              ctx.lineTo(0, 10 * scale);
              ctx.lineTo(7 * scale, 2 * scale);
              ctx.stroke();
              ctx.restore();
            };

            if (isThrough) {
              // Fluxo sul -> norte (entrada em +Y, saída em -Y)
              drawArrow2D(0, halfH - 26, Math.PI, 'rgba(250, 204, 21, 0.90)', 1.15);
              drawArrow2D(0, -halfH + 26, Math.PI, 'rgba(226, 232, 240, 0.88)', 1.15);
            } else {
              // Fluxo de mão direita: seta limpa na via única de entrada (+X -> -X) e de saída (-X -> +X)
              drawArrow2D(halfW - 28, entryStemY, Math.PI * 0.48, 'rgba(250, 204, 21, 0.94)', 1.15);
              drawArrow2D(halfW - 28, exitStemY, -Math.PI * 0.48, 'rgba(226, 232, 240, 0.90)', 1.15);
              // Seta intermédia no leque de abertura e no funil de convergência
              drawArrow2D(deckCx + deckW * 0.16, deckTop - funnelSpan * 0.44, 0.25, 'rgba(250, 204, 21, 0.72)', 0.95);
              drawArrow2D(deckCx + deckW * 0.16, deckBottom + funnelSpan * 0.44, -0.25, 'rgba(226, 232, 240, 0.72)', 0.95);
            }
            ctx.restore();

            // 1e. Pistas individuais dentro da zona compacta das bombas (rodados, baias, cantoneiras, setas)
            const bayTop = deckTop + (isSecondary ? 36 : 44);
            const bayH = Math.max(66, deckH - (isSecondary ? 72 : 88));
            const flowDir = isThrough ? Math.PI : 0; // +Y para laterais, -Y para passante

            for (let i = 0; i < lanes.length; i++) {
              const spec = lanes[i];
              const lx0 = deckLeft + spec.startF * deckW;
              const lw = (spec.endF - spec.startF) * deckW;
              const lcx = lx0 + lw * 0.5;
              const isHeavy = spec.heavy;
              const accentStr = isHeavy ? 'rgba(250, 204, 21, 0.9)' : 'rgba(56, 189, 248, 0.9)';
              const lineStr = isHeavy ? 'rgba(250, 204, 21, 0.65)' : 'rgba(226, 232, 240, 0.55)';

              // Marcas subtis de rodado
              const trackSpan = isHeavy ? 20 : 13;
              const trackW = isHeavy ? 8.5 : 5.5;
              ctx.fillStyle = 'rgba(11, 15, 23, 0.42)';
              ctx.fillRect(lcx - trackSpan - trackW * 0.5, bayTop + 6, trackW, bayH - 12);
              ctx.fillRect(lcx + trackSpan - trackW * 0.5, bayTop + 6, trackW, bayH - 12);

              // Baia de paragem centrada
              const sidePad = isSecondary ? 18 : i === 0 ? 24 : 22;
              const boxW = Math.max(50, lw - sidePad * 2);
              const bx0 = lcx - boxW * 0.5;
              ctx.fillStyle = isHeavy ? 'rgba(38, 36, 27, 0.34)' : 'rgba(30, 44, 58, 0.34)';
              ctx.fillRect(bx0, bayTop, boxW, bayH);

              ctx.save();
              ctx.strokeStyle = lineStr;
              ctx.lineWidth = 2;
              ctx.setLineDash([9, 7]);
              ctx.beginPath();
              ctx.moveTo(bx0, bayTop + 4);
              ctx.lineTo(bx0, bayTop + bayH - 4);
              ctx.moveTo(bx0 + boxW, bayTop + 4);
              ctx.lineTo(bx0 + boxW, bayTop + bayH - 4);
              ctx.stroke();
              ctx.setLineDash([]);

              // Cantoneiras reforçadas da baia
              const cLen = 13;
              ctx.strokeStyle = accentStr;
              ctx.lineWidth = 2.6;
              for (const [cx, cy, dx, dy] of [
                [bx0, bayTop, 1, 1],
                [bx0 + boxW, bayTop, -1, 1],
                [bx0, bayTop + bayH, 1, -1],
                [bx0 + boxW, bayTop + bayH, -1, -1],
              ]) {
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx + dx * cLen, cy);
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx, cy + dy * cLen);
                ctx.stroke();
              }
              ctx.restore();

              // Barras de paragem dianteira/traseira
              ctx.fillStyle = lineStr;
              ctx.fillRect(bx0 + 6, bayTop + 4, boxW - 12, 3.2);
              ctx.fillRect(bx0 + 6, bayTop + bayH - 7.2, boxW - 12, 3.2);

              // Setas de pista nas extremidades do deck
              drawArrow2D(lcx, deckTop + 14, flowDir, accentStr, 0.85);
              drawArrow2D(lcx, deckBottom - 14, flowDir, lineStr, 0.85);
            }

            // 1f. Inscrições rodoviárias PESADOS / LIGEIROS sempre legíveis (auto-endireitadas para qualquer orientação!)
            const normA = Math.atan2(Math.sin(frameAngle), Math.cos(frameAngle));
            const flipText = normA > Math.PI * 0.51 || normA < -Math.PI * 0.49;
            const drawLaneStencil = (localX: number, localY: number, isHeavy: boolean) => {
              ctx.save();
              ctx.translate(localX, localY);
              if (flipText) ctx.rotate(Math.PI);

              const badgeW = isSecondary ? 72 : isHeavy ? 82 : 76;
              const badgeH = isSecondary ? 19 : 21;
              ctx.fillStyle = isHeavy ? 'rgba(250, 204, 21, 0.16)' : 'rgba(56, 189, 248, 0.15)';
              ctx.strokeStyle = isHeavy ? 'rgba(250, 204, 21, 0.76)' : 'rgba(226, 232, 240, 0.72)';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.roundRect(-badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH, 4);
              ctx.fill();
              ctx.stroke();

              ctx.fillStyle = isHeavy ? 'rgba(250, 204, 21, 0.94)' : 'rgba(248, 250, 252, 0.94)';
              const ix = -badgeW * 0.5 + 10;
              if (isHeavy) {
                ctx.fillRect(ix - 4.5, -4.5, 10, 6.2);
                ctx.fillRect(ix + 6.5, -3, 4.5, 4.8);
                ctx.beginPath();
                ctx.arc(ix - 2, 3, 1.8, 0, Math.PI * 2);
                ctx.arc(ix + 3.2, 3, 1.8, 0, Math.PI * 2);
                ctx.arc(ix + 8.5, 3, 1.8, 0, Math.PI * 2);
                ctx.fill();
              } else {
                ctx.fillRect(ix - 3.5, -2.2, 11.5, 4);
                ctx.fillRect(ix - 1.2, -5, 6.8, 3.2);
                ctx.beginPath();
                ctx.arc(ix - 0.8, 2.8, 1.7, 0, Math.PI * 2);
                ctx.arc(ix + 5.8, 2.8, 1.7, 0, Math.PI * 2);
                ctx.fill();
              }

              ctx.font = isSecondary
                ? '800 9.5px "Inter", "Segoe UI", Arial, sans-serif'
                : '800 10.5px "Inter", "Segoe UI", Arial, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(isHeavy ? 'PESADOS' : 'LIGEIROS', 8.5, 0.5);
              ctx.restore();
            };

            const labelOff = isSecondary ? 22 : 28;
            for (const spec of lanes) {
              const localX = deckLeft + (spec.startF + spec.endF) * 0.5 * deckW;
              drawLaneStencil(localX, deckTop - labelOff, spec.heavy);
              drawLaneStencil(localX, deckBottom + labelOff, spec.heavy);
            }

            // 1g. Plataformas de guia das ilhas de bomba + zebrados nas pontas
            for (let i = 1; i < lanes.length; i++) {
              const divX = deckLeft + lanes[i].startF * deckW;
              const padW = 34;
              const padH = Math.min(126, deckH - 72);
              ctx.fillStyle = 'rgba(42, 52, 68, 0.90)';
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.roundRect(divX - padW * 0.5, -padH * 0.5, padW, padH, 8);
              ctx.fill();
              ctx.stroke();

              ctx.strokeStyle = 'rgba(250, 204, 21, 0.52)';
              ctx.lineWidth = 2;
              for (const zy of [-padH * 0.5 - 12, padH * 0.5 + 6]) {
                ctx.beginPath();
                ctx.moveTo(divX - 9, zy);
                ctx.lineTo(divX + 9, zy + 6);
                ctx.moveTo(divX + 9, zy);
                ctx.lineTo(divX - 9, zy + 6);
                ctx.stroke();
              }
            }

            // 1h. Passadeira pedonal junto à borda da loja/casa de apoio + drenagem + tampas de tanques
            ctx.fillStyle = 'rgba(248, 250, 252, 0.68)';
            for (let py = deckTop + 18; py < deckBottom - 18; py += 18) {
              ctx.fillRect(deckLeft + 4, py, 13, 8);
            }
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(deckLeft + 20, deckTop + 12);
            ctx.lineTo(deckLeft + 20, deckBottom - 12);
            ctx.stroke();

            // Grelha de drenagem
            const grateW = isSecondary ? 56 : 84;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
            ctx.fillRect(deckCx - grateW * 0.5, deckBottom - 7, grateW, 4.5);

            // Bocais subterrâneos (Gasóleo, 95, AdBlue)
            const tankX = deckLeft + 24;
            const tankY = deckTop + 6;
            ctx.fillStyle = 'rgba(40, 50, 66, 0.95)';
            ctx.fillRect(tankX, tankY, 44, 14);
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(tankX, tankY, 44, 14);
            const capCols = ['#0f172a', '#16a34a', '#2563eb'];
            for (let k = 0; k < 3; k++) {
              const cx = tankX + 8.5 + k * 13.5;
              const cy = tankY + 7;
              ctx.fillStyle = '#11151d';
              ctx.beginPath();
              ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = capCols[k];
              ctx.beginPath();
              ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
              ctx.fill();
            }

            ctx.restore();
            flatTex.markUsed();
          } else {
            // ---- 2. Fallback vetorial Phaser.Graphics (usado em zoom extremo do Editor) ----
            const cosF = Math.cos(frameAngle - o.angle);
            const sinF = Math.sin(frameAngle - o.angle);
            const toObj = (lx: number, ly: number): Phaser.Math.Vector2 =>
              new Phaser.Math.Vector2(
                o.x + lx * cosF - ly * sinF,
                o.y + lx * sinF + ly * cosF,
              );
            const sampleCubic = (
              p0: [number, number],
              p1: [number, number],
              p2: [number, number],
              p3: [number, number],
              steps = 8,
            ): Phaser.Math.Vector2[] => {
              const pts: Phaser.Math.Vector2[] = [];
              for (let s = 1; s <= steps; s++) {
                const t = s / steps;
                const mt = 1 - t;
                const lx =
                  mt * mt * mt * p0[0] +
                  3 * mt * mt * t * p1[0] +
                  3 * mt * t * t * p2[0] +
                  t * t * t * p3[0];
                const ly =
                  mt * mt * mt * p0[1] +
                  3 * mt * mt * t * p1[1] +
                  3 * mt * t * t * p2[1] +
                  t * t * t * p3[1];
                pts.push(toObj(lx, ly));
              }
              return pts;
            };

            const poly: Phaser.Math.Vector2[] = [];
            if (isThrough) {
              const nHalf = neckW * 0.5;
              poly.push(toObj(-nHalf, -halfH - roadLip), toObj(nHalf, -halfH - roadLip), toObj(nHalf, -halfH + mouthInset));
              poly.push(...sampleCubic([nHalf, -halfH + mouthInset], [nHalf, -halfH + funnelSpan * 0.45], [deckRight, deckTop - funnelSpan * 0.42], [deckRight, deckTop]));
              poly.push(toObj(deckRight, deckBottom));
              poly.push(...sampleCubic([deckRight, deckBottom], [deckRight, deckBottom + funnelSpan * 0.42], [nHalf, halfH - funnelSpan * 0.45], [nHalf, halfH - mouthInset]));
              poly.push(toObj(nHalf, halfH + roadLip), toObj(-nHalf, halfH + roadLip), toObj(-nHalf, halfH - mouthInset));
              poly.push(...sampleCubic([-nHalf, halfH - mouthInset], [-nHalf, halfH - funnelSpan * 0.45], [deckLeft, deckBottom + funnelSpan * 0.42], [deckLeft, deckBottom]));
              poly.push(toObj(deckLeft, deckTop));
              poly.push(...sampleCubic([deckLeft, deckTop], [deckLeft, deckTop - funnelSpan * 0.42], [-nHalf, -halfH + funnelSpan * 0.45], [-nHalf, -halfH + mouthInset]));
            } else {
              const roadX = halfW;
              const mouthX = halfW + roadLip;
              const topOuterY = -halfH + mouthInset;
              const topInnerY = Math.min(deckTop - 18, topOuterY + neckW + mouthFlare);
              const botOuterY = halfH - mouthInset;
              const botInnerY = Math.max(deckBottom + 18, botOuterY - neckW - mouthFlare);
              poly.push(toObj(mouthX, topOuterY), toObj(roadX, topOuterY));
              poly.push(...sampleCubic([roadX, topOuterY], [deckLeft + deckW * 0.34, topOuterY], [deckLeft, -halfH + funnelSpan * 0.44], [deckLeft, deckTop]));
              poly.push(toObj(deckLeft, deckBottom));
              poly.push(...sampleCubic([deckLeft, deckBottom], [deckLeft, halfH - funnelSpan * 0.44], [deckLeft + deckW * 0.34, botOuterY], [roadX, botOuterY]));
              poly.push(toObj(mouthX, botOuterY), toObj(mouthX, botInnerY), toObj(roadX, botInnerY));
              poly.push(...sampleCubic([roadX, botInnerY], [deckRight + splitterBand * 0.36, botInnerY - 6], [deckRight, deckBottom + funnelSpan * 0.34], [deckRight, deckBottom]));
              poly.push(toObj(deckRight, deckTop));
              poly.push(...sampleCubic([deckRight, deckTop], [deckRight, deckTop - funnelSpan * 0.34], [deckRight + splitterBand * 0.36, topInnerY + 6], [roadX, topInnerY]));
              poly.push(toObj(mouthX, topInnerY));
            }

            g.fillStyle(0x1e2634, 1);
            g.fillPoints(poly, true);
            g.lineStyle(2.5, 0x64748b, 0.85);
            g.strokePoints(poly, true);

            // Plataformas de guia das bombas
            for (let i = 1; i < lanes.length; i++) {
              const divX = deckLeft + lanes[i].startF * deckW;
              const p1 = toObj(divX, -48);
              const p2 = toObj(divX, 48);
              g.lineStyle(18, 0x334155, 0.9);
              g.lineBetween(p1.x, p1.y, p2.x, p2.y);
              g.lineStyle(2, 0xfacc15, 0.8);
              g.lineBetween(p1.x, p1.y, p2.x, p2.y);
            }
          }
          break;
        }
      }
    });
  }

  /** Lazily caches a multiply-tinted offscreen canvas of `prop_container_base` per hex color. */
  private getTintedContainerCanvas(
    baseImg: HTMLImageElement | HTMLCanvasElement,
    hexColor: string,
  ): HTMLCanvasElement {
    const cached = this.containerTintCache.get(hexColor);
    if (cached) return cached;
    const cw = 320;
    const ch = 76;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(baseImg, 0, 0, cw, ch);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = hexColor;
      ctx.fillRect(0, 0, cw, ch);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(baseImg, 0, 0, cw, ch);
      ctx.globalCompositeOperation = 'source-over';
    }
    this.containerTintCache.set(hexColor, canvas);
    return canvas;
  }

  /** Lazily caches a multiply-tinted offscreen canvas for tintable flat sprites (e.g. parked cars). */
  private getTintedFlatImage(
    baseImg: HTMLImageElement | HTMLCanvasElement,
    hexColor: string,
    keyPrefix: string,
  ): HTMLCanvasElement {
    const cacheKey = `${keyPrefix}:${hexColor}`;
    const cached = this.tintedFlatCache.get(cacheKey);
    if (cached) return cached;
    const cw = Math.max(1, baseImg.width);
    const ch = Math.max(1, baseImg.height);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(baseImg, 0, 0, cw, ch);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = hexColor;
      ctx.fillRect(0, 0, cw, ch);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(baseImg, 0, 0, cw, ch);
      ctx.globalCompositeOperation = 'source-over';
    }
    this.tintedFlatCache.set(cacheKey, canvas);
    return canvas;
  }

  /** Draws a vertical flat pad sprite using 3-slice caps so wheel stops & corners never squash across bay sizes. */
  private drawVerticalSlicedFlatSprite(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement | HTMLCanvasElement,
    w: number,
    h: number,
    topRatio: number,
    botRatio: number,
  ): void {
    const iw = img.width;
    const ih = img.height;
    if (iw <= 0 || ih <= 0) return;
    const natTop = Math.max(1, Math.round(ih * topRatio));
    const natBot = Math.max(1, Math.round(ih * botRatio));
    const natMid = Math.max(1, ih - natTop - natBot);
    const topDest = Math.min(h * 0.44, w * (natTop / iw));
    const botDest = Math.min(h * 0.34, w * (natBot / iw));
    const midDest = Math.max(0, h - topDest - botDest);
    const hw = w * 0.5;
    const yTop = -h * 0.5;
    ctx.drawImage(img, 0, 0, iw, natTop, -hw, yTop, w, topDest + 0.6);
    if (midDest > 0.5) {
      ctx.drawImage(img, 0, natTop, iw, natMid, -hw, yTop + topDest, w, midDest + 0.6);
    }
    ctx.drawImage(img, 0, ih - natBot, iw, natBot, -hw, h * 0.5 - botDest, w, botDest);
  }

  private drawFastShadowRect(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    totalAngle: number,
    offsetX: number,
    offsetY: number,
    blur: number,
    alpha: number,
    rgb = '0, 0, 0',
  ): void {
    if (alpha <= 0.005) return;
    const c = Math.cos(totalAngle);
    const s = Math.sin(totalAngle);
    const lx = offsetX * c + offsetY * s;
    const ly = -offsetX * s + offsetY * c;
    if (blur > 4) {
      const pad = blur * 0.42;
      ctx.fillStyle = `rgba(${rgb}, ${(alpha * 0.42).toFixed(3)})`;
      ctx.fillRect(lx - w * 0.5 - pad, ly - h * 0.5 - pad, w + pad * 2, h + pad * 2);
    }
    const innerPad = Math.min(4, blur * 0.14);
    ctx.fillStyle = `rgba(${rgb}, ${(alpha * (blur > 4 ? 0.62 : 0.85)).toFixed(3)})`;
    ctx.fillRect(lx - w * 0.5 - innerPad, ly - h * 0.5 - innerPad, w + innerPad * 2, h + innerPad * 2);
  }

  private drawFastShadowEllipse(
    ctx: CanvasRenderingContext2D,
    rx: number,
    ry: number,
    totalAngle: number,
    offsetX: number,
    offsetY: number,
    blur: number,
    alpha: number,
    centerOffsetX = 0,
    centerOffsetY = 0,
  ): void {
    if (alpha <= 0.005) return;
    const c = Math.cos(totalAngle);
    const s = Math.sin(totalAngle);
    const lx = centerOffsetX + offsetX * c + offsetY * s;
    const ly = centerOffsetY - offsetX * s + offsetY * c;
    if (blur > 4) {
      const pad = blur * 0.36;
      ctx.fillStyle = `rgba(0, 0, 0, ${(alpha * 0.38).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx + pad, ry + pad, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(0, 0, 0, ${(alpha * (blur > 4 ? 0.58 : 0.82)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(lx, ly, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawTexturedBuilding(
    solidTex: SolidSpriteTarget,
    o: WorldObject,
    img: HTMLImageElement | HTMLCanvasElement,
    autoRotateTall: boolean,
  ) {
    const ctx = solidTex.ctx;
    const style = readSpriteVisualStyle(o.params);
    const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
    const tonePreset = SPRITE_TONE_PRESETS[style.tone];

    ctx.save();
    ctx.translate(o.x, o.y);
    let totalAngle = o.angle;
    if (o.angle !== 0) ctx.rotate(o.angle);

    let drawW = o.w;
    let drawH = o.h;
    if (autoRotateTall && o.h > o.w * 1.12) {
      ctx.rotate(Math.PI / 2);
      totalAngle += Math.PI / 2;
      drawW = o.h;
      drawH = o.w;
    }

    // Consistent SE silhouette drop shadow scaled to architectural height (or user shadow override)
    if (style.shadow !== 'auto') {
      const sh = SPRITE_SHADOW_PRESETS[style.shadow];
      this.drawFastShadowRect(ctx, drawW, drawH, totalAngle, sh.offsetX, sh.offsetY, sh.blur, sh.alpha);
    } else if (o.variant !== 'crop_field' && o.variant !== 'crop_wheat') {
      if (
        o.variant === 'skyscraper_glass' ||
        o.variant === 'skyscraper_artdeco' ||
        o.variant === 'skyscraper_twin' ||
        o.variant === 'skyscraper_helipad'
      ) {
        this.drawFastShadowRect(ctx, drawW, drawH, totalAngle, 20, 24, 24, 0.56);
      } else if (
        o.variant === 'apartment_10f' ||
        o.variant === 'downtown_office_midrise' ||
        o.variant === 'downtown_commercial_block' ||
        o.variant === 'downtown_apartments_2' ||
        o.variant === 'downtown_office_modern' ||
        o.variant === 'downtown_library'
      ) {
        this.drawFastShadowRect(ctx, drawW, drawH, totalAngle, 14, 16, 18, 0.50);
      } else if (o.variant === 'sea_pier') {
        this.drawFastShadowRect(ctx, drawW, drawH, totalAngle, 4, 6, 8, 0.45, '0, 14, 30');
      } else {
        this.drawFastShadowRect(ctx, drawW, drawH, totalAngle, 6, 8, 10, 0.42);
      }
    }

    ctx.save();
    if (tonePreset.canvasFilter !== 'none') {
      ctx.filter = tonePreset.canvasFilter;
    }
    if (flipPreset.scaleX !== 1 || flipPreset.scaleY !== 1) {
      ctx.scale(flipPreset.scaleX, flipPreset.scaleY);
    }
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    if (style.roofDetail !== 'none') {
      this.drawRoofDetailOverlay(ctx, drawW, drawH, style.roofDetail, o.id);
    }

    ctx.restore();
    solidTex.markUsed();
  }

  /**
   * Draws optional procedural rooftop detail overlays (solar array, rooftop garden,
   * helipad, comms antennas, or weathering) cleanly baked into static Canvas2D chunks.
   */
  private drawRoofDetailOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    detail: RoofDetailId,
    id: string,
  ): void {
    const minSide = Math.min(w, h);
    if (minSide < 42) return;
    const hash = Math.abs(id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7));

    ctx.save();
    if (detail === 'solar') {
      const marginX = Math.max(12, w * 0.16);
      const marginY = Math.max(12, h * 0.16);
      const areaW = Math.max(24, w - marginX * 2);
      const areaH = Math.max(24, h - marginY * 2);
      const cols = Math.max(2, Math.min(5, Math.floor(areaW / 32)));
      const rows = Math.max(2, Math.min(4, Math.floor(areaH / 26)));
      const gap = 4;
      const pw = (areaW - gap * (cols - 1)) / cols;
      const ph = (areaH - gap * (rows - 1)) / rows;
      const startX = -areaW / 2;
      const startY = -areaH / 2;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = startX + c * (pw + gap);
          const py = startY + r * (ph + gap);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
          ctx.fillRect(px + 2, py + 2.5, pw, ph);
          ctx.fillStyle = '#0f274a';
          ctx.fillRect(px, py, pw, ph);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.1;
          ctx.strokeRect(px, py, pw, ph);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(px + pw * 0.5, py);
          ctx.lineTo(px + pw * 0.5, py + ph);
          ctx.moveTo(px, py + ph * 0.5);
          ctx.lineTo(px + pw, py + ph * 0.5);
          ctx.stroke();
          // Subtle glass sheen
          ctx.fillStyle = 'rgba(125, 211, 252, 0.14)';
          ctx.fillRect(px + 1, py + 1, pw - 2, ph * 0.34);
        }
      }
    } else if (detail === 'garden') {
      const gw = w * 0.62;
      const gh = h * 0.62;
      // Timber/stone planter border
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.fillRect(-gw / 2 + 2, -gh / 2 + 2, gw, gh);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-gw / 2, -gh / 2, gw, gh);
      // Lush turf bed
      const pad = Math.max(4, Math.min(8, minSide * 0.04));
      ctx.fillStyle = '#2d6a3e';
      ctx.fillRect(-gw / 2 + pad, -gh / 2 + pad, gw - pad * 2, gh - pad * 2);
      // Paved cross-path
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-gw / 2 + pad, -3.5, gw - pad * 2, 7);
      ctx.fillRect(-3.5, -gh / 2 + pad, 7, gh - pad * 2);
      // Ornamental shrubs in quadrants
      const qx = (gw - pad * 2) * 0.26;
      const qy = (gh - pad * 2) * 0.26;
      const sr = Math.max(5, Math.min(13, minSide * 0.065));
      for (const [sx, sy] of [
        [-qx, -qy],
        [qx, -qy],
        [-qx, qy],
        [qx, qy],
      ]) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
        ctx.beginPath();
        ctx.arc(sx + 2, sy + 2.5, sr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.arc(sx - sr * 0.22, sy - sr * 0.22, sr * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (detail === 'helipad') {
      const r = Math.max(18, Math.min(48, minSide * 0.27));
      ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.beginPath();
      ctx.arc(2.5, 3, r + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, r + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(2.2, r * 0.11);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      // Bold white "H"
      const hw = r * 0.44;
      const hh = r * 0.54;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(2.6, r * 0.14);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(-hw, -hh);
      ctx.lineTo(-hw, hh);
      ctx.moveTo(hw, -hh);
      ctx.lineTo(hw, hh);
      ctx.moveTo(-hw, 0);
      ctx.lineTo(hw, 0);
      ctx.stroke();
      // 4 perimeter beacon lights
      for (const a of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (r + 0.5), Math.sin(a) * (r + 0.5), 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (detail === 'antennas') {
      // Corner red aviation warning lights + central comms mast & satellite dishes
      const cx = w * 0.36;
      const cy = h * 0.36;
      for (const [bx, by] of [
        [-cx, -cy],
        [cx, -cy],
        [-cx, cy],
        [cx, cy],
      ]) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.38)';
        ctx.beginPath();
        ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      // Lattice mast shadow & steel cross
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(18, 22);
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.fillRect(-10, -10, 20, 20);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-10, -10, 20, 20);
      ctx.beginPath();
      ctx.moveTo(-10, -10);
      ctx.lineTo(10, 10);
      ctx.moveTo(10, -10);
      ctx.lineTo(-10, 10);
      ctx.stroke();
      // Satellite dish beside mast
      const dx = (hash % 2 === 0 ? 1 : -1) * Math.min(24, w * 0.16);
      const dy = -Math.min(18, h * 0.14);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(dx, dy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (detail === 'weathered') {
      // Subtle roof grime, rainwater patina & parapet darkening
      const grad = ctx.createRadialGradient(
        ((hash % 5) - 2) * w * 0.08,
        (((hash >> 3) % 5) - 2) * h * 0.08,
        minSide * 0.06,
        0,
        0,
        Math.max(w, h) * 0.65,
      );
      grad.addColorStop(0, 'rgba(28, 25, 23, 0.24)');
      grad.addColorStop(0.55, 'rgba(41, 37, 36, 0.10)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.26)');
      ctx.fillStyle = grad;
      ctx.fillRect(-w * 0.44, -h * 0.44, w * 0.88, h * 0.88);
    }
    ctx.restore();
  }

  private drawTexturedProp(
    solidTex: SolidSpriteTarget,
    o: WorldObject,
    img: HTMLImageElement | HTMLCanvasElement,
    shadow: 'none' | 'low' | 'medium' | 'silhouette' = 'low',
    drawW = o.w,
    drawH = o.h,
    repeatX = false,
    cropShortX = false,
  ) {
    const ctx = solidTex.ctx;
    const style = readSpriteVisualStyle(o.params);
    const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
    const tonePreset = SPRITE_TONE_PRESETS[style.tone];

    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.angle !== 0) ctx.rotate(o.angle);
    if (shadow === 'silhouette') {
      const sh = style.shadow !== 'auto' ? SPRITE_SHADOW_PRESETS[style.shadow] : null;
      ctx.shadowColor = `rgba(2, 6, 23, ${sh ? sh.alpha : 0.36})`;
      ctx.shadowBlur = sh ? sh.blur : 10;
      ctx.shadowOffsetX = sh ? sh.offsetX : 7;
      ctx.shadowOffsetY = sh ? sh.offsetY : 9;
    } else if (style.shadow !== 'auto') {
      const sh = SPRITE_SHADOW_PRESETS[style.shadow];
      this.drawFastShadowEllipse(ctx, drawW * 0.44, drawH * 0.44, o.angle, sh.offsetX, sh.offsetY, sh.blur, sh.alpha);
    } else if (shadow === 'medium') {
      this.drawFastShadowEllipse(ctx, drawW * 0.44, drawH * 0.44, o.angle, 4, 5, 8, 0.38);
    } else if (shadow === 'low') {
      this.drawFastShadowEllipse(ctx, drawW * 0.44, drawH * 0.44, o.angle, 2.5, 3.5, 5, 0.30);
    }
    if (tonePreset.canvasFilter !== 'none') {
      ctx.filter = tonePreset.canvasFilter;
    }
    if (flipPreset.scaleX !== 1 || flipPreset.scaleY !== 1) {
      ctx.scale(flipPreset.scaleX, flipPreset.scaleY);
    }
    if (repeatX && img.width > 0 && img.height > 0 && drawH > 0) {
      const natAspect = img.width / img.height;
      const natTileW = drawH * natAspect;
      if (cropShortX && drawW < natTileW * 0.72) {
        const srcW = Math.max(1, Math.min(img.width, (drawW / natTileW) * img.width));
        ctx.drawImage(img, 0, 0, srcW, img.height, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        const tiles = Math.max(1, Math.round(drawW / natTileW));
        const tileW = drawW / tiles;
        for (let i = 0; i < tiles; i++) {
          ctx.drawImage(img, -drawW / 2 + i * tileW, -drawH / 2, tileW, drawH);
        }
      }
    } else {
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    }
    ctx.restore();
    solidTex.markUsed();
  }

  /**
   * Draws drivable residential driveways, apartment underground garage ramps,
   * integrated exterior parking lots, and emergency civic forecourts in the FLATS pass
   * (strictly underneath buildings and vehicles, zero static collision).
   */
  private drawBuildingApron(
    g: Phaser.GameObjects.Graphics,
    o: WorldObject,
    flatTex?: FlatSurfaceTarget | null,
  ) {
    const apron = getBuildingApronExtent(o);
    if (apron.front <= 0) return;
    const v = o.variant ?? '';
    const hasGarage = Boolean(o.params?.garageAccess) && RESIDENTIAL_GARAGE_VARIANTS.has(v);
    const hasParking = Boolean(o.params?.exteriorParking) && EXTERIOR_PARKING_VARIANTS.has(v);
    const halfW = o.w / 2;
    const halfH = o.h / 2;
    const numId = parseInt(o.id.replace(/\D/g, ''), 10) || 17;
    const rnd = (k: number) => {
      const s = Math.sin(numId * 12.9898 + k * 78.233) * 43758.5453;
      return s - Math.floor(s);
    };

    if (flatTex?.ctx) {
      const ctx = flatTex.ctx;
      const concretePat = flatTex.patterns.concrete;
      const asphaltPat = flatTex.patterns.asphalt;

      const fillConcrete = (x: number, y: number, w: number, h: number, tint = 'rgba(205, 213, 224, 0.24)') => {
        ctx.fillStyle = concretePat ?? '#7b8492';
        ctx.fillRect(x, y, w, h);
        if (tint) {
          ctx.fillStyle = tint;
          ctx.fillRect(x, y, w, h);
        }
      };

      const fillAsphalt = (x: number, y: number, w: number, h: number, tint = 'rgba(18, 23, 33, 0.42)') => {
        ctx.fillStyle = asphaltPat ?? '#242b36';
        ctx.fillRect(x, y, w, h);
        if (tint) {
          ctx.fillStyle = tint;
          ctx.fillRect(x, y, w, h);
        }
      };

      const drawMiniCar = (
        cx: number,
        cy: number,
        length: number,
        width: number,
        bodyColor: string,
        special?: 'police' | 'ambulance',
      ) => {
        const emImg =
          special === 'police'
            ? flatTex?.images?.traffic_police_car
            : special === 'ambulance'
              ? flatTex?.images?.traffic_ambulance
              : undefined;
        if (emImg && emImg.width > 0 && emImg.height > 0) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
          ctx.beginPath();
          ctx.roundRect(-width / 2 + 2.5, -length / 2 + 3.5, width, length, 5);
          ctx.fill();
          ctx.drawImage(emImg, -width / 2, -length / 2, width, length);
          ctx.restore();
          flatTex.markUsed();
          return;
        }
        ctx.save();
        ctx.translate(cx, cy);
        // Drop shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.roundRect(-width / 2 + 2.5, -length / 2 + 3.5, width, length, 5);
        ctx.fill();
        // Body
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.roundRect(-width / 2, -length / 2, width, length, 5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // Windshield + rear window
        ctx.fillStyle = '#182230';
        ctx.fillRect(-width / 2 + 3, -length / 2 + 9, width - 6, 9);
        ctx.fillRect(-width / 2 + 3.5, length / 2 - 14, width - 7, 7);
        // Roof panel highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(-width / 2 + 3.5, -length / 2 + 19, width - 7, length - 34);
        if (special === 'police') {
          ctx.fillStyle = '#1d4ed8';
          ctx.fillRect(-width / 2 + 2, -length / 2 + 2, width - 4, 6);
          ctx.fillRect(-width / 2 + 2, length / 2 - 7, width - 4, 5);
          // Blue lightbar
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(-width / 2 + 4, -2.5, width - 8, 4.5);
        } else if (special === 'ambulance') {
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(-width / 2 + 1.5, -length / 2 + 20, 3, length - 28);
          ctx.fillRect(width / 2 - 4.5, -length / 2 + 20, 3, length - 28);
          // Red cross on roof
          ctx.fillRect(-2, -1, 4, 10);
          ctx.fillRect(-5, 2, 10, 4);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(-width / 2 + 4, -length / 2 + 17, width - 8, 3);
        }
        ctx.restore();
      };

      const drawParkingRow = (
        leftX: number,
        topY: number,
        totalW: number,
        bayDepth: number,
        aisleH: number,
        seedOffset: number,
        allowDisabled = true,
        openRightAisle = false,
      ) => {
        const lotH = bayDepth + aisleH;
        fillAsphalt(leftX, topY, totalW, lotH);
        // Perimeter concrete curb (top, left, right; open bottom throat into road, and open right aisle when paired with garage ramp)
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(leftX + 1.5, topY + lotH);
        ctx.lineTo(leftX + 1.5, topY + 1.5);
        ctx.lineTo(leftX + totalW - 1.5, topY + 1.5);
        ctx.lineTo(leftX + totalW - 1.5, openRightAisle ? topY + bayDepth : topY + lotH);
        ctx.stroke();

        const bayW = 42;
        const count = Math.max(2, Math.floor((totalW - 16) / bayW));
        const usedW = count * bayW;
        const startX = leftX + (totalW - usedW) / 2;

        // Blue disabled bay (first bay on left when >= 4 bays)
        if (allowDisabled && count >= 4) {
          ctx.fillStyle = 'rgba(37, 99, 235, 0.42)';
          ctx.fillRect(startX + 2, topY + 4, bayW - 4, bayDepth - 6);
          ctx.strokeStyle = 'rgba(147, 197, 253, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(startX + 10, topY + bayDepth * 0.45, bayW - 20, bayW - 20);
        }

        // Crisp white parking bay stripes + yellow wheel-stops
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
        ctx.lineWidth = 2;
        for (let i = 0; i <= count; i++) {
          const bx = startX + i * bayW;
          ctx.beginPath();
          ctx.moveTo(bx, topY + 4);
          ctx.lineTo(bx, topY + bayDepth);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
        for (let i = 0; i < count; i++) {
          const bx = startX + i * bayW + 8;
          ctx.fillRect(bx, topY + 9, bayW - 16, 4);
        }

        // Dashed aisle center guide
        if (aisleH >= 36) {
          ctx.save();
          ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.moveTo(leftX + 14, topY + bayDepth + aisleH * 0.52);
          ctx.lineTo(leftX + totalW - 14, topY + bayDepth + aisleH * 0.52);
          ctx.stroke();
          ctx.restore();
        }

        // Deterministic parked passenger cars (~58% occupancy)
        const carColors = ['#cbd5e1', '#94a3b8', '#334155', '#2563eb', '#991b1b', '#166534', '#d97706', '#e2e8f0'];
        for (let i = 0; i < count; i++) {
          if (allowDisabled && count >= 4 && i === 0) continue; // keep disabled bay clearly readable
          if (rnd(seedOffset + i * 7 + 1) < 0.42) continue;
          const col = carColors[Math.floor(rnd(seedOffset + i * 7 + 2) * carColors.length) % carColors.length];
          const jitX = (rnd(seedOffset + i * 7 + 3) - 0.5) * 3.5;
          const jitY = (rnd(seedOffset + i * 7 + 4) - 0.5) * 4;
          drawMiniCar(startX + (i + 0.5) * bayW + jitX, topY + bayDepth * 0.56 + jitY, 52, 24, col);
        }
      };

      ctx.save();
      ctx.translate(o.x, o.y);
      if (o.angle !== 0) ctx.rotate(o.angle);

      const fullLeft = -halfW - apron.side;
      const fullW = o.w + apron.side * 2;
      const frontY = halfH;

      if (v === 'fire_station') {
        // Red-trimmed concrete emergency apron with 3 bay exit lanes + yellow keep-clear hatch
        const emH = 96;
        fillConcrete(fullLeft, frontY - 4, fullW, emH + 4, 'rgba(203, 213, 225, 0.24)');
        // Red safety border on left & right curbs
        ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
        ctx.fillRect(fullLeft, frontY, 5, emH);
        ctx.fillRect(fullLeft + fullW - 5, frontY, 5, emH);
        // 3 bay lane guide lines matching the 3 red bay canopies
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        ctx.lineWidth = 2;
        for (const frac of [1 / 3, 2 / 3]) {
          const lx = -halfW + o.w * frac;
          ctx.beginPath();
          ctx.moveTo(lx, frontY + 4);
          ctx.lineTo(lx, frontY + emH - 12);
          ctx.stroke();
        }
        // Yellow cross-hatched keep-clear emergency zone
        const boxW = Math.min(o.w * 0.82, 250);
        const boxH = 54;
        const bx0 = -boxW / 2;
        const by0 = frontY + 24;
        ctx.save();
        ctx.beginPath();
        ctx.rect(bx0, by0, boxW, boxH);
        ctx.clip();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.lineWidth = 3;
        for (let d = -boxH; d < boxW + boxH; d += 18) {
          ctx.beginPath();
          ctx.moveTo(bx0 + d, by0);
          ctx.lineTo(bx0 + d - boxH, by0 + boxH);
          ctx.stroke();
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(bx0, by0, boxW, boxH);

        if (hasParking) {
          drawParkingRow(fullLeft, frontY + emH, fullW, 56, 12, 41, false);
        }
      } else if (v === 'police_station') {
        const emH = 94;
        fillConcrete(fullLeft, frontY - 4, fullW, emH + 4, 'rgba(186, 200, 218, 0.22)');
        // Central stone walkway to blue entrance canopy
        ctx.fillStyle = 'rgba(226, 232, 240, 0.34)';
        ctx.fillRect(-34, frontY, 68, emH);
        ctx.fillStyle = 'rgba(29, 78, 216, 0.82)';
        ctx.fillRect(-36, frontY, 3, emH);
        ctx.fillRect(33, frontY, 3, emH);
        // Reserved blue patrol bays on left and right wings
        const bayW = 44;
        const bayH = 66;
        const leftBayX = -halfW + 14;
        const rightBayX = halfW - 14 - bayW;
        for (const bx of [leftBayX, rightBayX]) {
          ctx.fillStyle = 'rgba(30, 58, 138, 0.26)';
          ctx.fillRect(bx, frontY + 12, bayW, bayH);
          ctx.strokeStyle = 'rgba(96, 165, 250, 0.88)';
          ctx.lineWidth = 2;
          ctx.strokeRect(bx, frontY + 12, bayW, bayH);
        }
        // Parked police cruiser in left reserved bay
        drawMiniCar(leftBayX + bayW / 2, frontY + 12 + bayH * 0.5, 52, 24, '#f8fafc', 'police');
        if (hasParking) {
          drawParkingRow(fullLeft, frontY + emH, fullW, 54, 12, 53, false);
        }
      } else if (v === 'hospital') {
        const emH = 98;
        fillConcrete(fullLeft, frontY - 4, fullW, emH + 4, 'rgba(220, 228, 236, 0.26)');
        // Red & white hazard kerb strip along the sidewalk
        for (let sx = fullLeft + 6; sx < fullLeft + fullW - 18; sx += 24) {
          ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
          ctx.fillRect(sx, frontY + 12, 12, 4);
          ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
          ctx.fillRect(sx + 12, frontY + 12, 12, 4);
        }
        // Ambulance arrival drop-off lane aligned with bottom emergency canopy
        const ambW = Math.min(130, o.w * 0.36);
        const ambH = 56;
        ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
        ctx.fillRect(-ambW / 2, frontY + 24, ambW, ambH);
        ctx.save();
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.88)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([10, 6]);
        ctx.strokeRect(-ambW / 2, frontY + 24, ambW, ambH);
        ctx.restore();
        // Crisp red cross painted inside emergency bay
        ctx.fillStyle = 'rgba(220, 38, 38, 0.72)';
        ctx.fillRect(-4, frontY + 40, 8, 24);
        ctx.fillRect(-12, frontY + 48, 24, 8);
        // Parked ambulance on right side emergency slot
        const slotX = halfW - 46;
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
        ctx.lineWidth = 2;
        ctx.strokeRect(slotX - 24, frontY + 22, 48, 66);
        drawMiniCar(slotX, frontY + 55, 56, 26, '#f8fafc', 'ambulance');

        if (hasParking) {
          drawParkingRow(fullLeft, frontY + emH, fullW, 66, 16, 67, true);
        }
      } else if (v === 'hypermarket') {
        // Large hypermarket customer forecourt: wide pedestrian promenade + 2-row parking lot
        const sidewalkH = 26;
        fillConcrete(fullLeft, frontY - 4, fullW, sidewalkH + 4, 'rgba(220, 228, 236, 0.34)');
        // Pedestrian zebra entrance strip at center doors
        ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
        for (let zx = -36; zx <= 28; zx += 12) {
          ctx.fillRect(zx, frontY + sidewalkH + 2, 7, 16);
        }
        const row1Top = frontY + sidewalkH;
        const row1Bay = 66;
        const row1Aisle = 34;
        drawParkingRow(fullLeft, row1Top, fullW, row1Bay, row1Aisle, 191, true);
        const row2Top = row1Top + row1Bay + row1Aisle;
        const row2Rem = frontY + apron.front - row2Top;
        if (row2Rem >= 68) {
          drawParkingRow(fullLeft, row2Top, fullW, Math.min(62, row2Rem * 0.68), row2Rem - Math.min(62, row2Rem * 0.68), 229, false);
        }
      } else if (
        v === 'house_traditional' ||
        v === 'house_townhouse' ||
        v === 'house_urban_corner' ||
        v === 'house_duplex' ||
        v === 'villa_classic' ||
        v === 'villa_modern'
      ) {
        // Residential plot: paved garage driveway on right wing + landscaped front garden & walkway on left
        const yardH = hasParking ? 88 : apron.front;
        const driveW = Math.min(76, Math.max(48, o.w * 0.34));
        const driveX = halfW - driveW - 4;

        // Subtle landscaped front garden lawn on non-garage side
        const lawnLeft = -halfW - 4;
        const lawnW = Math.max(24, driveX - lawnLeft - 4);
        ctx.fillStyle = 'rgba(54, 88, 48, 0.72)';
        ctx.fillRect(lawnLeft, frontY - 2, lawnW, yardH + 2);
        // Perimeter hedge / garden kerb
        ctx.strokeStyle = 'rgba(34, 64, 32, 0.86)';
        ctx.lineWidth = 4;
        ctx.strokeRect(lawnLeft + 2, frontY + 2, lawnW - 4, yardH - 4);
        // Front doorstep walkway across garden
        const walkX = v === 'villa_classic' ? -halfW * 0.45 : -14;
        fillConcrete(walkX - 11, frontY - 2, 22, yardH + 2, 'rgba(226, 232, 240, 0.35)');
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
        ctx.lineWidth = 1;
        for (let sy = frontY + 14; sy < frontY + yardH; sy += 16) {
          ctx.beginPath();
          ctx.moveTo(walkX - 10, sy);
          ctx.lineTo(walkX + 10, sy);
          ctx.stroke();
        }

        if (hasGarage) {
          // Dedicated concrete garage driveway with roller-door threshold shadow & side kerbs
          fillConcrete(driveX, frontY - 4, driveW, yardH + 4, 'rgba(203, 213, 225, 0.28)');
          // Garage roller door threshold dark recessed strip at facade
          ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
          ctx.fillRect(driveX + 4, frontY - 2, driveW - 8, 7);
          // Concrete slab expansion joints
          ctx.strokeStyle = 'rgba(71, 85, 105, 0.42)';
          ctx.lineWidth = 1.2;
          for (let sy = frontY + 22; sy < frontY + yardH - 8; sy += 24) {
            ctx.beginPath();
            ctx.moveTo(driveX + 3, sy);
            ctx.lineTo(driveX + driveW - 3, sy);
            ctx.stroke();
          }
          // Subtle tire track marks
          ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
          ctx.fillRect(driveX + driveW * 0.24, frontY + 10, 7, yardH - 14);
          ctx.fillRect(driveX + driveW * 0.76 - 7, frontY + 10, 7, yardH - 14);
          // Stone side kerbs
          ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
          ctx.fillRect(driveX, frontY, 3, yardH);
          ctx.fillRect(driveX + driveW - 3, frontY, 3, yardH);
        }

        if (hasParking) {
          drawParkingRow(fullLeft, frontY + yardH, fullW, 44, 6, 83, false);
        }
      } else {
        // Apartment blocks (with optional underground garage ramp + exterior parking) & civic/commercial parking
        const sidewalkH = 18;
        fillConcrete(fullLeft, frontY - 4, fullW, sidewalkH + 4, 'rgba(218, 226, 236, 0.34)');
        // Sidewalk curb line + slab joints
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.65)';
        ctx.lineWidth = 1.2;
        for (let sx = fullLeft + 26; sx < fullLeft + fullW - 10; sx += 26) {
          ctx.beginPath();
          ctx.moveTo(sx, frontY);
          ctx.lineTo(sx, frontY + sidewalkH);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
        ctx.fillRect(fullLeft, frontY + sidewalkH - 2, fullW, 2.5);

        const rampW = hasGarage ? Math.min(92, Math.max(66, o.w * 0.27)) : 0;
        const rampX = halfW + apron.side - rampW - 6;

        if (hasGarage && !hasParking) {
          // Underground garage ramp extending cleanly from sidewalk toward road
          const rampH = apron.front - sidewalkH;
          fillAsphalt(rampX, frontY + sidewalkH, rampW, rampH, 'rgba(18, 24, 34, 0.45)');
          // Descending gradient toward building portal
          const grad = ctx.createLinearGradient(0, frontY + sidewalkH, 0, frontY + apron.front);
          grad.addColorStop(0, 'rgba(2, 6, 23, 0.68)');
          grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.22)');
          grad.addColorStop(1, 'rgba(15, 23, 42, 0.04)');
          ctx.fillStyle = grad;
          ctx.fillRect(rampX + 5, frontY + sidewalkH, rampW - 10, rampH);
          // Portal dark lintel + drain grate
          ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
          ctx.fillRect(rampX + 5, frontY + 4, rampW - 10, sidewalkH - 2);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.lineWidth = 1.2;
          for (let gy = frontY + sidewalkH + 8; gy < frontY + apron.front - 12; gy += 9) {
            ctx.beginPath();
            ctx.moveTo(rampX + 7, gy);
            ctx.lineTo(rampX + rampW - 7, gy);
            ctx.stroke();
          }
          // Center lane divider & yellow/black parapet curbs
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(rampX + rampW / 2, frontY + sidewalkH + 8);
          ctx.lineTo(rampX + rampW / 2, frontY + apron.front - 8);
          ctx.stroke();
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(rampX, frontY + 4, 5, apron.front - 4);
          ctx.fillRect(rampX + rampW - 5, frontY + 4, 5, apron.front - 4);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(rampX, frontY + apron.front - 10, 5, 10);
          ctx.fillRect(rampX + rampW - 5, frontY + apron.front - 10, 5, 10);
        } else if (hasParking && !hasGarage) {
          // Full-width exterior parking lot with bays + front maneuvering aisle
          const lotTop = frontY + sidewalkH;
          const lotH = apron.front - sidewalkH;
          const bayD = Math.min(76, lotH * 0.56);
          const aisleH = lotH - bayD;
          drawParkingRow(fullLeft, lotTop, fullW, bayD, aisleH, 101, true);
        } else if (hasParking && hasGarage) {
          // Combined layout: underground garage ramp on right wing + exterior parking bays on left + shared front aisle!
          const lotTop = frontY + sidewalkH;
          const lotH = apron.front - sidewalkH;
          const bayD = Math.min(78, lotH * 0.57);
          const aisleH = lotH - bayD;
          const parkW = rampX - fullLeft - 4;
          // Unified asphalt floor covering parking + shared front aisle across entire width
          fillAsphalt(fullLeft, lotTop, fullW, lotH);
          // Exterior parking bays on left/center portion
          if (parkW >= 92) {
            drawParkingRow(fullLeft, lotTop, parkW, bayD, aisleH, 127, true, true);
          }
          // Underground garage ramp tucked neatly on right wing, feeding into shared front aisle
          const grad = ctx.createLinearGradient(0, lotTop, 0, lotTop + bayD);
          grad.addColorStop(0, 'rgba(2, 6, 23, 0.72)');
          grad.addColorStop(0.65, 'rgba(15, 23, 42, 0.25)');
          grad.addColorStop(1, 'rgba(15, 23, 42, 0.04)');
          ctx.fillStyle = grad;
          ctx.fillRect(rampX + 5, lotTop, rampW - 10, bayD);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
          ctx.fillRect(rampX + 5, frontY + 4, rampW - 10, sidewalkH - 2);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
          ctx.lineWidth = 1.2;
          for (let gy = lotTop + 8; gy < lotTop + bayD - 6; gy += 9) {
            ctx.beginPath();
            ctx.moveTo(rampX + 7, gy);
            ctx.lineTo(rampX + rampW - 7, gy);
            ctx.stroke();
          }
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(rampX + rampW / 2, lotTop + 6);
          ctx.lineTo(rampX + rampW / 2, lotTop + bayD - 4);
          ctx.stroke();
          // Concrete side parapet walls + yellow end caps
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(rampX, frontY + 4, 5, sidewalkH + bayD - 4);
          ctx.fillRect(rampX + rampW - 5, frontY + 4, 5, sidewalkH + bayD - 4);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(rampX, lotTop + bayD - 9, 5, 9);
          ctx.fillRect(rampX + rampW - 5, lotTop + bayD - 9, 5, 9);
        }
      }

      ctx.restore();
      flatTex.markUsed();
      return;
    }

    // Fallback Phaser.Graphics rendering (when Canvas2D flatTex is absent)
    this.rotated(g, o, () => {
      const fullLeft = o.x - halfW - apron.side;
      const fullW = o.w + apron.side * 2;
      const frontY = o.y + halfH;
      g.fillStyle(hasParking ? 0x1e2530 : 0x64748b, 0.92);
      g.fillRect(fullLeft, frontY, fullW, apron.front);
      g.lineStyle(2, 0xcbd5e1, 0.65);
      g.strokeRect(fullLeft + 1, frontY + 1, fullW - 2, apron.front - 2);
    });
  }

  private drawSolid(
    g: Phaser.GameObjects.Graphics,
    o: WorldObject,
    solidTex?: SolidSpriteTarget | null,
  ) {
    this.rotated(g, o, () => {
      const x0 = o.x - o.w / 2, y0 = o.y - o.h / 2;
      switch (o.type) {
        case 'compound': {
          // O composto NÃO desenha aqui: render() decompõe-no em partes e
          // desenha cada uma com o seu visual real (drawSolid/drawFlat).
          // A caixa o.w × o.h serve apenas para hit-test e seleção no editor.
          break;
        }
        case 'crosswalk': {
          // NOTE: crosswalks render in the SOLIDS layer (depth 3) so the paint
          // sits ABOVE the road ribbons (depth 2).
          const crosswalkImg = solidTex?.images.prop_crosswalk_zebra;
          if (solidTex && crosswalkImg && crosswalkImg.width > 0 && crosswalkImg.height > 0) {
            this.drawTexturedProp(solidTex, o, crosswalkImg, 'none', o.w, o.h);
            break;
          }
          g.fillStyle(0x1c2027, 1);
          g.fillRect(x0, y0, o.w, o.h);
          // Zebra stripes: each stripe spans o.w (along the road), repeating across o.h
          g.fillStyle(0xe2e8f0, 0.7);
          const stripe = 10, gap = 8;
          for (let sy = y0 + 4; sy + stripe <= y0 + o.h - 4; sy += stripe + gap) {
            g.fillRect(x0 + 2, sy, o.w - 4, stripe);
          }
          break;
        }
        case 'roundabout': {
          const R = Math.min(o.w, o.h) / 2;
          g.fillStyle(0x000000, 0.22);
          g.fillCircle(o.x + 4, o.y + 5, R);
          g.fillStyle(0x1e2634, 1); // circulating carriageway — matches asphalt road colour
          g.fillCircle(o.x, o.y, R);
          // Outer kerb — slightly lighter edge like road edges
          g.lineStyle(2, 0x3a4457, 1);
          g.beginPath();
          g.arc(o.x, o.y, R, 0, Math.PI * 2);
          g.strokePath();
          // Dashed lane markings: one dashed concentric circle per lane.
          // Right-hand traffic — no direction arrows needed.
          // The drivable ring sits between the central island (R*0.44) and the outer kerb (R).
          g.lineStyle(3, 0xfacc15, 0.6); // yellow dashed lane lines, like road centre dashes
          const laneWidth = 110; // wider lanes — fewer, clearer markings
          const islandR = R * 0.44;
          const usableWidth = R - islandR;
          const nLanes = Math.max(1, Math.floor(usableWidth / laneWidth));
          for (let l = 0; l < nLanes; l++) {
            // Centre of each lane, evenly spaced across the usable ring
            const laneR = islandR + usableWidth * (l + 0.5) / nLanes;
            const dashPx = Math.max(20, laneWidth * 0.5);   // dash length in px
            const gapPx = Math.max(14, laneWidth * 0.35);   // gap length in px
            const dashAngle = dashPx / laneR;               // dash angle in radians
            const gapAngle = gapPx / laneR;                 // gap angle in radians
            let angle = 0;
            while (angle < Math.PI * 2 - 0.01) {
              const endAngle = Math.min(angle + dashAngle, Math.PI * 2);
              g.beginPath();
              g.arc(o.x, o.y, laneR, angle, endAngle);
              g.strokePath();
              angle += dashAngle + gapAngle;
            }
          }
          const islandImg = solidTex?.images.prop_roundabout_island;
          if (solidTex && islandImg && islandImg.width > 0 && islandImg.height > 0) {
            const islandDiam = R * 1.02;
            this.drawTexturedProp(solidTex, o, islandImg, 'low', islandDiam, islandDiam);
            break;
          }
          // Kerb ring + landscaped island (procedural fallback)
          g.fillStyle(0x8a93a8, 1);
          g.fillCircle(o.x, o.y, R * 0.5);
          g.fillStyle(0x3e5a38, 1);
          g.fillCircle(o.x, o.y, R * 0.44);
          g.fillStyle(0x2f4a2c, 1);
          for (let i = 0; i < 5; i++) {
            const a = i * 2.399;
            const rr = (R * 0.22 * ((i % 3) + 1)) / 3;
            g.fillCircle(o.x + Math.cos(a) * rr, o.y + Math.sin(a) * rr, Math.max(5, R * 0.06));
          }
          break;
        }
        case 'dock_wall': {
          const dockWallImg = solidTex?.images.prop_dock_wall;
          if (solidTex && dockWallImg) {
            this.drawTexturedProp(solidTex, o, dockWallImg, 'medium', o.w, o.h, true);
            break;
          }
          // Vector fallback: Wall band with dock bays (openings) + service apron strip in front
          const docks = Math.max(1, Math.floor(Number(o.params?.docks) || 3));
          const gap = 76;
          const maxN = Math.floor((o.w - 14) / (gap + 14));
          const n = maxN < 1 ? 0 : Math.min(docks, maxN);
          const wallH = Math.min(34, o.h);
          if (n < 1) {
            g.fillStyle(0x3a3d44, 1);
            g.fillRect(x0, y0, o.w, wallH);
          } else {
            const pier = (o.w - n * gap) / (n + 1);
            // Apron (behind the piers, z-under): concrete strip with yellow edge
            g.fillStyle(0x2e333b, 1);
            g.fillRect(x0, y0 + wallH, o.w, o.h - wallH);
            g.lineStyle(2, 0xfacc15, 0.75);
            g.lineBetween(x0 + 2, y0 + wallH, x0 + o.w - 2, y0 + wallH);
            // Piers (masonry, like the wall prefab)
            g.fillStyle(0x3a3d44, 1);
            for (let i = 0; i <= n; i++) {
              g.fillRect(x0 + i * (pier + gap), y0, pier, wallH);
            }
            g.fillStyle(0x565b66, 1);
            for (let i = 0; i <= n; i++) {
              g.fillRect(x0 + i * (pier + gap), y0, pier, Math.min(5, wallH / 3));
            }
            // Bays: dark opening + hazard-striped lintel + bay number badge
            for (let i = 0; i < n; i++) {
              const bx = x0 + pier + i * (pier + gap);
              g.fillStyle(0x0d1015, 1);
              g.fillRect(bx, y0, gap, wallH - 4);
              g.fillStyle(0xfacc15, 0.9);
              g.fillRect(bx, y0 + wallH - 8, gap, 4);
              g.fillStyle(0x1c202a, 1);
              for (let hx = 0; hx < gap; hx += 12) g.fillRect(bx + hx, y0 + wallH - 8, 6, 4);
              // Stop bumper inside the bay (matches the physics bumper)
              g.fillStyle(0x22262e, 1);
              g.fillRect(bx + 7, y0 + 6, gap - 14, 8);
              // Number badge
              g.fillStyle(0xe2e8f0, 0.9);
              g.fillRect(bx + gap / 2 - 6, y0 + 18, 12, 9);
              // Bollards on the apron, flanking each bay
              g.fillStyle(0xfacc15, 0.85);
              g.fillRect(bx - 5, y0 + wallH + 2, 5, 9);
              g.fillRect(bx + gap, y0 + wallH + 2, 5, 9);
            }
          }
          g.lineStyle(2, 0x1c202a, 1);
          g.strokeRect(x0, y0, o.w, o.h);
          break;
        }
        case 'wall': {
          const v = o.variant || 'concrete';
          const horiz = o.w >= o.h;
          const wallImg = solidTex?.images[SpriteRegistry.getWallPropKey(v)];
          if (solidTex && wallImg) {
            const targetObj = horiz
              ? o
              : { ...o, angle: o.angle + Math.PI / 2, w: o.h, h: o.w };
            this.drawTexturedProp(
              solidTex,
              targetObj,
              wallImg,
              'silhouette',
              targetObj.w,
              targetObj.h,
              true,
              true,
            );
            break;
          }
          const span = horiz ? o.w : o.h;
          const thick = horiz ? o.h : o.w;

          if (v === 'brick') {
            // Muro de tijolo cerâmico português com juntas, pilaretes e capeamento calcário
            g.fillStyle(0x000000, 0.26);
            g.fillRect(x0 + 4, y0 + 5, o.w, o.h);
            g.fillStyle(0x9a3412, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Fiadas alternadas de tijolo
            const brickLen = 18;
            const rows = Math.max(2, Math.round(thick / 7));
            const rowStep = thick / rows;
            for (let r = 0; r < rows; r++) {
              const offset = (r % 2) * (brickLen * 0.5);
              for (let p = -offset; p < span; p += brickLen) {
                const p0 = Math.max(0, p);
                const p1 = Math.min(span, p + brickLen - 1.5);
                if (p1 - p0 < 2) continue;
                const shade = ((r * 7 + Math.floor((p + offset) / brickLen)) % 3);
                g.fillStyle(shade === 0 ? 0xb44324 : shade === 1 ? 0x9f3718 : 0x8a2c12, 1);
                if (horiz) g.fillRect(x0 + p0, y0 + r * rowStep + 0.8, p1 - p0, Math.max(2, rowStep - 1.5));
                else g.fillRect(x0 + r * rowStep + 0.8, y0 + p0, Math.max(2, rowStep - 1.5), p1 - p0);
              }
            }
            // Capeamento central em pedra calcária clara
            g.fillStyle(0xd6cfc2, 0.92);
            if (horiz) g.fillRect(x0 + 1, o.y - Math.max(2, o.h * 0.14), o.w - 2, Math.max(4, o.h * 0.28));
            else g.fillRect(o.x - Math.max(2, o.w * 0.14), y0 + 1, Math.max(4, o.w * 0.28), o.h - 2);
            // Pilaretes de tijolo com capitel de pedra
            const pillarStep = 120;
            for (let p = 6; p <= span - 6; p += pillarStep) {
              const pos = Math.min(span - 7, Math.max(7, p));
              g.fillStyle(0x7c2d12, 1);
              if (horiz) {
                g.fillRect(x0 + pos - 6, y0 - 2.5, 12, o.h + 5);
                g.fillStyle(0xe7e0d3, 1);
                g.fillRect(x0 + pos - 4.5, y0 - 1, 9, o.h + 2);
                g.lineStyle(1, 0x431407, 0.85);
                g.strokeRect(x0 + pos - 6, y0 - 2.5, 12, o.h + 5);
              } else {
                g.fillRect(x0 - 2.5, y0 + pos - 6, o.w + 5, 12);
                g.fillStyle(0xe7e0d3, 1);
                g.fillRect(x0 - 1, y0 + pos - 4.5, o.w + 2, 9);
                g.lineStyle(1, 0x431407, 0.85);
                g.strokeRect(x0 - 2.5, y0 + pos - 6, o.w + 5, 12);
              }
            }
            g.lineStyle(1.2, 0x431407, 0.85);
            g.strokeRect(x0, y0, o.w, o.h);
          } else if (v === 'stone') {
            // Muro rústico de pedra granítica / xisto (quintas, aldeias, serra)
            g.fillStyle(0x000000, 0.26);
            g.fillRect(x0 + 4, y0 + 5, o.w, o.h);
            g.fillStyle(0x3f3d38, 1); // argamassa escura nas fendas
            g.fillRect(x0, y0, o.w, o.h);
            const stoneColors = [0x7c786e, 0x6b675e, 0x8f8a7e, 0x636059, 0x9c9586, 0x57544d];
            const courses = Math.max(2, Math.round(thick / 11));
            const courseW = thick / courses;
            for (let c = 0; c < courses; c++) {
              let p = (c % 2) * 8;
              let idx = c * 13;
              while (p < span - 3) {
                const sLen = 14 + ((idx * 17 + 5) % 13);
                const len = Math.min(sLen, span - p - 1.5);
                if (len < 4) break;
                const col = stoneColors[(idx * 5 + c * 3) % stoneColors.length];
                g.fillStyle(col, 1);
                if (horiz) {
                  g.fillRoundedRect(x0 + p + 1, y0 + c * courseW + 1, len - 1.5, Math.max(3, courseW - 2), 3);
                  g.fillStyle(0xb8b2a4, 0.28);
                  g.fillRect(x0 + p + 2.5, y0 + c * courseW + 2, Math.max(2, len - 5), 2);
                } else {
                  g.fillRoundedRect(x0 + c * courseW + 1, y0 + p + 1, Math.max(3, courseW - 2), len - 1.5, 3);
                  g.fillStyle(0xb8b2a4, 0.28);
                  g.fillRect(x0 + c * courseW + 2, y0 + p + 2.5, 2, Math.max(2, len - 5));
                }
                p += sLen;
                idx++;
              }
            }
            g.lineStyle(1.2, 0x262420, 0.85);
            g.strokeRect(x0, y0, o.w, o.h);
          } else if (v === 'whitewash') {
            // Muro caiado tradicional português com beirado em telha cerâmica
            g.fillStyle(0x000000, 0.24);
            g.fillRect(x0 + 4, y0 + 5, o.w, o.h);
            g.fillStyle(0xd6d3d1, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Reboco branco iluminado
            g.fillStyle(0xf5f5f4, 1);
            g.fillRect(x0 + 1.5, y0 + 1.5, o.w - 3, o.h - 3);
            // Cumeada em telha portuguesa terracota
            const cap = Math.max(8, Math.min(14, thick * 0.54));
            g.fillStyle(0xb45309, 1);
            if (horiz) {
              g.fillRect(x0 + 1, o.y - cap / 2, o.w - 2, cap);
              g.fillStyle(0xd97706, 0.65);
              g.fillRect(x0 + 1, o.y - cap / 2 + 1, o.w - 2, cap * 0.38);
              g.lineStyle(1, 0x7c2d12, 0.7);
              for (let tx = x0 + 8; tx < x0 + o.w - 4; tx += 9) {
                g.lineBetween(tx, o.y - cap / 2, tx, o.y + cap / 2);
              }
            } else {
              g.fillRect(o.x - cap / 2, y0 + 1, cap, o.h - 2);
              g.fillStyle(0xd97706, 0.65);
              g.fillRect(o.x - cap / 2 + 1, y0 + 1, cap * 0.38, o.h - 2);
              g.lineStyle(1, 0x7c2d12, 0.7);
              for (let ty = y0 + 8; ty < y0 + o.h - 4; ty += 9) {
                g.lineBetween(o.x - cap / 2, ty, o.x + cap / 2, ty);
              }
            }
            // Pilares caiados nas pontas e a cada 140px
            const pCount = Math.max(1, Math.round(span / 140));
            for (let i = 0; i <= pCount; i++) {
              const p = (span * i) / pCount;
              const clamped = Math.min(span - 7, Math.max(7, p));
              g.fillStyle(0xe7e5e4, 1);
              if (horiz) {
                g.fillRect(x0 + clamped - 6, y0 - 2, 12, o.h + 4);
                g.fillStyle(0xc2410c, 1);
                g.fillRect(x0 + clamped - 4, y0, 8, o.h);
                g.lineStyle(1, 0x78716c, 0.85);
                g.strokeRect(x0 + clamped - 6, y0 - 2, 12, o.h + 4);
              } else {
                g.fillRect(x0 - 2, y0 + clamped - 6, o.w + 4, 12);
                g.fillStyle(0xc2410c, 1);
                g.fillRect(x0, y0 + clamped - 4, o.w, 8);
                g.lineStyle(1, 0x78716c, 0.85);
                g.strokeRect(x0 - 2, y0 + clamped - 6, o.w + 4, 12);
              }
            }
            g.lineStyle(1, 0x78716c, 0.8);
            g.strokeRect(x0, y0, o.w, o.h);
          } else if (v === 'iron_fence') {
            // Murete de pedra com gradeamento em ferro forjado e pilares espaçados
            g.fillStyle(0x000000, 0.2);
            g.fillRect(x0 + 3, y0 + 4, o.w, o.h);
            // Base em granito claro
            g.fillStyle(0x94a3b8, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0xcbd5e1, 0.85);
            g.fillRect(x0 + 2, y0 + 2, o.w - 4, o.h - 4);
            // Barra longitudinal em ferro forjado escuro
            g.lineStyle(3.2, 0x0f172a, 0.96);
            if (horiz) g.lineBetween(x0 + 4, o.y, x0 + o.w - 4, o.y);
            else g.lineBetween(o.x, y0 + 4, o.x, y0 + o.h - 4);
            // Lanças / prumos verticais vistos de topo
            g.fillStyle(0x1e293b, 1);
            for (let p = 12; p < span - 10; p += 11) {
              if (horiz) g.fillCircle(x0 + p, o.y, 2.3);
              else g.fillCircle(o.x, y0 + p, 2.3);
            }
            // Pilares de pedra com coroa
            const pCount = Math.max(1, Math.round(span / 100));
            for (let i = 0; i <= pCount; i++) {
              const pos = Math.min(span - 7, Math.max(7, (span * i) / pCount));
              g.fillStyle(0x64748b, 1);
              if (horiz) {
                g.fillRect(x0 + pos - 6.5, y0 - 2.5, 13, o.h + 5);
                g.fillStyle(0xe2e8f0, 1);
                g.fillRect(x0 + pos - 4, y0, 8, o.h);
                g.lineStyle(1, 0x1e293b, 0.85);
                g.strokeRect(x0 + pos - 6.5, y0 - 2.5, 13, o.h + 5);
              } else {
                g.fillRect(x0 - 2.5, y0 + pos - 6.5, o.w + 5, 13);
                g.fillStyle(0xe2e8f0, 1);
                g.fillRect(x0, y0 + pos - 4, o.w, 8);
                g.lineStyle(1, 0x1e293b, 0.85);
                g.strokeRect(x0 - 2.5, y0 + pos - 6.5, o.w + 5, 13);
              }
            }
          } else if (v === 'sound_barrier') {
            // Barreira acústica de autoestrada (perfis H em aço + painéis acústicos verde-petróleo + topo translúcido)
            g.fillStyle(0x000000, 0.28);
            g.fillRect(x0 + 4, y0 + 5, o.w, o.h);
            // Sapata de betão
            g.fillStyle(0x475569, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Painéis acústicos nervurados
            g.fillStyle(0x2f6865, 1);
            g.fillRect(x0 + 2, y0 + 2, o.w - 4, o.h - 4);
            // Faixa superior translúcida azul-gelo
            g.fillStyle(0x7dd3fc, 0.55);
            if (horiz) g.fillRect(x0 + 2, o.y - Math.max(2, o.h * 0.16), o.w - 4, Math.max(4, o.h * 0.32));
            else g.fillRect(o.x - Math.max(2, o.w * 0.16), y0 + 2, Math.max(4, o.w * 0.32), o.h - 4);
            // Perfis metálicos H espaçados a cada 52px
            const panels = Math.max(1, Math.round(span / 52));
            for (let i = 0; i <= panels; i++) {
              const pos = Math.min(span - 3, Math.max(3, (span * i) / panels));
              g.fillStyle(0x1e293b, 1);
              if (horiz) {
                g.fillRect(x0 + pos - 3.5, y0 - 2, 7, o.h + 4);
                g.fillStyle(0x94a3b8, 0.9);
                g.fillRect(x0 + pos - 1.5, y0 - 1, 3, o.h + 2);
              } else {
                g.fillRect(x0 - 2, y0 + pos - 3.5, o.w + 4, 7);
                g.fillStyle(0x94a3b8, 0.9);
                g.fillRect(x0 - 1, y0 + pos - 1.5, o.w + 2, 3);
              }
            }
            g.lineStyle(1.2, 0x0f172a, 0.9);
            g.strokeRect(x0, y0, o.w, o.h);
          } else if (v === 'hedge') {
            // Sebe viva aparada (folhagem orgânica densa para jardins, vivendas e parques)
            g.fillStyle(0x000000, 0.25);
            g.fillRoundedRect(x0 + 4, y0 + 5, o.w, o.h, Math.min(o.w, o.h) * 0.42);
            g.fillStyle(0x14532d, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h, Math.min(o.w, o.h) * 0.42);
            const rBase = Math.max(6, Math.min(13, thick * 0.46));
            const step = Math.max(9, rBase * 1.1);
            let idx = 0;
            for (let p = rBase * 0.8; p <= span - rBase * 0.6; p += step) {
              const jitter = (((idx * 37) % 7) - 3) * 0.9;
              const cx = horiz ? x0 + p : o.x + jitter;
              const cy = horiz ? o.y + jitter : y0 + p;
              g.fillStyle(idx % 2 === 0 ? 0x166534 : 0x15803d, 1);
              g.fillCircle(cx, cy, rBase * 0.92);
              g.fillStyle(idx % 3 === 0 ? 0x4ade80 : 0x22c55e, 0.55);
              g.fillCircle(cx - rBase * 0.22, cy - rBase * 0.24, rBase * 0.48);
              idx++;
            }
          } else if (v === 'wood_fence') {
            // Vedação rural em madeira (postes e travessas para quintas e pastagens)
            g.fillStyle(0x000000, 0.2);
            g.fillRect(x0 + 3, y0 + 4, o.w, o.h);
            // Travessa superior de madeira
            const railThick = Math.max(6, Math.min(11, thick * 0.52));
            g.fillStyle(0x78350f, 1);
            if (horiz) {
              g.fillRect(x0 + 2, o.y - railThick / 2, o.w - 4, railThick);
              g.fillStyle(0xa16207, 0.65);
              g.fillRect(x0 + 2, o.y - railThick / 2 + 1, o.w - 4, railThick * 0.35);
            } else {
              g.fillRect(o.x - railThick / 2, y0 + 2, railThick, o.h - 4);
              g.fillStyle(0xa16207, 0.65);
              g.fillRect(o.x - railThick / 2 + 1, y0 + 2, railThick * 0.35, o.h - 4);
            }
            // Postes quadrados de madeira espaçados
            const posts = Math.max(1, Math.round(span / 46));
            const pSize = Math.max(9, Math.min(14, thick * 0.72));
            for (let i = 0; i <= posts; i++) {
              const pos = Math.min(span - pSize * 0.5, Math.max(pSize * 0.5, (span * i) / posts));
              const px = horiz ? x0 + pos - pSize / 2 : o.x - pSize / 2;
              const py = horiz ? o.y - pSize / 2 : y0 + pos - pSize / 2;
              g.fillStyle(0x451a03, 1);
              g.fillRect(px, py, pSize, pSize);
              g.fillStyle(0x92400e, 1);
              g.fillRect(px + 1.5, py + 1.5, pSize - 3, pSize - 3);
              g.lineStyle(1, 0x290f02, 0.9);
              g.strokeRect(px, py, pSize, pSize);
            }
          } else if (v === 'chain_fence') {
            // Rede metálica galvanizada industrial sobre lancil de betão
            g.fillStyle(0x000000, 0.18);
            g.fillRect(x0 + 2.5, y0 + 3.5, o.w, o.h);
            // Lancil estreito em betão
            const kerb = Math.max(6, Math.min(12, thick * 0.55));
            g.fillStyle(0x64748b, 0.9);
            if (horiz) g.fillRect(x0, o.y - kerb / 2, o.w, kerb);
            else g.fillRect(o.x - kerb / 2, y0, kerb, o.h);
            // Malha metálica galvanizada (zigue-zague sutil + fio superior)
            g.lineStyle(1.4, 0xcbd5e1, 0.85);
            const zig = kerb * 0.42;
            g.beginPath();
            for (let p = 0; p <= span; p += 8) {
              const off = ((Math.floor(p / 8) % 2) === 0 ? -zig : zig);
              const px = horiz ? x0 + p : o.x + off;
              const py = horiz ? o.y + off : y0 + p;
              if (p === 0) g.moveTo(px, py);
              else g.lineTo(px, py);
            }
            g.strokePath();
            g.lineStyle(2, 0xe2e8f0, 0.95);
            if (horiz) g.lineBetween(x0 + 2, o.y, x0 + o.w - 2, o.y);
            else g.lineBetween(o.x, y0 + 2, o.x, y0 + o.h - 2);
            // Postes tubulares metálicos
            const posts = Math.max(1, Math.round(span / 54));
            for (let i = 0; i <= posts; i++) {
              const pos = Math.min(span - 4, Math.max(4, (span * i) / posts));
              const cx = horiz ? x0 + pos : o.x;
              const cy = horiz ? o.y : y0 + pos;
              g.fillStyle(0x334155, 1);
              g.fillCircle(cx, cy, 4.2);
              g.fillStyle(0xe2e8f0, 1);
              g.fillCircle(cx, cy, 2.2);
            }
          } else {
            // Default: Muro de betão/alvenaria existente
            g.fillStyle(0x000000, 0.25);
            g.fillRect(x0 + 4, y0 + 5, o.w, o.h);
            g.fillStyle(0x3a3d44, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0x646b78, 1); // capeamento superior iluminado
            g.fillRect(x0, y0, o.w, Math.min(6, o.h / 3));
            // Juntas de alvenaria e pilares espaçados
            g.lineStyle(1, 0x2b2e35, 0.8);
            const seamStep = 34;
            if (horiz) {
              for (let sx = x0 + seamStep; sx < x0 + o.w - 4; sx += seamStep) {
                g.lineBetween(sx, y0, sx, y0 + o.h);
              }
              for (let px = x0; px <= x0 + o.w; px += 140) {
                const cx = Math.min(x0 + o.w - 6, Math.max(x0 + 6, px));
                g.fillStyle(0x4b515c, 1);
                g.fillRect(cx - 5, y0 - 2, 10, o.h + 4);
                g.lineStyle(1, 0x1e222a, 0.8);
                g.strokeRect(cx - 5, y0 - 2, 10, o.h + 4);
              }
            } else {
              for (let sy = y0 + seamStep; sy < y0 + o.h - 4; sy += seamStep) {
                g.lineBetween(x0, sy, x0 + o.w, sy);
              }
              for (let py = y0; py <= y0 + o.h; py += 140) {
                const cy = Math.min(y0 + o.h - 6, Math.max(y0 + 6, py));
                g.fillStyle(0x4b515c, 1);
                g.fillRect(x0 - 2, cy - 5, o.w + 4, 10);
                g.lineStyle(1, 0x1e222a, 0.8);
                g.strokeRect(x0 - 2, cy - 5, o.w + 4, 10);
              }
            }
          }
          break;
        }
        case 'jersey_barrier': {
          const v = o.variant || 'concrete';
          const horiz = o.w >= o.h;
          const barrierImg = solidTex?.images[SpriteRegistry.getBarrierPropKey(v)];
          if (solidTex && barrierImg) {
            const targetObj = horiz
              ? o
              : { ...o, angle: o.angle + Math.PI / 2, w: o.h, h: o.w };
            this.drawTexturedProp(
              solidTex,
              targetObj,
              barrierImg,
              'silhouette',
              targetObj.w,
              targetObj.h,
              true,
              true,
            );
            break;
          }
          const span = horiz ? o.w : o.h;

          if (v === 'guardrail') {
            // Guarda de segurança metálica (rail W galvanizado com prumos e refletores)
            g.fillStyle(0x000000, 0.26);
            if (horiz) g.fillRect(x0 + 3, o.y - 4 + 3.5, o.w, 8);
            else g.fillRect(o.x - 4 + 3, y0 + 3.5, 8, o.h);
            // Prumos de aço espaçados
            const posts = Math.max(2, Math.round(span / 34));
            for (let i = 0; i <= posts; i++) {
              const pos = (span * i) / posts;
              const cx = horiz ? x0 + Math.min(o.w - 4, Math.max(4, pos)) : o.x;
              const cy = horiz ? o.y : y0 + Math.min(o.h - 4, Math.max(4, pos));
              g.fillStyle(0x334155, 1);
              g.fillRect(cx - 3.5, cy - 5.5, 7, 11);
            }
            // Viga metálica W-beam + brilho superior
            g.lineStyle(8.5, 0x1e293b, 0.98);
            if (horiz) g.lineBetween(x0 + 2, o.y, x0 + o.w - 2, o.y);
            else g.lineBetween(o.x, y0 + 2, o.x, y0 + o.h - 2);
            g.lineStyle(5, 0x94a3b8, 0.98);
            if (horiz) g.lineBetween(x0 + 2, o.y, x0 + o.w - 2, o.y);
            else g.lineBetween(o.x, y0 + 2, o.x, y0 + o.h - 2);
            g.lineStyle(1.8, 0xe2e8f0, 0.95);
            if (horiz) g.lineBetween(x0 + 3, o.y - 1, x0 + o.w - 3, o.y - 1);
            else g.lineBetween(o.x - 1, y0 + 3, o.x - 1, y0 + o.h - 3);
            // Refletores âmbar/brancos
            const refs = Math.max(1, Math.round(span / 52));
            for (let i = 0; i < refs; i++) {
              const pos = (span * (i + 0.5)) / refs;
              const cx = horiz ? x0 + pos : o.x;
              const cy = horiz ? o.y : y0 + pos;
              g.fillStyle(0x0f172a, 0.95);
              g.fillCircle(cx, cy, 3);
              g.fillStyle(i % 2 === 0 ? 0xfbbf24 : 0xf8fafc, 1);
              g.fillCircle(cx, cy, 2);
            }
          } else if (v === 'water_red_white') {
            // Barreiras plásticas de obra encaixadas (vermelho e branco alternados)
            g.fillStyle(0x000000, 0.22);
            g.fillRoundedRect(x0 + 3, y0 + 4, o.w, o.h, 4);
            const mods = Math.max(2, Math.round(span / 36));
            const modLen = span / mods;
            for (let i = 0; i < mods; i++) {
              const isRed = i % 2 === 0;
              const baseCol = isRed ? 0xdc2626 : 0xe2e8f0;
              const topCol = isRed ? 0xef4444 : 0xf8fafc;
              if (horiz) {
                const bx = x0 + i * modLen;
                g.fillStyle(baseCol, 1);
                g.fillRoundedRect(bx + 0.8, y0, modLen - 1.6, o.h, 3);
                g.fillStyle(topCol, 1);
                g.fillRoundedRect(bx + 2.5, y0 + 3, modLen - 5, Math.max(4, o.h - 6), 2);
                g.fillStyle(isRed ? 0x991b1b : 0x94a3b8, 0.9);
                g.fillCircle(bx + modLen * 0.5, o.y, 2.2); // tampa de enchimento
                g.lineStyle(1, 0x334155, 0.75);
                g.strokeRect(bx + 0.8, y0, modLen - 1.6, o.h);
              } else {
                const by = y0 + i * modLen;
                g.fillStyle(baseCol, 1);
                g.fillRoundedRect(x0, by + 0.8, o.w, modLen - 1.6, 3);
                g.fillStyle(topCol, 1);
                g.fillRoundedRect(x0 + 3, by + 2.5, Math.max(4, o.w - 6), modLen - 5, 2);
                g.fillStyle(isRed ? 0x991b1b : 0x94a3b8, 0.9);
                g.fillCircle(o.x, by + modLen * 0.5, 2.2);
                g.lineStyle(1, 0x334155, 0.75);
                g.strokeRect(x0, by + 0.8, o.w, modLen - 1.6);
              }
            }
          } else if (v === 'hazard_striped') {
            // Barreira industrial de perigo com riscas amarelas e pretas
            g.fillStyle(0x000000, 0.25);
            g.fillRect(x0 + 3, y0 + 4, o.w, o.h);
            g.fillStyle(0x18181b, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Riscas amarelas inclinadas / alternadas
            const step = 16;
            g.fillStyle(0xfacc15, 1);
            if (horiz) {
              for (let sx = 0; sx < o.w; sx += step * 2) {
                const xA = x0 + sx;
                const xB = Math.min(x0 + o.w, xA + step);
                const xC = Math.min(x0 + o.w, xB + 5);
                const xD = Math.min(x0 + o.w, xA + 5);
                g.beginPath();
                g.moveTo(xA, y0 + 2);
                g.lineTo(xB, y0 + 2);
                g.lineTo(xC, y0 + o.h - 2);
                g.lineTo(xD, y0 + o.h - 2);
                g.closePath();
                g.fillPath();
              }
            } else {
              for (let sy = 0; sy < o.h; sy += step * 2) {
                const yA = y0 + sy;
                const yB = Math.min(y0 + o.h, yA + step);
                const yC = Math.min(y0 + o.h, yB + 5);
                const yD = Math.min(y0 + o.h, yA + 5);
                g.beginPath();
                g.moveTo(x0 + 2, yA);
                g.lineTo(x0 + 2, yB);
                g.lineTo(x0 + o.w - 2, yC);
                g.lineTo(x0 + o.w - 2, yD);
                g.closePath();
                g.fillPath();
              }
            }
            g.lineStyle(1.6, 0x09090b, 1);
            g.strokeRect(x0, y0, o.w, o.h);
          } else if (v === 'bollards') {
            // Fila de pilaretes urbanos em aço com faixa refletora amarela
            const count = Math.max(2, Math.round(span / 28));
            const r = Math.max(4.5, Math.min(7, (horiz ? o.h : o.w) * 0.34));
            for (let i = 0; i < count; i++) {
              const frac = count === 1 ? 0.5 : i / (count - 1);
              const pos = r + 3 + frac * Math.max(0, span - (r + 3) * 2);
              const cx = horiz ? x0 + pos : o.x;
              const cy = horiz ? o.y : y0 + pos;
              g.fillStyle(0x000000, 0.28);
              g.fillCircle(cx + 2.5, cy + 3, r);
              g.fillStyle(0x1e293b, 1);
              g.fillCircle(cx, cy, r);
              g.lineStyle(1.6, 0xfacc15, 0.95);
              g.strokeCircle(cx, cy, r * 0.68);
              g.fillStyle(0x94a3b8, 0.95);
              g.fillCircle(cx - r * 0.18, cy - r * 0.18, r * 0.34);
            }
          } else {
            // Default: Perfil New Jersey chanfrado com base larga, crista iluminada, juntas modulares e refletores
            g.fillStyle(0x000000, 0.22);
            g.fillRect(x0 + 3, y0 + 4, o.w, o.h);
            // Sapata da base em betão
            g.fillStyle(0x64748b, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Face inclinada intermédia
            g.fillStyle(0x94a3b8, 1);
            if (horiz) g.fillRect(x0 + 2, y0 + 3, o.w - 4, o.h - 6);
            else g.fillRect(x0 + 3, y0 + 2, o.w - 6, o.h - 4);
            // Crista superior estreita
            g.fillStyle(0xcbd5e1, 1);
            if (horiz) g.fillRect(x0 + 2, o.y - Math.max(3, o.h * 0.16), o.w - 4, Math.max(6, o.h * 0.32));
            else g.fillRect(o.x - Math.max(3, o.w * 0.16), y0 + 2, Math.max(6, o.w * 0.32), o.h - 4);
            // Juntas entre módulos + balizadores refletores âmbar
            const mods = Math.max(1, Math.round(span / 46));
            g.lineStyle(1.5, 0x334155, 0.85);
            for (let i = 1; i < mods; i++) {
              const p = (horiz ? x0 : y0) + (span * i) / mods;
              if (horiz) g.lineBetween(p, y0, p, y0 + o.h);
              else g.lineBetween(x0, p, x0 + o.w, p);
            }
            g.fillStyle(0xf59e0b, 0.95);
            for (let i = 0; i < mods; i++) {
              const p = (horiz ? x0 : y0) + (span * (i + 0.5)) / mods;
              if (horiz) g.fillRect(p - 3, o.y - 2, 6, 4);
              else g.fillRect(o.x - 2, p - 3, 4, 6);
            }
            g.lineStyle(1.5, 0x334155, 1);
            g.strokeRect(x0, y0, o.w, o.h);
          }
          break;
        }
        case 'building': {
          const buildingKey = SpriteRegistry.getBuildingKey(o.variant);
          const buildingImg = buildingKey ? solidTex?.images[buildingKey] : undefined;
          if (buildingImg && solidTex) {
            // Preserve external functional apron fixtures (dock bumpers, garage service bay & bollards)
            if (o.variant === 'warehouse_docks') {
              const nd = Math.max(1, Math.floor(Number(o.params?.docks) || 5));
              const spacing = o.w / nd;
              for (let i = 0; i < nd; i++) {
                const cx = x0 + (i + 0.5) * spacing;
                g.fillStyle(0x5a616c, 1);
                g.fillRect(cx - 22, y0 + o.h, 44, 7);
                g.fillStyle(0x22262e, 1);
                g.fillRect(cx - 28, y0 + o.h + 7, 8, 6);
                g.fillRect(cx + 20, y0 + o.h + 7, 8, 6);
              }
            } else if (o.variant === 'garage') {
              const bays = o.w >= 360 ? 3 : o.w >= 210 ? 2 : 1;
              const bayW = Math.min(72, (o.w - 36 - (bays - 1) * 16) / bays);
              const totalW = bays * bayW + (bays - 1) * 16;
              const startX = o.x - totalW / 2;
              for (let i = 0; i < bays; i++) {
                const bx = startX + i * (bayW + 16);
                g.fillStyle(0xfacc15, 1);
                g.fillCircle(bx - 3, y0 + o.h + 4, 3.5);
                g.fillCircle(bx + bayW + 3, y0 + o.h + 4, 3.5);
              }
              const svcW = Math.min(Math.max(120, o.w - 20), 230);
              const svcH = 115;
              g.lineStyle(1.5, 0x38bdf8, 0.28);
              g.strokeRect(o.x - svcW / 2, y0 + o.h + 10, svcW, svcH);
            } else if (o.variant === 'driving_school') {
              const svcW = Math.min(Math.max(180, o.w - 40), 280);
              const svcH = 126;
              // Reception bay painted markings & safety bollards on the +Y canopy side
              g.fillStyle(0x0284c7, 0.14);
              g.fillRect(o.x - svcW / 2, y0 + o.h + 12, svcW, svcH);
              g.lineStyle(2, 0xfacc15, 0.65);
              g.strokeRect(o.x - svcW / 2, y0 + o.h + 12, svcW, svcH);
              g.lineStyle(1.5, 0x38bdf8, 0.48);
              g.strokeRect(o.x - svcW / 2 + 8, y0 + o.h + 20, svcW - 16, svcH - 16);
              for (const bx of [o.x - svcW / 2 - 6, o.x + svcW / 2 + 6]) {
                g.fillStyle(0xfacc15, 1);
                g.fillCircle(bx, y0 + o.h + 6, 4);
              }
            } else if (isHubHqVariant(o.variant)) {
              const accent = HUB_HQ_DEFAULTS[o.variant].colorHex;
              const svcW = Math.min(Math.max(180, o.w - 40), 270);
              const svcH = 126;
              // HUB mission dispatch bay markings & safety bollards on the +Y reception side
              g.fillStyle(accent, 0.14);
              g.fillRect(o.x - svcW / 2, y0 + o.h + 12, svcW, svcH);
              g.lineStyle(2, accent, 0.72);
              g.strokeRect(o.x - svcW / 2, y0 + o.h + 12, svcW, svcH);
              g.lineStyle(1.5, 0xf8fafc, 0.45);
              g.strokeRect(o.x - svcW / 2 + 8, y0 + o.h + 20, svcW - 16, svcH - 16);
              for (const bx of [o.x - svcW / 2 - 6, o.x + svcW / 2 + 6]) {
                g.fillStyle(accent, 1);
                g.fillCircle(bx, y0 + o.h + 6, 4);
              }
            } else if (isDealershipVariant(o.variant)) {
              const accent = DEALERSHIP_CATALOG[o.variant].accentHex;
              const svcW = Math.min(Math.max(200, o.w - 36), 300);
              const svcH = 128;
              // Dealership showroom visitor & delivery bay on the +Y entrance side
              g.fillStyle(accent, 0.15);
              g.fillRect(o.x - svcW / 2, y0 + o.h + 14, svcW, svcH);
              g.lineStyle(2.2, accent, 0.78);
              g.strokeRect(o.x - svcW / 2, y0 + o.h + 14, svcW, svcH);
              g.lineStyle(1.5, 0xf8fafc, 0.5);
              g.strokeRect(o.x - svcW / 2 + 8, y0 + o.h + 22, svcW - 16, svcH - 16);
              // Decorative showroom bollards
              for (const bx of [o.x - svcW / 2 - 7, o.x + svcW / 2 + 7]) {
                g.fillStyle(accent, 1);
                g.fillCircle(bx, y0 + o.h + 8, 4.5);
              }
            } else if (o.variant === 'convenience_store') {
              const doorW = Math.min(54, o.w * 0.24);
              for (const bx of [o.x - doorW / 2 - 12, o.x + doorW / 2 + 12, x0 + 52, x0 + o.w - 52]) {
                g.fillStyle(0xfacc15, 1);
                g.fillCircle(bx, y0 + o.h + 2, 3.2);
              }
            }

            const directional =
              o.variant === 'garage' ||
              o.variant === 'driving_school' ||
              isHubHqVariant(o.variant) ||
              isDealershipVariant(o.variant) ||
              o.variant === 'warehouse_docks' ||
              o.variant === 'convenience_store' ||
              o.variant === 'restaurant' ||
              o.variant === 'fuel_kiosk' ||
              o.variant === 'church' ||
              o.variant === 'house_traditional' ||
              o.variant === 'house_townhouse' ||
              o.variant === 'house_urban_corner' ||
              o.variant === 'house_duplex' ||
              o.variant === 'villa_classic' ||
              o.variant === 'villa_modern' ||
              o.variant === 'apartment_block' ||
              o.variant === 'apartment_modern' ||
              o.variant === 'apartment_2f' ||
              o.variant === 'apartment_4f' ||
              o.variant === 'apartment_10f' ||
              o.variant === 'skyscraper_glass' ||
              o.variant === 'skyscraper_artdeco' ||
              o.variant === 'skyscraper_twin' ||
              o.variant === 'skyscraper_helipad' ||
              o.variant === 'downtown_office_midrise' ||
              o.variant === 'downtown_commercial_block' ||
              o.variant === 'downtown_apartments_2' ||
              o.variant === 'downtown_office_modern' ||
              o.variant === 'downtown_library' ||
              o.variant === 'fire_station' ||
              o.variant === 'police_station' ||
              o.variant === 'hospital' ||
              o.variant === 'school' ||
              o.variant === 'supermarket' ||
              o.variant === 'hypermarket' ||
              o.variant === 'town_hall' ||
              o.variant === 'esplanade' ||
              o.variant === 'plaza_statue' ||
              o.variant === 'monument' ||
              o.variant === 'sea_pier' ||
              o.variant === 'port_office' ||
              o.variant === 'farmhouse' ||
              o.variant === 'farm_pasture' ||
              o.variant === 'farm_crops' ||
              o.variant === 'crop_field' ||
              o.variant === 'crop_wheat';
            this.drawTexturedBuilding(solidTex, o, buildingImg, !directional);
            break;
          }

          // Drop shadow shared across buildings (procedural vector fallback)
          g.fillStyle(0x000000, 0.28);
          g.fillRect(x0 + 6, y0 + 8, o.w, o.h);

          if (o.variant === 'warehouse_big') {
            // Armazém logístico moderno: cobertura metálica azul-ardósia com painéis solares e clarabóias
            g.fillStyle(0x475569, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0x7c8a99, 1);
            g.fillRect(x0 + 6, y0 + 6, o.w - 12, o.h - 12);
            // Juntas de cobertura
            g.lineStyle(1.5, 0x64748b, 0.85);
            for (let sx = x0 + 50; sx < x0 + o.w - 12; sx += 50) g.lineBetween(sx, y0 + 6, sx, y0 + o.h - 6);
            // Faixas de clarabóia translúcidas
            g.fillStyle(0xbae6fd, 0.65);
            g.fillRect(x0 + 18, y0 + o.h * 0.64, o.w - 36, 13);
            g.fillRect(x0 + 18, y0 + o.h * 0.78, o.w - 36, 10);
            // Painéis solares fotovoltaicos (azul escuro com grelha fina)
            const solarCols = Math.max(2, Math.floor((o.w - 80) / 110));
            const solarStep = (o.w - 40) / solarCols;
            for (let i = 0; i < solarCols; i++) {
              const px = x0 + 24 + i * solarStep;
              const py = y0 + o.h * 0.14;
              const pw = Math.min(82, solarStep - 14);
              const ph = Math.min(48, o.h * 0.26);
              g.fillStyle(0x172554, 1);
              g.fillRect(px, py, pw, ph);
              g.lineStyle(1, 0x38bdf8, 0.45);
              g.strokeRect(px, py, pw, ph);
              g.lineBetween(px, py + ph * 0.5, px + pw, py + ph * 0.5);
              g.lineBetween(px + pw * 0.5, py, px + pw * 0.5, py + ph);
            }
            // Unidades HVAC industriais com ventoinhas
            const hvacCount = Math.max(2, Math.floor(o.w / 240));
            for (let i = 0; i < hvacCount; i++) {
              const hx = x0 + o.w * (0.18 + (0.64 / Math.max(1, hvacCount - 1 || 1)) * i) - 14;
              const hy = y0 + o.h * 0.46;
              g.fillStyle(0x334155, 1);
              g.fillRect(hx, hy, 28, 20);
              g.fillStyle(0x1e293b, 1);
              g.fillCircle(hx + 8, hy + 10, 5.5);
              g.fillCircle(hx + 20, hy + 10, 5.5);
            }
            g.lineStyle(2, 0x1c202a, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'warehouse_docks') {
            // Armazém c/ docas: cobertura clara em betão pré-fabricado + faixa âmbar na fachada das docas
            g.fillStyle(0x475569, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0xdbe1e8, 1);
            g.fillRect(x0 + 6, y0 + 6, o.w - 12, o.h - 12);
            const nd = Math.max(1, Math.floor(Number(o.params?.docks) || 5));
            const spacing = o.w / nd;
            // Nervuras alinhadas com os cais + extratores rotativos no topo
            g.lineStyle(1.5, 0xb8c2ce, 0.9);
            for (let i = 1; i < nd; i++) {
              const lx = x0 + i * spacing;
              g.lineBetween(lx, y0 + 6, lx, y0 + o.h - 18);
            }
            for (let i = 0; i < nd; i++) {
              const cx = x0 + (i + 0.5) * spacing;
              g.fillStyle(0x64748b, 1);
              g.fillCircle(cx, y0 + o.h * 0.28, 11);
              g.fillStyle(0x334155, 1);
              g.fillCircle(cx, y0 + o.h * 0.28, 5);
            }
            // Faixa de sinalização âmbar ao longo da fachada sul (lado das docas)
            g.fillStyle(0xf59e0b, 0.9);
            g.fillRect(x0 + 6, y0 + o.h - 22, o.w - 12, 6);
            g.lineStyle(2, 0x1c202a, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            // Portões de cais na parede SUL (local +y) + niveladores e batentes
            for (let i = 0; i < nd; i++) {
              const cx = x0 + (i + 0.5) * spacing;
              g.fillStyle(0x0d1015, 1);
              g.fillRect(cx - 28, y0 + o.h - 12, 56, 12);
              g.fillStyle(0xfacc15, 0.95);
              g.fillRect(cx - 30, y0 + o.h - 16, 60, 4);
              g.fillStyle(0x1c202a, 1);
              for (let dx = 0; dx < 60; dx += 12) g.fillRect(cx - 30 + dx, y0 + o.h - 16, 6, 4);
              g.fillStyle(0x5a616c, 1);
              g.fillRect(cx - 22, y0 + o.h, 44, 7);
              g.fillStyle(0x22262e, 1);
              g.fillRect(cx - 28, y0 + o.h + 7, 8, 6);
              g.fillRect(cx + 20, y0 + o.h + 7, 8, 6);
            }
            break;
          }

          if (o.variant === 'shed') {
            // Nave industrial: cobertura metálica curva/2 águas em zinco + cumeeira translúcida + pórticos transversais
            g.fillStyle(0x64748b, 1);
            g.fillRect(x0, y0, o.w, o.h);
            const horiz = o.w >= o.h;
            g.fillStyle(0xdce4ec, 1);
            g.fillRect(x0 + 4, y0 + 4, o.w - 8, o.h - 8);
            g.fillStyle(0xbcc7d4, 1);
            if (horiz) g.fillRect(x0 + 4, o.y, o.w - 8, (o.h - 8) / 2);
            else g.fillRect(o.x, y0 + 4, (o.w - 8) / 2, o.h - 8);
            // Chapa ondulada longitudinal
            g.lineStyle(1, 0x94a3b8, 0.55);
            if (horiz) {
              for (let sy = y0 + 14; sy < y0 + o.h - 10; sy += 14) g.lineBetween(x0 + 6, sy, x0 + o.w - 6, sy);
            } else {
              for (let sx = x0 + 14; sx < x0 + o.w - 10; sx += 14) g.lineBetween(sx, y0 + 6, sx, y0 + o.h - 6);
            }
            // Pórticos estruturais transversais (nervuras escuras)
            g.lineStyle(3, 0x475569, 0.9);
            const spanCount = Math.max(3, Math.floor((horiz ? o.w : o.h) / 70));
            for (let i = 1; i < spanCount; i++) {
              if (horiz) {
                const rx = x0 + (o.w * i) / spanCount;
                g.lineBetween(rx, y0 + 4, rx, y0 + o.h - 4);
              } else {
                const ry = y0 + (o.h * i) / spanCount;
                g.lineBetween(x0 + 4, ry, x0 + o.w - 4, ry);
              }
            }
            // Clarabóia contínua na cumeeira
            g.fillStyle(0x7dd3fc, 0.6);
            if (horiz) g.fillRect(x0 + 12, o.y - 7, o.w - 24, 14);
            else g.fillRect(o.x - 7, y0 + 12, 14, o.h - 24);
            g.lineStyle(2, 0x1c202a, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'garage') {
            // Garagem / oficina mecânica: cobertura azul-petróleo escura, faixa oficina âmbar, extratores e portões de rolo com pilaretes
            g.fillStyle(0x1e293b, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0x3b485b, 1);
            g.fillRect(x0 + 5, y0 + 5, o.w - 10, o.h - 10);
            // Faixa de identificação oficina na fachada das portas
            g.fillStyle(0xd97706, 0.92);
            g.fillRect(x0 + 5, y0 + o.h - 32, o.w - 10, 7);
            // Extratores circulares de fumo/oficina
            const fans = o.w >= 260 ? 3 : 2;
            for (let i = 0; i < fans; i++) {
              const fx = x0 + o.w * ((i + 1) / (fans + 1));
              const fy = y0 + o.h * 0.34;
              g.fillStyle(0x1e293b, 1);
              g.fillCircle(fx, fy, 13);
              g.fillStyle(0x64748b, 1);
              g.fillCircle(fx, fy, 7);
              g.lineStyle(1.5, 0x0f172a, 0.9);
              g.lineBetween(fx - 7, fy, fx + 7, fy);
              g.lineBetween(fx, fy - 7, fx, fy + 7);
            }
            // Portões de serviço múltiplos (2 ou 3 baias) com pilaretes amarelos
            const bays = o.w >= 360 ? 3 : o.w >= 210 ? 2 : 1;
            const bayW = Math.min(72, (o.w - 36 - (bays - 1) * 16) / bays);
            const totalW = bays * bayW + (bays - 1) * 16;
            const startX = o.x - totalW / 2;
            for (let i = 0; i < bays; i++) {
              const bx = startX + i * (bayW + 16);
              g.fillStyle(0x0f172a, 1);
              g.fillRect(bx, y0 + o.h - 22, bayW, 22);
              g.fillStyle(0x334155, 1);
              for (let sy = y0 + o.h - 19; sy < y0 + o.h - 3; sy += 5) {
                g.fillRect(bx + 2, sy, bayW - 4, 2.5);
              }
              // Pilaretes amarelos de proteção
              g.fillStyle(0xfacc15, 1);
              g.fillCircle(bx - 3, y0 + o.h + 4, 3.5);
              g.fillCircle(bx + bayW + 3, y0 + o.h + 4, 3.5);
            }
            g.lineStyle(2, 0x0f172a, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            // Baia de serviço frontal estática (desenhada no cache dos sólidos)
            const svcW = Math.min(Math.max(120, o.w - 20), 230);
            const svcH = 115;
            g.lineStyle(1.5, 0x38bdf8, 0.25);
            g.strokeRect(o.x - svcW / 2, y0 + o.h + 10, svcW, svcH);
            break;
          }

          if (o.variant === 'gabled') {
            // Telhado 2 águas tradicional: telha cerâmica terracota (encosta iluminada vs sombreada) + cumeeira + chaminé
            const horiz = o.w >= o.h;
            g.fillStyle(0x57261a, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0xc25b3f, 1); // água iluminada
            g.fillRect(x0 + 4, y0 + 4, o.w - 8, o.h - 8);
            g.fillStyle(0x8e3b25, 1); // água sombreada
            if (horiz) g.fillRect(x0 + 4, o.y, o.w - 8, (o.h - 8) / 2);
            else g.fillRect(o.x, y0 + 4, (o.w - 8) / 2, o.h - 8);
            // Fiadas de telha
            g.lineStyle(1, 0x6b2818, 0.55);
            if (horiz) {
              for (let sy = y0 + 16; sy < y0 + o.h - 8; sy += 14) g.lineBetween(x0 + 6, sy, x0 + o.w - 6, sy);
            } else {
              for (let sx = x0 + 16; sx < x0 + o.w - 8; sx += 14) g.lineBetween(sx, y0 + 6, sx, y0 + o.h - 6);
            }
            // Cumeeira cerâmica clara ao centro
            g.lineStyle(4, 0xe9c9a8, 0.95);
            if (horiz) g.lineBetween(x0 + 4, o.y, x0 + o.w - 4, o.y);
            else g.lineBetween(o.x, y0 + 4, o.x, y0 + o.h - 4);
            // Chaminé de alvenaria
            const chX = horiz ? x0 + o.w * 0.24 : o.x + o.w * 0.22;
            const chY = horiz ? y0 + o.h * 0.22 : y0 + o.h * 0.24;
            g.fillStyle(0x57534e, 1);
            g.fillRect(chX - 9, chY - 9, 18, 18);
            g.fillStyle(0x1c1917, 1);
            g.fillRect(chX - 4, chY - 4, 8, 8);
            g.lineStyle(2, 0x2b1510, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'church') {
            // Igreja histórica: paredes em calcário claro, nave + transepto em cruz e torre sineira com cruz dourada
            g.fillStyle(0xd6cfc2, 1); // base em pedra calcária
            g.fillRect(x0, y0, o.w, o.h);
            // Telhado da nave central e braços do transepto em telha envelhecida
            g.fillStyle(0x7c4a46, 1);
            g.fillRect(x0 + 10, y0 + o.h * 0.18, o.w - 20, o.h * 0.64);
            g.fillRect(x0 + o.w * 0.3, y0 + 6, o.w * 0.4, o.h - 12);
            // Sombra das águas dos telhados
            g.fillStyle(0x5e3432, 0.9);
            g.fillRect(x0 + 10, o.y, o.w - 20, o.h * 0.32);
            g.fillRect(o.x, y0 + 6, o.w * 0.2, o.h - 12);
            // Cumeeira em cruz dourada/creme
            g.lineStyle(3, 0xe7d8c3, 0.95);
            g.lineBetween(x0 + 10, o.y, x0 + o.w - 10, o.y);
            g.lineBetween(o.x, y0 + 6, o.x, y0 + o.h - 6);
            // Torre sineira na fachada norte
            const tw = 36, th = 36;
            const tx = o.x - tw / 2, ty = y0 - 16;
            g.fillStyle(0xe5dfd3, 1);
            g.fillRect(tx, ty, tw, th);
            g.fillStyle(0x4a3f46, 1);
            g.fillRect(tx + 4, ty + 4, tw - 8, th - 8);
            // Arestas piramidais da torre + cruz dourada
            g.lineStyle(1.5, 0xcbd5e1, 0.7);
            g.lineBetween(tx + 4, ty + 4, tx + tw - 4, ty + th - 4);
            g.lineBetween(tx + tw - 4, ty + 4, tx + 4, ty + th - 4);
            g.fillStyle(0xfacc15, 1);
            g.fillRect(o.x - 1.8, ty + th / 2 - 7, 3.6, 14);
            g.fillRect(o.x - 5.5, ty + th / 2 - 2.2, 11, 3.6);
            g.lineStyle(2, 0x292524, 1);
            g.strokeRect(tx, ty, tw, th);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'archway') {
            // Arco triunfal / pórtico em cantaria de pedra com dois pilares laterais e vão central abobadado
            const pierW = Math.max(36, Math.round(o.w * 0.28));
            const archW = Math.max(36, o.w - pierW * 2);
            // Corpo em pedra calcária clara
            g.fillStyle(0xb8b1a3, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Pilares maciços laterais (esquerdo e direito) com relevo de cornija
            g.fillStyle(0x8e8779, 1);
            g.fillRect(x0, y0, pierW, o.h);
            g.fillRect(x0 + o.w - pierW, y0, pierW, o.h);
            g.fillStyle(0xcbc4b6, 1);
            g.fillRect(x0 + 5, y0 + 5, pierW - 10, o.h - 10);
            g.fillRect(x0 + o.w - pierW + 5, y0 + 5, pierW - 10, o.h - 10);
            // Tabuleiro/lintel central sobre o arco + pedra-chave radial
            g.fillStyle(0x9c9586, 1);
            g.fillRect(x0 + pierW, y0 + 18, archW, o.h - 36);
            // Vãos escuros rebaixados nas bocas norte e sul para leitura imediata de arco
            g.fillStyle(0x11151d, 1);
            g.fillRect(x0 + pierW + 8, y0, archW - 16, 18);
            g.fillRect(x0 + pierW + 8, y0 + o.h - 18, archW - 16, 18);
            g.fillStyle(0x272c36, 1);
            g.fillRect(x0 + pierW + 14, y0 + 18, archW - 28, 6);
            g.fillRect(x0 + pierW + 14, y0 + o.h - 24, archW - 28, 6);
            // Medalhão central / pedra-chave no topo do arco
            g.lineStyle(2, 0xe7e1d5, 0.8);
            g.strokeCircle(o.x, o.y, Math.min(18, archW * 0.22));
            g.lineStyle(1.5, 0x696358, 0.85);
            g.strokeRect(x0 + pierW, y0, archW, o.h);
            g.lineStyle(2, 0x1c202a, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'fuel_kiosk') {
            // Pequena casa de apoio de posto secundário: telhado inclinado em telha cerâmica + pala frontal esmeralda/âmbar
            g.fillStyle(0x9a3412, 1);
            g.fillRect(x0, y0, o.w, o.h - 16);
            g.fillStyle(0xc2410c, 1);
            g.fillRect(x0 + 3, y0 + 3, o.w - 6, o.h - 22);
            g.lineStyle(2.5, 0x7c2d12, 0.9);
            g.lineBetween(o.x, y0 + 2, o.x, y0 + o.h - 17);
            // Pala de entrada frontal (+y)
            g.fillStyle(0x64748b, 1);
            g.fillRect(x0 + 8, y0 + o.h - 16, o.w - 16, 16);
            g.fillStyle(0x059669, 1);
            g.fillRect(x0 + 8, y0 + o.h - 12, o.w - 16, 7);
            g.fillStyle(0xf59e0b, 1);
            g.fillRect(x0 + 8, y0 + o.h - 15, o.w - 16, 4);
            g.lineStyle(2, 0x1e293b, 0.95);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'convenience_store') {
            // Loja de conveniência de estação de serviço: cobertura plana em ardósia,
            // clarabóia, unidades frigoríficas/AC, testa esmeralda+âmbar, portas envidraçadas e arca/caixotes exteriores
            g.fillStyle(0x334155, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Passeio / soleira de entrada em betão claro ao longo da fachada (+y)
            const apronH = 14;
            g.fillStyle(0x64748b, 1);
            g.fillRect(x0, y0 + o.h - apronH, o.w, apronH);
            // Cobertura principal do edifício
            const roofH = o.h - apronH;
            g.fillStyle(0x475569, 1);
            g.fillRect(x0 + 4, y0 + 4, o.w - 8, roofH - 4);
            // Membrana escura central + juntas de telhado
            g.fillStyle(0x293548, 1);
            g.fillRect(x0 + 9, y0 + 9, o.w - 18, roofH - 12);
            g.lineStyle(1, 0x3b485e, 0.75);
            for (let sx = x0 + 42; sx < x0 + o.w - 20; sx += 42) {
              g.lineBetween(sx, y0 + 9, sx, y0 + roofH - 4);
            }
            // Clarabóia retangular iluminada sobre o corredor da loja
            const skyW = Math.min(o.w * 0.46, 110);
            g.fillStyle(0xbae6fd, 0.55);
            g.fillRoundedRect(o.x - skyW / 2, y0 + roofH * 0.34, skyW, 14, 3);
            g.lineStyle(1.5, 0x94a3b8, 0.9);
            g.strokeRoundedRect(o.x - skyW / 2, y0 + roofH * 0.34, skyW, 14, 3);
            // 2 condensadores de arcas frigoríficas / HVAC no topo
            for (const cx of [x0 + o.w * 0.2, x0 + o.w * 0.8 - 22]) {
              g.fillStyle(0x94a3b8, 1);
              g.fillRect(cx, y0 + 18, 22, 16);
              g.fillStyle(0x1e293b, 1);
              g.fillCircle(cx + 11, y0 + 26, 5.5);
              g.lineStyle(1, 0x475569, 1);
              g.strokeRect(cx, y0 + 18, 22, 16);
            }
            // Pala / testa de marca da loja ao longo da fachada frontal (esmeralda + friso amarelo)
            g.fillStyle(0x059669, 1);
            g.fillRect(x0 + 2, y0 + roofH - 8, o.w - 4, 12);
            g.fillStyle(0xfacc15, 0.95);
            g.fillRect(x0 + 2, y0 + roofH + 2, o.w - 4, 3);
            // Porta automática envidraçada centrada na fachada + tapete de entrada
            const doorW = Math.min(54, o.w * 0.24);
            g.fillStyle(0x38bdf8, 0.78);
            g.fillRect(o.x - doorW / 2, y0 + roofH + 4, doorW, 6);
            g.fillStyle(0xfef3c7, 0.65);
            g.fillRect(o.x - doorW / 2 + 4, y0 + roofH + 4, doorW - 8, 4);
            g.fillStyle(0x0f172a, 1);
            g.fillRect(o.x - doorW * 0.38, y0 + o.h - 4, doorW * 0.76, 4);
            // Arca exterior de gelo/bebidas à esquerda + contentor de lixo/reciclagem à direita
            g.fillStyle(0xe2e8f0, 1);
            g.fillRect(x0 + 14, y0 + o.h - 10, 26, 8);
            g.fillStyle(0x0284c7, 1);
            g.fillRect(x0 + 16, y0 + o.h - 9, 22, 4);
            g.fillStyle(0x16a34a, 1);
            g.fillRect(x0 + o.w - 38, y0 + o.h - 10, 9, 8);
            g.fillStyle(0x2563eb, 1);
            g.fillRect(x0 + o.w - 26, y0 + o.h - 10, 9, 8);
            // Pilaretes amarelos de proteção na frente da montra
            for (const bx of [o.x - doorW / 2 - 12, o.x + doorW / 2 + 12, x0 + 52, x0 + o.w - 52]) {
              g.fillStyle(0xfacc15, 1);
              g.fillCircle(bx, y0 + o.h + 2, 3.2);
            }
            g.lineStyle(2, 0x0f172a, 1);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (
            o.variant === 'house_traditional' ||
            o.variant === 'house_townhouse' ||
            o.variant === 'villa_classic' ||
            o.variant === 'villa_modern' ||
            o.variant === 'apartment_block' ||
            o.variant === 'apartment_modern' ||
            o.variant === 'fire_station' ||
            o.variant === 'police_station' ||
            o.variant === 'hospital' ||
            o.variant === 'school' ||
            o.variant === 'supermarket' ||
            o.variant === 'town_hall'
          ) {
            // Procedural vector fallback for urban & civic building variants
            const baseColors: Record<string, { roof: number; trim: number }> = {
              house_traditional: { roof: 0xb85236, trim: 0xf1f5f9 },
              house_townhouse: { roof: 0xc25b3f, trim: 0xe2e8f0 },
              villa_classic: { roof: 0xb95035, trim: 0xf8fafc },
              villa_modern: { roof: 0xe2e8f0, trim: 0x334155 },
              apartment_block: { roof: 0xa8553b, trim: 0xcbd5e1 },
              apartment_modern: { roof: 0xcbd5e1, trim: 0x334155 },
              fire_station: { roof: 0x94a3b8, trim: 0xdc2626 },
              police_station: { roof: 0x94a3b8, trim: 0x1d4ed8 },
              hospital: { roof: 0xe2e8f0, trim: 0x0d9488 },
              school: { roof: 0xc25b3f, trim: 0xf59e0b },
              supermarket: { roof: 0x94a3b8, trim: 0xf97316 },
              town_hall: { roof: 0xb45339, trim: 0xd6d3d1 },
            };
            const pal = baseColors[o.variant] ?? { roof: 0x94a3b8, trim: 0x475569 };
            g.fillStyle(pal.trim, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(pal.roof, 1);
            g.fillRect(x0 + 5, y0 + 5, o.w - 10, o.h - 14);
            // Front fascia bar (+y)
            g.fillStyle(pal.trim, 1);
            g.fillRect(x0 + 4, y0 + o.h - 10, o.w - 8, 8);
            if (o.variant === 'hospital') {
              g.fillStyle(0xdc2626, 1);
              g.fillRect(o.x - 5, o.y - 16, 10, 32);
              g.fillRect(o.x - 16, o.y - 5, 32, 10);
            }
            g.lineStyle(2, 0x0f172a, 0.9);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (o.variant === 'port_office') {
            // Casa / Gabinete de Apoio ao Porto & Bilheteira Ferry (marítimo branco/azul-marinho)
            g.fillStyle(0x1e3a5f, 1);
            g.fillRect(x0, y0, o.w, o.h);
            // Cobertura técnica branca/cinza clara com rebordo azul-marinho
            g.fillStyle(0xdbe6f0, 1);
            g.fillRect(x0 + 6, y0 + 6, o.w - 12, o.h - 12);
            g.lineStyle(2, 0x0284c7, 0.9);
            g.strokeRect(x0 + 9, y0 + 9, o.w - 18, o.h - 18);
            // Nervuras metálicas da cobertura
            g.lineStyle(1, 0x94a3b8, 0.45);
            for (let rx = x0 + 18; rx < x0 + o.w - 14; rx += 14) {
              g.lineBetween(rx, y0 + 11, rx, y0 + o.h - 11);
            }
            // Torre / clarabóia envidraçada de controlo portuário (lado esquerdo)
            const ctrlW = Math.min(54, o.w * 0.34);
            const ctrlH = Math.min(44, o.h * 0.46);
            const ctrlX = x0 + 16;
            const ctrlY = y0 + 14;
            g.fillStyle(0x0f2744, 1);
            g.fillRoundedRect(ctrlX, ctrlY, ctrlW, ctrlH, 4);
            g.fillStyle(0x38bdf8, 0.72);
            g.fillRoundedRect(ctrlX + 4, ctrlY + 4, ctrlW - 8, ctrlH - 8, 3);
            g.lineStyle(1.5, 0xe0f2fe, 0.8);
            g.lineBetween(ctrlX + 6, ctrlY + ctrlH * 0.5, ctrlX + ctrlW - 6, ctrlY + ctrlH * 0.5);
            // Domo de radar marítimo & antena VHF no topo direito
            const radarX = x0 + o.w - 28;
            const radarY = y0 + 26;
            g.fillStyle(0x334155, 1);
            g.fillCircle(radarX, radarY, 11);
            g.fillStyle(0xf8fafc, 1);
            g.fillCircle(radarX, radarY, 8.5);
            g.lineStyle(1.5, 0x0284c7, 0.9);
            g.lineBetween(radarX - 5, radarY, radarX + 5, radarY);
            // Unidades AC / gerador portuário
            g.fillStyle(0x475569, 1);
            g.fillRect(x0 + o.w - 44, y0 + o.h - 36, 24, 15);
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(x0 + o.w - 32, y0 + o.h - 28.5, 4.5);
            // Pala frontal da bilheteira / atendimento ao público (+y)
            const canW = Math.min(o.w * 0.64, 120);
            g.fillStyle(0x0369a1, 1);
            g.fillRect(o.x - canW / 2, y0 + o.h - 8, canW, 14);
            g.fillStyle(0x38bdf8, 0.85);
            g.fillRect(o.x - canW / 2 + 4, y0 + o.h - 4, canW - 8, 4);
            // Faixa amarela de atendimento / check-in
            g.fillStyle(0xfacc15, 0.95);
            g.fillRect(o.x - canW / 2 + 12, y0 + o.h + 4, canW - 24, 2.5);
            g.lineStyle(2, 0x0f172a, 0.95);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          if (isHubHqVariant(o.variant)) {
            const accent = HUB_HQ_DEFAULTS[o.variant].colorHex;
            const svcW = Math.min(Math.max(180, o.w - 40), 270);
            const svcH = 126;
            g.fillStyle(accent, 0.14);
            g.fillRect(o.x - svcW / 2, y0 + o.h + 12, svcW, svcH);
            g.lineStyle(2, accent, 0.72);
            g.strokeRect(o.x - svcW / 2, y0 + o.h + 12, svcW, svcH);
            g.lineStyle(1.5, 0xf8fafc, 0.45);
            g.strokeRect(o.x - svcW / 2 + 8, y0 + o.h + 20, svcW - 16, svcH - 16);
            for (const bx of [o.x - svcW / 2 - 6, o.x + svcW / 2 + 6]) {
              g.fillStyle(accent, 1);
              g.fillCircle(bx, y0 + o.h + 6, 4);
            }
            // Bespoke architectural roof for procedural regional HUB HQs
            const isCove = o.variant === 'hub_hq_east_cove';
            const isRibeira = o.variant === 'hub_hq_ribeira';
            const isCordilheira = o.variant === 'hub_hq_cordilheira';
            const isSavana = o.variant === 'hub_hq_savana_rancho' || o.variant === 'hub_hq_savana_reserva';
            g.fillStyle(isCove ? 0x0f2744 : isRibeira ? 0x365314 : isCordilheira ? 0x1e1b4b : isSavana ? 0x78350f : 0x1e293b, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(isCove ? 0xdbeafe : isRibeira ? 0xe7e5e4 : isCordilheira ? 0xe0e7ff : isSavana ? 0xfef3c7 : 0xcbd5e1, 1);
            g.fillRect(x0 + 6, y0 + 6, o.w - 12, o.h - 12);
            if (isCordilheira) {
              // Alpine snow drift trim along roof parapet
              g.fillStyle(0xf8fafc, 0.9);
              g.fillRect(x0 + 6, y0 + 6, o.w - 12, 10);
            }
            g.fillStyle(accent, 0.92);
            g.fillRect(x0 + 6, y0 + o.h - 22, o.w - 12, 8);
            // Skylights + solar/radar deck
            g.fillStyle(isCove ? 0x0284c7 : isCordilheira ? 0x4338ca : 0x4d7c0f, 0.75);
            g.fillRect(x0 + 24, y0 + 22, o.w * 0.44, o.h * 0.28);
            g.fillStyle(0x334155, 1);
            g.fillCircle(x0 + o.w - 44, y0 + 44, isCordilheira ? 19 : 15);
            g.fillStyle(accent, 0.95);
            g.fillCircle(x0 + o.w - 44, y0 + 44, isCordilheira ? 10 : 7);
            g.lineStyle(2, 0x0f172a, 0.95);
            g.strokeRect(x0, y0, o.w, o.h);
            break;
          }

          // 'warehouse' (Edifício urbano padrão): terraço plano em betão/arenito com caixa de escadas e AC
          g.fillStyle(0x57534e, 1);
          g.fillRect(x0, y0, o.w, o.h);
          g.fillStyle(0xa8a29e, 1);
          g.fillRect(x0 + 6, y0 + 6, o.w - 12, o.h - 12);
          g.lineStyle(1.5, 0x78716c, 0.7);
          g.strokeRect(x0 + 10, y0 + 10, o.w - 20, o.h - 20);
          // Caixa de escadas / elevador no canto
          const phW = Math.min(64, o.w * 0.26);
          const phH = Math.min(52, o.h * 0.3);
          g.fillStyle(0x78716c, 1);
          g.fillRect(x0 + 18, y0 + 18, phW, phH);
          g.lineStyle(1.5, 0x44403c, 1);
          g.strokeRect(x0 + 18, y0 + 18, phW, phH);
          g.fillStyle(0x44403c, 1);
          g.fillRect(x0 + 22, y0 + 22, phW * 0.45, 7);
          // Unidades exteriores de AC
          g.fillStyle(0x44403c, 1);
          g.fillRect(x0 + o.w - 46, y0 + 20, 24, 16);
          g.fillRect(x0 + o.w - 46, y0 + 42, 24, 16);
          g.fillStyle(0x1c1917, 1);
          g.fillCircle(x0 + o.w - 34, y0 + 28, 5);
          g.fillCircle(x0 + o.w - 34, y0 + 50, 5);
          g.lineStyle(2, 0x1c202a, 1);
          g.strokeRect(x0, y0, o.w, o.h);
          break;
        }
        case 'container_stack': {
          // Contentores ISO com base sprite neutra (`container_base.png`) + tintagem por variante de cor
          const CONTAINER_TINTS: Record<string, [string, string]> = {
            blue:   ['#3b82f6', '#2563eb'],
            red:    ['#dc2626', '#b91c1c'],
            green:  ['#22a055', '#15803d'],
            rust:   ['#b86c2d', '#9a5620'],
            orange: ['#f97316', '#ea580c'],
            yellow: ['#facc15', '#eab308'],
            white:  ['#f8fafc', '#e2e8f0'],
            teal:   ['#14b8a6', '#0d9488'],
          };
          const containerBaseImg = solidTex?.images.prop_container_base;
          const horiz = o.w >= o.h;
          const shortSide = horiz ? o.h : o.w;
          const count = Math.max(1, Math.round(shortSide / 44));
          const step = shortSide / count;
          const gap = count > 1 ? 3 : 0;

          if (solidTex && containerBaseImg) {
            const [hexLit, hexDark] = CONTAINER_TINTS[o.variant ?? 'rust'] ?? CONTAINER_TINTS.rust;
            const style = readSpriteVisualStyle(o.params);
            const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
            const tonePreset = SPRITE_TONE_PRESETS[style.tone];
            const ctx = solidTex.ctx;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            if (style.shadow !== 'auto') {
              const sh = SPRITE_SHADOW_PRESETS[style.shadow];
              this.drawFastShadowRect(ctx, o.w, o.h, o.angle, sh.offsetX, sh.offsetY, sh.blur, sh.alpha);
            } else {
              this.drawFastShadowRect(ctx, o.w, o.h, o.angle, 5, 6, 7, 0.38);
            }
            if (tonePreset.canvasFilter !== 'none') {
              ctx.filter = tonePreset.canvasFilter;
            }
            if (flipPreset.scaleX !== 1 || flipPreset.scaleY !== 1) {
              ctx.scale(flipPreset.scaleX, flipPreset.scaleY);
            }

            for (let i = 0; i < count; i++) {
              const tinted = this.getTintedContainerCanvas(containerBaseImg, i % 2 === 0 ? hexLit : hexDark);
              if (horiz) {
                const cy = -o.h / 2 + i * step;
                const ch = step - gap;
                ctx.drawImage(tinted, -o.w / 2, cy, o.w, ch);
              } else {
                const cx = -o.w / 2 + i * step;
                const cw = step - gap;
                ctx.save();
                ctx.translate(cx + cw / 2, 0);
                ctx.rotate(Math.PI / 2);
                ctx.drawImage(tinted, -o.h / 2, -cw / 2, o.h, cw);
                ctx.restore();
              }
            }
            ctx.restore();
            solidTex.markUsed();
            break;
          }

          // Vector fallback when sprite texture is unavailable
          const CONTAINER_COLORS: Record<string, [number, number]> = {
            blue:   [0x2563eb, 0x1d4ed8],
            red:    [0xb91c1c, 0x991b1b],
            green:  [0x15803d, 0x166534],
            rust:   [0x9a5b25, 0x7c4518],
            orange: [0xea580c, 0xc2410c],
            yellow: [0xeab308, 0xca8a04],
            white:  [0xe2e8f0, 0xcbd5e1],
            teal:   [0x0d9488, 0x0f766e],
          };
          const [colLit, colDark] = CONTAINER_COLORS[o.variant ?? 'rust'] ?? [0x9a5b25, 0x7c4518];
          g.fillStyle(0x000000, 0.28);
          g.fillRect(x0 + 5, y0 + 6, o.w, o.h);

          for (let i = 0; i < count; i++) {
            const cx = horiz ? x0 : x0 + i * step;
            const cy = horiz ? y0 + i * step : y0;
            const cw = horiz ? o.w : step - gap;
            const ch = horiz ? step - gap : o.h;
            const baseCol = i % 2 === 0 ? colLit : colDark;

            g.fillStyle(baseCol, 1);
            g.fillRect(cx, cy, cw, ch);
            g.fillStyle(0xffffff, 0.16);
            g.fillRect(cx + 2, cy + 2, cw - 4, 3);
            g.fillStyle(0x000000, 0.24);
            g.fillRect(cx + 2, cy + ch - 4, cw - 4, 2.5);

            if (horiz) {
              for (let rx = cx + 10; rx < cx + cw - 12; rx += 10) {
                g.fillStyle(0x000000, 0.22);
                g.fillRect(rx, cy + 5, 3.5, ch - 10);
                g.fillStyle(0xffffff, 0.1);
                g.fillRect(rx + 3.5, cy + 5, 1.5, ch - 10);
              }
              g.fillStyle(0x000000, 0.35);
              g.fillRect(cx + cw - 5, cy + 3, 4, ch - 6);
              g.fillStyle(0xcbd5e1, 0.75);
              g.fillRect(cx + cw - 3, cy + ch * 0.28, 2, ch * 0.16);
              g.fillRect(cx + cw - 3, cy + ch * 0.56, 2, ch * 0.16);
            } else {
              for (let ry = cy + 10; ry < cy + ch - 12; ry += 10) {
                g.fillStyle(0x000000, 0.22);
                g.fillRect(cx + 5, ry, cw - 10, 3.5);
                g.fillStyle(0xffffff, 0.1);
                g.fillRect(cx + 5, ry + 3.5, cw - 10, 1.5);
              }
              g.fillStyle(0x000000, 0.35);
              g.fillRect(cx + 3, cy + ch - 5, cw - 6, 4);
              g.fillStyle(0xcbd5e1, 0.75);
              g.fillRect(cx + cw * 0.28, cy + ch - 3, cw * 0.16, 2);
              g.fillRect(cx + cw * 0.56, cy + ch - 3, cw * 0.16, 2);
            }

            g.fillStyle(0x1e293b, 0.95);
            for (const [kx, ky] of [
              [cx, cy], [cx + cw - 5, cy],
              [cx, cy + ch - 5], [cx + cw - 5, cy + ch - 5],
            ]) {
              g.fillRect(kx, ky, 5, 5);
            }
            g.lineStyle(1.5, 0x0f172a, 0.95);
            g.strokeRect(cx, cy, cw, ch);
          }
          break;
        }
        case 'crane': {
          const craneImg = solidTex?.images.prop_crane;
          if (solidTex && craneImg) {
            this.drawTexturedProp(solidTex, o, craneImg, 'silhouette');
            break;
          }
          // Pórtico portuário de contentores: carris, bogies com batentes, treliça metálica, cabina e spreader
          g.fillStyle(0x000000, 0.26);
          g.fillRect(x0 + 8, y0 + 10, o.w, o.h);
          // Carris e bogies de translação nos 4 cantos das pernas
          const legL = x0 + 12, legR = x0 + o.w - 28;
          const legW = 16;
          g.fillStyle(0x334155, 1);
          g.fillRect(legL - 3, y0 - 4, legW + 6, 16);
          g.fillRect(legR - 3, y0 - 4, legW + 6, 16);
          g.fillRect(legL - 3, y0 + o.h - 12, legW + 6, 16);
          g.fillRect(legR - 3, y0 + o.h - 12, legW + 6, 16);
          // Pernas estruturais em amarelo industrial
          g.fillStyle(0xeab308, 1);
          g.fillRect(legL, y0 + 2, legW, o.h - 4);
          g.fillRect(legR, y0 + 2, legW, o.h - 4);
          // Treliça diagonal nas pernas
          g.lineStyle(1.5, 0x854d0e, 0.85);
          for (let yy = y0 + 12; yy < y0 + o.h - 22; yy += 24) {
            g.lineBetween(legL + 2, yy, legL + legW - 2, yy + 22);
            g.lineBetween(legR + 2, yy, legR + legW - 2, yy + 22);
          }
          // Batentes de segurança amarelo/preto nos bogies
          g.fillStyle(0x11151d, 1);
          g.fillRect(legL - 3, y0 - 4, legW + 6, 4);
          g.fillRect(legR - 3, y0 - 4, legW + 6, 4);
          g.fillRect(legL - 3, y0 + o.h, legW + 6, 4);
          g.fillRect(legR - 3, y0 + o.h, legW + 6, 4);
          // Viga/lança principal horizontal com treliça
          const boomY = o.y - 10, boomH = 20;
          g.fillStyle(0xf59e0b, 1);
          g.fillRect(x0, boomY, o.w, boomH);
          g.fillStyle(0xb45309, 1);
          g.fillRect(x0, boomY, o.w, 3);
          g.fillRect(x0, boomY + boomH - 3, o.w, 3);
          g.lineStyle(1.5, 0x78350f, 0.9);
          for (let bx = x0 + 6; bx < x0 + o.w - 14; bx += 16) {
            g.lineBetween(bx, boomY + 3, bx + 12, boomY + boomH - 3);
            g.lineBetween(bx + 12, boomY + 3, bx, boomY + boomH - 3);
          }
          // Cabina do operador junto à viga
          g.fillStyle(0x1e293b, 1);
          g.fillRoundedRect(o.x - 16, o.y + 10, 22, 16, 3);
          g.fillStyle(0x38bdf8, 0.85);
          g.fillRect(o.x - 13, o.y + 13, 16, 7);
          // Carro (trolley) + spreader de contentores suspenso
          const spX = o.x + o.w * 0.16;
          g.fillStyle(0x334155, 1);
          g.fillRect(spX - 18, boomY - 3, 36, boomH + 6);
          g.lineStyle(2, 0xd97706, 0.95);
          g.strokeRect(spX - 16, boomY - 12, 32, boomH + 24);
          g.fillStyle(0xdc2626, 1);
          g.fillCircle(spX, o.y, 3);
          break;
        }
        case 'silo': {
          const propImg =
            o.variant === 'chemical_reactor'
              ? solidTex?.images.prop_chemical_reactor
              : o.variant === 'oil_pumpjack'
                ? solidTex?.images.prop_oil_pumpjack
                : solidTex?.images.prop_silo;
          if (solidTex && propImg) {
            const d = Math.min(o.w, o.h);
            this.drawTexturedProp(solidTex, o, propImg, 'medium', d, d);
            break;
          }
          if (o.variant === 'oil_pumpjack') {
            // Nodding donkey oil pumpjack concrete pad & walking beam fallback
            g.fillStyle(0x000000, 0.28);
            g.fillRect(x0 + 6, y0 + 8, o.w, o.h);
            g.fillStyle(0x57534e, 1);
            g.fillRoundedRect(x0 + 4, y0 + 4, o.w - 8, o.h - 8, 6);
            g.fillStyle(0x1e293b, 1);
            g.fillRect(o.x - 10, y0 + 14, 20, o.h - 28);
            g.fillStyle(0xf97316, 1);
            g.fillRect(o.x - 16, o.y - 12, 32, 24);
            g.fillStyle(0xdc2626, 1);
            g.fillCircle(o.x, y0 + 22, 10);
            g.lineStyle(2, 0x0f172a, 0.95);
            g.strokeRoundedRect(x0 + 4, y0 + 4, o.w - 8, o.h - 8, 6);
            break;
          }
          if (o.variant === 'chemical_reactor') {
            // Stainless steel chemical reactor vessel + pipes fallback
            const r = Math.min(o.w, o.h) / 2;
            g.fillStyle(0x000000, 0.3);
            g.fillCircle(o.x + 6, o.y + 7, r);
            g.fillStyle(0x334155, 1);
            g.fillCircle(o.x, o.y, r);
            g.fillStyle(0xcbd5e1, 1);
            g.fillCircle(o.x, o.y, r * 0.84);
            g.lineStyle(3, 0x38bdf8, 0.9);
            g.strokeCircle(o.x, o.y, r * 0.65);
            g.fillStyle(0xfacc15, 0.9);
            g.fillCircle(o.x, o.y, r * 0.24);
            break;
          }
          // Silo industrial cilíndrico: base de betão com parafusos, cobertura cónica nervurada, cúpula de carga e escada com gaiola
          const r = Math.min(o.w, o.h) / 2;
          g.fillStyle(0x000000, 0.3);
          g.fillCircle(o.x + 6, o.y + 7, r);
          // Sapata circular em betão
          g.fillStyle(0x475569, 1);
          g.fillCircle(o.x, o.y, r);
          g.lineStyle(2, 0x1e293b, 0.95);
          g.strokeCircle(o.x, o.y, r);
          // Corpo cilíndrico metálico + anel de reforço
          g.fillStyle(0x94a3b8, 1);
          g.fillCircle(o.x, o.y, r * 0.92);
          g.fillStyle(0xb8c2ce, 1);
          g.fillCircle(o.x, o.y, r * 0.84);
          // Reflexo de cobertura cónica iluminada a NO
          g.fillStyle(0xdce4ec, 0.45);
          g.beginPath();
          g.moveTo(o.x, o.y);
          g.arc(o.x, o.y, r * 0.84, Math.PI * 0.9, Math.PI * 1.65);
          g.closePath();
          g.fillPath();
          // 12 nervuras radiais da cobertura cónica
          g.lineStyle(1.5, 0x64748b, 0.85);
          for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI * 2) / 12;
            g.lineBetween(o.x + Math.cos(a) * r * 0.24, o.y + Math.sin(a) * r * 0.24, o.x + Math.cos(a) * r * 0.84, o.y + Math.sin(a) * r * 0.84);
          }
          g.lineStyle(1.5, 0x475569, 0.9);
          g.strokeCircle(o.x, o.y, r * 0.84);
          g.strokeCircle(o.x, o.y, r * 0.52);
          // Escada de acesso + passadiço de topo com guarda-corpos amarelo
          g.fillStyle(0x334155, 1);
          g.fillRect(o.x - 6, o.y - r * 0.96, 12, r * 0.72);
          g.lineStyle(2, 0xfacc15, 0.9);
          g.strokeRect(o.x - 6, o.y - r * 0.96, 12, r * 0.72);
          // Cúpula / escotilha de inspeção no vértice
          g.fillStyle(0x334155, 1);
          g.fillCircle(o.x, o.y, r * 0.24);
          g.fillStyle(0x64748b, 1);
          g.fillCircle(o.x, o.y, r * 0.16);
          g.lineStyle(2, 0xfacc15, 0.85);
          g.strokeCircle(o.x, o.y, r * 0.24);
          break;
        }
        case 'wind_turbine': {
          const baseImg = solidTex?.images.prop_wind_turbine_base;
          if (solidTex && baseImg) {
            const d = Math.min(o.w, o.h);
            this.drawTexturedProp(solidTex, o, baseImg, 'medium', d, d);
            break;
          }
          // Base octogonal em betão armado + anel de ancoragem + torre tubular metálica branca
          // (as pás rotativas + nacela + luz aeronáutica são desenhadas ao vivo por renderWindTurbines)
          const r = Math.min(o.w, o.h) / 2;
          // Sombra de base
          g.fillStyle(0x000000, 0.26);
          g.fillCircle(o.x + 8, o.y + 10, r * 0.92);
          // Sapata octogonal em betão + brita compactada
          g.fillStyle(0x475569, 1);
          g.beginPath();
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4 + Math.PI / 8;
            const px = o.x + Math.cos(a) * r;
            const py = o.y + Math.sin(a) * r;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.closePath();
          g.fillPath();
          g.lineStyle(2, 0x1e293b, 0.9);
          g.strokePath();
          // Plataforma de manutenção circular
          g.fillStyle(0x64748b, 1);
          g.fillCircle(o.x, o.y, r * 0.72);
          g.lineStyle(1.5, 0xfacc15, 0.75);
          g.strokeCircle(o.x, o.y, r * 0.66);
          // Torre cilíndrica branca em aço
          const mastR = Math.max(18, r * 0.44);
          g.fillStyle(0xcbd5e1, 1);
          g.fillCircle(o.x, o.y, mastR);
          g.fillStyle(0xf1f5f9, 1);
          g.fillCircle(o.x - 2, o.y - 2, mastR * 0.76);
          g.lineStyle(2, 0x475569, 0.95);
          g.strokeCircle(o.x, o.y, mastR);
          // Escada / porta técnica de acesso
          g.fillStyle(0x334155, 1);
          g.fillRect(o.x - 6, o.y + mastR * 0.75, 12, r * 0.28);
          break;
        }
        case 'log_pile': {
          const logImg = solidTex?.images.prop_log_pile;
          if (solidTex && logImg) {
            this.drawTexturedBuilding(solidTex, o, logImg, true);
            break;
          }
          // Vector fallback: pilha de toros de madeira empilhados em berços metálicos
          g.fillStyle(0x000000, 0.30);
          g.fillRoundedRect(x0 + 5, y0 + 6, o.w, o.h, 5);
          g.fillStyle(0x334155, 1);
          g.fillRect(x0 + o.w * 0.14, y0 - 3, 7, o.h + 6);
          g.fillRect(x0 + o.w * 0.86 - 7, y0 - 3, 7, o.h + 6);
          const rows = Math.max(3, Math.round(o.h / 14));
          const logH = o.h / rows;
          const barks = [0x6b4423, 0x7c502b, 0x5c3a1e, 0x855830];
          for (let i = 0; i < rows; i++) {
            const ly = y0 + i * logH;
            g.fillStyle(barks[i % barks.length], 1);
            g.fillRoundedRect(x0 + 2, ly + 1, o.w - 4, logH - 2, 3);
            g.fillStyle(0xa67446, 0.35);
            g.fillRect(x0 + 8, ly + 2, o.w - 16, Math.max(2, (logH - 2) * 0.28));
            g.fillStyle(0xd9b382, 0.95);
            g.fillRect(x0 + 1, ly + 2, 5, logH - 4);
            g.fillRect(x0 + o.w - 6, ly + 2, 5, logH - 4);
          }
          g.lineStyle(2, 0xf59e0b, 0.85);
          g.lineBetween(x0 + o.w * 0.28, y0, x0 + o.w * 0.28, y0 + o.h);
          g.lineBetween(x0 + o.w * 0.72, y0, x0 + o.w * 0.72, y0 + o.h);
          break;
        }
        case 'rock_outcrop': {
          const rockImg =
            o.variant === 'desert_cactus'
              ? solidTex?.images.prop_desert_rock_cactus ?? solidTex?.images.prop_rock_outcrop
              : solidTex?.images.prop_rock_outcrop;
          if (solidTex && rockImg) {
            const ctx = solidTex.ctx;
            const style = readSpriteVisualStyle(o.params);
            const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
            const tonePreset = SPRITE_TONE_PRESETS[style.tone];
            const idHash = o.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 13);
            const autoFlipX = (idHash & 1) === 0 ? 1 : -1;
            const autoFlipY = (idHash & 2) === 0 ? 1 : -1;
            const flipX = style.flip !== 'none' ? flipPreset.scaleX : autoFlipX;
            const flipY = style.flip !== 'none' ? flipPreset.scaleY : autoFlipY;
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            if (style.shadow !== 'auto') {
              const sh = SPRITE_SHADOW_PRESETS[style.shadow];
              this.drawFastShadowEllipse(ctx, o.w * 0.46, o.h * 0.46, o.angle, sh.offsetX, sh.offsetY, sh.blur, sh.alpha);
            } else {
              this.drawFastShadowEllipse(ctx, o.w * 0.46, o.h * 0.46, o.angle, 6, 8, 8, 0.42);
            }
            if (tonePreset.canvasFilter !== 'none') {
              ctx.filter = tonePreset.canvasFilter;
            }
            ctx.scale(flipX, flipY);
            ctx.drawImage(rockImg, -o.w * 0.56, -o.h * 0.56, o.w * 1.12, o.h * 1.12);
            ctx.restore();
            solidTex.markUsed();
            break;
          }
          // Vector fallback: afloramento rochoso de granito alpino
          const rx = o.w / 2;
          const ry = o.h / 2;
          const pts = 7;
          const makePoly = (ox: number, oy: number, scale: number) => {
            g.beginPath();
            for (let i = 0; i < pts; i++) {
              const a = (i * Math.PI * 2) / pts;
              const jag = 0.78 + ((i * 37 + Math.round(o.w)) % 10) * 0.032;
              const px = o.x + ox + Math.cos(a) * rx * scale * jag;
              const py = o.y + oy + Math.sin(a) * ry * scale * jag;
              if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
            }
            g.closePath();
            g.fillPath();
          };
          g.fillStyle(0x020617, 0.32);
          makePoly(6, 8, 1.0);
          g.fillStyle(0x475569, 1);
          makePoly(0, 0, 1.0);
          g.lineStyle(1.5, 0x1e293b, 0.85);
          g.strokePath();
          g.fillStyle(0x64748b, 1);
          makePoly(-rx * 0.1, -ry * 0.1, 0.76);
          g.fillStyle(0x94a3b8, 0.75);
          makePoly(-rx * 0.22, -ry * 0.22, 0.44);
          break;
        }
        case 'pine_tree': {
          const p1 = solidTex?.images.prop_pine_alpine_1;
          const p2 = solidTex?.images.prop_pine_alpine_2;
          if (p1 || p2 || SpriteRegistry.hasTexture(this.scene, 'prop_pine_alpine_1') || SpriteRegistry.hasTexture(this.scene, 'prop_pine_alpine_2')) {
            // Bake ground cast shadow + sturdy wooden trunk at ground depth (depth 3, matching the
            // solid Matter.js trunk collider); the overhead canopy sprite renders above trucks at depth 13.9!
            const r = Math.min(o.w, o.h) * 0.5;
            const trunkR = Math.max(7, Math.min(o.w, o.h) * 0.14);
            g.fillStyle(0x020617, 0.30);
            g.fillCircle(o.x + 8, o.y + 10, r * 0.90);
            g.fillStyle(0x020617, 0.22);
            g.fillCircle(o.x + 4, o.y + 5, trunkR * 1.45);
            g.fillStyle(0x3b2314, 1);
            g.fillCircle(o.x, o.y, trunkR);
            g.fillStyle(0x5c3a21, 1);
            g.fillCircle(o.x - trunkR * 0.12, o.y - trunkR * 0.12, trunkR * 0.72);
            break;
          }
          // Vector fallback: pinheiro alpino em camadas cónicas vistas de topo
          const r = Math.min(o.w, o.h) / 2;
          g.fillStyle(0x020617, 0.30);
          g.fillCircle(o.x + 6, o.y + 7, r * 0.92);
          const drawStar = (rad: number, color: number, rot: number) => {
            g.fillStyle(color, 1);
            g.beginPath();
            const spikes = 8;
            for (let i = 0; i < spikes * 2; i++) {
              const a = rot + (i * Math.PI) / spikes;
              const dist = i % 2 === 0 ? rad : rad * 0.56;
              const px = o.x + Math.cos(a) * dist;
              const py = o.y + Math.sin(a) * dist;
              if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
            }
            g.closePath();
            g.fillPath();
          };
          drawStar(r, 0x143320, 0);
          drawStar(r * 0.74, 0x1d4b2e, 0.39);
          drawStar(r * 0.46, 0x2b6a40, 0.18);
          g.fillStyle(0x4d9260, 0.85);
          g.fillCircle(o.x - r * 0.08, o.y - r * 0.08, r * 0.16);
          break;
        }
        case 'gas_pump': {
          const pumpImg = solidTex?.images.prop_gas_pump;
          if (solidTex && pumpImg) {
            this.drawTexturedProp(solidTex, o, pumpImg, 'medium', o.w + 10, o.h + 10);
            break;
          }
          // Fallback vetorial: ilha realista com bombas duplas, lancil chanfrado amarelo/preto, pilaretes duplos,
          // terminal de pagamento central, mangueiras flexíveis e ponto de extintor/limpeza
          const islandW = o.w + 18;
          g.fillStyle(0x000000, 0.28);
          g.fillRoundedRect(x0 - 7, y0 + 3, islandW, o.h, 10);
          // Ilha em betão com rebordo elevado e pontas de segurança amarelas
          g.fillStyle(0x334155, 1);
          g.fillRoundedRect(x0 - 9, y0, islandW, o.h, 10);
          g.fillStyle(0x475569, 1);
          g.fillRoundedRect(x0 - 6, y0 + 3, islandW - 6, o.h - 6, 8);
          // Pontas sinalizadas a amarelo/preto (norte e sul da ilha)
          g.fillStyle(0xfacc15, 0.9);
          g.fillRoundedRect(x0 - 7, y0 + 1, islandW - 4, 11, 5);
          g.fillRoundedRect(x0 - 7, y0 + o.h - 12, islandW - 4, 11, 5);
          g.fillStyle(0x11151d, 0.85);
          for (let sx = x0 - 4; sx < x0 + islandW - 14; sx += 10) {
            g.fillRect(sx, y0 + 2, 4, 9);
            g.fillRect(sx, y0 + o.h - 11, 4, 9);
          }
          g.lineStyle(2, 0xfacc15, 0.9);
          g.strokeRoundedRect(x0 - 9, y0, islandW, o.h, 10);

          // Pilaretes tubulares amarelos duplos nas duas extremidades da ilha
          for (const by of [y0 + 8, y0 + o.h - 8]) {
            g.lineStyle(3, 0x0f172a, 0.95);
            g.lineBetween(o.x - 10, by, o.x + 10, by);
            g.lineStyle(1.8, 0xfacc15, 0.95);
            g.lineBetween(o.x - 10, by, o.x + 10, by);
            for (const bx of [o.x - 10, o.x + 10]) {
              g.fillStyle(0x0f172a, 1);
              g.fillCircle(bx, by, 4.5);
              g.fillStyle(0xfacc15, 1);
              g.fillCircle(bx, by, 2.8);
            }
          }

          // Dispensador central de combustível (chassi prata/branco + cabeça esmeralda)
          const bodyY = y0 + 15, bodyH = o.h - 30;
          g.fillStyle(0xe2e8f0, 1);
          g.fillRoundedRect(x0 + 3, bodyY, o.w - 6, bodyH, 5);
          g.fillStyle(0x059669, 1);
          g.fillRect(x0 + 3, bodyY, o.w - 6, 9);
          g.fillStyle(0x334155, 1);
          g.fillRect(x0 + 3, bodyY + bodyH - 8, o.w - 6, 8);
          g.lineStyle(1.5, 0x1e293b, 0.95);
          g.strokeRoundedRect(x0 + 3, bodyY, o.w - 6, bodyH, 5);

          // Visores digitais duplos (lado esq e dir com LEDs verdes/âmbar)
          g.fillStyle(0x0b1016, 1);
          g.fillRect(x0 + 7, bodyY + 12, o.w - 14, 24);
          g.fillStyle(0x4ade80, 0.95);
          g.fillRect(x0 + 10, bodyY + 15, o.w - 20, 4.5);
          g.fillStyle(0xfacc15, 0.95);
          g.fillRect(x0 + 10, bodyY + 23, o.w - 24, 4);
          g.fillStyle(0x38bdf8, 0.85);
          g.fillRect(x0 + 10, bodyY + 30, o.w - 26, 3);

          // Terminal multibanco / pagamento + teclado central
          g.fillStyle(0x475569, 1);
          g.fillRoundedRect(x0 + 10, bodyY + 40, o.w - 20, 12, 2);
          g.fillStyle(0x38bdf8, 0.75);
          g.fillRect(x0 + 13, bodyY + 42, 8, 5);
          g.fillStyle(0xcbd5e1, 0.85);
          g.fillRect(x0 + 24, bodyY + 42, 10, 8);

          // Pistolas codificadas por cor + mangueiras flexíveis dos dois lados
          g.fillStyle(0x0f172a, 1);
          g.fillRect(x0 - 3, bodyY + 15, 6, 13); // Gasóleo esq
          g.fillStyle(0x2563eb, 1);
          g.fillRect(x0 - 3, bodyY + 32, 6, 10); // AdBlue esq
          g.fillStyle(0x16a34a, 1);
          g.fillRect(x0 + o.w - 3, bodyY + 15, 6, 13); // Gasolina 95 dir
          g.fillStyle(0x0f172a, 1);
          g.fillRect(x0 + o.w - 3, bodyY + 32, 6, 10); // Gasóleo dir
          g.lineStyle(2, 0x0f172a, 0.9);
          g.beginPath();
          g.arc(x0 + 1, bodyY + 42, 7, Math.PI * 0.4, Math.PI * 1.35);
          g.strokePath();
          g.beginPath();
          g.arc(x0 + o.w - 1, bodyY + 42, 7, -Math.PI * 0.35, Math.PI * 0.6);
          g.strokePath();

          // Extintor vermelho no topo do dispensador + balde limpa-vidros/lixo na base
          g.fillStyle(0xdc2626, 1);
          g.fillCircle(o.x - 10, bodyY + bodyH - 13, 4);
          g.fillStyle(0x0284c7, 1);
          g.fillRect(o.x + 4, bodyY + bodyH - 16, 10, 7);
          break;
        }
        case 'air_water': {
          const airImg = solidTex?.images.prop_air_water;
          if (solidTex && airImg) {
            this.drawTexturedBuilding(solidTex, o, airImg, true);
            break;
          }
          // Fallback vetorial: ilha de Ar comprimido / Água / Aspirador de estação de serviço
          g.fillStyle(0x000000, 0.24);
          g.fillRoundedRect(x0 + 2, y0 + 3, o.w, o.h, 6);
          g.fillStyle(0x334155, 1);
          g.fillRoundedRect(x0, y0, o.w, o.h, 6);
          g.lineStyle(2, 0xfacc15, 0.85);
          g.strokeRoundedRect(x0, y0, o.w, o.h, 6);
          // Coluna de Ar/Água (esquerda — azul e cinza com visor digital)
          const cw = Math.max(14, o.w * 0.28);
          const ch = o.h - 12;
          g.fillStyle(0xe2e8f0, 1);
          g.fillRoundedRect(x0 + 8, y0 + 6, cw, ch, 3);
          g.fillStyle(0x2563eb, 1);
          g.fillRect(x0 + 8, y0 + 6, cw, 6);
          g.fillStyle(0x0b1016, 1);
          g.fillRect(x0 + 10, y0 + 14, cw - 4, 8);
          g.fillStyle(0x38bdf8, 0.95);
          g.fillRect(x0 + 12, y0 + 16, cw - 8, 4);
          // Aspirador industrial (direita — cúpula âmbar/carvão com mangueira enrolada)
          const vx = x0 + o.w - 8 - cw;
          g.fillStyle(0x1e293b, 1);
          g.fillRoundedRect(vx, y0 + 6, cw, ch, 4);
          g.fillStyle(0xf59e0b, 1);
          g.fillCircle(vx + cw / 2, y0 + o.h / 2, Math.min(cw, ch) * 0.36);
          g.lineStyle(2, 0x0f172a, 0.95);
          g.beginPath();
          g.arc(o.x, o.y + 3, 7, 0, Math.PI * 1.4);
          g.strokePath();
          // Pilaretes laterais de proteção
          g.fillStyle(0xfacc15, 1);
          g.fillCircle(x0 + 4, o.y, 2.8);
          g.fillCircle(x0 + o.w - 4, o.y, 2.8);
          break;
        }
        case 'price_sign': {
          const totemImg = solidTex?.images.prop_price_sign;
          if (solidTex && totemImg) {
            this.drawTexturedProp(solidTex, o, totemImg, 'medium');
            break;
          }
          // Fallback vetorial: totem luminoso de preços do posto: soco em betão, moldura em alumínio escuro, cabeçalho esmeralda e dígitos LED
          g.fillStyle(0x000000, 0.25);
          g.fillRoundedRect(x0 + 3, y0 + 3, o.w, o.h, 4);
          // Soco / base de fixação no solo
          g.fillStyle(0x475569, 1);
          g.fillRect(x0 + 4, y0 + o.h - 10, o.w - 8, 10);
          // Estrutura principal do totem
          g.fillStyle(0x1e293b, 1);
          g.fillRoundedRect(x0, y0, o.w, o.h - 4, 4);
          g.lineStyle(1.5, 0x64748b, 0.9);
          g.strokeRoundedRect(x0, y0, o.w, o.h - 4, 4);
          // Cabeçalho com marca esmeralda e emblema
          g.fillStyle(0x064e3b, 1);
          g.fillRect(x0 + 2, y0 + 2, o.w - 4, o.h * 0.16);
          g.fillStyle(0x10b981, 1);
          g.fillRect(x0 + 5, y0 + 5, o.w - 18, o.h * 0.08);
          g.fillStyle(0xfacc15, 1);
          g.fillCircle(x0 + o.w - 8, y0 + 2 + o.h * 0.08, 3.5);
          // 3 linhas de combustível (Gasóleo / 95 / 98) com visores LED
          const rowH = o.h * 0.23;
          const rowY = y0 + o.h * 0.21;
          const rows = [
            { badge: 0x0f172a, led: 0xfacc15 }, // Gasóleo
            { badge: 0x16a34a, led: 0x4ade80 }, // Gasolina 95
            { badge: 0x2563eb, led: 0x38bdf8 }, // Gasolina 98
          ];
          for (let i = 0; i < 3; i++) {
            const ry = rowY + i * rowH;
            g.fillStyle(0x0b1016, 1);
            g.fillRect(x0 + 3, ry, o.w - 6, rowH - 3);
            // Etiqueta de tipo à esquerda
            g.fillStyle(rows[i].badge, 1);
            g.fillRect(x0 + 5, ry + 3, 9, rowH - 9);
            // Dígitos estilo 7 segmentos à direita
            g.fillStyle(rows[i].led, 0.95);
            for (let d = 0; d < 4; d++) {
              const dx = x0 + 18 + d * 6.5;
              g.fillRect(dx, ry + 4, 4.2, 2);
              g.fillRect(dx, ry + rowH * 0.42, 4.2, 1.8);
              g.fillRect(dx, ry + rowH - 8, 4.2, 2);
              g.fillRect(dx + (d % 2 === 0 ? 2.4 : 0), ry + 4, 1.8, rowH - 10);
            }
          }
          break;
        }
        case 'hub_sign': {
          // Pedestal arquitetónico e mastro de Sinal de HUB (sempre visível; o néon e rótulo dinâmicos são sobrepostos em MainScene.drawHubSigns)
          const pedestalImg = solidTex?.images.prop_hub_sign_pedestal;
          if (solidTex && pedestalImg) {
            this.drawTexturedProp(solidTex, o, pedestalImg, 'medium');
          } else {
            const rawHex = typeof o.params?.color === 'string' ? o.params.color.replace('#', '') : '';
            const parsedCol = /^[0-9a-fA-F]{6}$/.test(rawHex) ? parseInt(rawHex, 16) : 0x38bdf8;
            // Sombra de base
            g.fillStyle(0x000000, 0.3);
            g.fillCircle(o.x + 3, o.y + 4, 24);
            // Plinto octogonal/circular em betão
            g.fillStyle(0x334155, 1);
            g.fillCircle(o.x, o.y, 20);
            g.lineStyle(2, parsedCol, 0.65);
            g.strokeCircle(o.x, o.y, 20);
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(o.x, o.y, 13);
            // Coluna central metálica
            g.fillStyle(0x0f172a, 1);
            g.fillCircle(o.x, o.y, 7);
            g.fillStyle(parsedCol, 0.9);
            g.fillCircle(o.x, o.y, 3.5);
            // Marcadores direcionais no plinto
            g.lineStyle(2, 0x94a3b8, 0.55);
            g.lineBetween(o.x - 15, o.y, o.x - 10, o.y);
            g.lineBetween(o.x + 10, o.y, o.x + 15, o.y);
            g.lineBetween(o.x, o.y - 15, o.x, o.y - 10);
            g.lineBetween(o.x, o.y + 10, o.x, o.y + 15);
          }
          break;
        }
        case 'lamp': {
          const v = o.variant || 'street';
          if (v === 'floodlight') {
            const hasFloodlight =
              Boolean(solidTex?.images.prop_lamp_floodlight) ||
              SpriteRegistry.hasTexture(this.scene, 'prop_lamp_floodlight');
            if (hasFloodlight) {
              const s = Math.max(0.7, Math.min(2.5, Math.max(o.w, o.h) / 22));
              // Ground drop shadow matching the high-mast twin-projector floodlight sprite
              g.fillStyle(0x000000, 0.34);
              g.fillRoundedRect(o.x - 9 * s, o.y - 8 * s, 24 * s, 22 * s, 4);
              g.fillRect(o.x + 8 * s, o.y + 1 * s, 32 * s, 4 * s);
              g.fillRoundedRect(o.x + 36 * s, o.y - 16 * s, 16 * s, 38 * s, 5);
              // Concrete plinth pad underneath overhead tower sprite
              g.fillStyle(0x64748b, 1);
              g.fillRoundedRect(o.x - 10 * s, o.y - 10 * s, 20 * s, 20 * s, 3);
              g.lineStyle(1.4, 0x1e293b, 0.9);
              g.strokeRoundedRect(o.x - 10 * s, o.y - 10 * s, 20 * s, 20 * s, 3);
              g.fillStyle(0x94a3b8, 1);
              g.fillCircle(o.x, o.y, 3.6 * s);
            } else {
              // High-mast shipyard/yard floodlight tower base: square concrete pad + heavy lattice flange + cast shadow
              g.fillStyle(0x000000, 0.34);
              g.fillRoundedRect(o.x - 8, o.y - 7, 24, 22, 4);
              g.fillRect(o.x + 8, o.y - 10, 14, 24);
              g.fillStyle(0x64748b, 1);
              g.fillRoundedRect(o.x - 10, o.y - 10, 20, 20, 3);
              g.lineStyle(1.5, 0x1e293b, 0.95);
              g.strokeRoundedRect(o.x - 10, o.y - 10, 20, 20, 3);
              g.fillStyle(0x334155, 1);
              g.fillRect(o.x - 6, o.y - 6, 12, 12);
              g.fillStyle(0xfacc15, 0.85);
              g.fillCircle(o.x - 6, o.y - 6, 1.5);
              g.fillCircle(o.x + 6, o.y - 6, 1.5);
              g.fillCircle(o.x - 6, o.y + 6, 1.5);
              g.fillCircle(o.x + 6, o.y + 6, 1.5);
              g.fillStyle(0x94a3b8, 1);
              g.fillCircle(o.x, o.y, 4);
            }
          } else if (v === 'historic') {
            const hasHistoric =
              Boolean(solidTex?.images.prop_lamp_historic) ||
              SpriteRegistry.hasTexture(this.scene, 'prop_lamp_historic');
            if (hasHistoric) {
              const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
              g.fillStyle(0x000000, 0.3);
              g.fillCircle(o.x + 3, o.y + 4, 11 * s);
              g.fillStyle(0x18181b, 1);
              g.fillCircle(o.x, o.y, 7.5 * s);
              g.fillStyle(0x52525b, 1);
              g.fillCircle(o.x, o.y, 3.8 * s);
            } else {
              // Ornamental cast-iron lantern plinth
              g.fillStyle(0x000000, 0.3);
              g.fillCircle(o.x + 3, o.y + 4, 8.5);
              g.fillStyle(0x18181b, 1);
              g.fillCircle(o.x, o.y, 7);
              g.lineStyle(1.4, 0x09090b, 0.95);
              g.strokeCircle(o.x, o.y, 7);
              g.fillStyle(0x52525b, 1);
              g.fillCircle(o.x, o.y, 3.6);
            }
          } else if (v === 'double') {
            const hasDouble =
              Boolean(solidTex?.images.prop_lamp_double) ||
              SpriteRegistry.hasTexture(this.scene, 'prop_lamp_double');
            if (hasDouble) {
              const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
              // Ground drop shadow matching twin-arm boulevard streetlight sprite
              g.fillStyle(0x000000, 0.28);
              g.fillCircle(o.x + 2.5, o.y + 3.5, 6 * s);
              g.fillRect(o.x - 58 * s, o.y + 2, 116 * s, 2.5 * s);
              g.fillRoundedRect(o.x - 72 * s, o.y - 1.5 * s, 18 * s, 9 * s, 3.5 * s);
              g.fillRoundedRect(o.x + 54 * s, o.y - 1.5 * s, 18 * s, 9 * s, 3.5 * s);
              // Central bolted steel & concrete plinth base
              g.fillStyle(0x334155, 1);
              g.fillRoundedRect(o.x - 5.5 * s, o.y - 5.5 * s, 11 * s, 11 * s, 2);
              g.fillStyle(0x94a3b8, 1);
              g.fillCircle(o.x, o.y, 3.4 * s);
            } else {
              // Twin-arm boulevard streetlight base & bilateral shadow
              g.fillStyle(0x000000, 0.28);
              g.fillCircle(o.x + 3, o.y + 4, 6.5);
              g.fillRect(o.x - 18, o.y + 2, 42, 3);
              g.fillRoundedRect(o.x - 24, o.y - 1, 13, 10, 4);
              g.fillRoundedRect(o.x + 17, o.y - 1, 13, 10, 4);
              g.fillStyle(0x334155, 1);
              g.fillCircle(o.x, o.y, 6.5);
              g.lineStyle(1.5, 0x0f172a, 0.9);
              g.strokeCircle(o.x, o.y, 6.5);
              g.fillStyle(0x94a3b8, 1);
              g.fillCircle(o.x, o.y, 3.4);
            }
          } else if (v === 'solar') {
            const hasSolar =
              Boolean(solidTex?.images.prop_lamp_solar) ||
              SpriteRegistry.hasTexture(this.scene, 'prop_lamp_solar');
            if (hasSolar) {
              const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
              // Ground drop shadow matching cantilevered solar streetlight sprite
              g.fillStyle(0x000000, 0.28);
              g.fillRoundedRect(o.x - 3 * s, o.y - 8 * s, 16 * s, 22 * s, 3);
              g.fillRect(o.x + 4 * s, o.y + 2, 62 * s, 2.5 * s);
              g.fillRoundedRect(o.x + 62 * s, o.y - 1.5 * s, 18 * s, 9 * s, 3.5 * s);
              // Concrete & steel pole plinth base
              g.fillStyle(0x475569, 1);
              g.fillRoundedRect(o.x - 5 * s, o.y - 5 * s, 10 * s, 10 * s, 2);
              g.fillStyle(0xcbd5e1, 1);
              g.fillCircle(o.x, o.y, 3.2 * s);
            } else {
              // Modern off-grid solar streetlight base
              g.fillStyle(0x000000, 0.28);
              g.fillCircle(o.x + 3, o.y + 4, 6.5);
              g.fillRect(o.x + 2, o.y + 2, 20, 3);
              g.fillRoundedRect(o.x + 15, o.y - 2, 13, 10, 3);
              g.fillStyle(0x1e3a8a, 0.45);
              g.fillRect(o.x - 4, o.y - 4, 14, 14);
              g.fillStyle(0x475569, 1);
              g.fillCircle(o.x, o.y, 6);
              g.lineStyle(1.4, 0x0f172a, 0.9);
              g.strokeCircle(o.x, o.y, 6);
              g.fillStyle(0xcbd5e1, 1);
              g.fillCircle(o.x, o.y, 3.2);
            }
          } else {
            const hasStreetSprite =
              Boolean(solidTex?.images.prop_lamp_street) ||
              SpriteRegistry.hasTexture(this.scene, 'prop_lamp_street');
            if (hasStreetSprite) {
              const s = Math.max(0.7, Math.min(2.2, Math.max(o.w, o.h) / 14));
              // Ground drop shadow matching the cantilevered cobra-head streetlamp sprite
              g.fillStyle(0x000000, 0.28);
              g.fillCircle(o.x + 2.5, o.y + 3.5, 5.8 * s);
              g.fillRect(o.x + 3, o.y + 2, 58 * s, 2.4 * s);
              g.fillRoundedRect(o.x + 56 * s, o.y - 1.5 * s, 18 * s, 9 * s, 3.5 * s);
              // Concrete & steel pole plinth base
              g.fillStyle(0x334155, 1);
              g.fillRoundedRect(o.x - 5 * s, o.y - 5 * s, 10 * s, 10 * s, 2);
              g.fillStyle(0x94a3b8, 1);
              g.fillCircle(o.x, o.y, 3.2 * s);
            } else {
              // Drop shadow under post, cantilevered arm & cobra-head luminaire (ground level)
              g.fillStyle(0x000000, 0.28);
              g.fillCircle(o.x + 3, o.y + 4, 6);
              g.fillRect(o.x + 3, o.y + 2, 20, 3);
              g.fillRoundedRect(o.x + 17, o.y - 1, 14, 10, 4);
              // Steel mast base & pole flange
              g.fillStyle(0x334155, 1);
              g.fillCircle(o.x, o.y, 6);
              g.lineStyle(1.5, 0x0f172a, 0.9);
              g.strokeCircle(o.x, o.y, 6);
              g.fillStyle(0x94a3b8, 1);
              g.fillCircle(o.x, o.y, 3.2);
            }
          }
          break;
        }
        case 'sign': {
          // Sinais de trânsito europeus / Código da Estrada — sprite WebP com fallback vetorial
          const signKey = SpriteRegistry.getSignPropKey(o.variant);
          const signImg = signKey ? solidTex?.images[signKey] : undefined;
          if (signImg && solidTex) {
            const plateSize = Math.max(24, Math.min(o.w, o.h) * 1.1);
            // Aro/poste metálico fino de suporte por baixo da chapa do sinal
            g.fillStyle(0x475569, 0.95);
            g.fillCircle(o.x, o.y, 4);
            this.drawTexturedProp(solidTex, o, signImg, 'low', plateSize, plateSize);
            break;
          }
          const s = Math.max(12, Math.min(o.w, o.h) * 0.55);
          const u = s / 12;

          const drawBlueDisk = () => {
            g.fillStyle(0x000000, 0.3);
            g.fillCircle(o.x + 1.5, o.y + 2, s);
            g.fillStyle(0x0f172a, 1);
            g.fillCircle(o.x, o.y, s + 0.7 * u);
            g.fillStyle(0xffffff, 1);
            g.fillCircle(o.x, o.y, s);
            g.fillStyle(0x1d4ed8, 1);
            g.fillCircle(o.x, o.y, s * 0.90);
          };

          const drawRedRingDisk = () => {
            g.fillStyle(0x000000, 0.3);
            g.fillCircle(o.x + 1.5, o.y + 2, s);
            g.fillStyle(0x0f172a, 1);
            g.fillCircle(o.x, o.y, s + 0.8 * u);
            g.fillStyle(0xffffff, 1);
            g.fillCircle(o.x, o.y, s);
            g.lineStyle(2.8 * u, 0xdc2626, 1);
            g.strokeCircle(o.x, o.y, 10.1 * u);
          };

          const drawBlueSquare = () => {
            g.fillStyle(0x000000, 0.3);
            g.fillRoundedRect(o.x - s + 1.5, o.y - s + 2, s * 2, s * 2, 2.5 * u);
            g.fillStyle(0x0f172a, 1);
            g.fillRoundedRect(o.x - s - 0.6 * u, o.y - s - 0.6 * u, s * 2 + 1.2 * u, s * 2 + 1.2 * u, 2.8 * u);
            g.fillStyle(0xffffff, 1);
            g.fillRoundedRect(o.x - s, o.y - s, s * 2, s * 2, 2.4 * u);
            g.fillStyle(0x1d4ed8, 1);
            g.fillRoundedRect(o.x - 10.6 * u, o.y - 10.6 * u, 21.2 * u, 21.2 * u, 1.8 * u);
          };

          const drawDangerTri = () => {
            g.fillStyle(0x000000, 0.34);
            g.fillTriangle(
              o.x + 1.8, o.y - 11.4 * u + 2.2,
              o.x - 11.8 * u + 1.8, o.y + 9.8 * u + 2.2,
              o.x + 11.8 * u + 1.8, o.y + 9.8 * u + 2.2,
            );
            g.fillStyle(0x0f172a, 1);
            g.fillTriangle(
              o.x, o.y - 12.2 * u,
              o.x - 12.5 * u, o.y + 10.3 * u,
              o.x + 12.5 * u, o.y + 10.3 * u,
            );
            g.fillStyle(0xffffff, 1);
            g.fillTriangle(
              o.x, o.y - 11.6 * u,
              o.x - 11.9 * u, o.y + 9.8 * u,
              o.x + 11.9 * u, o.y + 9.8 * u,
            );
            g.fillStyle(0xdc2626, 1);
            g.fillTriangle(
              o.x, o.y - 10.5 * u,
              o.x - 10.8 * u, o.y + 9.0 * u,
              o.x + 10.8 * u, o.y + 9.0 * u,
            );
            g.fillStyle(0xffffff, 1);
            g.fillTriangle(
              o.x, o.y - 6.6 * u,
              o.x - 7.3 * u, o.y + 6.8 * u,
              o.x + 7.3 * u, o.y + 6.8 * u,
            );
          };

          const drawRoundaboutArrows = (cx: number, cy: number, rad: number, color: number, lw: number, head: number) => {
            g.lineStyle(lw, color, 1);
            g.fillStyle(color, 1);
            const span = 1.25; // ~72° arc per arrow (3 arrows around 360°)
            for (let k = 0; k < 3; k++) {
              const startA = -Math.PI / 2 + k * ((Math.PI * 2) / 3);
              const endA = startA - span; // counter-clockwise traffic flow
              g.beginPath();
              const segs = 10;
              for (let i = 0; i <= segs; i++) {
                const a = startA + (endA - startA) * (i / segs);
                const px = cx + Math.cos(a) * rad;
                const py = cy + Math.sin(a) * rad;
                if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
              }
              g.strokePath();
              // Arrowhead at endA pointing tangent CCW: (sin(endA), -cos(endA))
              const tx = Math.sin(endA);
              const ty = -Math.cos(endA);
              const rx = Math.cos(endA);
              const ry = Math.sin(endA);
              const tipX = cx + rx * rad + tx * (head * 0.9);
              const tipY = cy + ry * rad + ty * (head * 0.9);
              const baseX = cx + rx * rad - tx * (head * 0.55);
              const baseY = cy + ry * rad - ty * (head * 0.55);
              g.fillTriangle(
                tipX, tipY,
                baseX + rx * (head * 0.72), baseY + ry * (head * 0.72),
                baseX - rx * (head * 0.72), baseY - ry * (head * 0.72),
              );
            }
          };

          const drawSpeedDigits = (text: string) => {
            const n = text.length;
            const digitW = (n >= 3 ? 3.5 : 4.6) * u;
            const digitH = (n >= 3 ? 6.8 : 8.4) * u;
            const gap = (n >= 3 ? 0.9 : 1.5) * u;
            const sw = (n >= 3 ? 1.15 : 1.55) * u;
            const totalW = n * digitW + (n - 1) * gap;
            const startX = o.x - totalW / 2;
            const topY = o.y - digitH / 2;
            const midY = o.y - sw / 2;
            const botY = o.y + digitH / 2 - sw;
            g.fillStyle(0x0f172a, 1);

            for (let i = 0; i < n; i++) {
              const dx = startX + i * (digitW + gap);
              const ch = text[i];
              if (ch === '0') {
                g.fillRect(dx, topY, digitW, sw);
                g.fillRect(dx, botY, digitW, sw);
                g.fillRect(dx, topY, sw, digitH);
                g.fillRect(dx + digitW - sw, topY, sw, digitH);
              } else if (ch === '1') {
                g.fillRect(dx + digitW * 0.45, topY, sw, digitH);
                g.fillRect(dx + digitW * 0.15, topY + sw * 0.4, digitW * 0.45, sw);
                g.fillRect(dx + digitW * 0.12, botY, digitW * 0.78, sw);
              } else if (ch === '2') {
                g.fillRect(dx, topY, digitW, sw);
                g.fillRect(dx + digitW - sw, topY, sw, digitH * 0.55);
                g.fillRect(dx, midY, digitW, sw);
                g.fillRect(dx, midY, sw, digitH * 0.52);
                g.fillRect(dx, botY, digitW, sw);
              } else if (ch === '3') {
                g.fillRect(dx, topY, digitW, sw);
                g.fillRect(dx, midY, digitW, sw);
                g.fillRect(dx, botY, digitW, sw);
                g.fillRect(dx + digitW - sw, topY, sw, digitH);
              } else if (ch === '5') {
                g.fillRect(dx, topY, digitW, sw);
                g.fillRect(dx, topY, sw, digitH * 0.55);
                g.fillRect(dx, midY, digitW, sw);
                g.fillRect(dx + digitW - sw, midY, sw, digitH * 0.52);
                g.fillRect(dx, botY, digitW, sw);
              } else if (ch === '8') {
                g.fillRect(dx, topY, digitW, sw);
                g.fillRect(dx, midY, digitW, sw);
                g.fillRect(dx, botY, digitW, sw);
                g.fillRect(dx, topY, sw, digitH);
                g.fillRect(dx + digitW - sw, topY, sw, digitH);
              }
            }
          };

          if (o.variant === 'yield') {
            // Cedência de passagem (B1): triângulo invertido branco com orla vermelha
            g.fillStyle(0x000000, 0.3);
            g.fillTriangle(o.x - 11 * u + 1.5, o.y - 9.5 * u + 2, o.x + 11 * u + 1.5, o.y - 9.5 * u + 2, o.x + 1.5, o.y + 11 * u + 2);
            g.fillStyle(0xffffff, 1);
            g.fillTriangle(o.x - 11.5 * u, o.y - 10 * u, o.x + 11.5 * u, o.y - 10 * u, o.x, o.y + 11.2 * u);
            g.fillStyle(0xdc2626, 1);
            g.fillTriangle(o.x - 10.2 * u, o.y - 9 * u, o.x + 10.2 * u, o.y - 9 * u, o.x, o.y + 9.6 * u);
            g.fillStyle(0xffffff, 1);
            g.fillTriangle(o.x - 5.6 * u, o.y - 5.8 * u, o.x + 5.6 * u, o.y - 5.8 * u, o.x, o.y + 4.4 * u);
          } else if (o.variant === 'speed' || o.variant === 'speed_30' || o.variant === 'speed_80' || o.variant === 'speed_120') {
            // Limites de velocidade (C13): 30 / 50 / 80 / 120
            drawRedRingDisk();
            const label = o.variant === 'speed_30' ? '30' : o.variant === 'speed_80' ? '80' : o.variant === 'speed_120' ? '120' : '50';
            drawSpeedDigits(label);
          } else if (o.variant === 'no_entry') {
            // Sentido proibido (C1): disco vermelho com barra branca horizontal
            g.fillStyle(0x000000, 0.3);
            g.fillCircle(o.x + 1.5, o.y + 2, s);
            g.fillStyle(0x0f172a, 1);
            g.fillCircle(o.x, o.y, s + 0.7 * u);
            g.fillStyle(0xffffff, 1);
            g.fillCircle(o.x, o.y, s);
            g.fillStyle(0xdc2626, 1);
            g.fillCircle(o.x, o.y, s * 0.90);
            g.fillStyle(0xffffff, 1);
            g.fillRect(o.x - 7.4 * u, o.y - 1.9 * u, 14.8 * u, 3.8 * u);
          } else if (o.variant === 'no_trucks' || o.variant === 'trucks_only') {
            // Proibido a pesados (C3b: anel vermelho + silhueta preta) vs Apenas pesados (obrigação: disco azul + silhueta branca)
            const isMandatoryHeavy = o.variant === 'trucks_only';
            if (isMandatoryHeavy) {
              drawBlueDisk();
            } else {
              drawRedRingDisk();
            }
            const truckColor = isMandatoryHeavy ? 0xffffff : 0x0f172a;
            const windowColor = isMandatoryHeavy ? 0x1d4ed8 : 0xffffff;
            g.fillStyle(truckColor, 1);
            // Caixa de carga
            g.fillRect(o.x - 6.6 * u, o.y - 3.6 * u, 8.2 * u, 5.2 * u);
            // Cabina frontal
            g.fillRect(o.x + 1.8 * u, o.y - 2.2 * u, 4.4 * u, 3.8 * u);
            g.fillStyle(windowColor, 1);
            g.fillRect(o.x + 3.0 * u, o.y - 1.5 * u, 2.3 * u, 1.5 * u);
            // Chassis + rodas
            g.fillStyle(truckColor, 1);
            g.fillRect(o.x - 6.6 * u, o.y + 1.5 * u, 12.8 * u, 1.1 * u);
            g.fillCircle(o.x - 4.1 * u, o.y + 3.1 * u, 1.65 * u);
            g.fillCircle(o.x + 3.9 * u, o.y + 3.1 * u, 1.65 * u);
          } else if (o.variant === 'roundabout') {
            // Rotunda (D4): disco azul com 3 setas brancas circulares
            drawBlueDisk();
            drawRoundaboutArrows(o.x, o.y, 5.4 * u, 0xffffff, 1.9 * u, 2.3 * u);
          } else if (o.variant === 'mandatory_straight') {
            // Sentido obrigatório em frente (D1c): disco azul com seta branca para cima
            drawBlueDisk();
            g.fillStyle(0xffffff, 1);
            g.fillRect(o.x - 1.7 * u, o.y - 2.4 * u, 3.4 * u, 9.4 * u);
            g.fillTriangle(o.x, o.y - 7.8 * u, o.x - 5.2 * u, o.y - 1.8 * u, o.x + 5.2 * u, o.y - 1.8 * u);
          } else if (o.variant === 'mandatory_right' || o.variant === 'mandatory_left') {
            // Sentido obrigatório à direita (D1a) / à esquerda (D1b)
            drawBlueDisk();
            const dirSign = o.variant === 'mandatory_right' ? 1 : -1;
            g.fillStyle(0xffffff, 1);
            // Haste vertical inferior + curva em L + seta lateral
            g.fillRect(o.x - dirSign * 3.8 * u - 1.5 * u, o.y - 2.2 * u, 3.0 * u, 9.2 * u);
            g.fillRect(
              dirSign > 0 ? o.x - 5.3 * u : o.x - 1.8 * u,
              o.y - 3.6 * u,
              7.1 * u,
              3.0 * u,
            );
            g.fillTriangle(
              o.x + dirSign * 7.6 * u, o.y - 2.1 * u,
              o.x + dirSign * 1.4 * u, o.y - 6.6 * u,
              o.x + dirSign * 1.4 * u, o.y + 2.4 * u,
            );
          } else if (o.variant === 'keep_right') {
            // Passagem obrigatória pela direita (D3a): disco azul com seta diagonal ↘
            drawBlueDisk();
            g.lineStyle(2.8 * u, 0xffffff, 1);
            g.lineBetween(o.x - 5.2 * u, o.y - 5.2 * u, o.x + 2.8 * u, o.y + 2.8 * u);
            g.fillStyle(0xffffff, 1);
            g.fillTriangle(
              o.x + 6.4 * u, o.y + 6.4 * u,
              o.x + 5.4 * u, o.y - 0.6 * u,
              o.x - 0.6 * u, o.y + 5.4 * u,
            );
          } else if (o.variant === 'priority_road') {
            // Via com prioridade (B3): losango branco com centro amarelo
            const drawDiamond = (cx: number, cy: number, rad: number) => {
              g.beginPath();
              g.moveTo(cx, cy - rad);
              g.lineTo(cx + rad, cy);
              g.lineTo(cx, cy + rad);
              g.lineTo(cx - rad, cy);
              g.closePath();
              g.fillPath();
            };
            g.fillStyle(0x000000, 0.3);
            drawDiamond(o.x + 1.5, o.y + 2, 12.2 * u);
            g.fillStyle(0x0f172a, 1);
            drawDiamond(o.x, o.y, 12.5 * u);
            g.fillStyle(0xffffff, 1);
            drawDiamond(o.x, o.y, 11.8 * u);
            g.fillStyle(0x0f172a, 1);
            drawDiamond(o.x, o.y, 8.2 * u);
            g.fillStyle(0xfacc15, 1);
            drawDiamond(o.x, o.y, 7.5 * u);
          } else if (o.variant === 'one_way') {
            // Trânsito de sentido único (H3): quadrado azul com seta branca larga
            drawBlueSquare();
            g.fillStyle(0xffffff, 1);
            g.fillRect(o.x - 2.1 * u, o.y - 1.8 * u, 4.2 * u, 9.6 * u);
            g.fillTriangle(o.x, o.y - 8.2 * u, o.x - 6.0 * u, o.y - 1.2 * u, o.x + 6.0 * u, o.y - 1.2 * u);
          } else if (o.variant === 'parking') {
            // Estacionamento autorizado (H1a): quadrado azul com "P" branco
            drawBlueSquare();
            g.fillStyle(0xffffff, 1);
            g.fillRect(o.x - 4.4 * u, o.y - 6.8 * u, 2.5 * u, 13.6 * u);
            g.fillRect(o.x - 4.4 * u, o.y - 6.8 * u, 7.2 * u, 2.4 * u);
            g.fillRect(o.x - 4.4 * u, o.y - 0.6 * u, 7.2 * u, 2.4 * u);
            g.fillRect(o.x + 1.8 * u, o.y - 5.8 * u, 2.5 * u, 6.6 * u);
          } else if (o.variant === 'danger_roundabout') {
            // Aproximação de rotunda (A19a): triângulo de perigo com símbolo de rotunda
            drawDangerTri();
            drawRoundaboutArrows(o.x, o.y + 2.1 * u, 3.3 * u, 0x0f172a, 1.35 * u, 1.55 * u);
          } else if (o.variant === 'danger_curve') {
            // Curva perigosa / sucessão de curvas (A1c)
            drawDangerTri();
            g.lineStyle(2.1 * u, 0x0f172a, 1);
            g.beginPath();
            g.moveTo(o.x - 2.4 * u, o.y + 5.6 * u);
            g.lineTo(o.x - 2.4 * u, o.y + 2.4 * u);
            g.lineTo(o.x + 2.4 * u, o.y - 0.8 * u);
            g.lineTo(o.x + 2.4 * u, o.y - 3.6 * u);
            g.strokePath();
            g.fillStyle(0x0f172a, 1);
            g.fillTriangle(
              o.x + 2.4 * u, o.y - 5.4 * u,
              o.x + 0.4 * u, o.y - 2.6 * u,
              o.x + 4.4 * u, o.y - 2.6 * u,
            );
          } else if (o.variant === 'danger_work') {
            // Trabalhos na via (A23): triângulo de perigo com silhueta de trabalhador e monte
            drawDangerTri();
            g.fillStyle(0x0f172a, 1);
            // Cabeça + tronco inclinado
            g.fillCircle(o.x + 1.2 * u, o.y - 1.6 * u, 1.35 * u);
            g.lineStyle(1.7 * u, 0x0f172a, 1);
            g.lineBetween(o.x + 1.0 * u, o.y - 0.1 * u, o.x + 2.4 * u, o.y + 3.2 * u);
            g.lineBetween(o.x + 2.4 * u, o.y + 3.2 * u, o.x + 0.8 * u, o.y + 5.6 * u);
            g.lineBetween(o.x + 2.4 * u, o.y + 3.2 * u, o.x + 4.2 * u, o.y + 5.6 * u);
            // Pá + monte de terra
            g.lineStyle(1.3 * u, 0x0f172a, 1);
            g.lineBetween(o.x + 1.4 * u, o.y + 1.2 * u, o.x - 2.4 * u, o.y + 4.6 * u);
            g.fillTriangle(
              o.x - 5.2 * u, o.y + 5.8 * u,
              o.x - 2.6 * u, o.y + 2.2 * u,
              o.x - 0.2 * u, o.y + 5.8 * u,
            );
          } else if (o.variant === 'no_parking') {
            // Proibido estacionar (C15): disco azul, orla vermelha e faixa diagonal (\)
            g.fillStyle(0x000000, 0.3);
            g.fillCircle(o.x + 1.5, o.y + 2, s);
            g.fillStyle(0xffffff, 1);
            g.fillCircle(o.x, o.y, s + 0.7 * u);
            g.fillStyle(0x1d4ed8, 1);
            g.fillCircle(o.x, o.y, s);
            g.lineStyle(2.6 * u, 0xdc2626, 1);
            g.strokeCircle(o.x, o.y, 10.2 * u);
            g.lineBetween(o.x - 6.4 * u, o.y - 6.4 * u, o.x + 6.4 * u, o.y + 6.4 * u);
          } else if (o.variant === 'pedestrian') {
            // Passagem para peões (H7): quadrado azul com triângulo branco, passadeira e peão
            g.fillStyle(0x000000, 0.3);
            g.fillRoundedRect(o.x - s + 1.5, o.y - s + 2, s * 2, s * 2, 2.5 * u);
            g.fillStyle(0xffffff, 1);
            g.fillRoundedRect(o.x - s, o.y - s, s * 2, s * 2, 2.5 * u);
            g.fillStyle(0x1d4ed8, 1);
            g.fillRoundedRect(o.x - 10.7 * u, o.y - 10.7 * u, 21.4 * u, 21.4 * u, 1.8 * u);
            g.fillStyle(0xffffff, 1);
            g.fillTriangle(o.x, o.y - 8.5 * u, o.x - 8.6 * u, o.y + 7.8 * u, o.x + 8.6 * u, o.y + 7.8 * u);
            // Passadeira (3 traços) + silhueta de peão
            g.fillStyle(0x0f172a, 1);
            g.fillRect(o.x - 4.4 * u, o.y + 5.2 * u, 2.0 * u, 1.6 * u);
            g.fillRect(o.x - 1.0 * u, o.y + 5.2 * u, 2.0 * u, 1.6 * u);
            g.fillRect(o.x + 2.4 * u, o.y + 5.2 * u, 2.0 * u, 1.6 * u);
            g.fillCircle(o.x - 0.2 * u, o.y - 3.0 * u, 1.5 * u);
            g.lineStyle(1.6 * u, 0x0f172a, 1);
            g.lineBetween(o.x - 0.2 * u, o.y - 1.5 * u, o.x + 0.2 * u, o.y + 1.8 * u);
            g.lineBetween(o.x + 0.2 * u, o.y + 1.6 * u, o.x - 2.4 * u, o.y + 4.8 * u);
            g.lineBetween(o.x + 0.2 * u, o.y + 1.6 * u, o.x + 2.5 * u, o.y + 4.8 * u);
            g.lineStyle(1.2 * u, 0x0f172a, 1);
            g.lineBetween(o.x - 2.3 * u, o.y + 0.5 * u, o.x + 2.2 * u, o.y - 0.5 * u);
          } else if (o.variant === 'steep_uphill' || o.variant === 'steep_downhill') {
            // Sinais de perigo europeus A2b (Subida acentuada) e A2a (Descida perigosa):
            const isUp = o.variant === 'steep_uphill';
            drawDangerTri();
            // Cunha inclinada preta (rampa ascendente ↗ ou descendente ↘)
            g.fillStyle(0x0f172a, 1);
            if (isUp) {
              g.fillTriangle(
                o.x - 5.2 * u, o.y + 5.8 * u,
                o.x + 5.4 * u, o.y + 5.8 * u,
                o.x + 5.4 * u, o.y + 0.6 * u,
              );
              // Seta laranja-âmbar destacada a subir (↗)
              g.lineStyle(1.8 * u, 0xd97706, 1);
              g.lineBetween(o.x - 3.6 * u, o.y + 2.4 * u, o.x + 2.8 * u, o.y - 1.2 * u);
              g.fillStyle(0xd97706, 1);
              g.fillTriangle(
                o.x + 4.0 * u, o.y - 1.9 * u,
                o.x + 1.1 * u, o.y - 2.1 * u,
                o.x + 2.5 * u, o.y + 0.3 * u,
              );
            } else {
              g.fillTriangle(
                o.x - 5.4 * u, o.y + 5.8 * u,
                o.x + 5.2 * u, o.y + 5.8 * u,
                o.x - 5.4 * u, o.y + 0.6 * u,
              );
              // Seta azul-celeste destacada a descer (↘)
              g.lineStyle(1.8 * u, 0x0284c7, 1);
              g.lineBetween(o.x - 2.8 * u, o.y - 1.2 * u, o.x + 3.6 * u, o.y + 2.4 * u);
              g.fillStyle(0x0284c7, 1);
              g.fillTriangle(
                o.x + 4.8 * u, o.y + 3.1 * u,
                o.x + 3.3 * u, o.y + 0.6 * u,
                o.x + 1.9 * u, o.y + 3.0 * u,
              );
            }
          } else if (o.variant === 'stop') {
            // STOP (B2): octógono vermelho com rebordo branco e letras "STOP"
            const drawOct = (cx: number, cy: number, rad: number) => {
              g.beginPath();
              for (let k = 0; k < 8; k++) {
                const a = (Math.PI / 8) + k * (Math.PI / 4);
                const px = cx + Math.cos(a) * rad;
                const py = cy + Math.sin(a) * rad;
                if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
              }
              g.closePath();
              g.fillPath();
            };
            g.fillStyle(0x000000, 0.3);
            drawOct(o.x + 1.5, o.y + 2, s * 1.04);
            g.fillStyle(0x0f172a, 1);
            drawOct(o.x, o.y, s * 1.06);
            g.fillStyle(0xffffff, 1);
            drawOct(o.x, o.y, s);
            g.fillStyle(0xdc2626, 1);
            drawOct(o.x, o.y, s * 0.86);
            // Letras "STOP" em branco nítido
            g.fillStyle(0xffffff, 1);
            // S
            g.fillRect(o.x - 7.4 * u, o.y - 3.2 * u, 3.0 * u, 1.1 * u);
            g.fillRect(o.x - 7.4 * u, o.y - 3.2 * u, 1.1 * u, 3.6 * u);
            g.fillRect(o.x - 7.4 * u, o.y - 0.55 * u, 3.0 * u, 1.1 * u);
            g.fillRect(o.x - 5.5 * u, o.y - 0.55 * u, 1.1 * u, 3.75 * u);
            g.fillRect(o.x - 7.4 * u, o.y + 2.1 * u, 3.0 * u, 1.1 * u);
            // T
            g.fillRect(o.x - 3.5 * u, o.y - 3.2 * u, 3.0 * u, 1.1 * u);
            g.fillRect(o.x - 2.55 * u, o.y - 3.2 * u, 1.1 * u, 6.4 * u);
            // O
            g.fillRect(o.x + 0.5 * u, o.y - 3.2 * u, 1.1 * u, 6.4 * u);
            g.fillRect(o.x + 2.4 * u, o.y - 3.2 * u, 1.1 * u, 6.4 * u);
            g.fillRect(o.x + 0.5 * u, o.y - 3.2 * u, 3.0 * u, 1.1 * u);
            g.fillRect(o.x + 0.5 * u, o.y + 2.1 * u, 3.0 * u, 1.1 * u);
            // P
            g.fillRect(o.x + 4.4 * u, o.y - 3.2 * u, 1.1 * u, 6.4 * u);
            g.fillRect(o.x + 4.4 * u, o.y - 3.2 * u, 3.0 * u, 1.1 * u);
            g.fillRect(o.x + 4.4 * u, o.y - 0.3 * u, 3.0 * u, 1.1 * u);
            g.fillRect(o.x + 6.3 * u, o.y - 3.2 * u, 1.1 * u, 4.0 * u);
          } else {
            // Placa triangular de perigo (fallback genérico)
            drawDangerTri();
          }
          break;
        }
        case 'static_truck': {
          const truckKey = SpriteRegistry.getStaticTruckKey(o.variant);
          const truckImg = truckKey ? solidTex?.images[truckKey] : undefined;
          if (truckImg && solidTex) {
            this.drawTexturedProp(solidTex, o, truckImg, 'medium');
            break;
          }
          // Procedural vector fallback if sprite is unavailable
          const spec = getSchoolTruckSpec(o.variant);
          g.fillStyle(0x000000, 0.28);
          g.fillRoundedRect(x0 + 3, y0 + 4, o.w, o.h, 5);
          // Chassis / rear body
          g.fillStyle(spec.accentColor, 1);
          g.fillRoundedRect(x0 + 2, y0 + o.h * 0.32, o.w - 4, o.h * 0.66, 4);
          // Front cab
          g.fillStyle(spec.cabColor, 1);
          g.fillRoundedRect(x0 + 2, y0 + 2, o.w - 4, o.h * 0.34, 5);
          // Windshield
          g.fillStyle(0x0f172a, 0.9);
          g.fillRoundedRect(x0 + 6, y0 + 7, o.w - 12, 10, 2);
          g.lineStyle(1.5, 0x0f172a, 0.85);
          g.strokeRoundedRect(x0 + 2, y0 + 2, o.w - 4, o.h - 4, 5);
          break;
        }
        case 'traffic_light': {
          const st = this.lightState((o.params?.group ?? 0) as 0 | 1);
          if (SpriteRegistry.hasTexture(this.scene, 'prop_traffic_light')) {
            // Render glowing LED inside the corresponding cantilevered signal visor (depth 14.5)
            const lens = (lx: number, on: boolean, col: number) => {
              if (!on) return;
              const cx = o.x + lx;
              const cy = o.y + 6.6;
              g.fillStyle(col, 0.42);
              g.beginPath(); g.arc(cx, cy, 6.2, 0, Math.PI * 2); g.fillPath();
              g.fillStyle(col, 0.96);
              g.beginPath(); g.arc(cx, cy, 3.3, 0, Math.PI * 2); g.fillPath();
              g.fillStyle(0xffffff, 0.72);
              g.beginPath(); g.arc(cx, cy, 1.5, 0, Math.PI * 2); g.fillPath();
            };
            lens(-34.0, st.red, 0xff3b30);
            lens(-48.7, st.amber, 0xffb020);
            lens(-62.7, st.green, 0x34d058);
            break;
          }
          // Pole base & steel post
          g.fillStyle(0x000000, 0.25);
          g.fillCircle(o.x + 2, o.y + 3, 5.5);
          g.fillStyle(0x475569, 1);
          g.fillCircle(o.x, o.y, 5);
          g.lineStyle(1.5, 0x0f172a, 0.9);
          g.strokeCircle(o.x, o.y, 5);
          // Signal head: 3 stacked lenses, rotated via this.rotated(g, o, ...)
          const hw = 14, hh = 32;
          g.fillStyle(0x11151d, 1);
          g.fillRoundedRect(o.x - hw / 2, o.y - hh / 2, hw, hh, 3);
          g.lineStyle(1.5, 0x475569, 0.95);
          g.strokeRoundedRect(o.x - hw / 2, o.y - hh / 2, hw, hh, 3);
          const lens = (cy: number, on: boolean, col: number) => {
            if (on) {
              g.fillStyle(col, 0.35);
              g.beginPath(); g.arc(o.x, cy, 6.5, 0, Math.PI * 2); g.fillPath();
            }
            g.fillStyle(on ? col : 0x262a33, 1);
            g.beginPath(); g.arc(o.x, cy, 4, 0, Math.PI * 2); g.fillPath();
          };
          lens(o.y - 10, st.red, 0xff3b30);
          lens(o.y, st.amber, 0xffb020);
          lens(o.y + 10, st.green, 0x34d058);
          break;
        }
        // ================================================================
        // JARDIM (bancos, fontes, parque infantil, canteiros, árvores grandes)
        // ================================================================
        case 'garden_bench': {
          const v = o.variant ?? 'wood';
          const benchImg =
            v === 'picnic'
              ? solidTex?.images.prop_garden_bench_picnic
              : v === 'stone'
                ? solidTex?.images.prop_garden_bench_stone
                : solidTex?.images.prop_garden_bench_wood;
          if (solidTex && benchImg) {
            this.drawTexturedProp(solidTex, o, benchImg, 'low');
            break;
          }
          g.fillStyle(0x000000, 0.28);
          g.fillRoundedRect(x0 + 3, y0 + 4, o.w, o.h, 3);
          if (v === 'picnic') {
            // Mesa de piquenique em madeira com 2 bancos laterais
            const benchH = Math.max(6, o.h * 0.22);
            const tableH = Math.max(12, o.h * 0.42);
            const tableY = o.y - tableH / 2;
            // Travessas de suporte inferiores
            g.fillStyle(0x52341b, 1);
            g.fillRect(x0 + o.w * 0.2, y0 + 2, 5, o.h - 4);
            g.fillRect(x0 + o.w * 0.8 - 5, y0 + 2, 5, o.h - 4);
            // Bancos superior e inferior
            g.fillStyle(0xa1622e, 1);
            g.fillRoundedRect(x0 + 2, y0, o.w - 4, benchH, 2);
            g.fillRoundedRect(x0 + 2, y0 + o.h - benchH, o.w - 4, benchH, 2);
            // Tampo central com tábuas
            g.fillStyle(0xb9783e, 1);
            g.fillRoundedRect(x0, tableY, o.w, tableH, 3);
            g.lineStyle(1, 0x6b3e1b, 0.8);
            g.lineBetween(x0 + 2, o.y - tableH * 0.16, x0 + o.w - 2, o.y - tableH * 0.16);
            g.lineBetween(x0 + 2, o.y + tableH * 0.16, x0 + o.w - 2, o.y + tableH * 0.16);
            g.lineStyle(1.4, 0x43240d, 0.9);
            g.strokeRoundedRect(x0, tableY, o.w, tableH, 3);
            g.strokeRoundedRect(x0 + 2, y0, o.w - 4, benchH, 2);
            g.strokeRoundedRect(x0 + 2, y0 + o.h - benchH, o.w - 4, benchH, 2);
          } else if (v === 'stone') {
            // Banco de pedra calcária esculpida
            g.fillStyle(0xcbd5e1, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h, 3);
            g.fillStyle(0xe2e8f0, 0.95);
            g.fillRoundedRect(x0 + 2, y0 + 2, o.w - 4, o.h - 4, 2);
            g.lineStyle(1.5, 0x94a3b8, 0.85);
            g.strokeRect(x0 + 4, y0 + 3, o.w - 8, o.h - 6);
            g.lineStyle(1.5, 0x475569, 0.9);
            g.strokeRoundedRect(x0, y0, o.w, o.h, 3);
          } else {
            // Banco clássico de jardim em ripas de madeira com braços em ferro forjado
            g.fillStyle(0x9a5b28, 1);
            g.fillRoundedRect(x0 + 3, y0 + 1, o.w - 6, o.h - 2, 2);
            // Encosto mais escuro (-y) + ripas do assento
            g.fillStyle(0x78441b, 1);
            g.fillRect(x0 + 3, y0 + 1, o.w - 6, o.h * 0.32);
            g.lineStyle(1, 0x4c290e, 0.75);
            g.lineBetween(x0 + 3, y0 + o.h * 0.36, x0 + o.w - 3, y0 + o.h * 0.36);
            g.lineBetween(x0 + 3, y0 + o.h * 0.68, x0 + o.w - 3, y0 + o.h * 0.68);
            // Apoios laterais em ferro fundido
            g.fillStyle(0x1e293b, 1);
            g.fillRoundedRect(x0, y0, 4.5, o.h, 1.5);
            g.fillRoundedRect(x0 + o.w - 4.5, y0, 4.5, o.h, 1.5);
          }
          break;
        }
        case 'garden_fountain': {
          const v = o.variant ?? 'round';
          const r = Math.min(o.w, o.h) * 0.5;
          const fountainImg =
            v === 'octagonal'
              ? solidTex?.images.prop_garden_fountain_octagonal
              : solidTex?.images.prop_garden_fountain_round;
          if (solidTex && fountainImg) {
            const d = r * 2;
            this.drawTexturedProp(solidTex, o, fountainImg, 'medium', d, d);
            break;
          }
          if (v === 'octagonal') {
            // Fonte monumental octogonal com 4 repuxos radiais
            const drawOct = (cxp: number, cyp: number, rad: number) => {
              g.beginPath();
              for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
                const px = cxp + Math.cos(a) * rad;
                const py = cyp + Math.sin(a) * rad;
                if (i === 0) g.moveTo(px, py);
                else g.lineTo(px, py);
              }
              g.closePath();
            };
            g.fillStyle(0x000000, 0.28);
            drawOct(o.x + 5, o.y + 6, r);
            g.fillPath();
            // Degrau exterior de pedra
            g.fillStyle(0x94a3b8, 1);
            drawOct(o.x, o.y, r);
            g.fillPath();
            g.fillStyle(0xdbe3ec, 1);
            drawOct(o.x, o.y, r * 0.90);
            g.fillPath();
            // Espelho de água azul-turquesa
            g.fillStyle(0x0c7490, 1);
            drawOct(o.x, o.y, r * 0.76);
            g.fillPath();
            g.fillStyle(0x22a8c2, 0.72);
            g.fillCircle(o.x, o.y, r * 0.56);
            // Ondas concêntricas e 4 jatos de água
            g.lineStyle(1.6, 0xbae6fd, 0.65);
            g.strokeCircle(o.x, o.y, r * 0.46);
            g.strokeCircle(o.x, o.y, r * 0.60);
            g.lineStyle(2.4, 0xe0f2fe, 0.85);
            for (let i = 0; i < 4; i++) {
              const a = (i * Math.PI) / 2 + Math.PI / 4;
              g.lineBetween(
                o.x + Math.cos(a) * (r * 0.22),
                o.y + Math.sin(a) * (r * 0.22),
                o.x + Math.cos(a) * (r * 0.58),
                o.y + Math.sin(a) * (r * 0.58),
              );
              g.fillStyle(0xf0f9ff, 0.8);
              g.fillCircle(o.x + Math.cos(a) * (r * 0.58), o.y + Math.sin(a) * (r * 0.58), 4.5);
            }
            // Pedestal central esculpido + pluma de espuma
            g.fillStyle(0xcbd5e1, 1);
            g.fillCircle(o.x, o.y, r * 0.24);
            g.lineStyle(2, 0x64748b, 0.9);
            g.strokeCircle(o.x, o.y, r * 0.24);
            g.fillStyle(0xf0f9ff, 0.92);
            g.fillCircle(o.x, o.y, r * 0.11);
            g.lineStyle(2, 0x475569, 0.85);
            drawOct(o.x, o.y, r);
            g.strokePath();
          } else {
            // Fonte circular clássica de jardim
            g.fillStyle(0x000000, 0.28);
            g.fillCircle(o.x + 4, o.y + 5, r);
            g.fillStyle(0xb8c4d0, 1);
            g.fillCircle(o.x, o.y, r);
            g.fillStyle(0xe2e8f0, 1);
            g.fillCircle(o.x, o.y, r * 0.90);
            // Tanque de água
            g.fillStyle(0x0e7490, 1);
            g.fillCircle(o.x, o.y, r * 0.77);
            g.fillStyle(0x38bdf8, 0.52);
            g.fillCircle(o.x - r * 0.08, o.y - r * 0.08, r * 0.56);
            // Anéis de ondulação
            g.lineStyle(1.5, 0xbae6fd, 0.65);
            g.strokeCircle(o.x, o.y, r * 0.44);
            g.strokeCircle(o.x, o.y, r * 0.62);
            // Taça central em pedra e espuma central
            g.fillStyle(0xd1d5db, 1);
            g.fillCircle(o.x, o.y, r * 0.26);
            g.lineStyle(1.8, 0x64748b, 0.9);
            g.strokeCircle(o.x, o.y, r * 0.26);
            g.fillStyle(0xf8fafc, 0.94);
            g.fillCircle(o.x, o.y, r * 0.12);
            g.lineStyle(2, 0x475569, 0.85);
            g.strokeCircle(o.x, o.y, r);
          }
          break;
        }
        case 'garden_playground': {
          const v = o.variant ?? 'classic';
          const pgImg =
            v === 'mini'
              ? solidTex?.images.prop_garden_playground_mini
              : solidTex?.images.prop_garden_playground_classic;
          if (solidTex && pgImg) {
            this.drawTexturedProp(solidTex, o, pgImg, 'low');
            break;
          }
          // Sombra e piso de segurança emborrachado/areia com rebordo em madeira
          g.fillStyle(0x000000, 0.22);
          g.fillRoundedRect(x0 + 4, y0 + 5, o.w, o.h, 10);
          g.fillStyle(0x8b5a2b, 1);
          g.fillRoundedRect(x0, y0, o.w, o.h, 10);
          // Piso interior amortecedor (areia fina ou tartan laranja/azul)
          g.fillStyle(v === 'mini' ? 0xd9c293 : 0xd4a373, 1);
          g.fillRoundedRect(x0 + 5, y0 + 5, o.w - 10, o.h - 10, 7);
          // Zona colorida sob os equipamentos
          g.fillStyle(0x0284c7, 0.30);
          g.fillRoundedRect(x0 + 12, y0 + 12, o.w * 0.44, o.h - 24, 6);
          g.fillStyle(0xef4444, 0.22);
          g.fillRoundedRect(x0 + o.w * 0.58, y0 + 12, o.w * 0.34, o.h - 24, 6);

          if (v === 'mini') {
            // Parque infantil compacto: escorrega azul, balancé e 2 molas coloridas
            const tx = x0 + o.w * 0.28;
            const ty = o.y;
            // Plataforma e escorrega
            g.fillStyle(0x2563eb, 1);
            g.fillRect(tx + 8, ty - 7, o.w * 0.28, 14);
            g.lineStyle(2, 0x93c5fd, 0.9);
            g.strokeRect(tx + 8, ty - 7, o.w * 0.28, 14);
            g.fillStyle(0xea580c, 1);
            g.fillRoundedRect(tx - 14, ty - 14, 28, 28, 4);
            g.lineStyle(2, 0x7c2d12, 0.9);
            g.strokeRoundedRect(tx - 14, ty - 14, 28, 28, 4);
            // Balancé (gangorra)
            const sx = x0 + o.w * 0.76;
            g.fillStyle(0xfacc15, 1);
            g.fillRoundedRect(sx - 6, y0 + 18, 12, o.h - 36, 3);
            g.fillStyle(0xdc2626, 1);
            g.fillCircle(sx, y0 + 24, 5);
            g.fillCircle(sx, y0 + o.h - 24, 5);
            g.fillStyle(0x334155, 1);
            g.fillRect(sx - 9, o.y - 2.5, 18, 5);
          } else {
            // Parque infantil completo: torre com telhado vermelho + escorrega amarelo + baloiços + carrossel
            const towerX = x0 + o.w * 0.26;
            const towerY = y0 + o.h * 0.42;
            // Escorrega amarelo a sair da torre
            g.fillStyle(0xf59e0b, 1);
            g.fillRoundedRect(towerX + 14, towerY - 8, o.w * 0.24, 16, 4);
            g.fillStyle(0xfde047, 0.8);
            g.fillRect(towerX + 18, towerY - 4, o.w * 0.20, 8);
            // Torre central com telhado piramidal vermelho
            g.fillStyle(0x000000, 0.26);
            g.fillRoundedRect(towerX - 18, towerY - 16, 40, 40, 5);
            g.fillStyle(0xdc2626, 1);
            g.fillRoundedRect(towerX - 20, towerY - 20, 40, 40, 4);
            g.lineStyle(2, 0xfca5a5, 0.8);
            g.lineBetween(towerX - 18, towerY - 18, towerX + 18, towerY + 18);
            g.lineBetween(towerX + 18, towerY - 18, towerX - 18, towerY + 18);
            g.fillStyle(0xfef08a, 1);
            g.fillCircle(towerX, towerY, 5);

            // Estrutura de baloiços (lado direito superior)
            const swX = x0 + o.w * 0.74;
            const swY = y0 + o.h * 0.30;
            const swW = Math.min(68, o.w * 0.32);
            g.lineStyle(3.5, 0x334155, 1);
            g.lineBetween(swX - swW / 2, swY, swX + swW / 2, swY);
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(swX - swW / 2, swY, 4.5);
            g.fillCircle(swX + swW / 2, swY, 4.5);
            // 2 assentos de baloiço
            g.fillStyle(0x2563eb, 1);
            g.fillRoundedRect(swX - swW * 0.28, swY - 5, 12, 10, 2);
            g.fillStyle(0x16a34a, 1);
            g.fillRoundedRect(swX + swW * 0.10, swY - 5, 12, 10, 2);

            // Carrossel giratório (canto inferior esquerdo)
            const mrX = x0 + o.w * 0.26;
            const mrY = y0 + o.h * 0.78;
            const mrR = Math.min(18, o.h * 0.14);
            g.fillStyle(0x38bdf8, 1);
            g.fillCircle(mrX, mrY, mrR);
            g.lineStyle(2, 0xffffff, 0.9);
            for (let i = 0; i < 4; i++) {
              const a = (i * Math.PI) / 2;
              g.lineBetween(mrX, mrY, mrX + Math.cos(a) * mrR, mrY + Math.sin(a) * mrR);
            }
            g.fillStyle(0xf43f5e, 1);
            g.fillCircle(mrX, mrY, 4.5);

            // Gangorra / balancé (canto inferior direito)
            const ssX = x0 + o.w * 0.74;
            const ssY = y0 + o.h * 0.76;
            g.fillStyle(0x22c55e, 1);
            g.fillRoundedRect(ssX - 28, ssY - 5, 56, 10, 3);
            g.fillStyle(0xfacc15, 1);
            g.fillCircle(ssX - 22, ssY, 4.5);
            g.fillCircle(ssX + 22, ssY, 4.5);
            g.fillStyle(0x334155, 1);
            g.fillRect(ssX - 3, ssY - 8, 6, 16);
          }
          g.lineStyle(2, 0x5c3a1a, 0.9);
          g.strokeRoundedRect(x0, y0, o.w, o.h, 10);
          break;
        }
        case 'garden_flowerbed': {
          const v = o.variant ?? 'roses_rect';
          const fbImg =
            v === 'lavender_rect'
              ? solidTex?.images.prop_garden_flowerbed_lavender
              : v === 'mixed_round'
                ? solidTex?.images.prop_garden_flowerbed_mixed_round
                : v === 'sunflower_oval'
                  ? solidTex?.images.prop_garden_flowerbed_sunflower
                  : v === 'spring_parterre'
                    ? solidTex?.images.prop_garden_flowerbed_parterre
                    : solidTex?.images.prop_garden_flowerbed_roses;
          if (solidTex && fbImg) {
            if (v === 'mixed_round') {
              const d = Math.min(o.w, o.h);
              this.drawTexturedProp(solidTex, o, fbImg, 'low', d, d);
            } else {
              this.drawTexturedProp(solidTex, o, fbImg, 'low');
            }
            break;
          }
          const idSeed = Math.abs(o.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7));
          const prand = (n: number) => {
            const s = Math.sin((idSeed + n) * 91.7) * 43758.5453;
            return s - Math.floor(s);
          };

          if (v === 'mixed_round') {
            // Canteiro circular de pedra calcária com anéis concêntricos de flores variadas
            const r = Math.min(o.w, o.h) * 0.5;
            g.fillStyle(0x000000, 0.22);
            g.fillCircle(o.x + 3, o.y + 4, r);
            g.fillStyle(0xcbd5e1, 1);
            g.fillCircle(o.x, o.y, r);
            g.fillStyle(0x4b3320, 1);
            g.fillCircle(o.x, o.y, r * 0.88);
            // Folhagem verde de base
            g.fillStyle(0x2d6a32, 0.95);
            g.fillCircle(o.x, o.y, r * 0.80);
            // Anel exterior: cravos/malmequeres dourados e brancos
            const outerN = Math.max(12, Math.round(r * 0.45));
            for (let i = 0; i < outerN; i++) {
              const a = (i / outerN) * Math.PI * 2;
              const fx = o.x + Math.cos(a) * (r * 0.66);
              const fy = o.y + Math.sin(a) * (r * 0.66);
              g.fillStyle(i % 2 === 0 ? 0xfacc15 : 0xf8fafc, 1);
              g.fillCircle(fx, fy, Math.max(3, r * 0.095));
              g.fillStyle(0xd97706, 1);
              g.fillCircle(fx, fy, Math.max(1.3, r * 0.038));
            }
            // Anel intermédio: tulipas magenta e coral
            const midN = Math.max(8, Math.round(r * 0.30));
            for (let i = 0; i < midN; i++) {
              const a = (i / midN) * Math.PI * 2 + 0.25;
              const fx = o.x + Math.cos(a) * (r * 0.40);
              const fy = o.y + Math.sin(a) * (r * 0.40);
              g.fillStyle(i % 2 === 0 ? 0xec4899 : 0xf43f5e, 1);
              g.fillCircle(fx, fy, Math.max(3.2, r * 0.105));
            }
            // Arbusto ornamental aparado ao centro
            g.fillStyle(0x1f5c2e, 1);
            g.fillCircle(o.x, o.y, r * 0.22);
            g.fillStyle(0x4ade80, 0.65);
            g.fillCircle(o.x - r * 0.05, o.y - r * 0.05, r * 0.12);
            g.lineStyle(1.8, 0x64748b, 0.85);
            g.strokeCircle(o.x, o.y, r);
          } else if (v === 'sunflower_oval') {
            // Canteiro oval de girassóis luminosos
            const rx = o.w * 0.5;
            const ry = o.h * 0.5;
            g.fillStyle(0x000000, 0.22);
            g.fillEllipse(o.x + 3, o.y + 4, o.w, o.h);
            g.fillStyle(0x9a6b3e, 1);
            g.fillEllipse(o.x, o.y, o.w, o.h);
            g.fillStyle(0x422b18, 1);
            g.fillEllipse(o.x, o.y, o.w - 8, o.h - 8);
            g.fillStyle(0x2e6b2d, 0.95);
            g.fillEllipse(o.x, o.y, o.w - 14, o.h - 14);
            const count = Math.max(7, Math.round((o.w * o.h) / 520));
            for (let i = 0; i < count; i++) {
              const a = (i / count) * Math.PI * 2 + prand(i) * 0.4;
              const d = 0.15 + prand(i + 40) * 0.60;
              const fx = o.x + Math.cos(a) * (rx - 12) * d;
              const fy = o.y + Math.sin(a) * (ry - 12) * d;
              g.fillStyle(0x1e5222, 0.9);
              g.fillCircle(fx + 2, fy + 2, 7.5);
              g.fillStyle(0xfacc15, 1);
              g.fillCircle(fx, fy, 6.2);
              g.fillStyle(0xfde047, 1);
              g.fillCircle(fx - 1, fy - 1, 4.5);
              g.fillStyle(0x451a03, 1);
              g.fillCircle(fx, fy, 2.7);
            }
            g.lineStyle(1.8, 0x5c3d1e, 0.85);
            g.strokeEllipse(o.x, o.y, o.w, o.h);
          } else if (v === 'spring_parterre') {
            // Parterre clássico de jardim europeu: sebes geométricas + caminhos de gravilha + 4 quadrantes floridos
            g.fillStyle(0x000000, 0.20);
            g.fillRoundedRect(x0 + 3, y0 + 4, o.w, o.h, 8);
            g.fillStyle(0xcbd5e1, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h, 8);
            // Gravilha clara nos caminhos em cruz
            g.fillStyle(0xe5dec9, 1);
            g.fillRoundedRect(x0 + 5, y0 + 5, o.w - 10, o.h - 10, 5);
            const pad = 11;
            const gap = 14;
            const qw = (o.w - pad * 2 - gap) * 0.5;
            const qh = (o.h - pad * 2 - gap) * 0.5;
            const quadCols: Array<[number, number]> = [
              [0xf43f5e, 0xfda4af], // rosas / tulipas
              [0x8b5cf6, 0xc4b5fd], // alfazema / hortênsias
              [0xf59e0b, 0xfde047], // calêndulas
              [0x38bdf8, 0xe0f2fe], // hortênsias azuis
            ];
            for (let qi = 0; qi < 4; qi++) {
              const qx = x0 + pad + (qi % 2) * (qw + gap);
              const qy = y0 + pad + Math.floor(qi / 2) * (qh + gap);
              // Sebe de buxo recortada
              g.fillStyle(0x1f5d2c, 1);
              g.fillRoundedRect(qx, qy, qw, qh, 4);
              g.fillStyle(0x317a3b, 1);
              g.fillRoundedRect(qx + 3, qy + 3, qw - 6, qh - 6, 3);
              const [c1, c2] = quadCols[qi];
              const nx = Math.max(2, Math.floor((qw - 12) / 13));
              const ny = Math.max(2, Math.floor((qh - 12) / 13));
              for (let iy = 0; iy < ny; iy++) {
                for (let ix = 0; ix < nx; ix++) {
                  const fx = qx + 8 + (nx > 1 ? (ix / (nx - 1)) * (qw - 16) : (qw - 16) * 0.5);
                  const fy = qy + 8 + (ny > 1 ? (iy / (ny - 1)) * (qh - 16) : (qh - 16) * 0.5);
                  g.fillStyle((ix + iy) % 2 === 0 ? c1 : c2, 1);
                  g.fillCircle(fx, fy, 3.8);
                }
              }
            }
            // Centro circular ornamental
            g.fillStyle(0xcbd5e1, 1);
            g.fillCircle(o.x, o.y, Math.min(12, Math.min(o.w, o.h) * 0.11));
            g.fillStyle(0x226832, 1);
            g.fillCircle(o.x, o.y, Math.min(8, Math.min(o.w, o.h) * 0.075));
            g.lineStyle(1.8, 0x64748b, 0.85);
            g.strokeRoundedRect(x0, y0, o.w, o.h, 8);
          } else {
            // Canteiro retangular em pedra: 'roses_rect' ou 'lavender_rect'
            const isLavender = v === 'lavender_rect';
            g.fillStyle(0x000000, 0.22);
            g.fillRoundedRect(x0 + 3, y0 + 4, o.w, o.h, 6);
            // Lancil de granito
            g.fillStyle(0xcbd5e1, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h, 6);
            // Terra escura + base de folhagem
            g.fillStyle(0x422c1b, 1);
            g.fillRoundedRect(x0 + 4, y0 + 4, o.w - 8, o.h - 8, 4);
            g.fillStyle(isLavender ? 0x3b6e52 : 0x245e2b, 1);
            g.fillRoundedRect(x0 + 7, y0 + 7, o.w - 14, o.h - 14, 3);

            if (isLavender) {
              // Fileiras arrumadas de alfazema violeta e lilás
              const rows = Math.max(2, Math.floor((o.h - 16) / 14));
              const cols = Math.max(4, Math.floor((o.w - 16) / 11));
              for (let rIdx = 0; rIdx < rows; rIdx++) {
                const ry = y0 + 11 + (rows > 1 ? (rIdx / (rows - 1)) * (o.h - 22) : (o.h - 22) * 0.5);
                for (let cIdx = 0; cIdx < cols; cIdx++) {
                  const rx = x0 + 11 + (cols > 1 ? (cIdx / (cols - 1)) * (o.w - 22) : (o.w - 22) * 0.5);
                  g.fillStyle((rIdx + cIdx) % 2 === 0 ? 0x7c3aed : 0xa78bfa, 1);
                  g.fillEllipse(rx, ry, 8.5, 5.5);
                  g.fillStyle(0xddd6fe, 0.85);
                  g.fillCircle(rx - 1, ry - 1, 2.1);
                }
              }
            } else {
              // Canteiro de roseiras encarnadas, carmim e rosa suave
              const cols = Math.max(4, Math.floor((o.w - 16) / 14));
              const rows = Math.max(2, Math.floor((o.h - 16) / 14));
              const rosePalette = [0xe11d48, 0xf43f5e, 0xfb7185, 0xfda4af, 0xbe123c];
              for (let rIdx = 0; rIdx < rows; rIdx++) {
                for (let cIdx = 0; cIdx < cols; cIdx++) {
                  const n = rIdx * cols + cIdx;
                  const rx = x0 + 12 + (cols > 1 ? (cIdx / (cols - 1)) * (o.w - 24) : (o.w - 24) * 0.5) + (prand(n) - 0.5) * 4;
                  const ry = y0 + 12 + (rows > 1 ? (rIdx / (rows - 1)) * (o.h - 24) : (o.h - 24) * 0.5) + (prand(n + 50) - 0.5) * 4;
                  g.fillStyle(0x1a4d22, 0.9);
                  g.fillCircle(rx, ry, 6.2);
                  g.fillStyle(rosePalette[n % rosePalette.length], 1);
                  g.fillCircle(rx - 1, ry - 1, 4.1);
                  g.fillStyle(0xffe4e6, 0.75);
                  g.fillCircle(rx - 1.5, ry - 1.5, 1.5);
                }
              }
            }
            g.lineStyle(1.6, 0x64748b, 0.85);
            g.strokeRoundedRect(x0, y0, o.w, o.h, 6);
          }
          break;
        }
        case 'garden_tree': {
          // Árvore ornamental de grande porte: sombra no solo + caldeira de pedra + tronco sólido
          // (a copa frondosa renderiza em depth 13.9 via renderPineCanopies com balanço do vento!)
          const v = o.variant ?? 'oak';
          const r = Math.min(o.w, o.h) * 0.5;
          const trunkR = Math.max(8, Math.min(o.w, o.h) * 0.12);
          // Sombra ampla da copa no solo
          g.fillStyle(0x020617, 0.28);
          g.fillCircle(o.x + 10, o.y + 12, r * 0.88);
          // Pétalas caídas no chão em redor para jacarandás e cerejeiras
          if (v === 'jacaranda' || v === 'cherry') {
            const petalCol = v === 'jacaranda' ? 0xc4b5fd : 0xfbcfe8;
            g.fillStyle(petalCol, 0.72);
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2 + 0.3;
              const d = Math.max(trunkR * 1.75, 18) + 6 + (i % 3) * (r * 0.14);
              g.fillCircle(o.x + Math.cos(a) * d, o.y + Math.sin(a) * d, 2.4);
            }
          }
          const treeBaseImg = solidTex?.images.prop_garden_tree_base;
          if (solidTex && treeBaseImg) {
            const baseD = Math.max(trunkR * 3.8, 38);
            this.drawTexturedProp(solidTex, o, treeBaseImg, 'none', baseD, baseD);
            break;
          }
          // Fallback vetorial: caldeira / bordo decorativo em granito + tronco sólido central
          const grateR = Math.max(trunkR * 1.75, 18);
          g.fillStyle(0x94a3b8, 0.95);
          g.fillCircle(o.x, o.y, grateR + 3);
          g.fillStyle(0x4a321e, 1);
          g.fillCircle(o.x, o.y, grateR);
          g.fillStyle(0x020617, 0.25);
          g.fillCircle(o.x + 3, o.y + 4, trunkR * 1.25);
          g.fillStyle(0x4a2c17, 1);
          g.fillCircle(o.x, o.y, trunkR);
          g.fillStyle(0x6b4425, 1);
          g.fillCircle(o.x - trunkR * 0.15, o.y - trunkR * 0.15, trunkR * 0.68);
          break;
        }
        // ================================================================
        // PORTO / FERRY (embarque peões, rampa Ro-Ro, espera camiões, pinos, pneus)
        // ================================================================
        case 'ferry_pedestrian_boarding': {
          const v = o.variant ?? 'covered_pier';
          const boardImg =
            v === 'gangway'
              ? solidTex?.images.prop_ferry_boarding_gangway
              : solidTex?.images.prop_ferry_boarding_covered;
          if (solidTex && boardImg) {
            this.drawTexturedProp(solidTex, o, boardImg, 'medium');
            break;
          }
          g.fillStyle(0x000000, 0.28);
          g.fillRoundedRect(x0 + 5, y0 + 6, o.w, o.h, 6);
          if (v === 'gangway') {
            // Passadiço marítimo aberto em alumínio antiderrapante com corrimãos e bóia salva-vidas
            g.fillStyle(0x475569, 1);
            g.fillRect(x0, y0, o.w, o.h);
            g.fillStyle(0x94a3b8, 1);
            g.fillRect(x0 + 5, y0 + 3, o.w - 10, o.h - 6);
            // Degraus / placas transversais antiderrapantes
            g.lineStyle(1.4, 0x334155, 0.55);
            for (let gx = x0 + 12; gx < x0 + o.w - 10; gx += 10) {
              g.lineBetween(gx, y0 + 4, gx, y0 + o.h - 4);
            }
            // Abas metálicas articuladas nas extremidades (terra e barco)
            g.fillStyle(0xfacc15, 0.95);
            g.fillRect(x0, y0 + 2, 7, o.h - 4);
            g.fillRect(x0 + o.w - 7, y0 + 2, 7, o.h - 4);
            // Corrimãos de segurança laterais
            g.lineStyle(3, 0xe2e8f0, 1);
            g.lineBetween(x0 + 2, y0 + 2, x0 + o.w - 2, y0 + 2);
            g.lineBetween(x0 + 2, y0 + o.h - 2, x0 + o.w - 2, y0 + o.h - 2);
            // Bóia salva-vidas laranja montada no corrimão
            g.fillStyle(0xf97316, 1);
            g.fillCircle(o.x, y0 + 2, 5.5);
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(o.x, y0 + 2, 2.2);
          } else {
            // Terminal coberto de embarque de peões (pórtico azul-marinho + passadiço coberto + torniquetes)
            g.fillStyle(0x334155, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h, 5);
            // Passeio de acesso em betão claro à esquerda (lado terra)
            const gateW = Math.min(48, o.w * 0.24);
            g.fillStyle(0xcbd5e1, 1);
            g.fillRect(x0 + 3, y0 + 3, gateW, o.h - 6);
            // Torniquetes / pórtico de controlo de bilhetes
            g.fillStyle(0x0284c7, 1);
            const turnstiles = Math.max(2, Math.floor((o.h - 14) / 16));
            for (let i = 0; i < turnstiles; i++) {
              const ty = y0 + 9 + (turnstiles > 1 ? (i / (turnstiles - 1)) * (o.h - 24) : (o.h - 24) * 0.5);
              g.fillRoundedRect(x0 + gateW * 0.35, ty, 12, 6, 2);
            }
            // Cobertura metálica azul-oceano com clarabóias sobre o corredor de embarque
            const roofX = x0 + gateW;
            const roofW = o.w - gateW - 22;
            g.fillStyle(0x0369a1, 1);
            g.fillRoundedRect(roofX, y0 + 2, roofW, o.h - 4, 4);
            g.fillStyle(0x38bdf8, 0.45);
            g.fillRoundedRect(roofX + 6, y0 + o.h * 0.28, roofW - 12, o.h * 0.44, 3);
            // Arcos estruturais transversais da cobertura
            g.lineStyle(2, 0xe0f2fe, 0.72);
            for (let ax = roofX + 18; ax < roofX + roofW - 10; ax += 24) {
              g.lineBetween(ax, y0 + 3, ax, y0 + o.h - 3);
            }
            // Ponta de embarque articulada (+x, virada para o barco)
            g.fillStyle(0x94a3b8, 1);
            g.fillRect(x0 + o.w - 22, y0 + 6, 22, o.h - 12);
            g.fillStyle(0xfacc15, 0.95);
            g.fillRect(x0 + o.w - 6, y0 + 6, 6, o.h - 12);
            g.lineStyle(2, 0x0f172a, 0.9);
            g.strokeRoundedRect(x0, y0, o.w, o.h, 5);
          }
          break;
        }
        case 'ferry_vehicle_ramp': {
          // Rampa Ro-Ro transitável para embarque de veículos e camiões (alcatrão/aço antiderrapante, sem colisão)
          const isDouble = o.variant === 'roro_double';
          const rampImg = isDouble
            ? solidTex?.images.prop_ferry_ramp_double
            : solidTex?.images.prop_ferry_ramp_heavy;
          if (solidTex && rampImg) {
            // As torres hidráulicas laterais sobressaem ligeiramente fora da faixa de rodagem
            const visualH = o.h * (isDouble ? 1.18 : 1.24);
            this.drawTexturedProp(solidTex, o, rampImg, 'none', o.w, visualH);
            break;
          }
          const pylonW = 14;
          // Base estrutural metálica da ponte levadiça
          g.fillStyle(0x1e293b, 1);
          g.fillRect(x0, y0, o.w, o.h);
          // Piso de rodagem em aço estriado escuro
          g.fillStyle(0x374151, 1);
          g.fillRect(x0 + 4, y0 + pylonW, o.w - 8, o.h - pylonW * 2);
          // Ranhuras transversais antiderrapantes para pneus pesados
          g.lineStyle(1.2, 0x1f2937, 0.7);
          for (let rx = x0 + 16; rx < x0 + o.w - 20; rx += 12) {
            g.lineBetween(rx, y0 + pylonW + 2, rx, y0 + o.h - pylonW - 2);
          }
          // Rebordo lateral de segurança amarelo/preto + torres hidráulicas laterais
          g.fillStyle(0xeab308, 1);
          g.fillRect(x0, y0, o.w, pylonW);
          g.fillRect(x0, y0 + o.h - pylonW, o.w, pylonW);
          g.fillStyle(0x111827, 0.9);
          for (let sx = x0 + 6; sx < x0 + o.w - 8; sx += 22) {
            g.fillRect(sx, y0 + 2, 10, pylonW - 4);
            g.fillRect(sx, y0 + o.h - pylonW + 2, 10, pylonW - 4);
          }
          // Pilares hidráulicos de elevação (ao centro da ponte, fora da faixa de rodagem)
          g.fillStyle(0xf59e0b, 1);
          g.fillRoundedRect(o.x - 16, y0 - 4, 32, pylonW + 6, 3);
          g.fillRoundedRect(o.x - 16, y0 + o.h - pylonW - 2, 32, pylonW + 6, 3);
          g.lineStyle(1.8, 0x111827, 0.95);
          g.strokeRoundedRect(o.x - 16, y0 - 4, 32, pylonW + 6, 3);
          g.strokeRoundedRect(o.x - 16, y0 + o.h - pylonW - 2, 32, pylonW + 6, 3);
          // Dedos articulados da rampa (+x lado do ferry)
          const flaps = isDouble ? 8 : 5;
          const deckH = o.h - pylonW * 2;
          const flapH = deckH / flaps;
          for (let i = 0; i < flaps; i++) {
            const fy = y0 + pylonW + i * flapH;
            g.fillStyle(i % 2 === 0 ? 0x64748b : 0x475569, 1);
            g.fillRect(x0 + o.w - 16, fy + 1, 16, flapH - 2);
          }
          // Marcação rodoviária das vias & setas de embarque (+x)
          if (isDouble) {
            g.lineStyle(2.5, 0xf8fafc, 0.85);
            for (let dx = x0 + 18; dx < x0 + o.w - 28; dx += 26) {
              g.lineBetween(dx, o.y, dx + 14, o.y);
            }
          }
          const laneOffsets = isDouble ? [-deckH * 0.25, deckH * 0.25] : [0];
          g.fillStyle(0xf8fafc, 0.82);
          for (const ly of laneOffsets) {
            const ay = o.y + ly;
            g.fillRect(o.x - 28, ay - 3, 30, 6);
            g.fillTriangle(o.x + 2, ay - 11, o.x + 2, ay + 11, o.x + 20, ay);
          }
          g.lineStyle(1.8, 0x0f172a, 0.9);
          g.strokeRect(x0, y0, o.w, o.h);
          break;
        }
        case 'ferry_berth': {
          // Navio Ferry Ro-Ro atracado: casco marinho com proa afilada (+X) e convés de camiões aberto à popa (-X)
          const ferryImg = solidTex?.images.prop_ferry_ship;
          if (solidTex && ferryImg) {
            const ctx = solidTex.ctx;
            const style = readSpriteVisualStyle(o.params);
            const flipPreset = SPRITE_FLIP_PRESETS[style.flip];
            const tonePreset = SPRITE_TONE_PRESETS[style.tone];
            const drawW = o.w * 1.24;
            const drawH = o.h * 1.12;
            const sternEdgeX = -o.w * 0.5 - 6;

            // Esteira oceânica discreta sob o casco
            ctx.save();
            ctx.translate(o.x, o.y);
            if (o.angle !== 0) ctx.rotate(o.angle);
            if (style.shadow !== 'auto') {
              const sh = SPRITE_SHADOW_PRESETS[style.shadow];
              this.drawFastShadowEllipse(ctx, drawW * 0.46, drawH * 0.42, o.angle, sh.offsetX, sh.offsetY, sh.blur, sh.alpha, sternEdgeX + drawW * 0.5, 0);
            } else {
              this.drawFastShadowEllipse(ctx, drawW * 0.46, drawH * 0.42, o.angle, 4, 6, 10, 0.38, sternEdgeX + drawW * 0.5, 0);
            }
            if (tonePreset.canvasFilter !== 'none') {
              ctx.filter = tonePreset.canvasFilter;
            }
            if (flipPreset.scaleX !== 1 || flipPreset.scaleY !== 1) {
              ctx.scale(flipPreset.scaleX, flipPreset.scaleY);
            }
            ctx.drawImage(ferryImg, sternEdgeX, -drawH * 0.5, drawW, drawH);
            ctx.restore();
            solidTex.markUsed();
            break;
          }
          const halfW = o.w * 0.5;
          const halfH = o.h * 0.5;
          const hullWall = Math.max(20, Math.min(30, o.h * 0.13));
          const bowStart = o.x + halfW * 0.64;
          const bowTip = o.x + halfW + 26;
          const termId = isFerryTerminalId(o.params?.terminalId) ? o.params.terminalId : 'shipyard_north';
          const accentHex = FERRY_TERMINAL_CATALOG[termId].colorHex;

          // 1. Esteira / espuma oceânica suave em volta do casco
          g.fillStyle(0x7dd3fc, 0.18);
          g.fillRoundedRect(x0 - 10, y0 - 12, o.w + 36, o.h + 24, 24);
          g.lineStyle(2.2, 0xe0f2fe, 0.36);
          g.strokeRoundedRect(x0 - 6, y0 - 7, o.w + 26, o.h + 14, 20);

          // 2. Casco exterior azul-marinho com proa hidrodinâmica (+X)
          g.fillStyle(0x0f2744, 1);
          g.lineStyle(3, 0x334155, 0.95);
          g.beginPath();
          g.moveTo(x0, y0 + 8);
          g.lineTo(bowStart, y0);
          g.lineTo(bowTip, o.y - halfH * 0.34);
          g.lineTo(bowTip + 14, o.y);
          g.lineTo(bowTip, o.y + halfH * 0.34);
          g.lineTo(bowStart, y0 + o.h);
          g.lineTo(x0, y0 + o.h - 8);
          g.closePath();
          g.fillPath();
          g.strokePath();

          // 3. Convés interior de carga Ro-Ro (aço escuro antiderrapante, completamente transitável)
          const deckX0 = x0 + 2;
          const deckY0 = y0 + hullWall;
          const deckW = o.w * 0.85;
          const deckH = o.h - hullWall * 2;
          g.fillStyle(0x283241, 1);
          g.fillRect(deckX0, deckY0, deckW, deckH);
          // Textura metálica transversal antiderrapante
          g.lineStyle(1, 0x1e293b, 0.65);
          for (let rx = deckX0 + 18; rx < deckX0 + deckW - 14; rx += 22) {
            g.lineBetween(rx, deckY0 + 3, rx, deckY0 + deckH - 3);
          }

          // 4. Bordos laterais de guia amarelos + faixa central de estacionamento TIR
          g.fillStyle(0xfacc15, 0.92);
          g.fillRect(deckX0, deckY0, deckW, 6);
          g.fillRect(deckX0, deckY0 + deckH - 6, deckW, 6);
          g.fillStyle(0x0f172a, 0.88);
          for (let sx = deckX0 + 8; sx < deckX0 + deckW - 16; sx += 30) {
            g.fillRect(sx, deckY0 + 1, 13, 4);
            g.fillRect(sx, deckY0 + deckH - 5, 13, 4);
          }

          // Linha central tracejada + caixa de paragem
          g.lineStyle(2.5, 0xf8fafc, 0.65);
          for (let dx = deckX0 + 28; dx < deckX0 + deckW - 44; dx += 36) {
            g.lineBetween(dx, o.y, dx + 18, o.y);
          }
          // Chevrons direcionais no convés (orientam entrada pelo lado da rampa -X)
          g.lineStyle(3, accentHex, 0.88);
          for (const frac of [0.22, 0.46, 0.70]) {
            const cx = deckX0 + deckW * frac;
            g.lineBetween(cx - 14, o.y - 20, cx + 6, o.y);
            g.lineBetween(cx - 14, o.y + 20, cx + 6, o.y);
          }
          // Linha de paragem na proa do convés
          g.fillStyle(0xf59e0b, 0.95);
          g.fillRect(deckX0 + deckW - 14, deckY0 + 8, 8, deckH - 16);

          // 5. Superestruturas laterais brancas (passadiços, botes salva-vidas laranja, defensas)
          g.fillStyle(0xf1f5f9, 0.96);
          g.fillRoundedRect(x0 + 24, y0 + 3, o.w * 0.76, hullWall - 6, 4);
          g.fillRoundedRect(x0 + 24, y0 + o.h - hullWall + 3, o.w * 0.76, hullWall - 6, 4);
          g.fillStyle(accentHex, 0.95);
          g.fillRect(x0 + 28, y0 + 5, o.w * 0.74, 4);
          g.fillRect(x0 + 28, y0 + o.h - 9, o.w * 0.74, 4);

          // Botes salva-vidas laranja de emergência nos dois bordos
          g.fillStyle(0xf97316, 1);
          for (const bx of [o.x - 110, o.x + 60]) {
            g.fillRoundedRect(bx - 24, y0 + 5, 48, Math.max(10, hullWall - 11), 5);
            g.fillRoundedRect(bx - 24, y0 + o.h - hullWall + 6, 48, Math.max(10, hullWall - 11), 5);
          }

          // 6. Ponte de comando panorâmica na proa (+X) com janelas escuras e radar
          const bridgeX = deckX0 + deckW + 4;
          const bridgeW = Math.max(54, o.w * 0.14);
          g.fillStyle(0xf8fafc, 1);
          g.fillRoundedRect(bridgeX, y0 + 10, bridgeW, o.h - 20, 8);
          g.lineStyle(2, 0x0f172a, 0.9);
          g.strokeRoundedRect(bridgeX, y0 + 10, bridgeW, o.h - 20, 8);
          // Janelas panorâmicas da ponte
          g.fillStyle(0x0c4a6e, 1);
          g.fillRoundedRect(bridgeX + bridgeW - 18, y0 + 20, 12, o.h - 40, 3);
          // Radar / chaminés marítimas
          g.fillStyle(accentHex, 1);
          g.fillCircle(bridgeX + bridgeW * 0.44, o.y, 13);
          g.fillStyle(0xe2e8f0, 1);
          g.fillCircle(bridgeX + bridgeW * 0.44, o.y, 6);
          g.lineStyle(2, 0x0f172a, 0.9);
          g.lineBetween(bridgeX + bridgeW * 0.44 - 11, o.y, bridgeX + bridgeW * 0.44 + 11, o.y);

          // 7. Placa de transição de popa (-X, encaixe com a rampa Ro-Ro)
          g.fillStyle(0x64748b, 1);
          g.fillRect(x0 - 8, deckY0 + 6, 12, deckH - 12);
          g.lineStyle(1.5, 0x0f172a, 0.85);
          g.strokeRect(x0 - 8, deckY0 + 6, 12, deckH - 12);
          break;
        }
        case 'ferry_staging_area': {
          // Zona de espera / parque de embarque de veículos e camiões (transitável, piso de asfalto portuário)
          const isMixed = o.variant === 'mixed_6';
          const stagingImg = isMixed
            ? solidTex?.images.prop_ferry_staging_mixed
            : solidTex?.images.prop_ferry_staging_trucks;
          if (solidTex && stagingImg) {
            this.drawTexturedProp(solidTex, o, stagingImg, 'none');
            break;
          }
          // Pavimento betuminoso escuro do terminal
          g.fillStyle(0x28313e, 1);
          g.fillRoundedRect(x0, y0, o.w, o.h, 6);
          g.fillStyle(0x333e4d, 1);
          g.fillRoundedRect(x0 + 6, y0 + 6, o.w - 12, o.h - 12, 4);
          // Bordo perimetral de segurança amarelo portuário
          g.lineStyle(3, 0xfacc15, 0.88);
          g.strokeRoundedRect(x0 + 4, y0 + 4, o.w - 8, o.h - 8, 5);

          // Linhas de fila longitudinais (ao longo de +x, direção do embarque)
          const padY = 14;
          const usableH = o.h - padY * 2;
          const laneYs: number[] = [];
          const laneDividers: number[] = [];
          if (isMixed) {
            // 2 vias largas para camiões em cima + 4 vias para ligeiros em baixo
            const truckZoneH = usableH * 0.46;
            const carZoneH = usableH - truckZoneH;
            const tH = truckZoneH / 2;
            const cH = carZoneH / 4;
            laneYs.push(y0 + padY + tH * 0.5, y0 + padY + tH * 1.5);
            laneDividers.push(y0 + padY + tH, y0 + padY + truckZoneH);
            for (let i = 0; i < 4; i++) {
              laneYs.push(y0 + padY + truckZoneH + cH * (i + 0.5));
              if (i > 0) laneDividers.push(y0 + padY + truckZoneH + cH * i);
            }
          } else {
            // 4 vias extralargas para camiões TIR com atrelado
            const lH = usableH / 4;
            for (let i = 0; i < 4; i++) {
              laneYs.push(y0 + padY + lH * (i + 0.5));
              if (i > 0) laneDividers.push(y0 + padY + lH * i);
            }
          }

          // Divisórias de fila tracejadas brancas
          g.lineStyle(2, 0xf1f5f9, 0.82);
          for (const dy of laneDividers) {
            for (let dx = x0 + 20; dx < x0 + o.w - 28; dx += 26) {
              g.lineBetween(dx, dy, Math.min(dx + 14, x0 + o.w - 28), dy);
            }
          }
          // Linha de paragem frontal (+x) e linha de entrada (-x)
          g.fillStyle(0xf8fafc, 0.9);
          g.fillRect(x0 + o.w - 24, y0 + padY, 6, usableH);
          g.fillStyle(0xfacc15, 0.78);
          g.fillRect(x0 + 14, y0 + padY, 4, usableH);

          // Setas brancas de sentido de embarque em cada fila
          g.fillStyle(0xf8fafc, 0.72);
          for (const ly of laneYs) {
            const ax = o.x + o.w * 0.14;
            g.fillRect(ax - 22, ly - 2.5, 22, 5);
            g.fillTriangle(ax, ly - 8.5, ax, ly + 8.5, ax + 14, ly);
            const ax2 = o.x - o.w * 0.22;
            g.fillRect(ax2 - 16, ly - 2, 16, 4);
            g.fillTriangle(ax2, ly - 7, ax2, ly + 7, ax2 + 11, ly);
          }

          // Passadeira transversal pedonal na frente das filas mistas
          if (isMixed) {
            g.fillStyle(0xf8fafc, 0.7);
            for (let zy = y0 + padY + 4; zy < y0 + o.h - padY - 6; zy += 14) {
              g.fillRect(x0 + o.w - 15, zy, 8, 7);
            }
          }
          break;
        }
        case 'mooring_bollard': {
          // Pinos / cabeços de amarração de barcos em ferro fundido com placa de cais e corda enrolada
          const v = o.variant ?? 'single';
          if (solidTex) {
            if (v === 'row' && solidTex.images.prop_mooring_bollard_row) {
              this.drawTexturedProp(solidTex, o, solidTex.images.prop_mooring_bollard_row, 'low', o.w, o.h, true);
              break;
            }
            if (v === 'double' && solidTex.images.prop_mooring_bollard_double) {
              this.drawTexturedProp(solidTex, o, solidTex.images.prop_mooring_bollard_double, 'low');
              break;
            }
            if (v !== 'row' && v !== 'double') {
              const idHash = Math.abs(o.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 11));
              const singleImg =
                idHash % 2 === 1 && solidTex.images.prop_mooring_bollard_single_alt
                  ? solidTex.images.prop_mooring_bollard_single_alt
                  : solidTex.images.prop_mooring_bollard_single;
              if (singleImg) {
                const d = Math.max(o.w, o.h);
                this.drawTexturedProp(solidTex, o, singleImg, 'low', d, d);
                break;
              }
            }
          }
          const drawBollard = (bx: number, by: number, scale: number, withRope: boolean) => {
            g.fillStyle(0x000000, 0.32);
            g.fillCircle(bx + 2.5, by + 3, 10 * scale);
            // Placa metálica aparafusada ao cais
            g.fillStyle(0x334155, 1);
            g.fillRoundedRect(bx - 10 * scale, by - 10 * scale, 20 * scale, 20 * scale, 3);
            g.lineStyle(1.2, 0xfacc15, 0.85);
            g.strokeRoundedRect(bx - 10 * scale, by - 10 * scale, 20 * scale, 20 * scale, 3);
            // 4 parafusos nos cantos
            g.fillStyle(0x94a3b8, 1);
            for (const sx of [-6.5, 6.5]) {
              for (const sy of [-6.5, 6.5]) {
                g.fillCircle(bx + sx * scale, by + sy * scale, 1.5 * scale);
              }
            }
            // Corda náutica enrolada na base
            if (withRope) {
              g.lineStyle(2.4 * scale, 0xd6b47c, 0.92);
              g.strokeCircle(bx, by, 7.6 * scale);
            }
            // Cabeço metálico T-head escuro + destaque metálico no topo
            g.fillStyle(0x0f172a, 1);
            g.fillCircle(bx, by, 6.2 * scale);
            g.fillStyle(0xfacc15, 0.92);
            g.fillCircle(bx, by, 4.4 * scale);
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(bx, by, 2.5 * scale);
          };

          if (v === 'row') {
            // Faixa de cais com vários pinos de amarração distribuídos ao longo da largura
            g.fillStyle(0xfacc15, 0.35);
            g.fillRect(x0, y0 + o.h - 5, o.w, 5);
            const count = Math.max(2, Math.round(o.w / 62));
            for (let i = 0; i < count; i++) {
              const bx = x0 + 18 + (count > 1 ? (i / (count - 1)) * (o.w - 36) : (o.w - 36) * 0.5);
              drawBollard(bx, o.y, 0.95, i % 2 === 0);
            }
          } else if (v === 'double') {
            // Cabeço duplo pesado para ferries / navios de carga
            g.fillStyle(0x000000, 0.30);
            g.fillRoundedRect(x0 + 2, y0 + 3, o.w, o.h, 5);
            g.fillStyle(0x334155, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h, 5);
            g.lineStyle(1.6, 0xfacc15, 0.9);
            g.strokeRoundedRect(x0 + 1, y0 + 1, o.w - 2, o.h - 2, 4);
            const dx = o.w * 0.24;
            g.lineStyle(2.6, 0xd6b47c, 0.9);
            g.strokeEllipse(o.x, o.y, o.w * 0.72, o.h * 0.62);
            g.fillStyle(0x0f172a, 1);
            g.fillCircle(o.x - dx, o.y, 7.5);
            g.fillCircle(o.x + dx, o.y, 7.5);
            g.fillStyle(0xfacc15, 0.95);
            g.fillCircle(o.x - dx, o.y, 5);
            g.fillCircle(o.x + dx, o.y, 5);
            g.fillStyle(0x1e293b, 1);
            g.fillCircle(o.x - dx, o.y, 2.4);
            g.fillCircle(o.x + dx, o.y, 2.4);
          } else {
            drawBollard(o.x, o.y, Math.min(1.25, Math.min(o.w, o.h) / 22), true);
          }
          break;
        }
        case 'quay_fender': {
          // Defensas de cais com pneus de borracha para encosto de barcos / ferries
          const v = o.variant ?? 'tires_strip';
          if (solidTex) {
            if (v === 'rubber_block' && solidTex.images.prop_quay_fender_rubber_block) {
              this.drawTexturedProp(solidTex, o, solidTex.images.prop_quay_fender_rubber_block, 'low', o.w, o.h, true);
              break;
            }
            if (v === 'tires_cluster' && solidTex.images.prop_quay_fender_tires_cluster) {
              this.drawTexturedProp(solidTex, o, solidTex.images.prop_quay_fender_tires_cluster, 'low');
              break;
            }
            if (v !== 'rubber_block' && v !== 'tires_cluster' && solidTex.images.prop_quay_fender_tires_strip) {
              this.drawTexturedProp(solidTex, o, solidTex.images.prop_quay_fender_tires_strip, 'low', o.w, o.h, true);
              break;
            }
          }
          if (v === 'rubber_block') {
            // Defensa marítima moderna de borracha + face frontal amarela UHMW
            g.fillStyle(0x000000, 0.30);
            g.fillRoundedRect(x0 + 2, y0 + 3, o.w, o.h, 4);
            g.fillStyle(0x18181b, 1);
            g.fillRoundedRect(x0, y0, o.w, o.h * 0.72, 3);
            g.fillStyle(0xfacc15, 1);
            g.fillRoundedRect(x0 + 2, y0 + o.h * 0.56, o.w - 4, o.h * 0.44, 3);
            g.lineStyle(1.4, 0x0f172a, 0.85);
            const segs = Math.max(2, Math.floor(o.w / 26));
            for (let i = 1; i < segs; i++) {
              const sx = x0 + (i / segs) * o.w;
              g.lineBetween(sx, y0 + 2, sx, y0 + o.h - 2);
            }
            g.strokeRoundedRect(x0, y0, o.w, o.h, 3);
          } else if (v === 'tires_cluster') {
            // Conjunto reforçado de pneus pesados empilhados para esquina de atracagem
            g.fillStyle(0x000000, 0.32);
            g.fillRoundedRect(x0 + 3, y0 + 4, o.w, o.h, 6);
            // Viga de madeira/aço fixada ao cais
            g.fillStyle(0x475569, 1);
            g.fillRect(x0, y0, o.w, Math.max(6, o.h * 0.30));
            const count = Math.max(3, Math.round(o.w / 20));
            const tireR = Math.min(13, o.h * 0.44);
            for (let i = 0; i < count; i++) {
              const tx = x0 + tireR + (count > 1 ? (i / (count - 1)) * (o.w - tireR * 2) : (o.w - tireR * 2) * 0.5);
              const ty = o.y + o.h * 0.14;
              // Corrente metálica de fixação
              g.lineStyle(2, 0xcbd5e1, 0.9);
              g.lineBetween(tx, y0 + 2, tx, ty);
              // Pneu preto grosso + furo central
              g.fillStyle(0x111318, 1);
              g.fillCircle(tx, ty, tireR);
              g.lineStyle(2, 0x3f3f46, 0.85);
              g.strokeCircle(tx, ty, tireR * 0.72);
              g.fillStyle(0x090d14, 1);
              g.fillCircle(tx, ty, tireR * 0.38);
            }
          } else {
            // Fiada típica de pneus de borracha pendurados ao longo da borda do cais
            g.fillStyle(0x000000, 0.28);
            g.fillRect(x0 + 2, y0 + 3, o.w, o.h);
            // Barra/viga de ancoragem ao cais (-y)
            g.fillStyle(0x334155, 1);
            g.fillRect(x0, y0, o.w, 5);
            const tireR = Math.min(10.5, o.h * 0.46);
            const count = Math.max(3, Math.floor(o.w / (tireR * 2.15)));
            for (let i = 0; i < count; i++) {
              const tx = x0 + tireR + 2 + (count > 1 ? (i / (count - 1)) * (o.w - tireR * 2 - 4) : (o.w - tireR * 2 - 4) * 0.5);
              const ty = y0 + o.h - tireR;
              // Corrente de aço galvanizado
              g.lineStyle(1.8, 0x94a3b8, 0.95);
              g.lineBetween(tx, y0 + 2, tx, ty - tireR * 0.3);
              // Pneu de borracha
              g.fillStyle(0x14171c, 1);
              g.fillCircle(tx, ty, tireR);
              g.lineStyle(1.6, 0x52525b, 0.75);
              g.strokeCircle(tx, ty, tireR * 0.72);
              g.fillStyle(0x0b1220, 1);
              g.fillCircle(tx, ty, tireR * 0.36);
            }
          }
          break;
        }
      }
    });
  }

  /** Overhead parts rendered above vehicles (streetlamp arms & luminaires so trucks pass beneath). */
  private drawOverhead(g: Phaser.GameObjects.Graphics, o: WorldObject) {
    if (o.type !== 'lamp') return;
    const v = o.variant || 'street';
    this.rotated(g, o, () => {
      if (v === 'floodlight') {
        if (SpriteRegistry.hasTexture(this.scene, 'prop_lamp_floodlight')) return;
        // Heavy high-mast yard floodlight bracket + twin industrial high-output LED projectors
        g.lineStyle(4, 0x94a3b8, 1);
        g.lineBetween(o.x + 2, o.y, o.x + 13, o.y);
        g.lineStyle(3.2, 0x64748b, 1);
        g.lineBetween(o.x + 13, o.y - 11, o.x + 13, o.y + 11);
        for (const dy of [-7, 7]) {
          g.fillStyle(0x1e293b, 1);
          g.fillRoundedRect(o.x + 11, o.y + dy - 5, 11, 10, 2);
          g.lineStyle(1.3, 0x0f172a, 1);
          g.strokeRoundedRect(o.x + 11, o.y + dy - 5, 11, 10, 2);
          g.fillStyle(0xe0f2fe, 0.95);
          g.fillRect(o.x + 17, o.y + dy - 3.5, 4, 7);
        }
      } else if (v === 'historic') {
        if (SpriteRegistry.hasTexture(this.scene, 'prop_lamp_historic')) return;
        // Ornate hexagonal black cast-iron Portuguese street lantern
        g.fillStyle(0x18181b, 1);
        g.fillCircle(o.x, o.y, 7.5);
        g.lineStyle(1.5, 0x09090b, 1);
        g.strokeCircle(o.x, o.y, 7.5);
        g.fillStyle(0xfef3c7, 0.92);
        g.fillCircle(o.x, o.y, 4.2);
        g.fillStyle(0x27272a, 1);
        g.fillCircle(o.x, o.y, 1.8);
      } else if (v === 'double') {
        if (SpriteRegistry.hasTexture(this.scene, 'prop_lamp_double')) return;
        // Twin opposing galvanized boulevard arms & cobra-head luminaires
        g.lineStyle(3.5, 0xcbd5e1, 1);
        g.lineBetween(o.x - 19, o.y, o.x + 19, o.y);
        for (const sign of [-1, 1]) {
          const hx = sign > 0 ? o.x + 13 : o.x - 27;
          g.fillStyle(0xe2e8f0, 1);
          g.fillRoundedRect(hx, o.y - 5, 14, 10, 4);
          g.lineStyle(1.4, 0x334155, 0.95);
          g.strokeRoundedRect(hx, o.y - 5, 14, 10, 4);
          g.fillStyle(0xfef3c7, 0.92);
          g.fillCircle(o.x + sign * 20, o.y, 3.3);
        }
      } else if (v === 'solar') {
        if (SpriteRegistry.hasTexture(this.scene, 'prop_lamp_solar')) return;
        // Eco solar streetlight: angled dark-blue photovoltaic cap + sleek white LED arm
        g.lineStyle(3.2, 0xcbd5e1, 1);
        g.lineBetween(o.x + 2, o.y, o.x + 19, o.y);
        g.fillStyle(0x0f172a, 1);
        g.fillRoundedRect(o.x - 8, o.y - 7, 16, 14, 2);
        g.fillStyle(0x1d4ed8, 0.85);
        g.fillRect(o.x - 6, o.y - 5, 12, 10);
        g.lineStyle(1, 0x93c5fd, 0.55);
        g.lineBetween(o.x, o.y - 5, o.x, o.y + 5);
        g.lineBetween(o.x - 6, o.y, o.x + 6, o.y);
        g.fillStyle(0xf1f5f9, 1);
        g.fillRoundedRect(o.x + 13, o.y - 4.5, 13, 9, 3);
        g.fillStyle(0xe0f2fe, 0.95);
        g.fillCircle(o.x + 20, o.y, 3.2);
      } else {
        if (SpriteRegistry.hasTexture(this.scene, 'prop_lamp_street')) return;
        // Cantilevered galvanized steel arm (+x toward carriageway)
        g.lineStyle(3.5, 0xcbd5e1, 1);
        g.lineBetween(o.x + 2, o.y, o.x + 20, o.y);
        g.lineStyle(1, 0x475569, 0.7);
        g.lineBetween(o.x + 3, o.y + 1.5, o.x + 19, o.y + 1.5);
        // Cobra-head luminaire housing + visible daylight diffuser lens
        g.fillStyle(0xe2e8f0, 1);
        g.fillRoundedRect(o.x + 14, o.y - 5, 14, 10, 4);
        g.lineStyle(1.5, 0x334155, 0.95);
        g.strokeRoundedRect(o.x + 14, o.y - 5, 14, 10, 4);
        g.fillStyle(0xfef3c7, 0.9);
        g.fillCircle(o.x + 22, o.y, 3.4);
      }
    });
  }

  public destroy() {
    this.dematerializeAll();
    for (const pair of this.turbineSprites.values()) {
      pair.shadow.destroy();
      pair.rotor.destroy();
    }
    this.turbineSprites.clear();
    for (const entry of this.gasCanopySprites.values()) {
      entry.shadow.destroy();
      entry.roof.destroy();
    }
    this.gasCanopySprites.clear();
    for (const entry of this.pineCanopySprites.values()) {
      entry.canopy.destroy();
    }
    this.pineCanopySprites.clear();
    for (const img of this.streetLampSprites.values()) {
      img.destroy();
    }
    this.streetLampSprites.clear();
    for (const img of this.trafficLightSprites.values()) {
      img.destroy();
    }
    this.trafficLightSprites.clear();
    this.containerTintCache.clear();
    this.tintedFlatCache.clear();
    this.objects = [];
  }
}
