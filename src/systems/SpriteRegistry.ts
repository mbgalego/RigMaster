import Phaser from 'phaser';
import type { CertificateId, TruckType, UpgradeSlot } from './TruckCatalog';
import type { TrailerType } from '../entities/Trailer';
import type { LicenseId } from './LicenseSystem';
import type { RepairPartId } from './EconomyMath';
import { inferImageExtension } from './SpriteUrlUtils';

export { inferImageExtension };

/**
 * Central manifest & safe preloader for RigMaster 2D sprites & seamless tiles (Phase D).
 *
 * Rules (see agents.md §1.5.4):
 * - Only assets physically present in `public/assets/sprites/` are listed in `AVAILABLE_SPRITES`
 *   so Phaser never emits noisy 404 network errors during boot.
 * - Every consumer MUST check `SpriteRegistry.hasTexture()` / `SpriteRegistry.getSourceImage()`
 *   and fall back cleanly to procedural vector rendering whenever a texture is absent.
 */

export type TileAssetKey =
  | 'tile_road_asphalt'
  | 'tile_road_cobble'
  | 'tile_road_dirt'
  | 'tile_pad_concrete'
  | 'tile_terrain_grass'
  | 'tile_terrain_forest'
  | 'tile_terrain_sand'
  | 'tile_terrain_alpine_rock'
  | 'tile_terrain_alpine_summit'
  | 'tile_terrain_water'
  | 'tile_terrain_city_garden'
  | 'tile_terrain_flower_garden'
  | 'tile_terrain_snow'
  | 'tile_road_snow'
  | 'tile_road_ice'
  | 'tile_terrain_desert_dunes'
  | 'tile_terrain_desert_mesa'
  | 'tile_bridge_deck_asphalt'
  | 'tile_terrain_water_shallow'
  | 'tile_terrain_forest_alpine'
  | 'tile_terrain_forest_floor'
  | 'tile_terrain_meadow_lush'
  | 'tile_terrain_farmland'
  | 'tile_terrain_wet_sand'
  | 'tile_terrain_coastal_cliff'
  | 'tile_terrain_tundra'
  | 'tile_terrain_savanna'
  | 'tile_pad_concrete_port';

export type TruckAssetKey = `truck_${TruckType}`;
export type TrailerAssetKey = `trailer_${TrailerType}`;

export type BuildingAssetKey =
  | 'building_warehouse_big'
  | 'building_warehouse_docks'
  | 'building_shed'
  | 'building_garage'
  | 'building_warehouse'
  | 'building_gabled'
  | 'building_church'
  | 'building_convenience_store'
  | 'building_restaurant'
  | 'building_fuel_kiosk'
  | 'building_house_traditional'
  | 'building_house_townhouse'
  | 'building_house_urban_corner'
  | 'building_house_duplex'
  | 'building_villa_classic'
  | 'building_villa_modern'
  | 'building_apartment_block'
  | 'building_apartment_modern'
  | 'building_apartment_2f'
  | 'building_apartment_4f'
  | 'building_apartment_10f'
  | 'building_fire_station'
  | 'building_police_station'
  | 'building_hospital'
  | 'building_school'
  | 'building_supermarket'
  | 'building_hypermarket'
  | 'building_town_hall'
  | 'building_esplanade'
  | 'building_plaza_statue'
  | 'building_monument'
  | 'building_sea_pier'
  | 'building_farmhouse'
  | 'building_farm_pasture'
  | 'building_farm_crops'
  | 'building_crop_field'
  | 'building_crop_wheat'
  | 'building_driving_school'
  | 'building_hub_hq_harbor'
  | 'building_hub_hq_shipyard'
  | 'building_hub_hq_industrial'
  | 'building_hub_hq_historic'
  | 'building_hub_hq_serra'
  | 'building_dealership_euro'
  | 'building_dealership_nordic'
  | 'building_dealership_american'
  | 'building_dealership_heavy'
  | 'building_dealership_custom'
  | 'building_port_office'
  | 'building_arctic_outpost'
  | 'building_desert_outpost'
  | 'building_skyscraper_glass'
  | 'building_skyscraper_artdeco'
  | 'building_skyscraper_twin'
  | 'building_skyscraper_helipad'
  | 'building_downtown_office_midrise'
  | 'building_downtown_commercial_block'
  | 'building_downtown_apartments_2'
  | 'building_downtown_office_modern'
  | 'building_downtown_library'
  | 'building_archway'
  | 'building_hub_hq_quarry'
  | 'building_hub_hq_floresta'
  | 'building_hub_hq_planalto'
  | 'building_hub_hq_chemical'
  | 'building_hub_hq_oilfield'
  | 'building_hub_hq_east_cove'
  | 'building_hub_hq_ribeira'
  | 'building_hub_hq_savana_rancho'
  | 'building_hub_hq_savana_reserva';

export const BUILDING_ASSET_KEYS: readonly BuildingAssetKey[] = [
  'building_warehouse_big',
  'building_warehouse_docks',
  'building_shed',
  'building_garage',
  'building_warehouse',
  'building_gabled',
  'building_church',
  'building_convenience_store',
  'building_restaurant',
  'building_fuel_kiosk',
  'building_house_traditional',
  'building_house_townhouse',
  'building_house_urban_corner',
  'building_house_duplex',
  'building_villa_classic',
  'building_villa_modern',
  'building_apartment_block',
  'building_apartment_modern',
  'building_apartment_2f',
  'building_apartment_4f',
  'building_apartment_10f',
  'building_fire_station',
  'building_police_station',
  'building_hospital',
  'building_school',
  'building_supermarket',
  'building_hypermarket',
  'building_town_hall',
  'building_esplanade',
  'building_plaza_statue',
  'building_monument',
  'building_sea_pier',
  'building_farmhouse',
  'building_farm_pasture',
  'building_farm_crops',
  'building_crop_field',
  'building_crop_wheat',
  'building_driving_school',
  'building_hub_hq_harbor',
  'building_hub_hq_shipyard',
  'building_hub_hq_industrial',
  'building_hub_hq_historic',
  'building_hub_hq_serra',
  'building_dealership_euro',
  'building_dealership_nordic',
  'building_dealership_american',
  'building_dealership_heavy',
  'building_dealership_custom',
  'building_port_office',
  'building_arctic_outpost',
  'building_desert_outpost',
  'building_skyscraper_glass',
  'building_skyscraper_artdeco',
  'building_skyscraper_twin',
  'building_skyscraper_helipad',
  'building_downtown_office_midrise',
  'building_downtown_commercial_block',
  'building_downtown_apartments_2',
  'building_downtown_office_modern',
  'building_downtown_library',
  'building_archway',
  'building_hub_hq_quarry',
  'building_hub_hq_floresta',
  'building_hub_hq_planalto',
  'building_hub_hq_chemical',
  'building_hub_hq_oilfield',
  'building_hub_hq_east_cove',
  'building_hub_hq_ribeira',
  'building_hub_hq_savana_rancho',
  'building_hub_hq_savana_reserva',
] as const;

export type PropAssetKey =
  | 'prop_container_base'
  | 'prop_tree_deciduous_1'
  | 'prop_tree_deciduous_2'
  | 'prop_pine_alpine_1'
  | 'prop_pine_alpine_2'
  | 'prop_rock_outcrop'
  | 'prop_log_pile'
  | 'prop_wind_turbine_rotor'
  | 'prop_gas_canopy'
  | 'prop_gas_pump'
  | 'prop_price_sign'
  | 'prop_air_water'
  // Jardim (ornamental trees, fountains, playgrounds, flowerbeds, benches)
  | 'prop_tree_jacaranda'
  | 'prop_tree_willow'
  | 'prop_tree_cherry'
  | 'prop_tree_palm'
  | 'prop_tree_cypress'
  | 'prop_garden_tree_base'
  | 'prop_garden_fountain_round'
  | 'prop_garden_fountain_octagonal'
  | 'prop_garden_playground_classic'
  | 'prop_garden_playground_mini'
  | 'prop_garden_flowerbed_roses'
  | 'prop_garden_flowerbed_lavender'
  | 'prop_garden_flowerbed_mixed_round'
  | 'prop_garden_flowerbed_sunflower'
  | 'prop_garden_flowerbed_parterre'
  | 'prop_garden_bench_wood'
  | 'prop_garden_bench_stone'
  | 'prop_garden_bench_picnic'
  // Porto / Ferry (ferry ship, boarding piers, Ro-Ro ramps, staging lots, mooring bollards, tire fenders)
  | 'prop_ferry_ship'
  | 'prop_ferry_boarding_covered'
  | 'prop_ferry_boarding_gangway'
  | 'prop_ferry_ramp_heavy'
  | 'prop_ferry_ramp_double'
  | 'prop_ferry_staging_trucks'
  | 'prop_ferry_staging_mixed'
  | 'prop_mooring_bollard_single'
  | 'prop_mooring_bollard_single_alt'
  | 'prop_mooring_bollard_double'
  | 'prop_mooring_bollard_row'
  | 'prop_quay_fender_tires_strip'
  | 'prop_quay_fender_tires_cluster'
  | 'prop_quay_fender_rubber_block'
  // Biomas Neve & Deserto
  | 'prop_pine_snow_1'
  | 'prop_pine_snow_2'
  | 'prop_desert_rock_cactus'
  | 'prop_desert_oasis_palms'
  // Estruturas industriais, portuárias e docas
  | 'prop_crane'
  | 'prop_silo'
  | 'prop_wind_turbine_base'
  | 'prop_dock_wall'
  | 'prop_dock'
  | 'prop_exam_dock'
  // Muros & Vedações (9 variantes)
  | 'prop_wall_concrete'
  | 'prop_wall_brick'
  | 'prop_wall_stone'
  | 'prop_wall_whitewash'
  | 'prop_wall_iron_fence'
  | 'prop_wall_sound_barrier'
  | 'prop_wall_hedge'
  | 'prop_wall_wood_fence'
  | 'prop_wall_chain_fence'
  // Barreiras Rodoviárias (5 variantes)
  | 'prop_barrier_jersey_concrete'
  | 'prop_barrier_guardrail'
  | 'prop_barrier_water_red_white'
  | 'prop_barrier_hazard_striped'
  | 'prop_barrier_bollards'
  // Iluminação, Semáforos & Plintos
  | 'prop_lamp_street'
  | 'prop_lamp_double'
  | 'prop_lamp_historic'
  | 'prop_lamp_solar'
  | 'prop_lamp_floodlight'
  | 'prop_traffic_light'
  | 'prop_hub_sign_pedestal'
  | 'prop_chemical_reactor'
  | 'prop_oil_pumpjack'
  // Sinais de Trânsito Europeus (24 variantes)
  | 'prop_sign_stop'
  | 'prop_sign_yield'
  | 'prop_sign_priority_road'
  | 'prop_sign_roundabout'
  | 'prop_sign_mandatory_straight'
  | 'prop_sign_mandatory_right'
  | 'prop_sign_mandatory_left'
  | 'prop_sign_keep_right'
  | 'prop_sign_one_way'
  | 'prop_sign_no_entry'
  | 'prop_sign_no_trucks'
  | 'prop_sign_trucks_only'
  | 'prop_sign_no_parking'
  | 'prop_sign_speed_30'
  | 'prop_sign_speed_50'
  | 'prop_sign_speed_80'
  | 'prop_sign_speed_120'
  | 'prop_sign_parking'
  | 'prop_sign_pedestrian'
  | 'prop_sign_danger_roundabout'
  | 'prop_sign_danger_curve'
  | 'prop_sign_danger_work'
  | 'prop_sign_steep_uphill'
  | 'prop_sign_steep_downhill'
  // Grupo 5 — Viadutos, Rotundas, Baías & Pátios Rodoviários
  | 'prop_bridge_guardrail'
  | 'prop_roundabout_island'
  | 'prop_crosswalk_zebra'
  | 'prop_parking_pad_asphalt'
  | 'prop_parking_pad_concrete'
  | 'prop_parking_pad_hazard'
  | 'prop_parking_pad_clean'
  | 'prop_parking_lot_car'
  | 'prop_road_turnout_layby'
  | 'prop_road_turnout_parallel'
  | 'prop_road_turnout_perpendicular'
  | 'prop_road_turnout_diagonal'
  | 'prop_road_entry_access';

export const PROP_ASSET_KEYS: readonly PropAssetKey[] = [
  'prop_container_base',
  'prop_tree_deciduous_1',
  'prop_tree_deciduous_2',
  'prop_pine_alpine_1',
  'prop_pine_alpine_2',
  'prop_rock_outcrop',
  'prop_log_pile',
  'prop_wind_turbine_rotor',
  'prop_gas_canopy',
  'prop_gas_pump',
  'prop_price_sign',
  'prop_air_water',
  'prop_tree_jacaranda',
  'prop_tree_willow',
  'prop_tree_cherry',
  'prop_tree_palm',
  'prop_tree_cypress',
  'prop_garden_tree_base',
  'prop_garden_fountain_round',
  'prop_garden_fountain_octagonal',
  'prop_garden_playground_classic',
  'prop_garden_playground_mini',
  'prop_garden_flowerbed_roses',
  'prop_garden_flowerbed_lavender',
  'prop_garden_flowerbed_mixed_round',
  'prop_garden_flowerbed_sunflower',
  'prop_garden_flowerbed_parterre',
  'prop_garden_bench_wood',
  'prop_garden_bench_stone',
  'prop_garden_bench_picnic',
  'prop_ferry_ship',
  'prop_ferry_boarding_covered',
  'prop_ferry_boarding_gangway',
  'prop_ferry_ramp_heavy',
  'prop_ferry_ramp_double',
  'prop_ferry_staging_trucks',
  'prop_ferry_staging_mixed',
  'prop_mooring_bollard_single',
  'prop_mooring_bollard_single_alt',
  'prop_mooring_bollard_double',
  'prop_mooring_bollard_row',
  'prop_quay_fender_tires_strip',
  'prop_quay_fender_tires_cluster',
  'prop_quay_fender_rubber_block',
  'prop_pine_snow_1',
  'prop_pine_snow_2',
  'prop_desert_rock_cactus',
  'prop_desert_oasis_palms',
  'prop_crane',
  'prop_silo',
  'prop_wind_turbine_base',
  'prop_dock_wall',
  'prop_dock',
  'prop_exam_dock',
  'prop_wall_concrete',
  'prop_wall_brick',
  'prop_wall_stone',
  'prop_wall_whitewash',
  'prop_wall_iron_fence',
  'prop_wall_sound_barrier',
  'prop_wall_hedge',
  'prop_wall_wood_fence',
  'prop_wall_chain_fence',
  'prop_barrier_jersey_concrete',
  'prop_barrier_guardrail',
  'prop_barrier_water_red_white',
  'prop_barrier_hazard_striped',
  'prop_barrier_bollards',
  'prop_lamp_street',
  'prop_lamp_double',
  'prop_lamp_historic',
  'prop_lamp_solar',
  'prop_lamp_floodlight',
  'prop_traffic_light',
  'prop_hub_sign_pedestal',
  'prop_chemical_reactor',
  'prop_oil_pumpjack',
  'prop_sign_stop',
  'prop_sign_yield',
  'prop_sign_priority_road',
  'prop_sign_roundabout',
  'prop_sign_mandatory_straight',
  'prop_sign_mandatory_right',
  'prop_sign_mandatory_left',
  'prop_sign_keep_right',
  'prop_sign_one_way',
  'prop_sign_no_entry',
  'prop_sign_no_trucks',
  'prop_sign_trucks_only',
  'prop_sign_no_parking',
  'prop_sign_speed_30',
  'prop_sign_speed_50',
  'prop_sign_speed_80',
  'prop_sign_speed_120',
  'prop_sign_parking',
  'prop_sign_pedestrian',
  'prop_sign_danger_roundabout',
  'prop_sign_danger_curve',
  'prop_sign_danger_work',
  'prop_sign_steep_uphill',
  'prop_sign_steep_downhill',
  'prop_bridge_guardrail',
  'prop_roundabout_island',
  'prop_crosswalk_zebra',
  'prop_parking_pad_asphalt',
  'prop_parking_pad_concrete',
  'prop_parking_pad_hazard',
  'prop_parking_pad_clean',
  'prop_parking_lot_car',
  'prop_road_turnout_layby',
  'prop_road_turnout_parallel',
  'prop_road_turnout_perpendicular',
  'prop_road_turnout_diagonal',
  'prop_road_entry_access',
] as const;

export const STATIC_PROP_SOLID_KEYS: readonly PropAssetKey[] = [
  'prop_container_base',
  'prop_tree_deciduous_1',
  'prop_tree_deciduous_2',
  'prop_pine_alpine_1',
  'prop_pine_alpine_2',
  'prop_rock_outcrop',
  'prop_log_pile',
  'prop_gas_pump',
  'prop_price_sign',
  'prop_air_water',
  'prop_garden_tree_base',
  'prop_garden_fountain_round',
  'prop_garden_fountain_octagonal',
  'prop_garden_playground_classic',
  'prop_garden_playground_mini',
  'prop_garden_flowerbed_roses',
  'prop_garden_flowerbed_lavender',
  'prop_garden_flowerbed_mixed_round',
  'prop_garden_flowerbed_sunflower',
  'prop_garden_flowerbed_parterre',
  'prop_garden_bench_wood',
  'prop_garden_bench_stone',
  'prop_garden_bench_picnic',
  'prop_ferry_ship',
  'prop_ferry_boarding_covered',
  'prop_ferry_boarding_gangway',
  'prop_ferry_ramp_heavy',
  'prop_ferry_ramp_double',
  'prop_ferry_staging_trucks',
  'prop_ferry_staging_mixed',
  'prop_mooring_bollard_single',
  'prop_mooring_bollard_single_alt',
  'prop_mooring_bollard_double',
  'prop_mooring_bollard_row',
  'prop_quay_fender_tires_strip',
  'prop_quay_fender_tires_cluster',
  'prop_quay_fender_rubber_block',
  'prop_pine_snow_1',
  'prop_pine_snow_2',
  'prop_desert_rock_cactus',
  'prop_desert_oasis_palms',
  'prop_crane',
  'prop_silo',
  'prop_wind_turbine_base',
  'prop_dock_wall',
  'prop_wall_concrete',
  'prop_wall_brick',
  'prop_wall_stone',
  'prop_wall_whitewash',
  'prop_wall_iron_fence',
  'prop_wall_sound_barrier',
  'prop_wall_hedge',
  'prop_wall_wood_fence',
  'prop_wall_chain_fence',
  'prop_barrier_jersey_concrete',
  'prop_barrier_guardrail',
  'prop_barrier_water_red_white',
  'prop_barrier_hazard_striped',
  'prop_barrier_bollards',
  'prop_lamp_street',
  'prop_lamp_double',
  'prop_lamp_historic',
  'prop_lamp_solar',
  'prop_lamp_floodlight',
  'prop_hub_sign_pedestal',
  'prop_chemical_reactor',
  'prop_oil_pumpjack',
  'prop_sign_stop',
  'prop_sign_yield',
  'prop_sign_priority_road',
  'prop_sign_roundabout',
  'prop_sign_mandatory_straight',
  'prop_sign_mandatory_right',
  'prop_sign_mandatory_left',
  'prop_sign_keep_right',
  'prop_sign_one_way',
  'prop_sign_no_entry',
  'prop_sign_no_trucks',
  'prop_sign_trucks_only',
  'prop_sign_no_parking',
  'prop_sign_speed_30',
  'prop_sign_speed_50',
  'prop_sign_speed_80',
  'prop_sign_speed_120',
  'prop_sign_parking',
  'prop_sign_pedestrian',
  'prop_sign_danger_roundabout',
  'prop_sign_danger_curve',
  'prop_sign_danger_work',
  'prop_sign_steep_uphill',
  'prop_sign_steep_downhill',
  'prop_roundabout_island',
  'prop_crosswalk_zebra',
] as const;

export const STATIC_PROP_FLAT_KEYS: readonly PropAssetKey[] = [
  'prop_dock',
  'prop_exam_dock',
  'prop_parking_pad_asphalt',
  'prop_parking_pad_concrete',
  'prop_parking_pad_hazard',
  'prop_parking_pad_clean',
  'prop_parking_lot_car',
  'prop_road_turnout_layby',
  'prop_road_turnout_parallel',
  'prop_road_turnout_perpendicular',
  'prop_road_turnout_diagonal',
  'prop_road_entry_access',
] as const;

export type TrafficAssetKey =
  | 'traffic_car_compact'
  | 'traffic_car_sedan'
  | 'traffic_van_delivery'
  | 'traffic_truck_rigid'
  | 'traffic_police_car'
  | 'traffic_ambulance'
  | 'traffic_fire_truck'
  | 'traffic_tractor_cabover'
  | 'traffic_tractor_highway'
  | 'traffic_tractor_heavy';

export const TRAFFIC_ASSET_KEYS: readonly TrafficAssetKey[] = [
  'traffic_car_compact',
  'traffic_car_sedan',
  'traffic_van_delivery',
  'traffic_truck_rigid',
  'traffic_police_car',
  'traffic_ambulance',
  'traffic_fire_truck',
  'traffic_tractor_cabover',
  'traffic_tractor_highway',
  'traffic_tractor_heavy',
] as const;

export type VehiclePartAssetKey =
  | 'part_wheel_tire_topdown'
  | 'part_wheel_chains_overlay';

export type StaticTruckAssetKey =
  | 'static_truck_school_rigid_4x2'
  | 'static_truck_tipper_6x4'
  | 'static_truck_flatbed_crane_6x2'
  | 'static_truck_concrete_mixer_8x4'
  | 'static_truck_american_longnose_6x4';

export const STATIC_TRUCK_ASSET_KEYS: readonly StaticTruckAssetKey[] = [
  'static_truck_school_rigid_4x2',
  'static_truck_tipper_6x4',
  'static_truck_flatbed_crane_6x2',
  'static_truck_concrete_mixer_8x4',
  'static_truck_american_longnose_6x4',
] as const;

export type SpriteAssetKey =
  | TileAssetKey
  | TruckAssetKey
  | TrailerAssetKey
  | BuildingAssetKey
  | PropAssetKey
  | TrafficAssetKey
  | VehiclePartAssetKey
  | StaticTruckAssetKey;

export interface SpriteAssetEntry {
  key: SpriteAssetKey;
  url: string;
  category: 'tile' | 'truck' | 'trailer' | 'building' | 'prop' | 'traffic' | 'part';
  /** When true, preloaded in Tier-1 boot pack before the first interactive frame. */
  critical?: boolean;
}

/**
 * Manifest of all integrated 2D sprite/tile assets currently available on disk.
 * Add new entries here as each batch from `docs/TEXTURE_PROMPTS.md` is processed and placed
 * under `public/assets/sprites/`.
 */
export const AVAILABLE_SPRITES: readonly SpriteAssetEntry[] = [
  // Phase D1 — Seamless Surface Tiles (17/17 — 512×512 WebP, no chroma key)
  { key: 'tile_road_asphalt', url: '/assets/sprites/tiles/road_asphalt.webp', category: 'tile', critical: true },
  { key: 'tile_road_cobble', url: '/assets/sprites/tiles/road_cobble.webp', category: 'tile', critical: true },
  { key: 'tile_road_dirt', url: '/assets/sprites/tiles/road_dirt.webp', category: 'tile', critical: true },
  { key: 'tile_pad_concrete', url: '/assets/sprites/tiles/pad_concrete.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_grass', url: '/assets/sprites/tiles/terrain_grass.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_forest', url: '/assets/sprites/tiles/terrain_forest.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_sand', url: '/assets/sprites/tiles/terrain_sand.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_alpine_rock', url: '/assets/sprites/tiles/terrain_alpine_rock.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_alpine_summit', url: '/assets/sprites/tiles/terrain_alpine_summit.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_water', url: '/assets/sprites/tiles/terrain_water.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_city_garden', url: '/assets/sprites/tiles/terrain_city_garden.webp', category: 'tile', critical: true },
  // Deprecated legacy tile kept in manifest for backward compatibility, excluded from Tier-1 critical boot pack
  { key: 'tile_terrain_flower_garden', url: '/assets/sprites/tiles/terrain_flower_garden.webp', category: 'tile' },
  { key: 'tile_terrain_snow', url: '/assets/sprites/tiles/terrain_snow.webp', category: 'tile', critical: true },
  { key: 'tile_road_snow', url: '/assets/sprites/tiles/road_snow.webp', category: 'tile', critical: true },
  { key: 'tile_road_ice', url: '/assets/sprites/tiles/road_ice.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_desert_dunes', url: '/assets/sprites/tiles/terrain_desert_dunes.webp', category: 'tile', critical: true },
  { key: 'tile_terrain_desert_mesa', url: '/assets/sprites/tiles/terrain_desert_mesa.webp', category: 'tile', critical: true },
  { key: 'tile_bridge_deck_asphalt', url: '/assets/sprites/tiles/bridge_deck_asphalt.webp', category: 'tile' },
  // Grupo 6 — Biomas & Pincéis de Terreno (10/10 — 512×512 WebP seamless, Tier-2)
  { key: 'tile_terrain_water_shallow', url: '/assets/sprites/tiles/terrain_water_shallow.webp', category: 'tile' },
  { key: 'tile_terrain_forest_alpine', url: '/assets/sprites/tiles/terrain_forest_alpine.webp', category: 'tile' },
  { key: 'tile_terrain_forest_floor', url: '/assets/sprites/tiles/terrain_forest_floor.webp', category: 'tile' },
  { key: 'tile_terrain_meadow_lush', url: '/assets/sprites/tiles/terrain_meadow_lush.webp', category: 'tile' },
  { key: 'tile_terrain_farmland', url: '/assets/sprites/tiles/terrain_farmland.webp', category: 'tile' },
  { key: 'tile_terrain_wet_sand', url: '/assets/sprites/tiles/terrain_wet_sand.webp', category: 'tile' },
  { key: 'tile_terrain_coastal_cliff', url: '/assets/sprites/tiles/terrain_coastal_cliff.webp', category: 'tile' },
  { key: 'tile_terrain_tundra', url: '/assets/sprites/tiles/terrain_tundra.webp', category: 'tile' },
  { key: 'tile_terrain_savanna', url: '/assets/sprites/tiles/terrain_savanna.webp', category: 'tile' },
  { key: 'tile_pad_concrete_port', url: '/assets/sprites/tiles/pad_concrete_port.webp', category: 'tile' },

  // Phase D1 + v2.29 — Drivable Fleet Trucks (23/23 — 100% complete! RGBA WebP, facing UP / North)
  { key: 'truck_iveco_daily_4x2', url: '/assets/sprites/vehicles/trucks/iveco_daily_4x2.webp', category: 'truck', critical: true },
  { key: 'truck_scania_r_4x2', url: '/assets/sprites/vehicles/trucks/scania_r_4x2.webp', category: 'truck' },
  { key: 'truck_man_tgx_6x4', url: '/assets/sprites/vehicles/trucks/man_tgx_6x4.webp', category: 'truck' },
  { key: 'truck_volvo_fh_6x4', url: '/assets/sprites/vehicles/trucks/volvo_fh_6x4.webp', category: 'truck' },
  { key: 'truck_scania_r_8x4', url: '/assets/sprites/vehicles/trucks/scania_r_8x4.webp', category: 'truck' },
  { key: 'truck_volvo_fh16_8x4', url: '/assets/sprites/vehicles/trucks/volvo_fh16_8x4.webp', category: 'truck' },
  { key: 'truck_school_rigid_4x2', url: '/assets/sprites/vehicles/trucks/school_rigid_4x2.webp', category: 'truck' },
  { key: 'truck_tipper_6x4', url: '/assets/sprites/vehicles/trucks/tipper_6x4.webp', category: 'truck' },
  { key: 'truck_flatbed_crane_6x2', url: '/assets/sprites/vehicles/trucks/flatbed_crane_6x2.webp', category: 'truck' },
  { key: 'truck_concrete_mixer_8x4', url: '/assets/sprites/vehicles/trucks/concrete_mixer_8x4.webp', category: 'truck' },
  { key: 'truck_american_longnose_6x4', url: '/assets/sprites/vehicles/trucks/american_longnose_6x4.webp', category: 'truck' },
  { key: 'truck_mercedes_actros_4x2', url: '/assets/sprites/vehicles/trucks/mercedes_actros_4x2.webp', category: 'truck' },
  { key: 'truck_daf_xg_4x2', url: '/assets/sprites/vehicles/trucks/daf_xg_4x2.webp', category: 'truck' },
  { key: 'truck_renault_t_high_4x2', url: '/assets/sprites/vehicles/trucks/renault_t_high_4x2.webp', category: 'truck' },
  { key: 'truck_volvo_fh_aero_electric_4x2', url: '/assets/sprites/vehicles/trucks/volvo_fh_aero_electric_4x2.webp', category: 'truck' },
  { key: 'truck_iveco_sway_6x2', url: '/assets/sprites/vehicles/trucks/iveco_sway_6x2.webp', category: 'truck' },
  { key: 'truck_scania_s770_v8_6x4', url: '/assets/sprites/vehicles/trucks/scania_s770_v8_6x4.webp', category: 'truck' },
  { key: 'truck_freightliner_cascadia_6x4', url: '/assets/sprites/vehicles/trucks/freightliner_cascadia_6x4.webp', category: 'truck' },
  { key: 'truck_mack_anthem_6x4', url: '/assets/sprites/vehicles/trucks/mack_anthem_6x4.webp', category: 'truck' },
  { key: 'truck_kenworth_w900_6x4', url: '/assets/sprites/vehicles/trucks/kenworth_w900_6x4.webp', category: 'truck' },
  { key: 'truck_mercedes_arocs_8x4', url: '/assets/sprites/vehicles/trucks/mercedes_arocs_8x4.webp', category: 'truck' },
  { key: 'truck_tatra_phoenix_8x8', url: '/assets/sprites/vehicles/trucks/tatra_phoenix_8x8.webp', category: 'truck' },
  { key: 'truck_scania_torpedo_t730_6x4', url: '/assets/sprites/vehicles/trucks/scania_torpedo_t730_6x4.webp', category: 'truck' },

  // Phase D2 — Semi-Trailers (21/21 — 100% complete! RGBA WebP, facing UP / North)
  { key: 'trailer_standard', url: '/assets/sprites/vehicles/trailers/standard.webp', category: 'trailer', critical: true },
  { key: 'trailer_reefer', url: '/assets/sprites/vehicles/trailers/reefer.webp', category: 'trailer', critical: true },
  { key: 'trailer_container', url: '/assets/sprites/vehicles/trailers/container.webp', category: 'trailer', critical: true },
  { key: 'trailer_tanker_milk', url: '/assets/sprites/vehicles/trailers/tanker_milk.webp', category: 'trailer', critical: true },
  { key: 'trailer_long_cargo', url: '/assets/sprites/vehicles/trailers/long_cargo.webp', category: 'trailer', critical: true },
  { key: 'trailer_flatbed_heavy', url: '/assets/sprites/vehicles/trailers/flatbed_heavy.webp', category: 'trailer', critical: true },
  { key: 'trailer_timber', url: '/assets/sprites/vehicles/trailers/timber.webp', category: 'trailer', critical: true },
  { key: 'trailer_tanker_fuel', url: '/assets/sprites/vehicles/trailers/tanker_fuel.webp', category: 'trailer', critical: true },
  { key: 'trailer_bitrem_lead', url: '/assets/sprites/vehicles/trailers/bitrem_lead.webp', category: 'trailer', critical: true },
  { key: 'trailer_bitrem_pup', url: '/assets/sprites/vehicles/trailers/bitrem_pup.webp', category: 'trailer', critical: true },
  { key: 'trailer_bitrem_tanker_lead', url: '/assets/sprites/vehicles/trailers/bitrem_tanker_lead.webp', category: 'trailer', critical: true },
  { key: 'trailer_bitrem_tanker_pup', url: '/assets/sprites/vehicles/trailers/bitrem_tanker_pup.webp', category: 'trailer', critical: true },
  { key: 'trailer_fragile_glass', url: '/assets/sprites/vehicles/trailers/fragile_glass.webp', category: 'trailer', critical: true },
  { key: 'trailer_tanker_hazmat', url: '/assets/sprites/vehicles/trailers/tanker_hazmat.webp', category: 'trailer', critical: true },
  { key: 'trailer_tanker_chemical', url: '/assets/sprites/vehicles/trailers/tanker_chemical.webp', category: 'trailer' },
  { key: 'trailer_tanker_crude', url: '/assets/sprites/vehicles/trailers/tanker_crude.webp', category: 'trailer' },
  { key: 'trailer_flatbed_pipes', url: '/assets/sprites/vehicles/trailers/flatbed_pipes.webp', category: 'trailer' },
  { key: 'trailer_silo_bulk', url: '/assets/sprites/vehicles/trailers/silo_bulk.webp', category: 'trailer' },
  { key: 'trailer_container_hazmat', url: '/assets/sprites/vehicles/trailers/container_hazmat.webp', category: 'trailer' },
  { key: 'trailer_livestock_cattle', url: '/assets/sprites/vehicles/trailers/livestock_cattle.webp', category: 'trailer' },
  { key: 'trailer_livestock_equine', url: '/assets/sprites/vehicles/trailers/livestock_equine.webp', category: 'trailer' },

  // Phase D3.1 — Building Roofs & City/Civic Architecture (22/22 — RGBA WebP, top-down 90°)
  { key: 'building_warehouse_big', url: '/assets/sprites/buildings/warehouse_big.webp', category: 'building', critical: true },
  { key: 'building_warehouse_docks', url: '/assets/sprites/buildings/warehouse_docks.webp', category: 'building', critical: true },
  { key: 'building_shed', url: '/assets/sprites/buildings/shed.webp', category: 'building', critical: true },
  { key: 'building_garage', url: '/assets/sprites/buildings/garage.webp', category: 'building', critical: true },
  { key: 'building_warehouse', url: '/assets/sprites/buildings/warehouse.webp', category: 'building', critical: true },
  { key: 'building_gabled', url: '/assets/sprites/buildings/gabled.webp', category: 'building' },
  { key: 'building_church', url: '/assets/sprites/buildings/church.webp', category: 'building' },
  { key: 'building_convenience_store', url: '/assets/sprites/buildings/convenience_store.webp', category: 'building', critical: true },
  { key: 'building_restaurant', url: '/assets/sprites/buildings/restaurant.webp', category: 'building', critical: true },
  { key: 'building_fuel_kiosk', url: '/assets/sprites/buildings/fuel_kiosk.webp', category: 'building', critical: true },
  { key: 'building_house_traditional', url: '/assets/sprites/buildings/house_traditional.webp', category: 'building', critical: true },
  { key: 'building_house_townhouse', url: '/assets/sprites/buildings/house_townhouse.webp', category: 'building', critical: true },
  { key: 'building_villa_classic', url: '/assets/sprites/buildings/villa_classic.webp', category: 'building' },
  { key: 'building_villa_modern', url: '/assets/sprites/buildings/villa_modern.webp', category: 'building' },
  { key: 'building_apartment_block', url: '/assets/sprites/buildings/apartment_block.webp', category: 'building', critical: true },
  { key: 'building_apartment_modern', url: '/assets/sprites/buildings/apartment_modern.webp', category: 'building', critical: true },
  { key: 'building_fire_station', url: '/assets/sprites/buildings/fire_station.webp', category: 'building', critical: true },
  { key: 'building_police_station', url: '/assets/sprites/buildings/police_station.webp', category: 'building', critical: true },
  { key: 'building_hospital', url: '/assets/sprites/buildings/hospital.webp', category: 'building', critical: true },
  { key: 'building_school', url: '/assets/sprites/buildings/school.webp', category: 'building' },
  { key: 'building_supermarket', url: '/assets/sprites/buildings/supermarket.webp', category: 'building', critical: true },
  { key: 'building_town_hall', url: '/assets/sprites/buildings/town_hall.webp', category: 'building', critical: true },
  // Phase D3.3 — Expanded City, Plazas, Monuments, Waterfront Dock & Rural Farms (15/15 — RGBA WebP)
  { key: 'building_house_urban_corner', url: '/assets/sprites/buildings/house_urban_corner.webp', category: 'building', critical: true },
  { key: 'building_house_duplex', url: '/assets/sprites/buildings/house_duplex.webp', category: 'building' },
  { key: 'building_apartment_2f', url: '/assets/sprites/buildings/apartment_2f.webp', category: 'building' },
  { key: 'building_apartment_4f', url: '/assets/sprites/buildings/apartment_4f.webp', category: 'building', critical: true },
  { key: 'building_apartment_10f', url: '/assets/sprites/buildings/apartment_10f.webp', category: 'building', critical: true },
  { key: 'building_hypermarket', url: '/assets/sprites/buildings/hypermarket.webp', category: 'building' },
  { key: 'building_esplanade', url: '/assets/sprites/buildings/esplanade.webp', category: 'building' },
  { key: 'building_plaza_statue', url: '/assets/sprites/buildings/plaza_statue.webp', category: 'building' },
  { key: 'building_monument', url: '/assets/sprites/buildings/monument.webp', category: 'building' },
  { key: 'building_sea_pier', url: '/assets/sprites/buildings/sea_pier.webp', category: 'building' },
  { key: 'building_farmhouse', url: '/assets/sprites/buildings/farmhouse.webp', category: 'building' },
  { key: 'building_farm_pasture', url: '/assets/sprites/buildings/farm_pasture.webp', category: 'building' },
  { key: 'building_farm_crops', url: '/assets/sprites/buildings/farm_crops.webp', category: 'building' },
  { key: 'building_crop_field', url: '/assets/sprites/buildings/crop_field.webp', category: 'building' },
  { key: 'building_crop_wheat', url: '/assets/sprites/buildings/crop_wheat.webp', category: 'building' },
  { key: 'building_driving_school', url: '/assets/sprites/buildings/driving_school.webp', category: 'building' },
  { key: 'building_hub_hq_harbor', url: '/assets/sprites/buildings/hub_hq_harbor.webp', category: 'building', critical: true },
  { key: 'building_hub_hq_shipyard', url: '/assets/sprites/buildings/hub_hq_shipyard.webp', category: 'building' },
  { key: 'building_hub_hq_industrial', url: '/assets/sprites/buildings/hub_hq_industrial.webp', category: 'building' },
  { key: 'building_hub_hq_historic', url: '/assets/sprites/buildings/hub_hq_historic.webp', category: 'building' },
  { key: 'building_hub_hq_serra', url: '/assets/sprites/buildings/hub_hq_serra.webp', category: 'building' },
  // v2.29 — 5 Distinct Truck Dealerships (Stands)
  { key: 'building_dealership_euro', url: '/assets/sprites/buildings/dealership_euro.webp', category: 'building' },
  { key: 'building_dealership_nordic', url: '/assets/sprites/buildings/dealership_nordic.webp', category: 'building' },
  { key: 'building_dealership_american', url: '/assets/sprites/buildings/dealership_american.webp', category: 'building' },
  { key: 'building_dealership_heavy', url: '/assets/sprites/buildings/dealership_heavy.webp', category: 'building' },
  { key: 'building_dealership_custom', url: '/assets/sprites/buildings/dealership_custom.webp', category: 'building' },
  { key: 'building_port_office', url: '/assets/sprites/buildings/port_office.webp', category: 'building' },
  { key: 'building_arctic_outpost', url: '/assets/sprites/buildings/arctic_outpost.webp', category: 'building' },
  { key: 'building_desert_outpost', url: '/assets/sprites/buildings/desert_outpost.webp', category: 'building' },
  // Downtown Metropolitano — NY Skyscrapers, Offices, Apartments & Library (9/9 — RGBA WebP)
  { key: 'building_skyscraper_glass', url: '/assets/sprites/buildings/skyscraper_glass.webp', category: 'building' },
  { key: 'building_skyscraper_artdeco', url: '/assets/sprites/buildings/skyscraper_artdeco.webp', category: 'building' },
  { key: 'building_skyscraper_twin', url: '/assets/sprites/buildings/skyscraper_twin.webp', category: 'building' },
  { key: 'building_skyscraper_helipad', url: '/assets/sprites/buildings/skyscraper_helipad.webp', category: 'building' },
  { key: 'building_downtown_office_midrise', url: '/assets/sprites/buildings/downtown_office_midrise.webp', category: 'building' },
  { key: 'building_downtown_commercial_block', url: '/assets/sprites/buildings/downtown_commercial_block.webp', category: 'building' },
  { key: 'building_downtown_apartments_2', url: '/assets/sprites/buildings/downtown_apartments_2.webp', category: 'building' },
  { key: 'building_downtown_office_modern', url: '/assets/sprites/buildings/downtown_office_modern.webp', category: 'building' },
  { key: 'building_downtown_library', url: '/assets/sprites/buildings/downtown_library.webp', category: 'building' },
  { key: 'building_archway', url: '/assets/sprites/buildings/archway.webp', category: 'building' },
  { key: 'building_hub_hq_quarry', url: '/assets/sprites/buildings/hub_hq_quarry.webp', category: 'building' },
  { key: 'building_hub_hq_floresta', url: '/assets/sprites/buildings/hub_hq_floresta.webp', category: 'building' },
  { key: 'building_hub_hq_planalto', url: '/assets/sprites/buildings/hub_hq_planalto.webp', category: 'building' },
  { key: 'building_hub_hq_chemical', url: '/assets/sprites/buildings/hub_hq_chemical.webp', category: 'building' },
  { key: 'building_hub_hq_oilfield', url: '/assets/sprites/buildings/hub_hq_oilfield.webp', category: 'building' },
  { key: 'building_hub_hq_east_cove', url: '/assets/sprites/buildings/hub_hq_east_cove.webp', category: 'building' },
  { key: 'building_hub_hq_ribeira', url: '/assets/sprites/buildings/hub_hq_ribeira.webp', category: 'building' },
  { key: 'building_hub_hq_savana_rancho', url: '/assets/sprites/buildings/hub_hq_savana_rancho.webp', category: 'building' },
  { key: 'building_hub_hq_savana_reserva', url: '/assets/sprites/buildings/hub_hq_savana_reserva.webp', category: 'building' },

  // Phase D3.2 — Containers, Vegetation, Rocks & Industrial/Service Station Props (12/12 — RGBA WebP)
  { key: 'prop_container_base', url: '/assets/sprites/props/container_base.webp', category: 'prop', critical: true },
  { key: 'prop_tree_deciduous_1', url: '/assets/sprites/props/tree_deciduous_1.webp', category: 'prop', critical: true },
  { key: 'prop_tree_deciduous_2', url: '/assets/sprites/props/tree_deciduous_2.webp', category: 'prop', critical: true },
  { key: 'prop_pine_alpine_1', url: '/assets/sprites/props/pine_alpine_1.webp', category: 'prop' },
  { key: 'prop_pine_alpine_2', url: '/assets/sprites/props/pine_alpine_2.webp', category: 'prop' },
  { key: 'prop_rock_outcrop', url: '/assets/sprites/props/rock_outcrop.webp', category: 'prop' },
  { key: 'prop_log_pile', url: '/assets/sprites/props/log_pile.webp', category: 'prop' },
  { key: 'prop_wind_turbine_rotor', url: '/assets/sprites/props/wind_turbine_rotor.webp', category: 'prop' },
  { key: 'prop_gas_canopy', url: '/assets/sprites/props/gas_canopy.webp', category: 'prop', critical: true },
  { key: 'prop_gas_pump', url: '/assets/sprites/props/gas_pump.webp', category: 'prop', critical: true },
  { key: 'prop_price_sign', url: '/assets/sprites/props/price_sign.webp', category: 'prop', critical: true },
  { key: 'prop_air_water', url: '/assets/sprites/props/air_water.webp', category: 'prop', critical: true },

  // Jardim & Parque Urbano Props (18/18 — RGBA WebP)
  { key: 'prop_tree_jacaranda', url: '/assets/sprites/props/tree_jacaranda.webp', category: 'prop' },
  { key: 'prop_tree_willow', url: '/assets/sprites/props/tree_willow.webp', category: 'prop' },
  { key: 'prop_tree_cherry', url: '/assets/sprites/props/tree_cherry.webp', category: 'prop' },
  { key: 'prop_tree_palm', url: '/assets/sprites/props/tree_palm.webp', category: 'prop' },
  { key: 'prop_tree_cypress', url: '/assets/sprites/props/tree_cypress.webp', category: 'prop' },
  { key: 'prop_garden_tree_base', url: '/assets/sprites/props/garden_tree_base.webp', category: 'prop' },
  { key: 'prop_garden_fountain_round', url: '/assets/sprites/props/garden_fountain_round.webp', category: 'prop' },
  { key: 'prop_garden_fountain_octagonal', url: '/assets/sprites/props/garden_fountain_octagonal.webp', category: 'prop' },
  { key: 'prop_garden_playground_classic', url: '/assets/sprites/props/garden_playground_classic.webp', category: 'prop' },
  { key: 'prop_garden_playground_mini', url: '/assets/sprites/props/garden_playground_mini.webp', category: 'prop' },
  { key: 'prop_garden_flowerbed_roses', url: '/assets/sprites/props/garden_flowerbed_roses.webp', category: 'prop' },
  { key: 'prop_garden_flowerbed_lavender', url: '/assets/sprites/props/garden_flowerbed_lavender.webp', category: 'prop' },
  { key: 'prop_garden_flowerbed_mixed_round', url: '/assets/sprites/props/garden_flowerbed_mixed_round.webp', category: 'prop' },
  { key: 'prop_garden_flowerbed_sunflower', url: '/assets/sprites/props/garden_flowerbed_sunflower.webp', category: 'prop' },
  { key: 'prop_garden_flowerbed_parterre', url: '/assets/sprites/props/garden_flowerbed_parterre.webp', category: 'prop' },
  { key: 'prop_garden_bench_wood', url: '/assets/sprites/props/garden_bench_wood.webp', category: 'prop' },
  { key: 'prop_garden_bench_stone', url: '/assets/sprites/props/garden_bench_stone.webp', category: 'prop' },
  { key: 'prop_garden_bench_picnic', url: '/assets/sprites/props/garden_bench_picnic.webp', category: 'prop' },

  // Porto & Terminal Ferry Props (14/14 — RGBA WebP)
  { key: 'prop_ferry_ship', url: '/assets/sprites/props/ferry_ship.webp', category: 'prop' },
  { key: 'prop_ferry_boarding_covered', url: '/assets/sprites/props/ferry_boarding_covered.webp', category: 'prop' },
  { key: 'prop_ferry_boarding_gangway', url: '/assets/sprites/props/ferry_boarding_gangway.webp', category: 'prop' },
  { key: 'prop_ferry_ramp_heavy', url: '/assets/sprites/props/ferry_ramp_heavy.webp', category: 'prop' },
  { key: 'prop_ferry_ramp_double', url: '/assets/sprites/props/ferry_ramp_double.webp', category: 'prop' },
  { key: 'prop_ferry_staging_trucks', url: '/assets/sprites/props/ferry_staging_trucks.webp', category: 'prop' },
  { key: 'prop_ferry_staging_mixed', url: '/assets/sprites/props/ferry_staging_mixed.webp', category: 'prop' },
  { key: 'prop_mooring_bollard_single', url: '/assets/sprites/props/mooring_bollard_single.webp', category: 'prop' },
  { key: 'prop_mooring_bollard_single_alt', url: '/assets/sprites/props/mooring_bollard_single_alt.webp', category: 'prop' },
  { key: 'prop_mooring_bollard_double', url: '/assets/sprites/props/mooring_bollard_double.webp', category: 'prop' },
  { key: 'prop_mooring_bollard_row', url: '/assets/sprites/props/mooring_bollard_row.webp', category: 'prop' },
  { key: 'prop_quay_fender_tires_strip', url: '/assets/sprites/props/quay_fender_tires_strip.webp', category: 'prop' },
  { key: 'prop_quay_fender_tires_cluster', url: '/assets/sprites/props/quay_fender_tires_cluster.webp', category: 'prop' },
  { key: 'prop_quay_fender_rubber_block', url: '/assets/sprites/props/quay_fender_rubber_block.webp', category: 'prop' },

  // Biomas Neve & Deserto Props (4/4 — RGBA WebP)
  { key: 'prop_pine_snow_1', url: '/assets/sprites/props/pine_snow_1.webp', category: 'prop' },
  { key: 'prop_pine_snow_2', url: '/assets/sprites/props/pine_snow_2.webp', category: 'prop' },
  { key: 'prop_desert_rock_cactus', url: '/assets/sprites/props/desert_rock_cactus.webp', category: 'prop' },
  { key: 'prop_desert_oasis_palms', url: '/assets/sprites/props/desert_oasis_palms.webp', category: 'prop' },

  // Estruturas Industriais, Portuárias & Docas (8/8 — RGBA WebP)
  { key: 'prop_crane', url: '/assets/sprites/props/crane.webp', category: 'prop' },
  { key: 'prop_silo', url: '/assets/sprites/props/silo.webp', category: 'prop' },
  { key: 'prop_chemical_reactor', url: '/assets/sprites/props/chemical_reactor.webp', category: 'prop' },
  { key: 'prop_oil_pumpjack', url: '/assets/sprites/props/oil_pumpjack.webp', category: 'prop' },
  { key: 'prop_wind_turbine_base', url: '/assets/sprites/props/wind_turbine_base.webp', category: 'prop' },
  { key: 'prop_dock_wall', url: '/assets/sprites/props/dock_wall.webp', category: 'prop' },
  { key: 'prop_dock', url: '/assets/sprites/props/dock.webp', category: 'prop' },
  { key: 'prop_exam_dock', url: '/assets/sprites/props/exam_dock.webp', category: 'prop' },

  // Muros & Vedações (9/9 — RGBA WebP)
  { key: 'prop_wall_concrete', url: '/assets/sprites/props/wall_concrete.webp', category: 'prop' },
  { key: 'prop_wall_brick', url: '/assets/sprites/props/wall_brick.webp', category: 'prop' },
  { key: 'prop_wall_stone', url: '/assets/sprites/props/wall_stone.webp', category: 'prop' },
  { key: 'prop_wall_whitewash', url: '/assets/sprites/props/wall_whitewash.webp', category: 'prop' },
  { key: 'prop_wall_iron_fence', url: '/assets/sprites/props/wall_iron_fence.webp', category: 'prop' },
  { key: 'prop_wall_sound_barrier', url: '/assets/sprites/props/wall_sound_barrier.webp', category: 'prop' },
  { key: 'prop_wall_hedge', url: '/assets/sprites/props/wall_hedge.webp', category: 'prop' },
  { key: 'prop_wall_wood_fence', url: '/assets/sprites/props/wall_wood_fence.webp', category: 'prop' },
  { key: 'prop_wall_chain_fence', url: '/assets/sprites/props/wall_chain_fence.webp', category: 'prop' },

  // Barreiras Rodoviárias (5/5 — RGBA WebP)
  { key: 'prop_barrier_jersey_concrete', url: '/assets/sprites/props/barrier_jersey_concrete.webp', category: 'prop' },
  { key: 'prop_barrier_guardrail', url: '/assets/sprites/props/barrier_guardrail.webp', category: 'prop' },
  { key: 'prop_barrier_water_red_white', url: '/assets/sprites/props/barrier_water_red_white.webp', category: 'prop' },
  { key: 'prop_barrier_hazard_striped', url: '/assets/sprites/props/barrier_hazard_striped.webp', category: 'prop' },
  { key: 'prop_barrier_bollards', url: '/assets/sprites/props/barrier_bollards.webp', category: 'prop' },

  // Iluminação, Semáforos & Plintos (7/7 — RGBA WebP)
  { key: 'prop_lamp_street', url: '/assets/sprites/props/lamp_street.webp', category: 'prop' },
  { key: 'prop_lamp_double', url: '/assets/sprites/props/lamp_double.webp', category: 'prop' },
  { key: 'prop_lamp_historic', url: '/assets/sprites/props/lamp_historic.webp', category: 'prop' },
  { key: 'prop_lamp_solar', url: '/assets/sprites/props/lamp_solar.webp', category: 'prop' },
  { key: 'prop_lamp_floodlight', url: '/assets/sprites/props/lamp_floodlight.webp', category: 'prop' },
  { key: 'prop_traffic_light', url: '/assets/sprites/props/traffic_light.webp', category: 'prop' },
  { key: 'prop_hub_sign_pedestal', url: '/assets/sprites/props/hub_sign_pedestal.webp', category: 'prop' },

  // Sinais de Trânsito Europeus (24/24 — RGBA WebP, vista ortográfica 1:1)
  { key: 'prop_sign_stop', url: '/assets/sprites/props/signs/sign_stop.webp', category: 'prop' },
  { key: 'prop_sign_yield', url: '/assets/sprites/props/signs/sign_yield.webp', category: 'prop' },
  { key: 'prop_sign_priority_road', url: '/assets/sprites/props/signs/sign_priority_road.webp', category: 'prop' },
  { key: 'prop_sign_roundabout', url: '/assets/sprites/props/signs/sign_roundabout.webp', category: 'prop' },
  { key: 'prop_sign_mandatory_straight', url: '/assets/sprites/props/signs/sign_mandatory_straight.webp', category: 'prop' },
  { key: 'prop_sign_mandatory_right', url: '/assets/sprites/props/signs/sign_mandatory_right.webp', category: 'prop' },
  { key: 'prop_sign_mandatory_left', url: '/assets/sprites/props/signs/sign_mandatory_left.webp', category: 'prop' },
  { key: 'prop_sign_keep_right', url: '/assets/sprites/props/signs/sign_keep_right.webp', category: 'prop' },
  { key: 'prop_sign_one_way', url: '/assets/sprites/props/signs/sign_one_way.webp', category: 'prop' },
  { key: 'prop_sign_no_entry', url: '/assets/sprites/props/signs/sign_no_entry.webp', category: 'prop' },
  { key: 'prop_sign_no_trucks', url: '/assets/sprites/props/signs/sign_no_trucks.webp', category: 'prop' },
  { key: 'prop_sign_trucks_only', url: '/assets/sprites/props/signs/sign_trucks_only.webp', category: 'prop' },
  { key: 'prop_sign_no_parking', url: '/assets/sprites/props/signs/sign_no_parking.webp', category: 'prop' },
  { key: 'prop_sign_speed_30', url: '/assets/sprites/props/signs/sign_speed_30.webp', category: 'prop' },
  { key: 'prop_sign_speed_50', url: '/assets/sprites/props/signs/sign_speed_50.webp', category: 'prop' },
  { key: 'prop_sign_speed_80', url: '/assets/sprites/props/signs/sign_speed_80.webp', category: 'prop' },
  { key: 'prop_sign_speed_120', url: '/assets/sprites/props/signs/sign_speed_120.webp', category: 'prop' },
  { key: 'prop_sign_parking', url: '/assets/sprites/props/signs/sign_parking.webp', category: 'prop' },
  { key: 'prop_sign_pedestrian', url: '/assets/sprites/props/signs/sign_pedestrian.webp', category: 'prop' },
  { key: 'prop_sign_danger_roundabout', url: '/assets/sprites/props/signs/sign_danger_roundabout.webp', category: 'prop' },
  { key: 'prop_sign_danger_curve', url: '/assets/sprites/props/signs/sign_danger_curve.webp', category: 'prop' },
  { key: 'prop_sign_danger_work', url: '/assets/sprites/props/signs/sign_danger_work.webp', category: 'prop' },
  { key: 'prop_sign_steep_uphill', url: '/assets/sprites/props/signs/sign_steep_uphill.webp', category: 'prop' },
  { key: 'prop_sign_steep_downhill', url: '/assets/sprites/props/signs/sign_steep_downhill.webp', category: 'prop' },

  // Grupo 5 — Viadutos, Rotundas, Baías & Pátios Rodoviários (13/13 props + 1 tile)
  { key: 'prop_bridge_guardrail', url: '/assets/sprites/props/bridge_guardrail.webp', category: 'prop' },
  { key: 'prop_roundabout_island', url: '/assets/sprites/props/roundabout_island.webp', category: 'prop' },
  { key: 'prop_crosswalk_zebra', url: '/assets/sprites/props/crosswalk_zebra.webp', category: 'prop' },
  { key: 'prop_parking_pad_asphalt', url: '/assets/sprites/props/parking_pad_asphalt.webp', category: 'prop' },
  { key: 'prop_parking_pad_concrete', url: '/assets/sprites/props/parking_pad_concrete.webp', category: 'prop' },
  { key: 'prop_parking_pad_hazard', url: '/assets/sprites/props/parking_pad_hazard.webp', category: 'prop' },
  { key: 'prop_parking_pad_clean', url: '/assets/sprites/props/parking_pad_clean.webp', category: 'prop' },
  { key: 'prop_parking_lot_car', url: '/assets/sprites/props/parking_lot_car.webp', category: 'prop' },
  { key: 'prop_road_turnout_layby', url: '/assets/sprites/props/road_turnout_layby.webp', category: 'prop' },
  { key: 'prop_road_turnout_parallel', url: '/assets/sprites/props/road_turnout_parallel.webp', category: 'prop' },
  { key: 'prop_road_turnout_perpendicular', url: '/assets/sprites/props/road_turnout_perpendicular.webp', category: 'prop' },
  { key: 'prop_road_turnout_diagonal', url: '/assets/sprites/props/road_turnout_diagonal.webp', category: 'prop' },
  { key: 'prop_road_entry_access', url: '/assets/sprites/props/road_entry_access.webp', category: 'prop' },

  // Phase D4 — AI Traffic Vehicles (Neutral RGBA WebPs facing UP / North for GPU tinting)
  { key: 'traffic_car_compact', url: '/assets/sprites/vehicles/traffic/car_compact.webp', category: 'traffic', critical: true },
  { key: 'traffic_car_sedan', url: '/assets/sprites/vehicles/traffic/car_sedan.webp', category: 'traffic', critical: true },
  { key: 'traffic_van_delivery', url: '/assets/sprites/vehicles/traffic/van_delivery.webp', category: 'traffic', critical: true },
  { key: 'traffic_truck_rigid', url: '/assets/sprites/vehicles/traffic/truck_rigid.webp', category: 'traffic', critical: true },
  { key: 'traffic_police_car', url: '/assets/sprites/vehicles/traffic/police_car.webp', category: 'traffic' },
  { key: 'traffic_ambulance', url: '/assets/sprites/vehicles/traffic/ambulance.webp', category: 'traffic' },
  { key: 'traffic_fire_truck', url: '/assets/sprites/vehicles/traffic/fire_truck.webp', category: 'traffic' },
  { key: 'traffic_tractor_cabover', url: '/assets/sprites/vehicles/traffic/tractor_cabover.webp', category: 'traffic' },
  { key: 'traffic_tractor_highway', url: '/assets/sprites/vehicles/traffic/tractor_highway.webp', category: 'traffic' },
  { key: 'traffic_tractor_heavy', url: '/assets/sprites/vehicles/traffic/tractor_heavy.webp', category: 'traffic' },

  // Grupo 7 — Dynamic Truck Wheel & Snow-Chain Details (Tier-2 streaming with vector fallback)
  { key: 'part_wheel_tire_topdown', url: '/assets/sprites/vehicles/parts/wheel_tire_topdown.webp', category: 'part' },
  { key: 'part_wheel_chains_overlay', url: '/assets/sprites/vehicles/parts/wheel_chains_overlay.webp', category: 'part' },

  // Driving School Specialized Trucks (RGBA WebP, facing UP / North — ready for future driving)
  { key: 'static_truck_school_rigid_4x2', url: '/assets/sprites/vehicles/trucks/school_rigid_4x2.webp', category: 'truck' },
  { key: 'static_truck_tipper_6x4', url: '/assets/sprites/vehicles/trucks/tipper_6x4.webp', category: 'truck' },
  { key: 'static_truck_flatbed_crane_6x2', url: '/assets/sprites/vehicles/trucks/flatbed_crane_6x2.webp', category: 'truck' },
  { key: 'static_truck_concrete_mixer_8x4', url: '/assets/sprites/vehicles/trucks/concrete_mixer_8x4.webp', category: 'truck' },
  { key: 'static_truck_american_longnose_6x4', url: '/assets/sprites/vehicles/trucks/american_longnose_6x4.webp', category: 'truck' },
] as const;

/**
 * Tier-1 Critical Boot Sprite Pack:
 * Derived directly from `critical: true` tags on `AVAILABLE_SPRITES` so the boot set never
 * drifts from active catalog entries. Loaded before frame 1 around the starting harbor/city;
 * all remaining sprites (~120 files) stream in Tier 2 asynchronously right after boot.
 */
const BASE_CRITICAL_SPRITE_KEYS: readonly SpriteAssetKey[] = AVAILABLE_SPRITES
  .filter((entry) => entry.critical)
  .map((entry) => entry.key);

export function getCriticalSpriteSet(activeTruckType?: TruckType): Set<SpriteAssetKey> {
  const set = new Set<SpriteAssetKey>(BASE_CRITICAL_SPRITE_KEYS);
  if (activeTruckType) {
    set.add(`truck_${activeTruckType}`);
  }
  return set;
}

/**
 * Manifest of processed UI side-view illustrations for trucks (`public/assets/sprites/vehicles/trucks/menu/`).
 * All 23/23 drivable trucks have dedicated side-view profiles (100% complete).
 */
export const TRUCK_SIDEVIEW_SPRITES: Record<TruckType, string> = {
  iveco_daily_4x2: '/assets/sprites/vehicles/trucks/menu/iveco_daily_4x2_sideview.webp',
  scania_r_4x2: '/assets/sprites/vehicles/trucks/menu/scania_r_4x2_sideview.webp',
  man_tgx_6x4: '/assets/sprites/vehicles/trucks/menu/man_tgx_6x4_sideview.webp',
  volvo_fh_6x4: '/assets/sprites/vehicles/trucks/menu/volvo_fh_6x4_sideview.webp',
  scania_r_8x4: '/assets/sprites/vehicles/trucks/menu/scania_r_8x4_sideview.webp',
  volvo_fh16_8x4: '/assets/sprites/vehicles/trucks/menu/volvo_fh16_8x4_sideview.webp',
  school_rigid_4x2: '/assets/sprites/vehicles/trucks/menu/school_rigid_4x2_sideview.webp',
  tipper_6x4: '/assets/sprites/vehicles/trucks/menu/tipper_6x4_sideview.webp',
  flatbed_crane_6x2: '/assets/sprites/vehicles/trucks/menu/flatbed_crane_6x2_sideview.webp',
  concrete_mixer_8x4: '/assets/sprites/vehicles/trucks/menu/concrete_mixer_8x4_sideview.webp',
  american_longnose_6x4: '/assets/sprites/vehicles/trucks/menu/american_longnose_6x4_sideview.webp',
  mercedes_actros_4x2: '/assets/sprites/vehicles/trucks/menu/mercedes_actros_4x2_sideview.webp',
  daf_xg_4x2: '/assets/sprites/vehicles/trucks/menu/daf_xg_4x2_sideview.webp',
  renault_t_high_4x2: '/assets/sprites/vehicles/trucks/menu/renault_t_high_4x2_sideview.webp',
  volvo_fh_aero_electric_4x2: '/assets/sprites/vehicles/trucks/menu/volvo_fh_aero_electric_4x2_sideview.webp',
  iveco_sway_6x2: '/assets/sprites/vehicles/trucks/menu/iveco_sway_6x2_sideview.webp',
  scania_s770_v8_6x4: '/assets/sprites/vehicles/trucks/menu/scania_s770_v8_6x4_sideview.webp',
  freightliner_cascadia_6x4: '/assets/sprites/vehicles/trucks/menu/freightliner_cascadia_6x4_sideview.webp',
  mack_anthem_6x4: '/assets/sprites/vehicles/trucks/menu/mack_anthem_6x4_sideview.webp',
  kenworth_w900_6x4: '/assets/sprites/vehicles/trucks/menu/kenworth_w900_6x4_sideview.webp',
  mercedes_arocs_8x4: '/assets/sprites/vehicles/trucks/menu/mercedes_arocs_8x4_sideview.webp',
  tatra_phoenix_8x8: '/assets/sprites/vehicles/trucks/menu/tatra_phoenix_8x8_sideview.webp',
  scania_torpedo_t730_6x4: '/assets/sprites/vehicles/trucks/menu/scania_torpedo_t730_6x4_sideview.webp',
};

/**
 * Manifest of processed UI side-view illustrations for all 14 semi-trailers & tankers (Phase D5.2.1).
 */
export const TRAILER_SIDEVIEW_SPRITES: Record<TrailerType, string> = {
  standard: '/assets/sprites/vehicles/trailers/menu/standard_sideview.webp',
  reefer: '/assets/sprites/vehicles/trailers/menu/reefer_sideview.webp',
  container: '/assets/sprites/vehicles/trailers/menu/container_sideview.webp',
  tanker_milk: '/assets/sprites/vehicles/trailers/menu/tanker_milk_sideview.webp',
  long_cargo: '/assets/sprites/vehicles/trailers/menu/long_cargo_sideview.webp',
  flatbed_heavy: '/assets/sprites/vehicles/trailers/menu/flatbed_heavy_sideview.webp',
  timber: '/assets/sprites/vehicles/trailers/menu/timber_sideview.webp',
  tanker_fuel: '/assets/sprites/vehicles/trailers/menu/tanker_fuel_sideview.webp',
  bitrem_lead: '/assets/sprites/vehicles/trailers/menu/bitrem_lead_sideview.webp',
  bitrem_pup: '/assets/sprites/vehicles/trailers/menu/bitrem_pup_sideview.webp',
  bitrem_tanker_lead: '/assets/sprites/vehicles/trailers/menu/bitrem_tanker_lead_sideview.webp',
  bitrem_tanker_pup: '/assets/sprites/vehicles/trailers/menu/bitrem_tanker_pup_sideview.webp',
  fragile_glass: '/assets/sprites/vehicles/trailers/menu/fragile_glass_sideview.webp',
  tanker_hazmat: '/assets/sprites/vehicles/trailers/menu/tanker_hazmat_sideview.webp',
  tanker_chemical: '/assets/sprites/vehicles/trailers/menu/tanker_hazmat_sideview.webp',
  tanker_crude: '/assets/sprites/vehicles/trailers/menu/tanker_fuel_sideview.webp',
  flatbed_pipes: '/assets/sprites/vehicles/trailers/menu/flatbed_heavy_sideview.webp',
  silo_bulk: '/assets/sprites/vehicles/trailers/menu/tanker_milk_sideview.webp',
  container_hazmat: '/assets/sprites/vehicles/trailers/menu/container_sideview.webp',
  livestock_cattle: '/assets/sprites/vehicles/trailers/menu/livestock_cattle_sideview.webp',
  livestock_equine: '/assets/sprites/vehicles/trailers/menu/livestock_equine_sideview.webp',
};

/**
 * Workshop mechanical component technical illustrations (Phase D5.2.2).
 */
export const UPGRADE_SLOT_SPRITES: Record<UpgradeSlot, string> = {
  engine: '/assets/sprites/ui/upgrades/upgrade_engine.webp',
  brakes: '/assets/sprites/ui/upgrades/upgrade_brakes.webp',
  suspension: '/assets/sprites/ui/upgrades/upgrade_suspension.webp',
  tires: '/assets/sprites/ui/upgrades/upgrade_tires.webp',
};

/**
 * Workshop per-part repair technical illustrations (matches upgrade sprite style).
 */
export const REPAIR_PART_SPRITES: Record<RepairPartId, string> = {
  chassis: '/assets/sprites/ui/repairs/repair_chassis.webp',
  engine: '/assets/sprites/ui/upgrades/upgrade_engine.webp',
  radiator: '/assets/sprites/ui/repairs/repair_radiator.webp',
  steering: '/assets/sprites/ui/repairs/repair_steering.webp',
  brakes: '/assets/sprites/ui/upgrades/upgrade_brakes.webp',
  tires: '/assets/sprites/ui/upgrades/upgrade_tires.webp',
  lights: '/assets/sprites/ui/repairs/repair_lights.webp',
  trailer: '/assets/sprites/ui/repairs/repair_trailer.webp',
};

export const DEFAULT_HUB_BANNER = '/assets/sprites/ui/hubs/hub_generic.jpg';

/**
 * Panoramic 16:9 postcard banners for the official regional hubs (Phase D5.2.3 + Expansions).
 */
export const HUB_BANNER_SPRITES: Record<string, string> = {
  harbor: '/assets/sprites/ui/hubs/hub_harbor.jpg',
  shipyard: '/assets/sprites/ui/hubs/hub_shipyard.jpg',
  industrial: '/assets/sprites/ui/hubs/hub_industrial.jpg',
  historic: '/assets/sprites/ui/hubs/hub_historic.jpg',
  serra: '/assets/sprites/ui/hubs/hub_serra.jpg',
  quarry: '/assets/sprites/ui/hubs/hub_quarry.jpg',
  floresta: '/assets/sprites/ui/hubs/hub_floresta.jpg',
  planalto: '/assets/sprites/ui/hubs/hub_planalto.jpg',
  chemical: '/assets/sprites/buildings/hub_hq_chemical.webp',
  oilfield: '/assets/sprites/buildings/hub_hq_oilfield.webp',
  east_cove: '/assets/sprites/ui/hubs/hub_harbor.jpg',
  ribeira: '/assets/sprites/ui/hubs/hub_floresta.jpg',
  arctic: '/assets/sprites/buildings/arctic_outpost.webp',
  cordilheira: '/assets/sprites/buildings/arctic_outpost.webp',
  desert: '/assets/sprites/buildings/desert_outpost.webp',
  savana_rancho: '/assets/sprites/buildings/hub_hq_savana_rancho.webp',
  savana_reserva: '/assets/sprites/buildings/hub_hq_savana_reserva.webp',
  island_atlantic: '/assets/sprites/ui/hubs/hub_island_atlantic.jpg',
  island_frost: '/assets/sprites/ui/hubs/hub_island_frost.jpg',
  island_dunes: '/assets/sprites/ui/hubs/hub_island_dunes.jpg',
  island_emerald: '/assets/sprites/ui/hubs/hub_island_emerald.jpg',
  island_south: '/assets/sprites/ui/hubs/hub_island_south.jpg',
};

/**
 * Metallic enamel crest badges for the 4 commercial driver licenses (Phase D5.2.3).
 */
export const LICENSE_BADGE_SPRITES: Record<LicenseId, string> = {
  C: '/assets/sprites/ui/badges/license_c.webp',
  CE: '/assets/sprites/ui/badges/license_ce.webp',
  H: '/assets/sprites/ui/badges/license_h.webp',
  X: '/assets/sprites/ui/badges/license_x.webp',
};

/**
 * Metallic enamel emblem badges for the 6 specialization certificates (Phase D5.2.3).
 */
export const CERTIFICATE_BADGE_SPRITES: Record<CertificateId, string> = {
  ADR_Basic: '/assets/sprites/ui/badges/cert_adr.webp',
  Heavy_Combo: '/assets/sprites/ui/badges/cert_heavy_combo.webp',
  Precision_Dock: '/assets/sprites/ui/badges/cert_precision_dock.webp',
  Night_Ops: '/assets/sprites/ui/badges/cert_night_ops.webp',
  Offroad_Master: '/assets/sprites/ui/badges/cert_offroad_master.webp',
  Fragile_Expert: '/assets/sprites/ui/badges/cert_fragile.webp',
};

export interface TruckMenuPreview {
  url: string;
  kind: 'sideview' | 'topdown';
}

/**
 * Resilient Phaser Loader File for WebP/PNG/JPEG sprites.
 *
 * Unlike Phaser's default XHR ImageFile (which blindly passes any HTTP 200 response—including
 * reverse-proxy HTML warmup/504 fallback pages—straight to `Image` and fails permanently with
 * `Failed to process file: image "..."`), this loader:
 * 1. Verifies HTTP 2xx AND an `image/*` Content-Type before decoding.
 * 2. Retries transient network/proxy/decode failures up to 4 times with exponential backoff
 *    and cache-busting query params.
 * 3. Cleans up cleanly via `AbortController` if the game/scene is destroyed mid-load.
 */
class ResilientImageFile extends Phaser.Loader.File {
  private abortController: AbortController | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = false;

  constructor(loader: Phaser.Loader.LoaderPlugin, key: string, url: string) {
    super(loader, {
      type: 'image',
      cache: false,
      extension: inferImageExtension(url),
      key,
      url,
    });
  }

  public override load(): void {
    this.state = Phaser.Loader.FILE_LOADING;
    this.src = typeof this.url === 'string' ? this.url : '';
    void this.fetchAndDecode(0);
  }

  private isLoaderAlive(): boolean {
    const loader = this.loader as unknown as {
      scene?: Phaser.Scene;
      systems?: { game?: { pendingDestroy?: boolean } };
      inflight?: Set<Phaser.Loader.File>;
    } | null;
    return Boolean(
      !this.isDestroyed &&
        loader &&
        loader.scene &&
        loader.systems?.game &&
        !loader.systems.game.pendingDestroy &&
        loader.inflight,
    );
  }

  private async fetchAndDecode(attempt: number): Promise<void> {
    if (!this.isLoaderAlive()) return;
    const maxAttempts = 4;
    const reqUrl =
      attempt === 0
        ? this.src
        : `${this.src}${this.src.includes('?') ? '&' : '?'}retry=${attempt}`;

    this.abortController?.abort();
    const ctrl = new AbortController();
    this.abortController = ctrl;

    try {
      const res = await fetch(reqUrl, {
        signal: ctrl.signal,
        cache: attempt === 0 ? 'default' : 'no-store',
      });
      if (!this.isLoaderAlive()) return;

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || (contentType && !contentType.startsWith('image/'))) {
        throw new Error(`HTTP ${res.status} (${contentType || 'unknown'})`);
      }

      const blob = await res.blob();
      if (!this.isLoaderAlive()) return;
      if (blob.size < 32) {
        throw new Error(`Empty image blob (${blob.size} bytes)`);
      }

      const img = await this.decodeBlob(blob);
      if (!this.isLoaderAlive()) return;

      this.data = img;
      this.state = Phaser.Loader.FILE_LOADED;
      this.loader.nextFile(this, true);
    } catch (err) {
      if (ctrl.signal.aborted || !this.isLoaderAlive()) return;
      if (attempt + 1 < maxAttempts) {
        const delayMs = 350 * Math.pow(2, attempt);
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          void this.fetchAndDecode(attempt + 1);
        }, delayMs);
        return;
      }
      console.warn(
        `[SpriteRegistry] Falha ao carregar textura "${this.key}" (${this.src}) após ${maxAttempts} tentativas — a usar fallback vetorial.`,
        err instanceof Error ? err.message : '',
      );
      this.data = null;
      this.state = Phaser.Loader.FILE_FAILED;
      this.loader.nextFile(this, false);
    }
  }

  private decodeBlob(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      if (this.crossOrigin) img.crossOrigin = this.crossOrigin;
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve(img);
        } else {
          reject(new Error('Decoded image has zero dimensions'));
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Image element decode failed'));
      };
      img.src = objUrl;
    });
  }

  public override onProcess(): void {
    this.state = Phaser.Loader.FILE_PROCESSING;
    this.onProcessComplete();
  }

  public override addToCache(): void {
    const tm = this.loader?.textureManager;
    if (this.data && tm && !tm.exists(this.key)) {
      tm.addImage(this.key, this.data as HTMLImageElement);
    }
  }

  public override destroy(): void {
    this.isDestroyed = true;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.abortController?.abort();
    this.abortController = null;
    super.destroy();
  }
}

export class SpriteRegistry {
  public static getTruckKey(type: TruckType): TruckAssetKey {
    return `truck_${type}`;
  }

  public static getTrailerKey(type: TrailerType): TrailerAssetKey {
    return `trailer_${type}`;
  }

  /** Resolves a building variant name to its BuildingAssetKey, or null for procedural-only variants (e.g. archway). */
  public static getBuildingKey(variant?: string): BuildingAssetKey | null {
    switch (variant ?? 'warehouse') {
      case 'warehouse_big':
        return 'building_warehouse_big';
      case 'warehouse_docks':
        return 'building_warehouse_docks';
      case 'shed':
        return 'building_shed';
      case 'garage':
        return 'building_garage';
      case 'warehouse':
        return 'building_warehouse';
      case 'gabled':
        return 'building_gabled';
      case 'church':
        return 'building_church';
      case 'convenience_store':
        return 'building_convenience_store';
      case 'restaurant':
        return 'building_restaurant';
      case 'fuel_kiosk':
        return 'building_fuel_kiosk';
      case 'house_traditional':
        return 'building_house_traditional';
      case 'house_townhouse':
        return 'building_house_townhouse';
      case 'villa_classic':
        return 'building_villa_classic';
      case 'villa_modern':
        return 'building_villa_modern';
      case 'apartment_block':
        return 'building_apartment_block';
      case 'apartment_modern':
        return 'building_apartment_modern';
      case 'fire_station':
        return 'building_fire_station';
      case 'police_station':
        return 'building_police_station';
      case 'hospital':
        return 'building_hospital';
      case 'school':
        return 'building_school';
      case 'supermarket':
        return 'building_supermarket';
      case 'hypermarket':
        return 'building_hypermarket';
      case 'town_hall':
        return 'building_town_hall';
      case 'house_urban_corner':
        return 'building_house_urban_corner';
      case 'house_duplex':
        return 'building_house_duplex';
      case 'apartment_2f':
        return 'building_apartment_2f';
      case 'apartment_4f':
        return 'building_apartment_4f';
      case 'apartment_10f':
        return 'building_apartment_10f';
      case 'esplanade':
        return 'building_esplanade';
      case 'plaza_statue':
        return 'building_plaza_statue';
      case 'monument':
        return 'building_monument';
      case 'sea_pier':
        return 'building_sea_pier';
      case 'farmhouse':
        return 'building_farmhouse';
      case 'farm_pasture':
        return 'building_farm_pasture';
      case 'farm_crops':
        return 'building_farm_crops';
      case 'crop_field':
        return 'building_crop_field';
      case 'crop_wheat':
        return 'building_crop_wheat';
      case 'driving_school':
        return 'building_driving_school';
      case 'archway':
        return 'building_archway';
      case 'hub_hq_harbor':
        return 'building_hub_hq_harbor';
      case 'hub_hq_shipyard':
        return 'building_hub_hq_shipyard';
      case 'hub_hq_industrial':
        return 'building_hub_hq_industrial';
      case 'hub_hq_historic':
        return 'building_hub_hq_historic';
      case 'hub_hq_serra':
        return 'building_hub_hq_serra';
      case 'hub_hq_quarry':
        return 'building_hub_hq_quarry';
      case 'hub_hq_floresta':
        return 'building_hub_hq_floresta';
      case 'hub_hq_planalto':
        return 'building_hub_hq_planalto';
      case 'hub_hq_chemical':
        return 'building_hub_hq_chemical';
      case 'hub_hq_oilfield':
        return 'building_hub_hq_oilfield';
      case 'hub_hq_east_cove':
        return 'building_hub_hq_east_cove';
      case 'hub_hq_ribeira':
        return 'building_hub_hq_ribeira';
      case 'hub_hq_savana_rancho':
        return 'building_hub_hq_savana_rancho';
      case 'hub_hq_savana_reserva':
        return 'building_hub_hq_savana_reserva';
      case 'dealership_euro':
        return 'building_dealership_euro';
      case 'dealership_nordic':
        return 'building_dealership_nordic';
      case 'dealership_american':
        return 'building_dealership_american';
      case 'dealership_heavy':
        return 'building_dealership_heavy';
      case 'dealership_custom':
        return 'building_dealership_custom';
      case 'port_office':
        return 'building_port_office';
      case 'arctic_outpost':
      case 'hub_hq_arctic':
        return 'building_arctic_outpost';
      case 'desert_outpost':
      case 'hub_hq_desert':
        return 'building_desert_outpost';
      case 'skyscraper_glass':
        return 'building_skyscraper_glass';
      case 'skyscraper_artdeco':
        return 'building_skyscraper_artdeco';
      case 'skyscraper_twin':
        return 'building_skyscraper_twin';
      case 'skyscraper_helipad':
        return 'building_skyscraper_helipad';
      case 'downtown_office_midrise':
        return 'building_downtown_office_midrise';
      case 'downtown_commercial_block':
        return 'building_downtown_commercial_block';
      case 'downtown_apartments_2':
        return 'building_downtown_apartments_2';
      case 'downtown_office_modern':
        return 'building_downtown_office_modern';
      case 'downtown_library':
        return 'building_downtown_library';
      default:
        return null;
    }
  }

  /** Resolves a `wall` object variant to its modular `prop_wall_*` asset key. */
  public static getWallPropKey(variant?: string): PropAssetKey {
    switch (variant ?? 'concrete') {
      case 'brick':
        return 'prop_wall_brick';
      case 'stone':
        return 'prop_wall_stone';
      case 'whitewash':
        return 'prop_wall_whitewash';
      case 'iron_fence':
        return 'prop_wall_iron_fence';
      case 'sound_barrier':
        return 'prop_wall_sound_barrier';
      case 'hedge':
        return 'prop_wall_hedge';
      case 'wood_fence':
        return 'prop_wall_wood_fence';
      case 'chain_fence':
        return 'prop_wall_chain_fence';
      case 'concrete':
      default:
        return 'prop_wall_concrete';
    }
  }

  /** Resolves a `jersey_barrier` object variant to its modular `prop_barrier_*` asset key. */
  public static getBarrierPropKey(variant?: string): PropAssetKey {
    switch (variant ?? 'concrete') {
      case 'guardrail':
        return 'prop_barrier_guardrail';
      case 'water_red_white':
        return 'prop_barrier_water_red_white';
      case 'hazard_striped':
        return 'prop_barrier_hazard_striped';
      case 'bollards':
        return 'prop_barrier_bollards';
      case 'concrete':
      case 'concrete_jersey':
      default:
        return 'prop_barrier_jersey_concrete';
    }
  }

  /** Resolves a `sign` object variant to its `prop_sign_*` asset key (or null if unknown). */
  public static getSignPropKey(variant?: string): PropAssetKey | null {
    switch (variant ?? '') {
      case 'stop':
        return 'prop_sign_stop';
      case 'yield':
        return 'prop_sign_yield';
      case 'priority_road':
        return 'prop_sign_priority_road';
      case 'roundabout':
        return 'prop_sign_roundabout';
      case 'mandatory_straight':
        return 'prop_sign_mandatory_straight';
      case 'mandatory_right':
        return 'prop_sign_mandatory_right';
      case 'mandatory_left':
        return 'prop_sign_mandatory_left';
      case 'keep_right':
        return 'prop_sign_keep_right';
      case 'one_way':
        return 'prop_sign_one_way';
      case 'no_entry':
        return 'prop_sign_no_entry';
      case 'no_trucks':
        return 'prop_sign_no_trucks';
      case 'trucks_only':
        return 'prop_sign_trucks_only';
      case 'no_parking':
        return 'prop_sign_no_parking';
      case 'speed_30':
        return 'prop_sign_speed_30';
      case 'speed':
      case 'speed_50':
        return 'prop_sign_speed_50';
      case 'speed_80':
        return 'prop_sign_speed_80';
      case 'speed_120':
        return 'prop_sign_speed_120';
      case 'parking':
        return 'prop_sign_parking';
      case 'pedestrian':
        return 'prop_sign_pedestrian';
      case 'danger_roundabout':
        return 'prop_sign_danger_roundabout';
      case 'danger_curve':
        return 'prop_sign_danger_curve';
      case 'danger_work':
        return 'prop_sign_danger_work';
      case 'steep_uphill':
        return 'prop_sign_steep_uphill';
      case 'steep_downhill':
        return 'prop_sign_steep_downhill';
      default:
        return null;
    }
  }

  /** Resolves a `parking_pad` style variant to its dedicated top-down bay sprite key. */
  public static getParkingPadPropKey(variant?: string): PropAssetKey {
    switch (variant ?? 'asphalt') {
      case 'concrete':
        return 'prop_parking_pad_concrete';
      case 'hazard':
        return 'prop_parking_pad_hazard';
      case 'clean':
        return 'prop_parking_pad_clean';
      case 'asphalt':
      default:
        return 'prop_parking_pad_asphalt';
    }
  }

  /** Resolves a `road_turnout` layout variant to its dedicated turnout bay sprite key. */
  public static getRoadTurnoutPropKey(layout?: string): PropAssetKey {
    switch (layout ?? 'layby') {
      case 'parallel':
        return 'prop_road_turnout_parallel';
      case 'perpendicular':
        return 'prop_road_turnout_perpendicular';
      case 'diagonal':
      case 'diagonal_truck':
        return 'prop_road_turnout_diagonal';
      case 'layby':
      default:
        return 'prop_road_turnout_layby';
    }
  }

  /** Resolves a specialized static truck variant to its StaticTruckAssetKey. */
  public static getStaticTruckKey(variant?: string): StaticTruckAssetKey | null {
    switch (variant ?? 'school_rigid_4x2') {
      case 'school_rigid_4x2':
        return 'static_truck_school_rigid_4x2';
      case 'tipper_6x4':
        return 'static_truck_tipper_6x4';
      case 'flatbed_crane_6x2':
        return 'static_truck_flatbed_crane_6x2';
      case 'concrete_mixer_8x4':
        return 'static_truck_concrete_mixer_8x4';
      case 'american_longnose_6x4':
        return 'static_truck_american_longnose_6x4';
      default:
        return null;
    }
  }

  /**
   * Returns the best available UI graphic for a truck in React menus (Fleet, Workshop, etc.):
   * dedicated side-view profile if available, otherwise its top-down 2D sprite.
   */
  public static getTruckMenuPreview(type: TruckType): TruckMenuPreview {
    const sideview = TRUCK_SIDEVIEW_SPRITES[type];
    if (sideview) {
      return { url: sideview, kind: 'sideview' };
    }
    return {
      url: `/assets/sprites/vehicles/trucks/${type}.webp`,
      kind: 'topdown',
    };
  }

  public static getTrailerMenuPreview(type: TrailerType): string {
    return TRAILER_SIDEVIEW_SPRITES[type] ?? `/assets/sprites/vehicles/trailers/${type}.webp`;
  }

  public static getUpgradeSlotSprite(slot: UpgradeSlot): string {
    return UPGRADE_SLOT_SPRITES[slot];
  }

  public static getRepairPartSprite(partId: RepairPartId): string {
    return REPAIR_PART_SPRITES[partId];
  }

  public static getHubBanner(hubId: string): string {
    return HUB_BANNER_SPRITES[hubId] ?? DEFAULT_HUB_BANNER;
  }

  public static getLicenseBadgeSprite(id: LicenseId): string {
    return LICENSE_BADGE_SPRITES[id];
  }

  public static getCertificateBadgeSprite(id: CertificateId): string {
    return CERTIFICATE_BADGE_SPRITES[id];
  }

  /**
   * Queues all available 2D sprite and tile textures inside `MainScene.preload()`.
   * Uses `ResilientImageFile` so transient proxy errors/HTML warmup pages are retried
   * automatically and procedural vector fallbacks always keep the game playable.
   */
  public static preload(scene: Phaser.Scene): void {
    for (const entry of AVAILABLE_SPRITES) {
      if (!scene.textures.exists(entry.key)) {
        scene.load.addFile(new ResilientImageFile(scene.load, entry.key, entry.url));
      }
    }
  }

  /**
   * Tier 1 (Critical Boot Pack): queues ONLY essential terrain tiles, player truck, core trailers,
   * AI traffic, and starting harbor/city sprites during `MainScene.preload()` so the game enters
   * interactive play ~3x faster. Remaining sprites stream via `preloadDeferred()`.
   */
  public static preloadCritical(scene: Phaser.Scene, activeTruckType?: TruckType): number {
    const critical = getCriticalSpriteSet(activeTruckType);
    let queued = 0;
    for (const entry of AVAILABLE_SPRITES) {
      if (critical.has(entry.key) && !scene.textures.exists(entry.key)) {
        scene.load.addFile(new ResilientImageFile(scene.load, entry.key, entry.url));
        queued++;
      }
    }
    return queued;
  }

  /**
   * Tier 2 (Background Streaming Pack): asynchronously loads all remaining world sprites (distant
   * biomes, downtown skyscrapers, garden/port props, dealership trucks, specialized trailers)
   * after the first gameplay frames are already visible, notifying `onBatchReady` periodically
   * and upon completion so cached world chunks refresh seamlessly.
   */
  public static preloadDeferred(
    scene: Phaser.Scene,
    onBatchReady?: () => void,
    onAllComplete?: () => void,
  ): number {
    if (!scene?.load || !scene?.textures) return 0;
    let queued = 0;
    for (const entry of AVAILABLE_SPRITES) {
      if (!scene.textures.exists(entry.key)) {
        scene.load.addFile(new ResilientImageFile(scene.load, entry.key, entry.url));
        queued++;
      }
    }
    if (queued === 0) {
      onAllComplete?.();
      return 0;
    }

    let completedSinceFlush = 0;
    const onFileComplete = () => {
      completedSinceFlush++;
      if (completedSinceFlush >= 28) {
        completedSinceFlush = 0;
        onBatchReady?.();
      }
    };
    const cleanup = () => {
      scene.load?.off(Phaser.Loader.Events.FILE_COMPLETE, onFileComplete);
      scene.load?.off(Phaser.Loader.Events.COMPLETE, onComplete);
      scene.events?.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
      scene.events?.off(Phaser.Scenes.Events.DESTROY, cleanup);
    };
    const onComplete = () => {
      cleanup();
      onBatchReady?.();
      onAllComplete?.();
    };

    scene.load.on(Phaser.Loader.Events.FILE_COMPLETE, onFileComplete);
    scene.load.once(Phaser.Loader.Events.COMPLETE, onComplete);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    scene.events.once(Phaser.Scenes.Events.DESTROY, cleanup);

    if (!scene.load.isLoading()) {
      scene.load.start();
    }
    return queued;
  }

  /** Returns true only when `key` is loaded and backed by a valid, non-missing bitmap. */
  public static hasTexture(scene: Phaser.Scene, key: SpriteAssetKey): boolean {
    if (!scene?.textures?.exists(key)) return false;
    const tex = scene.textures.get(key);
    if (!tex || tex.key === '__MISSING') return false;
    const src = tex.getSourceImage() as { width?: number; height?: number } | null;
    return Boolean(src && (src.width ?? 0) > 0 && (src.height ?? 0) > 0);
  }

  /**
   * Returns the underlying HTMLImageElement / HTMLCanvasElement for Canvas2D pattern baking
   * (used by `WorldTerrain` & `StaticWorldChunks`), or `null` if unavailable.
   */
  public static getSourceImage(
    scene: Phaser.Scene,
    key: SpriteAssetKey,
  ): HTMLImageElement | HTMLCanvasElement | null {
    if (!SpriteRegistry.hasTexture(scene, key)) return null;
    const img = scene.textures.get(key).getSourceImage();
    if (img instanceof HTMLImageElement || img instanceof HTMLCanvasElement) {
      return img;
    }
    return null;
  }
}
