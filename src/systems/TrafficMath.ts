/**
 * Pure (Phaser-free) traffic geometry, lane graph, world resource extraction,
 * traffic-control evaluation, and wide-turn swept-path prediction for AI traffic.
 *
 * Coordinate conventions match Truck.ts / RoadNetwork.ts:
 *  - angle = 0 faces North (0, -1).
 *  - Forward vector: (sin(angle), -cos(angle)).
 *  - Right-hand vector: (cos(angle), sin(angle)).
 */

import { RoadNetwork, type RoadData, type RoadSurface } from './RoadNetwork';
import type { TrafficHornKind } from './AudioEngine';

export type TrafficVehicleKind =
  | 'car_compact'
  | 'car_sedan'
  | 'van_delivery'
  | 'truck_rigid'
  | 'tractor_semi'
  | 'police'
  | 'ambulance'
  | 'fire_truck';

export interface TrafficVehicleSpec {
  kind: TrafficVehicleKind;
  spriteKey: string;
  width: number;
  length: number;
  cruiseSpeed: number; // px/s on open urban/arterial asphalt
  emergencySpeed: number; // px/s when emergencyActive
  accel: number; // px/s^2
  emergencyAccel: number; // px/s^2
  decel: number; // px/s^2
  hornKind: TrafficHornKind;
  heavy: boolean; // uses PESADOS fuel lanes, skips small car stalls
  emergencyCapable: boolean;
}

export const TRAFFIC_VEHICLE_SPECS: Record<TrafficVehicleKind, TrafficVehicleSpec> = {
  car_compact: {
    kind: 'car_compact',
    spriteKey: 'traffic_car_compact',
    width: 24,
    length: 48,
    cruiseSpeed: 118,
    emergencySpeed: 118,
    accel: 96,
    emergencyAccel: 96,
    decel: 205,
    hornKind: 'car',
    heavy: false,
    emergencyCapable: false,
  },
  car_sedan: {
    kind: 'car_sedan',
    spriteKey: 'traffic_car_sedan',
    width: 26,
    length: 54,
    cruiseSpeed: 128,
    emergencySpeed: 128,
    accel: 102,
    emergencyAccel: 102,
    decel: 210,
    hornKind: 'car',
    heavy: false,
    emergencyCapable: false,
  },
  van_delivery: {
    kind: 'van_delivery',
    spriteKey: 'traffic_van_delivery',
    width: 28,
    length: 62,
    cruiseSpeed: 112,
    emergencySpeed: 112,
    accel: 80,
    emergencyAccel: 80,
    decel: 180,
    hornKind: 'van',
    heavy: false,
    emergencyCapable: false,
  },
  truck_rigid: {
    kind: 'truck_rigid',
    spriteKey: 'traffic_truck_rigid',
    width: 34,
    length: 84,
    cruiseSpeed: 102,
    emergencySpeed: 102,
    accel: 58,
    emergencyAccel: 58,
    decel: 150,
    hornKind: 'truck',
    heavy: true,
    emergencyCapable: false,
  },
  tractor_semi: {
    kind: 'tractor_semi',
    spriteKey: 'traffic_tractor_cabover',
    width: 36,
    length: 80,
    cruiseSpeed: 98,
    emergencySpeed: 98,
    accel: 46,
    emergencyAccel: 46,
    decel: 138,
    hornKind: 'truck',
    heavy: true,
    emergencyCapable: false,
  },
  police: {
    kind: 'police',
    spriteKey: 'traffic_police_car',
    width: 26,
    length: 54,
    cruiseSpeed: 128,
    emergencySpeed: 186,
    accel: 118,
    emergencyAccel: 158,
    decel: 230,
    hornKind: 'car',
    heavy: false,
    emergencyCapable: true,
  },
  ambulance: {
    kind: 'ambulance',
    spriteKey: 'traffic_ambulance',
    width: 28,
    length: 62,
    cruiseSpeed: 120,
    emergencySpeed: 176,
    accel: 96,
    emergencyAccel: 142,
    decel: 210,
    hornKind: 'van',
    heavy: false,
    emergencyCapable: true,
  },
  fire_truck: {
    kind: 'fire_truck',
    spriteKey: 'traffic_fire_truck',
    width: 34,
    length: 84,
    cruiseSpeed: 108,
    emergencySpeed: 164,
    accel: 68,
    emergencyAccel: 118,
    decel: 175,
    hornKind: 'truck',
    heavy: true,
    emergencyCapable: true,
  },
};

export type AiSemiTractorVariant = 'cabover' | 'highway' | 'heavy';

export type AiSemiTrailerVariant =
  | 'standard'
  | 'reefer'
  | 'container'
  | 'tanker_milk'
  | 'tanker_fuel'
  | 'tanker_hazmat'
  | 'timber'
  | 'flatbed_heavy'
  | 'fragile_glass'
  | 'long_cargo';

export interface AiSemiTractorSpec {
  variant: AiSemiTractorVariant;
  spriteKey: string;
  width: number;
  length: number;
  /** Distance aft of tractor center where the fifth-wheel kingpin sits. */
  hitchOffsetY: number;
  cruiseSpeed: number;
  accel: number;
  decel: number;
}

export interface AiSemiTrailerSpec {
  variant: AiSemiTrailerVariant;
  spriteKey: string;
  width: number;
  length: number;
  /** Distance forward of trailer center where the kingpin engages the tractor fifth wheel. */
  kingpinDist: number;
  /** Distance aft of trailer center where the rear axle tandem pivots. */
  rearAxleY: number;
  /** True for compact/standard semi-trailers allowed on urban & narrow regional streets. */
  allowsNarrowUrban: boolean;
}

export const AI_SEMI_TRACTOR_SPECS: Record<AiSemiTractorVariant, AiSemiTractorSpec> = {
  cabover: {
    variant: 'cabover',
    spriteKey: 'traffic_tractor_cabover',
    width: 36,
    length: 72,
    hitchOffsetY: 20,
    cruiseSpeed: 98,
    accel: 48,
    decel: 142,
  },
  highway: {
    variant: 'highway',
    spriteKey: 'traffic_tractor_highway',
    width: 36,
    length: 84,
    hitchOffsetY: 23,
    cruiseSpeed: 104,
    accel: 46,
    decel: 138,
  },
  heavy: {
    variant: 'heavy',
    spriteKey: 'traffic_tractor_heavy',
    width: 38,
    length: 88,
    hitchOffsetY: 25,
    cruiseSpeed: 94,
    accel: 42,
    decel: 132,
  },
};

export const AI_SEMI_TRAILER_SPECS: Record<AiSemiTrailerVariant, AiSemiTrailerSpec> = {
  standard: {
    variant: 'standard',
    spriteKey: 'trailer_standard',
    width: 40,
    length: 185,
    kingpinDist: 78.5,
    rearAxleY: 51.8,
    allowsNarrowUrban: true,
  },
  reefer: {
    variant: 'reefer',
    spriteKey: 'trailer_reefer',
    width: 40,
    length: 185,
    kingpinDist: 78.5,
    rearAxleY: 51.8,
    allowsNarrowUrban: true,
  },
  container: {
    variant: 'container',
    spriteKey: 'trailer_container',
    width: 40,
    length: 185,
    kingpinDist: 78.5,
    rearAxleY: 51.8,
    allowsNarrowUrban: true,
  },
  tanker_milk: {
    variant: 'tanker_milk',
    spriteKey: 'trailer_tanker_milk',
    width: 40,
    length: 185,
    kingpinDist: 78.5,
    rearAxleY: 51.8,
    allowsNarrowUrban: true,
  },
  tanker_fuel: {
    variant: 'tanker_fuel',
    spriteKey: 'trailer_tanker_fuel',
    width: 40,
    length: 196,
    kingpinDist: 84,
    rearAxleY: 54.9,
    allowsNarrowUrban: true,
  },
  tanker_hazmat: {
    variant: 'tanker_hazmat',
    spriteKey: 'trailer_tanker_hazmat',
    width: 40,
    length: 188,
    kingpinDist: 80,
    rearAxleY: 52.6,
    allowsNarrowUrban: true,
  },
  timber: {
    variant: 'timber',
    spriteKey: 'trailer_timber',
    width: 40,
    length: 198,
    kingpinDist: 85,
    rearAxleY: 55.4,
    allowsNarrowUrban: true,
  },
  fragile_glass: {
    variant: 'fragile_glass',
    spriteKey: 'trailer_fragile_glass',
    width: 40,
    length: 185,
    kingpinDist: 78.5,
    rearAxleY: 51.8,
    allowsNarrowUrban: true,
  },
  flatbed_heavy: {
    variant: 'flatbed_heavy',
    spriteKey: 'trailer_flatbed_heavy',
    width: 42,
    length: 205,
    kingpinDist: 88,
    rearAxleY: 57.4,
    allowsNarrowUrban: false,
  },
  long_cargo: {
    variant: 'long_cargo',
    spriteKey: 'trailer_long_cargo',
    width: 40,
    length: 215,
    kingpinDist: 91,
    rearAxleY: 60.2,
    allowsNarrowUrban: false,
  },
};

export const AI_TRACTOR_TINTS: readonly number[] = [
  0xf8fafc, // fleet pearl white
  0xcbd5e1, // silver metallic
  0x334155, // charcoal slate
  0x1d4ed8, // cobalt fleet blue
  0x1e3a8a, // deep navy
  0x991b1b, // burgundy red
  0x166534, // forest logistics green
  0xb45309, // ochre bronze
];

export const AI_TRAILER_TINTS: readonly number[] = [
  0xffffff, // preserve native trailer artwork colors
  0xffffff,
  0xf8fafc,
  0xe2e8f0,
];

export const CIVILIAN_CAR_TINTS: readonly number[] = [
  0xe2e8f0, // pearl silver
  0x94a3b8, // slate grey
  0x334155, // charcoal
  0x2563eb, // cobalt blue
  0x1d4ed8, // deep blue
  0xb91c1c, // crimson red
  0x15803d, // forest green
  0xd97706, // ochre gold
  0xf8fafc, // pure white
  0x0f766e, // teal
  0x7c2d12, // burnt rust
  0xfacc15, // taxi yellow
];

export const DELIVERY_VAN_TINTS: readonly number[] = [
  0xf8fafc, // white
  0xe2e8f0, // light silver
  0xfef08a, // courier yellow
  0xbfdbfe, // light utility blue
  0xdbeafe, // pale ice
  0xfed7aa, // logistics amber
];

export const RIGID_TRUCK_TINTS: readonly number[] = [
  0xf8fafc, // white box
  0xe2e8f0, // silver
  0xdbeafe, // cool blue
  0xfecaca, // cargo red tint
  0xfde68a, // amber logistics
  0xd1fae5, // fresh produce green
];

export interface FifthWheelStepInput {
  tractorX: number;
  tractorY: number;
  tractorAngle: number;
  hitchOffsetY: number;
  prevTrailerX: number;
  prevTrailerY: number;
  prevTrailerAngle: number;
  kingpinDist: number;
  rearAxleY: number;
  maxArticulationRad?: number;
}

export interface FifthWheelStepResult {
  x: number;
  y: number;
  angle: number;
  hitchX: number;
  hitchY: number;
  articulationRad: number;
}

/**
 * Exact non-holonomic fifth-wheel tractrix kinematics:
 * resolves the trailer heading along the line from its previous rear-axle tandem
 * to the tractor's updated hitch point, clamps articulation against jackknifing,
 * and seats the trailer kingpin cleanly onto the tractor fifth-wheel plate.
 */
export function stepFifthWheelTrailer(input: FifthWheelStepInput): FifthWheelStepResult {
  const {
    tractorX,
    tractorY,
    tractorAngle,
    hitchOffsetY,
    prevTrailerX,
    prevTrailerY,
    prevTrailerAngle,
    kingpinDist,
    rearAxleY,
  } = input;
  const maxArtRad = input.maxArticulationRad ?? 1.22; // ~70 deg limit

  const hitchX = tractorX - Math.sin(tractorAngle) * hitchOffsetY;
  const hitchY = tractorY + Math.cos(tractorAngle) * hitchOffsetY;

  const axleX = prevTrailerX - Math.sin(prevTrailerAngle) * rearAxleY;
  const axleY = prevTrailerY + Math.cos(prevTrailerAngle) * rearAxleY;

  const dx = hitchX - axleX;
  const dy = hitchY - axleY;
  const rawAngle =
    dx * dx + dy * dy > 1e-4 ? tangentToVehicleAngle(dx, dy) : normalizeAngle(prevTrailerAngle);

  const clampedArt = clamp(angleDiff(rawAngle, tractorAngle), -maxArtRad, maxArtRad);
  const angle = normalizeAngle(tractorAngle + clampedArt);

  const x = hitchX - Math.sin(angle) * kingpinDist;
  const y = hitchY + Math.cos(angle) * kingpinDist;

  return {
    x,
    y,
    angle,
    hitchX,
    hitchY,
    articulationRad: clampedArt,
  };
}

export interface TrafficWorldObjectLike {
  id: string;
  type: string;
  variant?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  params?: Record<string, unknown>;
}

export interface LanePoint {
  x: number;
  y: number;
  s: number; // cumulative arc length from lane start
  tx: number; // unit forward tangent X
  ty: number; // unit forward tangent Y
  angle: number; // vehicle heading angle (0 = North)
  w: number; // full road width at this sample
  /** Signed lateral offset (+ = right of road centerline in travel frame) used for pavement-bound checks. */
  laneOffsetPx?: number;
}

export type TurnDirection = 'straight' | 'left' | 'right';

export interface LaneConnection {
  fromLaneId: string;
  fromS: number; // station along fromLane where the turn begins
  toLaneId: string;
  toS: number; // station along toLane where the vehicle merges
  turn: TurnDirection;
  /** Smooth quadratic Bezier arc waypoints bridging fromLane -> toLane. */
  arc: Array<{ x: number; y: number }>;
  arcLength: number;
  isMidRoad: boolean;
  /** Last-resort U-turn onto the opposite carriageway (only taken when no legal forward exit exists). */
  isUTurn?: boolean;
}

export type LaneControlKind =
  | 'traffic_light'
  | 'stop'
  | 'yield'
  | 'priority_road'
  | 'roundabout_sign'
  | 'mandatory_straight'
  | 'mandatory_right'
  | 'mandatory_left'
  | 'keep_right'
  | 'no_entry'
  | 'no_trucks'
  | 'trucks_only'
  | 'speed_30'
  | 'speed_50'
  | 'speed_80'
  | 'speed_120'
  | 'parking'
  | 'pedestrian'
  | 'danger_roundabout'
  | 'danger_curve'
  | 'danger_work'
  | 'steep_uphill'
  | 'steep_downhill'
  | 'crosswalk'
  | 'roundabout';

export interface LaneControlPoint {
  id: string;
  kind: LaneControlKind;
  s: number; // station along lane where stop line / control zone begins
  x: number;
  y: number;
  group?: 0 | 1; // for traffic_light
  zoneLength: number; // e.g. 280 px for speed_30, 80 px for crosswalk
  speedLimitPxS?: number;
  heavySpeedLimitPxS?: number;
  lateralOffsetPx?: number;
}

export type JunctionControlKind =
  | 'traffic_light'
  | 'stop'
  | 'yield'
  | 'roundabout'
  | 'priority_road'
  | 'uncontrolled';

export interface TrafficRoundaboutZone {
  id: string;
  cx: number;
  cy: number;
  outerR: number;
  islandR: number;
  ringR: number;
}

export interface JunctionGroup {
  id: string;
  isEndOfLane: boolean;
  /** Earliest station s along the lane where any turn in this junction begins. */
  entryS: number;
  /** Approximate world center of the intersection conflict box. */
  centerX: number;
  centerY: number;
  /** Conflict box radius (px). */
  radius: number;
  /** Whether continuing straight along the same lane is legal/available past this junction. */
  canContinueStraight: boolean;
  /** Governing traffic control on our approach (if any). */
  controlKind: JunctionControlKind;
  /** Associated traffic light phase group when controlKind === 'traffic_light'. */
  lightGroup?: 0 | 1;
  /** Mandatory turn enforced by signage ahead of this junction (if any). */
  mandatoryTurn?: TurnDirection | null;
  /** Keep-right signage active ahead of this junction (avoids left turns when alternatives exist). */
  keepRight?: boolean;
  /** Station s where a yielding vehicle waits before entering the conflict zone. */
  yieldLineS: number;
  /** Associated roundabout geometry when entering a generated roundabout ring. */
  roundabout?: TrafficRoundaboutZone;
  /** All legal turn/continuation connections departing from this junction. */
  connections: LaneConnection[];
}

export interface TrafficLane {
  id: string;
  roadId: string;
  dir: 1 | -1;
  layer: 0 | 1;
  oneWay: boolean;
  lanesPerDir?: number;
  surface: RoadSurface;
  speedLimitPxS: number;
  points: LanePoint[];
  totalLength: number;
  controls: LaneControlPoint[];
  /** Mid-road + end-of-lane connections sorted by fromS ascending. */
  connections: LaneConnection[];
  /** Grouped intersection decision points (mid-road crossroads + end-of-lane junctions) sorted by entryS. */
  junctions: JunctionGroup[];
  /** Present when this lane forms the closed counter-clockwise circulating ring of a roundabout. */
  roundabout?: TrafficRoundaboutZone;
  /** Axis-aligned bounding box for fast spatial queries. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type TrafficResourceKind =
  | 'gas_station'
  | 'supermarket_parking'
  | 'hospital_parking'
  | 'police_parking'
  | 'fire_station_parking'
  | 'civic_parking'
  | 'public_parking';

export interface TrafficResourceSpot {
  id: string;
  objectId: string;
  kind: TrafficResourceKind;
  /** Approach waypoint near road / aisle entrance. */
  entryX: number;
  entryY: number;
  /** Target stop / park center. */
  stopX: number;
  stopY: number;
  /** Vehicle heading angle when stopped / parked (0 = North). */
  stopAngle: number;
  /** Exit waypoint back toward aisle / road exit. */
  exitX: number;
  exitY: number;
  /** Whether the vehicle pulls straight through (gas pump) or backs out (parking stall). */
  driveThrough: boolean;
  /** Allowed vehicle filters. */
  heavyOnly: boolean;
  lightOnly: boolean;
  preferredKind?: 'police' | 'ambulance' | 'fire_truck';
  /** Boosted pull-in likelihood when near an explicit Parking (P) sign. */
  hasParkingSignBoost?: boolean;
  /** Nearest ground road lane to branch from & rejoin. */
  attachLaneId: string;
  attachS: number;
  rejoinLaneId: string;
  rejoinS: number;
}

export interface TrafficIntersectionHint {
  x: number;
  y: number;
  radius: number;
  layer: 0 | 1;
}

export interface TrafficBuildingPoint {
  x: number;
  y: number;
  variant: string;
}

export interface TrafficEmergencyStation {
  id: string;
  kind: 'hospital' | 'police_station' | 'fire_station';
  x: number;
  y: number;
  /** Shortest road distance (px) along legal lanes from each lane to reach this station. */
  distToStationByLane: Map<string, number>;
}

export interface TrafficLaneGraph {
  lanes: TrafficLane[];
  laneById: Map<string, TrafficLane>;
  resources: TrafficResourceSpot[];
  intersections: TrafficIntersectionHint[];
  buildings: TrafficBuildingPoint[];
  emergencyStations: TrafficEmergencyStation[];
  noParkingZones: Array<{ x: number; y: number }>;
}

export interface PlayerRigSegment {
  x: number;
  y: number;
  angle: number;
  width: number;
  length: number;
}

export interface PlayerRigTelemetry {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  vLong: number;
  currentSteerAngle: number;
  wheelbase: number;
  width: number;
  length: number;
  layer: 0 | 1;
  trailer: PlayerRigSegment | null;
  pupTrailer: PlayerRigSegment | null;
}

export interface SweptDisc {
  x: number;
  y: number;
  radius: number;
  /** 0..1 intensity of wide-turn swing (higher when turning tightly or trailer off-tracking). */
  swingWeight: number;
}

export interface WideTurnEnvelope {
  active: boolean;
  isWideTurning: boolean;
  layer: 0 | 1;
  tractorX: number;
  tractorY: number;
  tractorAngle: number;
  discs: SweptDisc[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface WideTurnYieldDecision {
  shouldYield: boolean;
  /** Safe distance (px) remaining along AI heading before entering the swept path. */
  stopDistancePx: number;
  /** Recommended extra lateral shift to the right (+px) to open extra room for the truck's swing. */
  shoulderOffsetPx: number;
  /** 0..1 urgency for braking response. */
  urgency: number;
  /** True when the player rig is trailing behind this AI vehicle in the same direction (never brake). */
  playerFollowingBehind?: boolean;
}

// ----------------------------------------------------------------------------
// Angle & Math Helpers
// ----------------------------------------------------------------------------

export function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function angleDiff(a: number, b: number): number {
  return normalizeAngle(a - b);
}

export function tangentToVehicleAngle(tx: number, ty: number): number {
  return Math.atan2(tx, -ty);
}

export function vehicleForward(angle: number): { x: number; y: number } {
  return { x: Math.sin(angle), y: -Math.cos(angle) };
}

export function vehicleRight(angle: number): { x: number; y: number } {
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

/** Deterministic Catmull-Rom point evaluation matching RoadNetwork.ts (with highway convergence). */
function sampleRoadCenterline(
  road: RoadData,
  allRoads?: ReadonlyArray<RoadData>,
): Array<{ x: number; y: number; w: number }> {
  const samples = allRoads
    ? RoadNetwork.sampleRoadWithConvergence(road, 32, allRoads)
    : RoadNetwork.sampleRoad(road, 32);
  if (samples.length < 2) return [];
  return samples.map((s) => ({ x: s.x, y: s.y, w: s.w }));
}

function defaultRoadSpeedLimit(road: RoadData, avgWidth: number): number {
  const lanesPerDir = road.lanesPerDir ?? 1;
  if (road.surface === 'ice') return 42;
  if (road.surface === 'snow') return lanesPerDir >= 2 ? 78 : 62;
  if (road.surface === 'desert_sand') return 68;
  if (road.surface === 'dirt') return 72;
  if (road.surface === 'cobble') return lanesPerDir >= 2 ? 105 : 84;
  if (lanesPerDir >= 3) return 205; // 3x3 expressway
  if (lanesPerDir === 2) return 185; // 2x2 highway
  if (avgWidth >= 132) return 156; // highway A1 / main arterial
  if (avgWidth >= 96) return 126; // secondary arterial
  return 104; // urban street
}

/** Samples a pose along a TrafficLane at station `s` (clamped). */
export function sampleLaneAtS(lane: TrafficLane, s: number): LanePoint {
  const pts = lane.points;
  if (pts.length === 0) {
    return { x: 0, y: 0, s: 0, tx: 0, ty: -1, angle: 0, w: 90 };
  }
  if (s <= 0 || pts.length === 1) return pts[0];
  const last = pts[pts.length - 1];
  if (s >= last.s) return last;

  // Binary search segment containing s
  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = Math.max(0.0001, b.s - a.s);
  const t = clamp((s - a.s) / span, 0, 1);
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  return {
    x,
    y,
    s,
    tx,
    ty,
    angle: tangentToVehicleAngle(tx, ty),
    w: a.w + (b.w - a.w) * t,
    ...(a.laneOffsetPx !== undefined && b.laneOffsetPx !== undefined
      ? { laneOffsetPx: a.laneOffsetPx + (b.laneOffsetPx - a.laneOffsetPx) * t }
      : {}),
  };
}

interface LaneSegmentBlock {
  start: number;
  end: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const laneSegmentBlocksCache = new WeakMap<TrafficLane, LaneSegmentBlock[]>();
const LANE_BLOCK_SEGMENTS = 16;

function getLaneSegmentBlocks(lane: TrafficLane): LaneSegmentBlock[] | null {
  const pts = lane.points;
  if (pts.length <= 32) return null;
  let cached = laneSegmentBlocksCache.get(lane);
  if (cached) return cached;
  const blocks: LaneSegmentBlock[] = [];
  const lastSeg = pts.length - 1;
  for (let start = 0; start < lastSeg; start += LANE_BLOCK_SEGMENTS) {
    const end = Math.min(lastSeg, start + LANE_BLOCK_SEGMENTS);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = start; i <= end; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    blocks.push({ start, end, minX, maxX, minY, maxY });
  }
  laneSegmentBlocksCache.set(lane, blocks);
  return blocks;
}

/** Projects a world point onto a lane, returning nearest station `s` and perpendicular distance. */
export function projectPointOntoLane(
  lane: TrafficLane,
  px: number,
  py: number,
): { s: number; dist: number; x: number; y: number; tx: number; ty: number; angle: number } {
  const pts = lane.points;
  let bestDistSq = Infinity;
  let bestSegIdx = Infinity;
  let bestS = 0;
  let bestX = pts[0]?.x ?? 0;
  let bestY = pts[0]?.y ?? 0;
  let bestTx = pts[0]?.tx ?? 0;
  let bestTy = pts[0]?.ty ?? -1;

  const evalSegRange = (startSeg: number, endSeg: number) => {
    for (let i = startSeg; i < endSeg; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      if (lenSq < 1e-6) continue;
      const t = clamp(((px - a.x) * abx + (py - a.y) * aby) / lenSq, 0, 1);
      const qx = a.x + abx * t;
      const qy = a.y + aby * t;
      const d2 = (px - qx) * (px - qx) + (py - qy) * (py - qy);
      if (d2 < bestDistSq || (d2 === bestDistSq && i < bestSegIdx)) {
        bestDistSq = d2;
        bestSegIdx = i;
        bestS = a.s + (b.s - a.s) * t;
        bestX = qx;
        bestY = qy;
        const len = Math.sqrt(lenSq);
        bestTx = abx / len;
        bestTy = aby / len;
      }
    }
  };

  const blocks = getLaneSegmentBlocks(lane);
  if (!blocks) {
    evalSegRange(0, pts.length - 1);
  } else {
    // Seed bestDistSq from nearest block midpoint so far blocks cull cleanly while breaking exact ties by ascending segment index
    let bestSeedIdx = 0;
    let bestSeedD2 = Infinity;
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      const midPt = pts[(b.start + b.end) >> 1];
      const dx = px - midPt.x;
      const dy = py - midPt.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestSeedD2) {
        bestSeedD2 = d2;
        bestSeedIdx = bi;
      }
    }
    evalSegRange(blocks[bestSeedIdx].start, blocks[bestSeedIdx].end);
    for (let bi = 0; bi < blocks.length; bi++) {
      if (bi === bestSeedIdx) continue;
      const b = blocks[bi];
      const dx = px < b.minX ? b.minX - px : px > b.maxX ? px - b.maxX : 0;
      const dy = py < b.minY ? b.minY - py : py > b.maxY ? py - b.maxY : 0;
      if (dx * dx + dy * dy > bestDistSq) continue;
      evalSegRange(b.start, b.end);
    }
  }

  return {
    s: bestS,
    dist: Math.sqrt(bestDistSq),
    x: bestX,
    y: bestY,
    tx: bestTx,
    ty: bestTy,
    angle: tangentToVehicleAngle(bestTx, bestTy),
  };
}

function buildQuadraticArc(
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  bx: number,
  by: number,
  steps: number = 8,
): { arc: Array<{ x: number; y: number }>; length: number } {
  const arc: Array<{ x: number; y: number }> = [];
  let length = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * ax + 2 * u * t * cx + t * t * bx;
    const y = u * u * ay + 2 * u * t * cy + t * t * by;
    if (i > 0) {
      length += Math.hypot(x - arc[i - 1].x, y - arc[i - 1].y);
    }
    arc.push({ x, y });
  }
  return { arc, length };
}

function classifyTurn(inTx: number, inTy: number, outTx: number, outTy: number): TurnDirection {
  const cross = inTx * outTy - inTy * outTx; // + = right in screen coords (+Y down), - = left
  const dot = inTx * outTx + inTy * outTy;
  if (dot > 0.78 && Math.abs(cross) < 0.48) return 'straight';
  return cross > 0 ? 'right' : 'left';
}

function directionParamToTangent(dir: unknown): { tx: number; ty: number } | null {
  if (dir === 'n') return { tx: 0, ty: -1 };
  if (dir === 's') return { tx: 0, ty: 1 };
  if (dir === 'e') return { tx: 1, ty: 0 };
  if (dir === 'w') return { tx: -1, ty: 0 };
  return null;
}

function computeControlApproachTangent(o: TrafficWorldObjectLike): { tx: number; ty: number } | null {
  const p = o.params;
  if (p && typeof p.approachAngle === 'number' && Number.isFinite(p.approachAngle)) {
    return { tx: Math.cos(p.approachAngle), ty: Math.sin(p.approachAngle) };
  }
  if (p && typeof p.dir === 'string') {
    // In RigWorld, traffic_light `dir` faces the oncoming traffic OR indicates travel direction;
    // try exact dir first, and callers check alignment against lane tangent.
    return directionParamToTangent(p.dir);
  }
  return null;
}

// ----------------------------------------------------------------------------
// Build Directed Lane Graph + Connections + Traffic Controls + Resources
// ----------------------------------------------------------------------------

export function buildTrafficLaneGraph(
  roads: ReadonlyArray<RoadData>,
  worldObjects: ReadonlyArray<TrafficWorldObjectLike>,
): TrafficLaneGraph {
  const lanes: TrafficLane[] = [];
  const laneById = new Map<string, TrafficLane>();

  const mergedEndLanes = new Set<string>();
  const taperedStartLanes = new Set<string>();

  // 1a. Extract roundabout zones upfront (standalone + compound parts) so roads intersecting a
  //     roundabout clip outside the island perimeter and connect tangentially to a CCW circular ring lane.
  const roundaboutZones: TrafficRoundaboutZone[] = [];
  const pushRoundaboutObj = (id: string, x: number, y: number, w: number, h: number) => {
    const outerR = Math.min(w, h) * 0.5;
    if (outerR < 65) return;
    const islandR = outerR * 0.5;
    const ringR = Math.max(islandR + 24, (islandR + outerR) * 0.5);
    roundaboutZones.push({ id, cx: x, cy: y, outerR, islandR, ringR });
  };
  for (const o of worldObjects) {
    if (o.type === 'roundabout') {
      pushRoundaboutObj(o.id, o.x, o.y, o.w, o.h);
    } else if (o.type === 'compound' && Array.isArray(o.params?.parts)) {
      const cos = Math.cos(o.angle || 0);
      const sin = Math.sin(o.angle || 0);
      const parts = o.params.parts as Array<{ type?: string; x?: number; y?: number; w?: number; h?: number }>;
      for (let pi = 0; pi < parts.length; pi++) {
        const p = parts[pi];
        if (p?.type !== 'roundabout') continue;
        const px = Number(p.x) || 0;
        const py = Number(p.y) || 0;
        pushRoundaboutObj(
          `${o.id}_p${pi}`,
          o.x + px * cos - py * sin,
          o.y + px * sin + py * cos,
          Number(p.w) || 0,
          Number(p.h) || 0,
        );
      }
    }
  }

  const clipPolylineOutsideRoundabouts = (
    pts: ReadonlyArray<{ x: number; y: number; w: number }>,
    hitRbs: ReadonlyArray<TrafficRoundaboutZone>,
  ): Array<Array<{ x: number; y: number; w: number }>> => {
    if (hitRbs.length === 0 || pts.length < 2) return [[...pts]];

    const insideAny = (x: number, y: number): boolean => {
      for (const rb of hitRbs) {
        const clipR = rb.outerR + 4;
        if (distSq(x, y, rb.cx, rb.cy) < clipR * clipR) return true;
      }
      return false;
    };

    const spans: Array<Array<{ x: number; y: number; w: number }>> = [];
    let current: Array<{ x: number; y: number; w: number }> = [];

    const pushPt = (pt: { x: number; y: number; w: number }) => {
      const prev = current[current.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.5) {
        current.push(pt);
      }
    };
    const flushSpan = () => {
      if (current.length >= 2) {
        let len = 0;
        for (let k = 1; k < current.length; k++) {
          len += Math.hypot(current[k].x - current[k - 1].x, current[k].y - current[k - 1].y);
        }
        if (len >= 28) spans.push(current);
      }
      current = [];
    };

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const segLenSq = dx * dx + dy * dy;
      if (segLenSq < 1e-6) continue;

      const cuts: number[] = [0, 1];
      for (const rb of hitRbs) {
        const clipR = rb.outerR + 4;
        const fx = a.x - rb.cx;
        const fy = a.y - rb.cy;
        const B = 2 * (fx * dx + fy * dy);
        const C = fx * fx + fy * fy - clipR * clipR;
        const disc = B * B - 4 * segLenSq * C;
        if (disc > 0) {
          const sq = Math.sqrt(disc);
          const t1 = (-B - sq) / (2 * segLenSq);
          const t2 = (-B + sq) / (2 * segLenSq);
          if (t1 > 0.001 && t1 < 0.999) cuts.push(t1);
          if (t2 > 0.001 && t2 < 0.999) cuts.push(t2);
        }
      }
      cuts.sort((u, v) => u - v);

      for (let ci = 0; ci < cuts.length - 1; ci++) {
        const t0 = cuts[ci];
        const t1 = cuts[ci + 1];
        if (t1 - t0 < 1e-4) continue;
        const tm = (t0 + t1) * 0.5;
        const mx = a.x + dx * tm;
        const my = a.y + dy * tm;
        if (insideAny(mx, my)) {
          flushSpan();
        } else {
          pushPt({
            x: a.x + dx * t0,
            y: a.y + dy * t0,
            w: a.w + (b.w - a.w) * t0,
          });
          pushPt({
            x: a.x + dx * t1,
            y: a.y + dy * t1,
            w: a.w + (b.w - a.w) * t1,
          });
        }
      }
    }
    flushSpan();
    return spans;
  };

  // 1. Build directed right-hand lanes for each road (clipping ground roads around roundabouts)
  for (const road of roads) {
    const rawCenter = sampleRoadCenterline(road, roads);
    if (rawCenter.length < 2) continue;

    const layer: 0 | 1 = road.layer === 1 ? 1 : 0;
    const avgW = rawCenter.reduce((acc, p) => acc + p.w, 0) / rawCenter.length;
    const speedLimitPxS = defaultRoadSpeedLimit(road, avgW);
    const lanesPerDir = road.lanesPerDir ?? 1;
    const isMultiHighway =
      lanesPerDir >= 2 && road.surface !== 'dirt' && road.surface !== 'desert_sand';
    const nominalFullW = Math.max(
      rawCenter.reduce((m, p) => (p.w > m ? p.w : m), 0),
      road.oneWay ? (lanesPerDir === 3 ? 208 : 144) : (lanesPerDir === 3 ? 336 : 240),
    );
    const INNER = 6;
    const EDGE = 5;
    const laneW = road.oneWay
      ? Math.max(14, (nominalFullW - 2 * EDGE) / lanesPerDir)
      : Math.max(14, (nominalFullW * 0.5 - EDGE - INNER) / lanesPerDir);
    const usableW = (w: number) => Math.max(0, road.oneWay ? w - 2 * EDGE : w * 0.5 - EDGE - INNER);
    const dirs: Array<1 | -1> = road.oneWay ? [1] : [1, -1];

    const hitRbs =
      layer === 0 && roundaboutZones.length > 0
        ? roundaboutZones.filter((rb) => {
            const clipR = rb.outerR + 4;
            return rawCenter.some((p) => distSq(p.x, p.y, rb.cx, rb.cy) < clipR * clipR);
          })
        : [];
    const centerSpans =
      hitRbs.length > 0 ? clipPolylineOutsideRoundabouts(rawCenter, hitRbs) : [rawCenter];

    const computeOffset = (w: number, laneIdx: number): number => {
      if (!isMultiHighway || lanesPerDir === 1) {
        if (lanesPerDir === 1) {
          return road.oneWay ? 0 : clamp(w * 0.25, 16, 44);
        }
        if (road.oneWay) {
          const edge = Math.max(12, w * 0.5 - 5);
          const frac = (laneIdx + 0.5) / lanesPerDir;
          return (-1 + 2 * frac) * edge;
        }
        const outer = Math.max(INNER + 14, w * 0.5 - EDGE);
        const frac = (laneIdx + 0.5) / lanesPerDir;
        return INNER + (outer - INNER) * frac;
      }
      if (road.oneWay) {
        const u = usableW(w);
        if (laneIdx === 0 && u < 1.32 * laneW) {
          return 0;
        }
        return Math.max(12, w * 0.5 - EDGE) - (laneIdx + 0.5) * laneW;
      }
      return INNER + (laneIdx + 0.5) * laneW;
    };

    const minSingleLaneLen = hitRbs.length > 0 ? 28 : 40;

    for (let centerIdx = 0; centerIdx < centerSpans.length; centerIdx++) {
      const center = centerSpans[centerIdx];
      const rbSpanTag = centerIdx === 0 ? '' : `_rb${centerIdx}`;

      const buildSpanLane = (
        ordered: Array<{ x: number; y: number; w: number }>,
        dir: 1 | -1,
        laneIdx: number,
        iStart: number,
        iEnd: number,
        spanSuffix: string,
      ): { lane: TrafficLane; idxToS: Map<number, number> } | null => {
        const lanePts: LanePoint[] = [];
        const idxToS = new Map<number, number>();
        let cumS = 0;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = iStart; i <= iEnd; i++) {
          const prev = ordered[Math.max(0, i - 1)];
          const curr = ordered[i];
          const next = ordered[Math.min(ordered.length - 1, i + 1)];
          let dx = next.x - prev.x;
          let dy = next.y - prev.y;
          const len = Math.hypot(dx, dy) || 1;
          dx /= len;
          dy /= len;

          // Right-hand side normal in screen coordinates (+Y down): (-dy, dx)
          const rx = -dy;
          const ry = dx;
          const laneOff = computeOffset(curr.w, laneIdx);
          const lx = curr.x + rx * laneOff;
          const ly = curr.y + ry * laneOff;

          if (lanePts.length > 0) {
            const prevPt = lanePts[lanePts.length - 1];
            cumS += Math.hypot(lx - prevPt.x, ly - prevPt.y);
          }
          if (lx < minX) minX = lx;
          if (ly < minY) minY = ly;
          if (lx > maxX) maxX = lx;
          if (ly > maxY) maxY = ly;

          idxToS.set(i, cumS);
          lanePts.push({
            x: lx,
            y: ly,
            s: cumS,
            tx: dx,
            ty: dy,
            angle: tangentToVehicleAngle(dx, dy),
            w: curr.w,
            laneOffsetPx: laneOff,
          });
        }

        if (cumS < (laneIdx > 0 ? 50 : minSingleLaneLen) || lanePts.length < 2) return null;

        // Recompute clean forward tangents from the offset polyline itself
        for (let i = 0; i < lanePts.length; i++) {
          const a = lanePts[Math.max(0, i - 1)];
          const b = lanePts[Math.min(lanePts.length - 1, i + 1)];
          const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          lanePts[i].tx = (b.x - a.x) / d;
          lanePts[i].ty = (b.y - a.y) / d;
          lanePts[i].angle = tangentToVehicleAngle(lanePts[i].tx, lanePts[i].ty);
        }

        const laneSpeed = Math.round(speedLimitPxS * (1 - laneIdx * 0.08));
        const lane: TrafficLane = {
          id: `${road.id}:${dir > 0 ? 'fwd' : 'rev'}${laneIdx === 0 ? '' : `_L${laneIdx}`}${rbSpanTag}${spanSuffix}`,
          roadId: road.id,
          dir,
          layer,
          oneWay: !!road.oneWay,
          lanesPerDir,
          surface: road.surface,
          speedLimitPxS: laneSpeed,
          points: lanePts,
          totalLength: cumS,
          controls: [],
          connections: [],
          junctions: [],
          minX,
          minY,
          maxX,
          maxY,
        };
        return { lane, idxToS };
      };

      for (const dir of dirs) {
        const ordered = dir === 1 ? center : [...center].reverse();
        type BuiltSpan = {
          lane: TrafficLane;
          idxToS: Map<number, number>;
          iStart: number;
          iEnd: number;
        };
        const spansByIdx: BuiltSpan[][] = Array.from({ length: lanesPerDir }, () => []);

        for (let laneIdx = 0; laneIdx < lanesPerDir; laneIdx++) {
          if (!isMultiHighway || laneIdx === 0) {
            const built = buildSpanLane(ordered, dir, laneIdx, 0, ordered.length - 1, '');
            if (built) {
              lanes.push(built.lane);
              laneById.set(built.lane.id, built.lane);
              spansByIdx[laneIdx].push({
                ...built,
                iStart: 0,
                iEnd: ordered.length - 1,
              });
            }
            continue;
          }

          // Auxiliary lanes (L1, L2): exist only across widened carriageway spans
          const minUsable = (laneIdx + 0.8) * laneW;
          const activeSpans: Array<{ iStart: number; iEnd: number }> = [];
          let runStart = -1;
          for (let i = 0; i < ordered.length; i++) {
            const active = usableW(ordered[i].w) >= minUsable;
            if (active && runStart === -1) {
              runStart = i;
            } else if (!active && runStart !== -1) {
              if (i - 1 - runStart >= 1) {
                activeSpans.push({ iStart: runStart, iEnd: i - 1 });
              }
              runStart = -1;
            }
          }
          if (runStart !== -1 && ordered.length - 1 - runStart >= 1) {
            activeSpans.push({ iStart: runStart, iEnd: ordered.length - 1 });
          }

          activeSpans.forEach((sp, sIdx) => {
            const suffix = sIdx === 0 ? '' : `_s${sIdx}`;
            const built = buildSpanLane(ordered, dir, laneIdx, sp.iStart, sp.iEnd, suffix);
            if (!built) return;
            lanes.push(built.lane);
            laneById.set(built.lane.id, built.lane);
            spansByIdx[laneIdx].push({
              ...built,
              iStart: sp.iStart,
              iEnd: sp.iEnd,
            });
          });
        }

        // Connect auxiliary highway lanes to their adjacent parent lane at converge/diverge tapers
        if (isMultiHighway) {
          for (let laneIdx = 1; laneIdx < lanesPerDir; laneIdx++) {
            const parents = spansByIdx[laneIdx - 1];
            for (const sub of spansByIdx[laneIdx]) {
              const parent =
                parents.find((p) => p.iStart <= sub.iStart && p.iEnd >= sub.iStart) ??
                parents.find((p) => p.iStart <= sub.iEnd && p.iEnd >= sub.iEnd) ??
                parents[0];
              if (!parent) continue;

              let divergeToS = 0;
              if (sub.iStart > 0) {
                taperedStartLanes.add(sub.lane.id);
                const parentJoinS = parent.idxToS.get(sub.iStart);
                if (parentJoinS !== undefined) {
                  const fromS = Math.max(10, parentJoinS - 65);
                  const toS = Math.min(sub.lane.totalLength * 0.35, 42);
                  divergeToS = toS;
                  const pFrom = sampleLaneAtS(parent.lane, fromS);
                  const pTo = sampleLaneAtS(sub.lane, toS);
                  const pivotX = (pFrom.x + pTo.x) * 0.5;
                  const pivotY = (pFrom.y + pTo.y) * 0.5;
                  const { arc, length } = buildQuadraticArc(pFrom.x, pFrom.y, pivotX, pivotY, pTo.x, pTo.y, 8);
                  parent.lane.connections.push({
                    fromLaneId: parent.lane.id,
                    fromS,
                    toLaneId: sub.lane.id,
                    toS,
                    turn: 'straight',
                    arc,
                    arcLength: length,
                    isMidRoad: true,
                  });
                }
              }

              if (sub.iEnd < ordered.length - 1) {
                mergedEndLanes.add(sub.lane.id);
                const parentDropS = parent.idxToS.get(sub.iEnd);
                if (parentDropS !== undefined) {
                  const fromS = Math.max(divergeToS + 6, sub.lane.totalLength - 32);
                  const toS = Math.min(parent.lane.totalLength - 15, parentDropS + 65);
                  const pFrom = sampleLaneAtS(sub.lane, fromS);
                  const pTo = sampleLaneAtS(parent.lane, toS);
                  const pivotX = (pFrom.x + pTo.x) * 0.5;
                  const pivotY = (pFrom.y + pTo.y) * 0.5;
                  const { arc, length } = buildQuadraticArc(pFrom.x, pFrom.y, pivotX, pivotY, pTo.x, pTo.y, 8);
                  sub.lane.connections.push({
                    fromLaneId: sub.lane.id,
                    fromS,
                    toLaneId: parent.lane.id,
                    toS,
                    turn: 'straight',
                    arc,
                    arcLength: length,
                    isMidRoad: false,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  // 1b. Build closed CCW circular lane rings for roundabouts and wire approach/exit arms tangentially
  const pushPivotOutFromCenter = (
    px: number,
    py: number,
    rb: TrafficRoundaboutZone,
    minR: number,
  ): { x: number; y: number } => {
    const dx = px - rb.cx;
    const dy = py - rb.cy;
    const d = Math.hypot(dx, dy);
    if (d >= minR) return { x: px, y: py };
    if (d < 1e-3) return { x: rb.cx + minR, y: rb.cy };
    return { x: rb.cx + (dx / d) * minR, y: rb.cy + (dy / d) * minR };
  };

  for (const rb of roundaboutZones) {
    const attachR = rb.outerR + 68;
    const attachR2 = attachR * attachR;
    const approachLanes: TrafficLane[] = [];
    const exitLanes: TrafficLane[] = [];
    const armAngles: number[] = [];

    for (const lane of lanes) {
      if (lane.layer !== 0 || lane.roundabout) continue;
      const startPt = lane.points[0];
      const endPt = lane.points[lane.points.length - 1];
      if (distSq(endPt.x, endPt.y, rb.cx, rb.cy) <= attachR2) {
        approachLanes.push(lane);
        armAngles.push(Math.atan2(endPt.y - rb.cy, endPt.x - rb.cx));
      }
      if (distSq(startPt.x, startPt.y, rb.cx, rb.cy) <= attachR2) {
        exitLanes.push(lane);
        armAngles.push(Math.atan2(startPt.y - rb.cy, startPt.x - rb.cx));
      }
    }

    if (approachLanes.length === 0 && exitLanes.length === 0) continue;

    // Place seam theta0 in the middle of the largest angular gap between connected arms
    let theta0 = -Math.PI * 0.25;
    if (armAngles.length >= 2) {
      const sortedA = [...armAngles].sort((a, b) => a - b);
      let maxGap = -1;
      for (let gi = 0; gi < sortedA.length; gi++) {
        const a0 = sortedA[gi];
        const a1 = gi + 1 < sortedA.length ? sortedA[gi + 1] : sortedA[0] + Math.PI * 2;
        const gap = a1 - a0;
        if (gap > maxGap) {
          maxGap = gap;
          theta0 = a0 + gap * 0.5;
        }
      }
    } else if (armAngles.length === 1) {
      theta0 = armAngles[0] + Math.PI;
    }

    // Build 48-segment CCW ring (anti-horário on screen: North -> West -> South -> East -> North)
    const RING_SEGS = 48;
    const ringPts: LanePoint[] = [];
    const circumference = Math.PI * 2 * rb.ringR;
    const ringTrackW = Math.max(46, (rb.outerR - rb.islandR) * 0.92);
    for (let k = 0; k <= RING_SEGS; k++) {
      const frac = k / RING_SEGS;
      const theta = theta0 - frac * Math.PI * 2;
      const x = rb.cx + Math.cos(theta) * rb.ringR;
      const y = rb.cy + Math.sin(theta) * rb.ringR;
      const tx = Math.sin(theta);
      const ty = -Math.cos(theta);
      ringPts.push({
        x,
        y,
        s: frac * circumference,
        tx,
        ty,
        angle: tangentToVehicleAngle(tx, ty),
        w: ringTrackW,
      });
    }

    const ringLane: TrafficLane = {
      id: `__roundabout_${rb.id}`,
      roadId: `__rb_${rb.id}`,
      dir: 1,
      layer: 0,
      oneWay: true,
      surface: 'asphalt',
      speedLimitPxS: 68,
      points: ringPts,
      totalLength: circumference,
      controls: [],
      connections: [],
      junctions: [],
      roundabout: rb,
      minX: rb.cx - rb.ringR - 12,
      minY: rb.cy - rb.ringR - 12,
      maxX: rb.cx + rb.ringR + 12,
      maxY: rb.cy + rb.ringR + 12,
    };
    lanes.push(ringLane);
    laneById.set(ringLane.id, ringLane);
    mergedEndLanes.add(ringLane.id);

    const thetaToRingS = (theta: number): number => {
      const cwDist = (((theta0 - theta) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      return clamp((cwDist / (Math.PI * 2)) * circumference, 1, circumference - 1);
    };

    for (const appLane of approachLanes) {
      mergedEndLanes.add(appLane.id);
      const endPt = appLane.points[appLane.points.length - 1];
      const entryTheta = Math.atan2(endPt.y - rb.cy, endPt.x - rb.cx);
      const fromS = Math.max(0, appLane.totalLength - 18);
      const pFrom = sampleLaneAtS(appLane, fromS);

      const mergeTheta = entryTheta - 0.34;
      const toS = thetaToRingS(mergeTheta);
      const pTo = sampleLaneAtS(ringLane, toS);

      const rawPivotX = (pFrom.x + pTo.x) * 0.5;
      const rawPivotY = (pFrom.y + pTo.y) * 0.5;
      const safePivot = pushPivotOutFromCenter(rawPivotX, rawPivotY, rb, rb.ringR + 12);
      const { arc, length } = buildQuadraticArc(
        pFrom.x,
        pFrom.y,
        safePivot.x,
        safePivot.y,
        pTo.x,
        pTo.y,
        10,
      );

      appLane.connections.push({
        fromLaneId: appLane.id,
        fromS,
        toLaneId: ringLane.id,
        toS,
        turn: 'right',
        arc,
        arcLength: length,
        isMidRoad: false,
      });

      const yieldS = Math.max(2, fromS - 18);
      const yieldPose = sampleLaneAtS(appLane, yieldS);
      appLane.controls.push({
        id: `__rb_yield:${rb.id}:${appLane.id}`,
        kind: 'roundabout',
        s: yieldS,
        x: yieldPose.x,
        y: yieldPose.y,
        zoneLength: 55,
        speedLimitPxS: 68,
      });
    }

    for (const exitLane of exitLanes) {
      const startPt = exitLane.points[0];
      const exitTheta = Math.atan2(startPt.y - rb.cy, startPt.x - rb.cx);
      const departTheta = exitTheta + 0.34;
      const fromS = thetaToRingS(departTheta);
      const toS = Math.min(exitLane.totalLength * 0.45, 22);
      const pFrom = sampleLaneAtS(ringLane, fromS);
      const pTo = sampleLaneAtS(exitLane, toS);

      const rawPivotX = (pFrom.x + pTo.x) * 0.5;
      const rawPivotY = (pFrom.y + pTo.y) * 0.5;
      const safePivot = pushPivotOutFromCenter(rawPivotX, rawPivotY, rb, rb.ringR + 12);
      const { arc, length } = buildQuadraticArc(
        pFrom.x,
        pFrom.y,
        safePivot.x,
        safePivot.y,
        pTo.x,
        pTo.y,
        10,
      );

      ringLane.connections.push({
        fromLaneId: ringLane.id,
        fromS,
        toLaneId: exitLane.id,
        toS,
        turn: 'right',
        arc,
        arcLength: length,
        isMidRoad: true,
      });
    }
  }

  // Build deterministic spatial hash index of lanes for O(nearby) queries across Steps 2 & 3
  const LANE_CELL = 512;
  const laneGrid = new Map<string, number[]>();
  const lanesByRoadId = new Map<string, TrafficLane[]>();
  const incomingLaneIds = new Set<string>();
  const seenStamp = new Int32Array(lanes.length);
  let curStamp = 1;

  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i];
    for (const c of lane.connections) incomingLaneIds.add(c.toLaneId);
    let byRoad = lanesByRoadId.get(lane.roadId);
    if (!byRoad) {
      byRoad = [];
      lanesByRoadId.set(lane.roadId, byRoad);
    }
    byRoad.push(lane);

    const cx0 = Math.floor(lane.minX / LANE_CELL);
    const cx1 = Math.floor(lane.maxX / LANE_CELL);
    const cy0 = Math.floor(lane.minY / LANE_CELL);
    const cy1 = Math.floor(lane.maxY / LANE_CELL);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = `${cx}_${cy}`;
        let bucket = laneGrid.get(key);
        if (!bucket) {
          bucket = [];
          laneGrid.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const queryLaneIndicesBox = (minX: number, minY: number, maxX: number, maxY: number): number[] => {
    const stamp = curStamp++;
    const out: number[] = [];
    const cx0 = Math.floor(minX / LANE_CELL);
    const cx1 = Math.floor(maxX / LANE_CELL);
    const cy0 = Math.floor(minY / LANE_CELL);
    const cy1 = Math.floor(maxY / LANE_CELL);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const bucket = laneGrid.get(`${cx}_${cy}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          if (seenStamp[idx] !== stamp) {
            seenStamp[idx] = stamp;
            out.push(idx);
          }
        }
      }
    }
    if (out.length > 1) out.sort((a, b) => a - b);
    return out;
  };

  // 2. Discover intersections & connect lanes smoothly (endpoint-to-endpoint AND mid-road crossings)
  const intersections: TrafficIntersectionHint[] = [];
  const pushIntersectionHint = (x: number, y: number, radius: number, layer: 0 | 1) => {
    for (const h of intersections) {
      if (h.layer === layer && distSq(h.x, h.y, x, y) < 110 * 110) {
        h.x = (h.x + x) * 0.5;
        h.y = (h.y + y) * 0.5;
        h.radius = Math.max(h.radius, radius);
        return;
      }
    }
    intersections.push({ x, y, radius, layer });
  };

  // 2a. End-of-lane connections (same-layer junctions AND ground <-> bridge ramp portals at z≈0)
  for (const laneA of lanes) {
    if (mergedEndLanes.has(laneA.id)) continue;
    const endPt = laneA.points[laneA.points.length - 1];
    const searchRadius = Math.max(135, endPt.w * 1.15);
    // Bridge ramp portals are welded directly to their approach roads (never 200px away across an underpass!)
    const rampPortalRadius = Math.min(78, Math.max(54, endPt.w * 0.55));
    const maxQueryR = Math.max(searchRadius, rampPortalRadius);
    const candidates = queryLaneIndicesBox(
      endPt.x - maxQueryR,
      endPt.y - maxQueryR,
      endPt.x + maxQueryR,
      endPt.y + maxQueryR,
    );

    for (let k = 0; k < candidates.length; k++) {
      const laneB = lanes[candidates[k]];
      if (laneA.id === laneB.id || laneB.roundabout) continue;
      // Avoid immediate U-turn onto opposite lane of same road unless nothing else exists (handled below)
      if (laneA.roadId === laneB.roadId) continue;

      const crossLayer = laneA.layer !== laneB.layer;
      const effectiveRadius = crossLayer ? rampPortalRadius : searchRadius;
      if (crossLayer) {
        // Cross-layer transitions are ONLY allowed at ground-level bridge ramp portals:
        //  - Leaving a bridge ramp (L1 end -> L0 ground road within tight portal radius)
        //  - Entering a bridge ramp (L0 end -> L1 start portal ONLY, never onto an elevated mid-deck)
        if (laneA.layer === 0 && laneB.layer === 1) {
          const startB = laneB.points[0];
          if (distSq(endPt.x, endPt.y, startB.x, startB.y) > effectiveRadius * effectiveRadius) {
            continue;
          }
        }
      }

      // Quick AABB check
      if (
        endPt.x < laneB.minX - effectiveRadius ||
        endPt.x > laneB.maxX + effectiveRadius ||
        endPt.y < laneB.minY - effectiveRadius ||
        endPt.y > laneB.maxY + effectiveRadius
      ) {
        continue;
      }

      const proj = projectPointOntoLane(laneB, endPt.x, endPt.y);
      if (proj.dist > effectiveRadius) continue;
      // Auxiliary lanes that spawn mid-highway should only be entered via diverge from their inner lane, not raw endpoint jumps
      if (taperedStartLanes.has(laneB.id) && proj.s < 40) continue;
      // Must leave enough runway on laneB
      if (proj.s > laneB.totalLength - 45) continue;

      // Ground -> Bridge portal must enter near the foot of the ramp (z <= 0.25), never mid-span
      if (crossLayer && laneA.layer === 0 && laneB.layer === 1) {
        const maxRampS = Math.min(85, laneB.totalLength * 0.22);
        if (proj.s > maxRampS) continue;
      }

      // Reject sharp U-turns (heading nearly reversed)
      const dot = endPt.tx * proj.tx + endPt.ty * proj.ty;
      if (dot < -0.62) continue;

      const entryS = Math.min(laneB.totalLength - 20, proj.s + Math.min(55, laneB.totalLength * 0.25));
      const exitSample = sampleLaneAtS(laneA, Math.max(0, laneA.totalLength - 28));
      const targetSample = sampleLaneAtS(laneB, entryS);
      const pivotX = (endPt.x + proj.x) * 0.5;
      const pivotY = (endPt.y + proj.y) * 0.5;
      const { arc, length } = buildQuadraticArc(
        exitSample.x,
        exitSample.y,
        pivotX,
        pivotY,
        targetSample.x,
        targetSample.y,
        8,
      );

      laneA.connections.push({
        fromLaneId: laneA.id,
        fromS: exitSample.s,
        toLaneId: laneB.id,
        toS: entryS,
        turn: classifyTurn(exitSample.tx, exitSample.ty, targetSample.tx, targetSample.ty),
        arc,
        arcLength: length,
        isMidRoad: false,
      });
      incomingLaneIds.add(laneB.id);

      if (proj.s > 35 || Math.abs(dot) < 0.72) {
        pushIntersectionHint(pivotX, pivotY, Math.max(endPt.w, targetSample.w) * 0.9, laneA.layer);
      }
    }
  }

  // 2a-bis. Mid-road ground-to-bridge ramp entries (ONLY when a layer-1 bridge ramp has no endpoint approach and tees off a continuous layer-0 road)
  for (const bridgeLane of lanes) {
    if (bridgeLane.layer !== 1 || bridgeLane.totalLength < 60) continue;
    if (incomingLaneIds.has(bridgeLane.id)) continue;

    const startB = bridgeLane.points[0];
    const rampSearch = Math.min(72, Math.max(48, startB.w * 0.52));
    const candidates = queryLaneIndicesBox(
      startB.x - rampSearch,
      startB.y - rampSearch,
      startB.x + rampSearch,
      startB.y + rampSearch,
    );

    for (let k = 0; k < candidates.length; k++) {
      const groundLane = lanes[candidates[k]];
      if (groundLane.layer !== 0 || groundLane.roadId === bridgeLane.roadId) continue;
      if (
        startB.x < groundLane.minX - rampSearch ||
        startB.x > groundLane.maxX + rampSearch ||
        startB.y < groundLane.minY - rampSearch ||
        startB.y > groundLane.maxY + rampSearch
      ) {
        continue;
      }
      const proj = projectPointOntoLane(groundLane, startB.x, startB.y);
      if (proj.dist > rampSearch) continue;
      if (proj.s < 65 || proj.s > groundLane.totalLength - 65) continue;

      const dot = proj.tx * startB.tx + proj.ty * startB.ty;
      if (dot < -0.58) continue;

      const fromS = Math.max(20, proj.s - 48);
      const toS = Math.min(bridgeLane.totalLength - 20, 48);
      const dup = groundLane.connections.some(
        (c) => c.toLaneId === bridgeLane.id && Math.abs(c.fromS - fromS) < 110,
      );
      if (dup) continue;

      const pFrom = sampleLaneAtS(groundLane, fromS);
      const pTo = sampleLaneAtS(bridgeLane, toS);
      const pivotX = (proj.x + startB.x) * 0.5;
      const pivotY = (proj.y + startB.y) * 0.5;
      const { arc, length } = buildQuadraticArc(pFrom.x, pFrom.y, pivotX, pivotY, pTo.x, pTo.y, 8);
      groundLane.connections.push({
        fromLaneId: groundLane.id,
        fromS,
        toLaneId: bridgeLane.id,
        toS,
        turn: classifyTurn(pFrom.tx, pFrom.ty, pTo.tx, pTo.ty),
        arc,
        arcLength: length,
        isMidRoad: true,
      });
    }
  }

  // 2b. Mid-road T-junctions & 4-way crossroads (segment-segment crossings between distinct roads on same layer)
  const segIntersects = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
  ): { x: number; y: number; t: number; u: number } | null => {
    const rX = bx - ax;
    const rY = by - ay;
    const sX = dx - cx;
    const sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-5) return null;
    const qpx = cx - ax;
    const qpy = cy - ay;
    const t = (qpx * sY - qpy * sX) / denom;
    const u = (qpx * rY - qpy * rX) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      return { x: ax + t * rX, y: ay + t * rY, t, u };
    }
    return null;
  };

  for (let i = 0; i < lanes.length; i++) {
    const laneA = lanes[i];
    const stepA = Math.max(1, Math.floor(laneA.points.length / 45));
    const candidates = queryLaneIndicesBox(
      laneA.minX - 60,
      laneA.minY - 60,
      laneA.maxX + 60,
      laneA.maxY + 60,
    );
    for (let k = 0; k < candidates.length; k++) {
      const j = candidates[k];
      if (j <= i) continue;
      const laneB = lanes[j];
      if (laneA.roundabout || laneB.roundabout) continue;
      if (laneA.layer !== laneB.layer || laneA.roadId === laneB.roadId) continue;
      if (
        laneA.maxX < laneB.minX - 60 ||
        laneA.minX > laneB.maxX + 60 ||
        laneA.maxY < laneB.minY - 60 ||
        laneA.minY > laneB.maxY + 60
      ) {
        continue;
      }

      // Stride by 2 samples for speed while keeping full accuracy
      const stepB = Math.max(1, Math.floor(laneB.points.length / 45));
      let foundCrossing: { x: number; y: number; sA: number; sB: number } | null = null;

      for (let a = 0; a < laneA.points.length - 1 && !foundCrossing; a += stepA) {
        const a2 = Math.min(laneA.points.length - 1, a + stepA);
        const pa1 = laneA.points[a];
        const pa2 = laneA.points[a2];
        const axMin = pa1.x < pa2.x ? pa1.x : pa2.x;
        const axMax = pa1.x > pa2.x ? pa1.x : pa2.x;
        const ayMin = pa1.y < pa2.y ? pa1.y : pa2.y;
        const ayMax = pa1.y > pa2.y ? pa1.y : pa2.y;
        if (axMax < laneB.minX || axMin > laneB.maxX || ayMax < laneB.minY || ayMin > laneB.maxY) {
          continue;
        }
        for (let b = 0; b < laneB.points.length - 1; b += stepB) {
          const b2 = Math.min(laneB.points.length - 1, b + stepB);
          const pb1 = laneB.points[b];
          const pb2 = laneB.points[b2];
          if (
            axMax < (pb1.x < pb2.x ? pb1.x : pb2.x) ||
            axMin > (pb1.x > pb2.x ? pb1.x : pb2.x) ||
            ayMax < (pb1.y < pb2.y ? pb1.y : pb2.y) ||
            ayMin > (pb1.y > pb2.y ? pb1.y : pb2.y)
          ) {
            continue;
          }
          const hit = segIntersects(pa1.x, pa1.y, pa2.x, pa2.y, pb1.x, pb1.y, pb2.x, pb2.y);
          if (hit) {
            foundCrossing = {
              x: hit.x,
              y: hit.y,
              sA: pa1.s + (pa2.s - pa1.s) * hit.t,
              sB: pb1.s + (pb2.s - pb1.s) * hit.u,
            };
            break;
          }
        }
      }

      if (!foundCrossing) continue;

      pushIntersectionHint(foundCrossing.x, foundCrossing.y, 105, laneA.layer);

      // Allow A -> B turn and B -> A turn if enough distance remains on the target lane
      const addMidTurn = (fromLane: TrafficLane, fromCrossS: number, toLane: TrafficLane, toCrossS: number) => {
        if (fromCrossS < 70 || toCrossS > toLane.totalLength - 85) return;
        const fromS = Math.max(20, fromCrossS - 52);
        const toS = Math.min(toLane.totalLength - 20, toCrossS + 52);
        const pFrom = sampleLaneAtS(fromLane, fromS);
        const pTo = sampleLaneAtS(toLane, toS);
        const dot = pFrom.tx * pTo.tx + pFrom.ty * pTo.ty;
        if (dot < -0.58) return;

        // Avoid duplicate connections to same target lane near same station
        const dup = fromLane.connections.some(
          (c) => c.toLaneId === toLane.id && Math.abs(c.fromS - fromS) < 110,
        );
        if (dup) return;

        const { arc, length } = buildQuadraticArc(
          pFrom.x,
          pFrom.y,
          foundCrossing!.x,
          foundCrossing!.y,
          pTo.x,
          pTo.y,
          8,
        );
        fromLane.connections.push({
          fromLaneId: fromLane.id,
          fromS,
          toLaneId: toLane.id,
          toS,
          turn: classifyTurn(pFrom.tx, pFrom.ty, pTo.tx, pTo.ty),
          arc,
          arcLength: length,
          isMidRoad: true,
        });
      };

      addMidTurn(laneA, foundCrossing.sA, laneB, foundCrossing.sB);
      addMidTurn(laneB, foundCrossing.sB, laneA, foundCrossing.sA);
    }
  }

  // 2c. Last-resort U-turn fallback: give every two-way lane a smooth U-turn connection onto the
  // opposite carriageway. It is flagged `isUTurn` and only used when a vehicle has NO legal forward
  // exit (e.g. all turns forbidden by signs, or a true dead-end), so it can turn back and keep moving
  // instead of stopping forever.
  for (const lane of lanes) {
    if (lane.layer === 0 && !lane.oneWay && !mergedEndLanes.has(lane.id) && !lane.connections.some((c) => c.isUTurn)) {
      const oppId = `${lane.roadId}:${lane.dir > 0 ? 'rev' : 'fwd'}`;
      const opp = laneById.get(oppId);
      if (opp && opp.totalLength > 60) {
        const pFrom = sampleLaneAtS(lane, Math.max(0, lane.totalLength - 20));
        const pTo = sampleLaneAtS(opp, Math.min(opp.totalLength - 10, 26));
        const pivotX = (pFrom.x + pTo.x) * 0.5 + pFrom.tx * 28;
        const pivotY = (pFrom.y + pTo.y) * 0.5 + pFrom.ty * 28;
        const { arc, length } = buildQuadraticArc(pFrom.x, pFrom.y, pivotX, pivotY, pTo.x, pTo.y, 8);
        lane.connections.push({
          fromLaneId: lane.id,
          fromS: pFrom.s,
          toLaneId: opp.id,
          toS: pTo.s,
          turn: 'left',
          arc,
          arcLength: length,
          isMidRoad: false,
          isUTurn: true,
        });
      }
    }
    lane.connections.sort((a, b) => a.fromS - b.fromS);
  }

  // 3. Index traffic lights, ALL road sign variants, crosswalks, roundabouts, buildings & emergency stations
  const noParkingZones: Array<{ x: number; y: number }> = [];
  const parkingSignZones: Array<{ x: number; y: number }> = [];
  const buildings: TrafficBuildingPoint[] = [];
  const emergencyStationSeeds: Array<{ id: string; kind: TrafficEmergencyStation['kind']; x: number; y: number }> = [];

  interface SignControlSpec {
    kind: LaneControlKind;
    offsetBack: number;
    zoneLength: number;
    speedLimitPxS?: number;
    heavySpeedLimitPxS?: number;
    lateralOffsetPx?: number;
  }

  const mapSignVariantToSpec = (variant: string): SignControlSpec | null => {
    switch (variant) {
      case 'stop':
        return { kind: 'stop', offsetBack: 28, zoneLength: 28 };
      case 'yield':
        return { kind: 'yield', offsetBack: 28, zoneLength: 28 };
      case 'priority_road':
        return { kind: 'priority_road', offsetBack: 32, zoneLength: 320 };
      case 'roundabout':
        return { kind: 'roundabout_sign', offsetBack: 32, zoneLength: 150, speedLimitPxS: 66 };
      case 'mandatory_straight':
        return { kind: 'mandatory_straight', offsetBack: 32, zoneLength: 85 };
      case 'mandatory_right':
        return { kind: 'mandatory_right', offsetBack: 32, zoneLength: 85 };
      case 'mandatory_left':
        return { kind: 'mandatory_left', offsetBack: 32, zoneLength: 85 };
      case 'keep_right':
        return {
          kind: 'keep_right',
          offsetBack: 10,
          zoneLength: 170,
          speedLimitPxS: 96,
          lateralOffsetPx: 10,
        };
      case 'no_entry':
        return { kind: 'no_entry', offsetBack: 24, zoneLength: 70 };
      case 'no_trucks':
        return { kind: 'no_trucks', offsetBack: 24, zoneLength: 70 };
      case 'trucks_only':
        return { kind: 'trucks_only', offsetBack: 24, zoneLength: 70 };
      case 'speed_30':
        return { kind: 'speed_30', offsetBack: 0, zoneLength: 320, speedLimitPxS: 68 };
      case 'speed':
        return { kind: 'speed_50', offsetBack: 0, zoneLength: 320, speedLimitPxS: 104 };
      case 'speed_80':
        return { kind: 'speed_80', offsetBack: 0, zoneLength: 360, speedLimitPxS: 148 };
      case 'speed_120':
        return { kind: 'speed_120', offsetBack: 0, zoneLength: 420, speedLimitPxS: 205 };
      case 'parking':
        return { kind: 'parking', offsetBack: 0, zoneLength: 220, speedLimitPxS: 92 };
      case 'pedestrian':
        return { kind: 'pedestrian', offsetBack: 24, zoneLength: 140, speedLimitPxS: 72 };
      case 'danger_roundabout':
        return { kind: 'danger_roundabout', offsetBack: 24, zoneLength: 150, speedLimitPxS: 78 };
      case 'danger_curve':
        return {
          kind: 'danger_curve',
          offsetBack: 10,
          zoneLength: 200,
          speedLimitPxS: 80,
          heavySpeedLimitPxS: 68,
        };
      case 'danger_work':
        return { kind: 'danger_work', offsetBack: 10, zoneLength: 240, speedLimitPxS: 62 };
      case 'steep_uphill':
        return {
          kind: 'steep_uphill',
          offsetBack: 0,
          zoneLength: 260,
          speedLimitPxS: 94,
          heavySpeedLimitPxS: 68,
        };
      case 'steep_downhill':
        return {
          kind: 'steep_downhill',
          offsetBack: 0,
          zoneLength: 260,
          speedLimitPxS: 88,
          heavySpeedLimitPxS: 64,
        };
      default:
        return null;
    }
  };

  for (const o of worldObjects) {
    if (o.type === 'building') {
      const bv = String(o.variant ?? o.params?.variant ?? 'commercial');
      buildings.push({ x: o.x, y: o.y, variant: bv });
      if (bv === 'hospital' || bv === 'police_station' || bv === 'fire_station') {
        emergencyStationSeeds.push({ id: o.id, kind: bv, x: o.x, y: o.y });
      }
    }

    if (o.type === 'traffic_light') {
      const group: 0 | 1 = o.params?.group === 1 ? 1 : 0;
      const approach = computeControlApproachTangent(o);

      let bestLane: TrafficLane | null = null;
      let bestScore = Infinity;
      let bestProj: ReturnType<typeof projectPointOntoLane> | null = null;

      const candidates = queryLaneIndicesBox(o.x - 140, o.y - 140, o.x + 140, o.y + 140);
      for (let k = 0; k < candidates.length; k++) {
        const lane = lanes[candidates[k]];
        if (lane.layer !== 0 || lane.roundabout) continue;
        if (
          o.x < lane.minX - 140 ||
          o.x > lane.maxX + 140 ||
          o.y < lane.minY - 140 ||
          o.y > lane.maxY + 140
        ) {
          continue;
        }
        const proj = projectPointOntoLane(lane, o.x, o.y);
        if (proj.dist > Math.max(92, lane.points[0].w * 0.95)) continue;
        if (approach) {
          const dot = proj.tx * approach.tx + proj.ty * approach.ty;
          if (dot < 0.45) continue;
        }
        const score = proj.dist;
        if (score < bestScore) {
          bestScore = score;
          bestLane = lane;
          bestProj = proj;
        }
      }

      if (bestLane && bestProj) {
        // Painted white STOP bar in WorldObjects is 6px upstream of the signal post; stop just behind it
        const stopS = Math.max(10, bestProj.s - 10);
        const stopPt = sampleLaneAtS(bestLane, stopS);
        bestLane.controls.push({
          id: o.id,
          kind: 'traffic_light',
          s: stopS,
          x: stopPt.x,
          y: stopPt.y,
          group,
          zoneLength: 26,
        });
        pushIntersectionHint(o.x, o.y, 110, 0);
      }
    } else if (o.type === 'sign') {
      const variant = String(o.variant ?? o.params?.variant ?? '');
      if (variant === 'no_parking') {
        noParkingZones.push({ x: o.x, y: o.y });
        continue;
      }
      if (variant === 'parking') {
        parkingSignZones.push({ x: o.x, y: o.y });
      }

      const approach = computeControlApproachTangent(o);

      // `one_way` sign enforces one-way travel along the signed lane and adds `no_entry` to any opposing lane on that road
      if (variant === 'one_way') {
        const candidates = queryLaneIndicesBox(o.x - 110, o.y - 110, o.x + 110, o.y + 110);
        for (let k = 0; k < candidates.length; k++) {
          const lane = lanes[candidates[k]];
          if (lane.layer !== 0 || lane.oneWay) continue;
          if (
            o.x < lane.minX - 110 ||
            o.x > lane.maxX + 110 ||
            o.y < lane.minY - 110 ||
            o.y > lane.maxY + 110
          ) {
            continue;
          }
          const proj = projectPointOntoLane(lane, o.x, o.y);
          if (proj.dist > Math.max(85, lane.points[0].w * 0.85)) continue;
          if (approach) {
            const dot = proj.tx * approach.tx + proj.ty * approach.ty;
            if (dot < 0.45) continue;
          } else {
            const rx = -proj.ty;
            const ry = proj.tx;
            const sideDot = (o.x - proj.x) * rx + (o.y - proj.y) * ry;
            if (sideDot < -12) continue;
          }
          // Block all opposing-direction lanes on this road segment
          const roadLanes = lanesByRoadId.get(lane.roadId) ?? [];
          for (const opp of roadLanes) {
            if (opp.dir === lane.dir || opp.layer !== 0) continue;
            const oppProj = projectPointOntoLane(opp, o.x, o.y);
            const ctrlS = Math.max(10, oppProj.s - 20);
            const pt = sampleLaneAtS(opp, ctrlS);
            opp.controls.push({
              id: `${o.id}:one_way_block:${opp.id}`,
              kind: 'no_entry',
              s: ctrlS,
              x: pt.x,
              y: pt.y,
              zoneLength: 70,
            });
          }
        }
        continue;
      }

      const spec = mapSignVariantToSpec(variant);
      if (!spec) continue;

      const candidates = queryLaneIndicesBox(o.x - 110, o.y - 110, o.x + 110, o.y + 110);
      for (let k = 0; k < candidates.length; k++) {
        const lane = lanes[candidates[k]];
        if (lane.layer !== 0) continue;
        if (
          o.x < lane.minX - 110 ||
          o.x > lane.maxX + 110 ||
          o.y < lane.minY - 110 ||
          o.y > lane.maxY + 110
        ) {
          continue;
        }
        const proj = projectPointOntoLane(lane, o.x, o.y);
        if (proj.dist > Math.max(85, lane.points[0].w * 0.85)) continue;

        if (approach) {
          const dot = proj.tx * approach.tx + proj.ty * approach.ty;
          if (dot < 0.45) continue;
        } else if (!lane.oneWay) {
          // On two-way roads, signs stand on the right curb of the lane they govern
          const rx = -proj.ty;
          const ry = proj.tx;
          const sideDot = (o.x - proj.x) * rx + (o.y - proj.y) * ry;
          if (sideDot < -12) continue;
        }

        const ctrlS = Math.max(10, proj.s - spec.offsetBack);
        const pt = sampleLaneAtS(lane, ctrlS);
        lane.controls.push({
          id: `${o.id}:${lane.id}`,
          kind: spec.kind,
          s: ctrlS,
          x: pt.x,
          y: pt.y,
          zoneLength: spec.zoneLength,
          speedLimitPxS: spec.speedLimitPxS,
          heavySpeedLimitPxS: spec.heavySpeedLimitPxS,
          lateralOffsetPx: spec.lateralOffsetPx,
        });
      }
    } else if (o.type === 'crosswalk') {
      const candidates = queryLaneIndicesBox(o.x - 100, o.y - 100, o.x + 100, o.y + 100);
      for (let k = 0; k < candidates.length; k++) {
        const lane = lanes[candidates[k]];
        if (lane.layer !== 0) continue;
        if (
          o.x < lane.minX - 100 ||
          o.x > lane.maxX + 100 ||
          o.y < lane.minY - 100 ||
          o.y > lane.maxY + 100
        ) {
          continue;
        }
        const proj = projectPointOntoLane(lane, o.x, o.y);
        if (proj.dist > Math.max(70, o.w * 0.65)) continue;
        const pt = sampleLaneAtS(lane, proj.s);
        lane.controls.push({
          id: `${o.id}:${lane.id}`,
          kind: 'crosswalk',
          s: Math.max(0, proj.s - 34),
          x: pt.x,
          y: pt.y,
          zoneLength: 82,
          speedLimitPxS: 76,
        });
      }
    } else if (o.type === 'roundabout') {
      const r = Math.max(o.w, o.h) * 0.5 + 36;
      pushIntersectionHint(o.x, o.y, r + 40, 0);
      // Roads overlapping a generated roundabout ring already received perimeter yield controls in Step 1b;
      // only attach fallback roundabout controls when no dedicated ring lane exists for this object.
      if (!laneById.has(`__roundabout_${o.id}`)) {
        const pad = r + 60;
        const candidates = queryLaneIndicesBox(o.x - pad, o.y - pad, o.x + pad, o.y + pad);
        for (let k = 0; k < candidates.length; k++) {
          const lane = lanes[candidates[k]];
          if (lane.layer !== 0 || lane.roundabout) continue;
          if (
            o.x < lane.minX - pad ||
            o.x > lane.maxX + pad ||
            o.y < lane.minY - pad ||
            o.y > lane.maxY + pad
          ) {
            continue;
          }
          const proj = projectPointOntoLane(lane, o.x, o.y);
          if (proj.dist > r + 48) continue;
          const pt = sampleLaneAtS(lane, proj.s);
          lane.controls.push({
            id: `${o.id}:${lane.id}`,
            kind: 'roundabout',
            s: Math.max(0, proj.s - r * 0.7),
            x: pt.x,
            y: pt.y,
            zoneLength: r * 1.6,
            speedLimitPxS: 74,
          });
        }
      }
    }
  }

  for (const lane of lanes) {
    lane.controls.sort((a, b) => a.s - b.s);
    // Ensure mid-road turns at controlled junctions never trigger BEFORE the stop/yield line
    for (const conn of lane.connections) {
      if (!conn.isMidRoad) continue;
      for (const ctrl of lane.controls) {
        if (
          (ctrl.kind === 'traffic_light' || ctrl.kind === 'stop' || ctrl.kind === 'yield') &&
          conn.fromS >= ctrl.s - 45 &&
          conn.fromS < ctrl.s + 14
        ) {
          conn.fromS = Math.min(lane.totalLength - 10, ctrl.s + 14);
          // Re-anchor the first waypoint of the arc cleanly to the adjusted fromS
          if (conn.arc.length >= 2) {
            const pNew = sampleLaneAtS(lane, conn.fromS);
            conn.arc[0] = { x: pNew.x, y: pNew.y };
            let rebuiltLen = 0;
            for (let k = 0; k < conn.arc.length - 1; k++) {
              rebuiltLen += Math.hypot(
                conn.arc[k + 1].x - conn.arc[k].x,
                conn.arc[k + 1].y - conn.arc[k].y,
              );
            }
            conn.arcLength = Math.max(1, rebuiltLen);
          }
        }
      }
    }
    lane.connections.sort((a, b) => a.fromS - b.fromS);

    // Group mid-road & end-of-lane connections into unified JunctionGroups so each vehicle
    // decides ONCE per intersection among ALL legal directions (straight / left / right)
    // instead of prematurely locking onto whichever turn's fromS arrives first.
    const buildGroup = (
      id: string,
      isEndOfLane: boolean,
      conns: LaneConnection[],
    ): JunctionGroup => {
      let minS = Infinity;
      let maxS = -Infinity;
      let sumX = 0;
      let sumY = 0;
      for (const c of conns) {
        if (c.fromS < minS) minS = c.fromS;
        if (c.fromS > maxS) maxS = c.fromS;
        const midPt = c.arc[Math.floor(c.arc.length * 0.5)] ?? c.arc[0];
        if (midPt) {
          sumX += midPt.x;
          sumY += midPt.y;
        }
      }
      const entryS = Number.isFinite(minS) ? minS : Math.max(0, lane.totalLength - 28);
      const entryPose = sampleLaneAtS(lane, entryS);
      let centerX = conns.length > 0 ? sumX / conns.length : entryPose.x + entryPose.tx * 52;
      let centerY = conns.length > 0 ? sumY / conns.length : entryPose.y + entryPose.ty * 52;
      let radius = Math.max(85, entryPose.w * 0.85);

      // Snap center to the closest pre-indexed intersection hint on the same layer if nearby
      for (const h of intersections) {
        if (h.layer !== lane.layer) continue;
        if (distSq(h.x, h.y, centerX, centerY) < 120 * 120) {
          centerX = h.x;
          centerY = h.y;
          radius = Math.max(radius, h.radius);
          break;
        }
      }

      let roundabout: TrafficRoundaboutZone | undefined;
      for (const c of conns) {
        const destRing = laneById.get(c.toLaneId)?.roundabout;
        if (destRing) {
          roundabout = destRing;
          centerX = destRing.cx;
          centerY = destRing.cy;
          radius = Math.max(radius, destRing.outerR + 24);
          break;
        }
      }

      // Match governing control point (priority: traffic_light > stop > yield > roundabout > priority_road > uncontrolled)
      let controlKind: JunctionControlKind = roundabout
        ? 'roundabout'
        : lane.roundabout
          ? 'priority_road'
          : 'uncontrolled';
      let lightGroup: 0 | 1 | undefined;
      let yieldLineS = Math.max(0, entryS - 18);
      let mandatoryTurn: TurnDirection | null = null;
      let keepRight = false;

      const prio = (k: JunctionControlKind): number =>
        k === 'traffic_light'
          ? 5
          : k === 'stop'
            ? 4
            : k === 'yield'
              ? 3
              : k === 'roundabout'
                ? 2
                : k === 'priority_road'
                  ? 1
                  : 0;

      for (const ctrl of lane.controls) {
        if (ctrl.s >= entryS - 220 && ctrl.s <= maxS + 45) {
          if (ctrl.kind === 'mandatory_straight') mandatoryTurn = 'straight';
          else if (ctrl.kind === 'mandatory_right') mandatoryTurn = 'right';
          else if (ctrl.kind === 'mandatory_left') mandatoryTurn = 'left';
          else if (ctrl.kind === 'keep_right') keepRight = true;
        }

        const mappedKind: JunctionControlKind | null =
          ctrl.kind === 'traffic_light'
            ? 'traffic_light'
            : ctrl.kind === 'stop'
              ? 'stop'
              : ctrl.kind === 'yield'
                ? 'yield'
                : ctrl.kind === 'roundabout' || ctrl.kind === 'roundabout_sign'
                  ? 'roundabout'
                  : ctrl.kind === 'priority_road'
                    ? 'priority_road'
                    : null;
        if (!mappedKind) continue;

        if (ctrl.s >= entryS - 220 && ctrl.s <= maxS + 40) {
          if (prio(mappedKind) > prio(controlKind)) {
            controlKind = mappedKind;
            lightGroup = ctrl.group;
            if (mappedKind === 'traffic_light' || mappedKind === 'stop' || mappedKind === 'yield') {
              yieldLineS = ctrl.s;
            } else if (mappedKind === 'roundabout' && ctrl.s >= entryS - 85) {
              yieldLineS = ctrl.s;
            }
          }
        }
      }

      const canContinueStraight = Boolean(lane.roundabout) || (!isEndOfLane && maxS < lane.totalLength - 90);

      return {
        id,
        isEndOfLane,
        entryS,
        centerX,
        centerY,
        radius,
        canContinueStraight,
        controlKind,
        lightGroup,
        mandatoryTurn,
        keepRight,
        yieldLineS,
        roundabout,
        connections: conns,
      };
    };

    const midConns = lane.connections.filter((c) => c.isMidRoad);
    const midClusters: LaneConnection[][] = [];
    for (const c of midConns) {
      const last = midClusters[midClusters.length - 1];
      if (!lane.roundabout && last && c.fromS - last[0].fromS <= 115) {
        last.push(c);
      } else {
        midClusters.push([c]);
      }
    }
    for (let idx = 0; idx < midClusters.length; idx++) {
      lane.junctions.push(buildGroup(`${lane.id}:j${idx}`, false, midClusters[idx]));
    }

    const endConns = lane.connections.filter((c) => !c.isMidRoad);
    if (endConns.length > 0) {
      lane.junctions.push(buildGroup(`${lane.id}:end`, true, endConns));
    }
    lane.junctions.sort((a, b) => a.entryS - b.entryS);
  }

  // 4. Extract world resource spots (filtering out curb/lot bays near no_parking signs & boosting near parking signs)
  const rawResources = extractTrafficResources(worldObjects, lanes);
  const resources: TrafficResourceSpot[] = [];
  for (const spot of rawResources) {
    // Gas station fuel pumps & dedicated emergency bays are never blocked by street no_parking signs
    if (spot.kind !== 'gas_station' && !spot.preferredKind) {
      const blockedByNoPark = noParkingZones.some(
        (z) => distSq(spot.stopX, spot.stopY, z.x, z.y) <= 175 * 175,
      );
      if (blockedByNoPark) continue;
    }
    if (spot.kind !== 'gas_station') {
      const nearParkingSign = parkingSignZones.some(
        (z) => distSq(spot.stopX, spot.stopY, z.x, z.y) <= 260 * 260,
      );
      if (nearParkingSign) {
        spot.hasParkingSignBoost = true;
      }
    }
    resources.push(spot);
  }

  // 5. Build reverse adjacency graph & precompute shortest road distances to every Hospital & Police Station
  const incomingByLaneId = new Map<string, LaneConnection[]>();
  for (const lane of lanes) {
    for (const conn of lane.connections) {
      // Skip connections that enter lanes forbidden to light emergency units (no_entry / trucks_only)
      const destLane = laneById.get(conn.toLaneId);
      if (destLane && isConnectionForbiddenBySigns(conn, laneById, false)) {
        continue;
      }
      let arr = incomingByLaneId.get(conn.toLaneId);
      if (!arr) {
        arr = [];
        incomingByLaneId.set(conn.toLaneId, arr);
      }
      arr.push(conn);
    }
  }

  const emergencyStations: TrafficEmergencyStation[] = emergencyStationSeeds.map((seed) => {
    const distToStationByLane = new Map<string, number>();
    const queue: Array<{ laneId: string; dist: number }> = [];

    for (const lane of lanes) {
      if (lane.layer !== 0) continue;
      if (
        seed.x < lane.minX - 500 ||
        seed.x > lane.maxX + 500 ||
        seed.y < lane.minY - 500 ||
        seed.y > lane.maxY + 500
      ) {
        continue;
      }
      const proj = projectPointOntoLane(lane, seed.x, seed.y);
      if (proj.dist <= 480) {
        const initDist = proj.dist * 0.4 + Math.max(0, proj.s * 0.25);
        const prev = distToStationByLane.get(lane.id);
        if (prev === undefined || initDist < prev) {
          distToStationByLane.set(lane.id, initDist);
          queue.push({ laneId: lane.id, dist: initDist });
        }
      }
    }

    // Reverse Dijkstra across ground/bridge connections back from station lanes
    while (queue.length > 0) {
      let bestIdx = 0;
      for (let q = 1; q < queue.length; q++) {
        if (queue[q].dist < queue[bestIdx].dist) bestIdx = q;
      }
      const cur = queue.splice(bestIdx, 1)[0];
      const recorded = distToStationByLane.get(cur.laneId);
      if (recorded === undefined || cur.dist > recorded + 0.01) continue;

      const incoming = incomingByLaneId.get(cur.laneId);
      if (!incoming) continue;
      const destLane = laneById.get(cur.laneId);
      const destTailPenalty = destLane ? Math.max(0, (destLane.totalLength - 120) * 0.08) : 0;

      for (const conn of incoming) {
        const edgeCost = conn.arcLength + Math.max(40, conn.fromS * 0.65) + destTailPenalty;
        const candDist = cur.dist + edgeCost;
        const prevDist = distToStationByLane.get(conn.fromLaneId);
        if (prevDist === undefined || candDist < prevDist) {
          distToStationByLane.set(conn.fromLaneId, candDist);
          queue.push({ laneId: conn.fromLaneId, dist: candDist });
        }
      }
    }

    return {
      id: seed.id,
      kind: seed.kind,
      x: seed.x,
      y: seed.y,
      distToStationByLane,
    };
  });

  return {
    lanes,
    laneById,
    resources,
    intersections,
    buildings,
    emergencyStations,
    noParkingZones,
  };
}

// ----------------------------------------------------------------------------
// World Resource Extraction (Gas Stations & Unoccupied Parking Stalls)
// ----------------------------------------------------------------------------

function findNearestGroundLane(
  lanes: ReadonlyArray<TrafficLane>,
  x: number,
  y: number,
  maxDist: number = 420,
  preferTx?: number,
  preferTy?: number,
): { lane: TrafficLane; s: number; dist: number } | null {
  let best: { lane: TrafficLane; s: number; dist: number; score: number } | null = null;
  for (const lane of lanes) {
    if (lane.layer !== 0 || lane.roundabout) continue;
    if (
      x < lane.minX - maxDist ||
      x > lane.maxX + maxDist ||
      y < lane.minY - maxDist ||
      y > lane.maxY + maxDist
    ) {
      continue;
    }
    const proj = projectPointOntoLane(lane, x, y);
    if (proj.dist > maxDist) continue;
    let score = proj.dist;
    if (preferTx !== undefined && preferTy !== undefined) {
      const dot = proj.tx * preferTx + proj.ty * preferTy;
      score -= dot * 40;
    }
    if (!best || score < best.score) {
      best = { lane, s: proj.s, dist: proj.dist, score };
    }
  }
  return best ? { lane: best.lane, s: best.s, dist: best.dist } : null;
}

/**
 * Pure mirror of `getGasCanopyCore()` in WorldObjects.ts so AI vehicles align
 * pixel-perfectly with the painted LIGEIROS / PESADOS fuel lanes.
 */
function extractGasStationSpots(
  o: TrafficWorldObjectLike,
  lanes: ReadonlyArray<TrafficLane>,
): TrafficResourceSpot[] {
  const spots: TrafficResourceSpot[] = [];
  const rawAccess = o.params?.accessSide;
  const accessSide: 'top' | 'bottom' | 'left' | 'right' =
    rawAccess === 'top' || rawAccess === 'bottom' || rawAccess === 'left' || rawAccess === 'right'
      ? rawAccess
      : o.h > o.w
        ? 'right'
        : 'bottom';

  let extraRot = 0;
  if (accessSide === 'top') extraRot = Math.PI;
  else if (accessSide === 'right') extraRot = -Math.PI / 2;
  else if (accessSide === 'left') extraRot = Math.PI / 2;

  const frameAngle = (o.angle || 0) + extraRot;
  const swapped = accessSide === 'left' || accessSide === 'right';
  const spanW = swapped ? o.h : o.w;
  const depthH = swapped ? o.w : o.h;
  const halfSpan = spanW / 2;
  const halfDepth = depthH / 2;

  const isHighway = spanW >= 780 && depthH >= 560;
  const marginX = isHighway ? 90 : 34;
  const padTop = isHighway ? 26 : 16;
  const padBottom = isHighway ? 24 : 18;
  const deckLeft = -halfSpan + marginX;
  const deckRight = halfSpan - marginX;
  const deckTop = -halfDepth + padTop;
  const deckBottom = halfDepth - padBottom;
  const deckH = deckBottom - deckTop;

  const shopH = isHighway ? Math.min(138, Math.max(96, deckH * 0.24)) : Math.min(92, Math.max(66, deckH * 0.25));
  const shopBottom = deckTop + shopH;
  const forecourtTop = shopBottom + (isHighway ? 16 : 10);
  const forecourtBottom = deckBottom - (isHighway ? 14 : 10);
  const forecourtH = forecourtBottom - forecourtTop;

  const laneSpecs: Array<{ yLocal: number; heavy: boolean }> = [];
  if (isHighway) {
    const island1Y = forecourtTop + forecourtH * 0.28;
    const island2Y = forecourtTop + forecourtH * 0.72;
    laneSpecs.push({ yLocal: (forecourtTop + island1Y) * 0.5, heavy: false });
    laneSpecs.push({ yLocal: (island1Y + island2Y) * 0.5, heavy: false });
    laneSpecs.push({ yLocal: (island2Y + forecourtBottom) * 0.5, heavy: true });
  } else {
    const islandY = forecourtTop + forecourtH * 0.5;
    laneSpecs.push({ yLocal: (forecourtTop + islandY) * 0.5, heavy: false });
    laneSpecs.push({ yLocal: (islandY + forecourtBottom) * 0.5, heavy: true });
  }

  const cosA = Math.cos(frameAngle);
  const sinA = Math.sin(frameAngle);
  const toWorld = (lx: number, ly: number) => ({
    x: o.x + lx * cosA - ly * sinA,
    y: o.y + lx * sinA + ly * cosA,
  });

  // Drive through from deckLeft -> center -> deckRight
  const dirTx = cosA;
  const dirTy = sinA;
  const stopAngle = tangentToVehicleAngle(dirTx, dirTy);

  laneSpecs.forEach((ls, idx) => {
    const entry = toWorld(deckLeft - 24, ls.yLocal);
    const stop = toWorld(0, ls.yLocal);
    const exit = toWorld(deckRight + 24, ls.yLocal);

    const attach = findNearestGroundLane(lanes, entry.x, entry.y, 480, dirTx, dirTy);
    const rejoin = findNearestGroundLane(lanes, exit.x, exit.y, 480, dirTx, dirTy);
    if (!attach || !rejoin) return;

    spots.push({
      id: `gas:${o.id}:${idx}`,
      objectId: o.id,
      kind: 'gas_station',
      entryX: entry.x,
      entryY: entry.y,
      stopX: stop.x,
      stopY: stop.y,
      stopAngle,
      exitX: exit.x,
      exitY: exit.y,
      driveThrough: true,
      heavyOnly: ls.heavy,
      lightOnly: !ls.heavy,
      attachLaneId: attach.lane.id,
      attachS: attach.s,
      rejoinLaneId: rejoin.lane.id,
      rejoinS: rejoin.s,
    });
  });

  return spots;
}

/**
 * Pure mirror of `getBuildingApronExtent` + `drawParkingRow` deterministic
 * empty bays in WorldObjects.ts so AI vehicles park ONLY in visibly empty stalls.
 */
function extractBuildingParkingSpots(
  o: TrafficWorldObjectLike,
  lanes: ReadonlyArray<TrafficLane>,
): TrafficResourceSpot[] {
  const spots: TrafficResourceSpot[] = [];
  const v = String(o.variant ?? o.params?.variant ?? 'commercial');
  const hasParking = o.params?.exteriorParking === true;
  const hasGarage = o.params?.garage === true;

  let front = 0;
  let side = 10;
  if (v === 'police_station') {
    front = 94 + (hasParking ? 68 : 0);
  } else if (v === 'hospital') {
    front = 98 + (hasParking ? 82 : 0);
  } else if (v === 'fire_station') {
    front = 96 + (hasParking ? 68 : 0);
  } else if (v === 'hypermarket') {
    front = 188;
    side = 16;
  } else if (hasParking) {
    front = hasGarage ? 126 : 118;
    side = 12;
  } else {
    return spots;
  }

  const halfW = o.w / 2;
  const halfH = o.h / 2;
  const fullLeft = -halfW - side;
  const fullW = o.w + side * 2;
  const frontY = halfH;

  const cosA = Math.cos(o.angle || 0);
  const sinA = Math.sin(o.angle || 0);
  const toWorld = (lx: number, ly: number) => ({
    x: o.x + lx * cosA - ly * sinA,
    y: o.y + lx * sinA + ly * cosA,
  });

  // Vehicle parked nose-in faces local -Y (towards building facade)
  const noseTx = sinA;
  const noseTy = -cosA;
  const noseAngle = tangentToVehicleAngle(noseTx, noseTy);

  const num = parseInt(o.id.replace(/\D/g, ''), 10) || 1;
  const rnd = (k: number) => {
    const s = Math.sin(num * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };

  const addParkingRowEmptyStalls = (
    leftX: number,
    topY: number,
    totalW: number,
    bayDepth: number,
    aisleH: number,
    seedOffset: number,
    allowDisabled: boolean,
    kind: TrafficResourceKind,
  ) => {
    const bayW = 42;
    const count = Math.max(2, Math.floor((totalW - 16) / bayW));
    const usedW = count * bayW;
    const startX = leftX + (totalW - usedW) / 2;

    for (let i = 0; i < count; i++) {
      // Skip disabled bay (i=0) and skip slots already painted with static cars!
      if (allowDisabled && count >= 4 && i === 0) continue;
      const isStaticEmpty = rnd(seedOffset + i * 7 + 1) < 0.42;
      if (!isStaticEmpty) continue;

      const bayCx = startX + (i + 0.5) * bayW;
      const bayCy = topY + bayDepth * 0.56;
      const aisleCy = topY + bayDepth + Math.max(24, aisleH * 0.55);

      const entry = toWorld(bayCx, aisleCy);
      const stop = toWorld(bayCx, bayCy);
      const exit = toWorld(bayCx, aisleCy + 16);

      const attach = findNearestGroundLane(lanes, entry.x, entry.y, 400);
      if (!attach) continue;

      spots.push({
        id: `bpark:${o.id}:${seedOffset}:${i}`,
        objectId: o.id,
        kind,
        entryX: entry.x,
        entryY: entry.y,
        stopX: stop.x,
        stopY: stop.y,
        stopAngle: noseAngle,
        exitX: exit.x,
        exitY: exit.y,
        driveThrough: false,
        heavyOnly: false,
        lightOnly: true,
        attachLaneId: attach.lane.id,
        attachS: attach.s,
        rejoinLaneId: attach.lane.id,
        rejoinS: Math.min(attach.lane.totalLength - 10, attach.s + 24),
      });
    }
  };

  // Special civic emergency bays
  if (v === 'police_station') {
    const bayW = 44;
    const bayH = 66;
    const rightBayX = halfW - 14 - bayW;
    const stop = toWorld(rightBayX + bayW * 0.5, frontY + 12 + bayH * 0.5);
    const entry = toWorld(rightBayX + bayW * 0.5, frontY + 104);
    const attach = findNearestGroundLane(lanes, entry.x, entry.y, 420);
    if (attach) {
      spots.push({
        id: `policebay:${o.id}`,
        objectId: o.id,
        kind: 'police_parking',
        entryX: entry.x,
        entryY: entry.y,
        stopX: stop.x,
        stopY: stop.y,
        stopAngle: noseAngle,
        exitX: entry.x,
        exitY: entry.y,
        driveThrough: false,
        heavyOnly: false,
        lightOnly: true,
        preferredKind: 'police',
        attachLaneId: attach.lane.id,
        attachS: attach.s,
        rejoinLaneId: attach.lane.id,
        rejoinS: Math.min(attach.lane.totalLength - 10, attach.s + 24),
      });
    }
    if (hasParking) {
      addParkingRowEmptyStalls(fullLeft, frontY + 94, fullW, 54, 12, 53, false, 'police_parking');
    }
  } else if (v === 'hospital') {
    // Dedicated emergency ambulance bay right in front of the red cross entrance
    const ambStop = toWorld(0, frontY + 52);
    const ambEntry = toWorld(-58, frontY + 96);
    const ambExit = toWorld(58, frontY + 96);
    const attach = findNearestGroundLane(lanes, ambEntry.x, ambEntry.y, 420);
    if (attach) {
      spots.push({
        id: `hospbay:${o.id}`,
        objectId: o.id,
        kind: 'hospital_parking',
        entryX: ambEntry.x,
        entryY: ambEntry.y,
        stopX: ambStop.x,
        stopY: ambStop.y,
        stopAngle: tangentToVehicleAngle(cosA, sinA),
        exitX: ambExit.x,
        exitY: ambExit.y,
        driveThrough: true,
        heavyOnly: false,
        lightOnly: true,
        preferredKind: 'ambulance',
        attachLaneId: attach.lane.id,
        attachS: attach.s,
        rejoinLaneId: attach.lane.id,
        rejoinS: Math.min(attach.lane.totalLength - 10, attach.s + 30),
      });
    }
    if (hasParking) {
      addParkingRowEmptyStalls(fullLeft, frontY + 98, fullW, 66, 16, 67, true, 'hospital_parking');
    }
  } else if (v === 'fire_station') {
    // Dedicated fire-engine emergency bay on the 3-bay front concrete apron
    const bayStop = toWorld(0, frontY + 48);
    const bayEntry = toWorld(0, frontY + 96);
    const attach = findNearestGroundLane(lanes, bayEntry.x, bayEntry.y, 440);
    if (attach) {
      spots.push({
        id: `firebay:${o.id}`,
        objectId: o.id,
        kind: 'fire_station_parking',
        entryX: bayEntry.x,
        entryY: bayEntry.y,
        stopX: bayStop.x,
        stopY: bayStop.y,
        stopAngle: noseAngle,
        exitX: bayEntry.x,
        exitY: bayEntry.y,
        driveThrough: false,
        heavyOnly: true,
        lightOnly: false,
        preferredKind: 'fire_truck',
        attachLaneId: attach.lane.id,
        attachS: attach.s,
        rejoinLaneId: attach.lane.id,
        rejoinS: Math.min(attach.lane.totalLength - 10, attach.s + 28),
      });
    }
    if (hasParking) {
      addParkingRowEmptyStalls(fullLeft, frontY + 96, fullW, 56, 12, 41, false, 'fire_station_parking');
    }
  } else if (v === 'hypermarket') {
    const row1Top = frontY + 26;
    addParkingRowEmptyStalls(fullLeft, row1Top, fullW, 66, 34, 191, true, 'supermarket_parking');
    const row2Top = row1Top + 100;
    const row2Rem = frontY + front - row2Top;
    if (row2Rem >= 68) {
      addParkingRowEmptyStalls(
        fullLeft,
        row2Top,
        fullW,
        Math.min(62, row2Rem * 0.68),
        row2Rem - Math.min(62, row2Rem * 0.68),
        229,
        false,
        'supermarket_parking',
      );
    }
  } else if (hasParking) {
    const sidewalkH = 18;
    const lotTop = frontY + sidewalkH;
    const lotH = front - sidewalkH;
    const kind: TrafficResourceKind =
      v === 'supermarket' ? 'supermarket_parking' : 'civic_parking';
    if (!hasGarage) {
      const bayD = Math.min(76, lotH * 0.56);
      const aisleH = lotH - bayD;
      addParkingRowEmptyStalls(fullLeft, lotTop, fullW, bayD, aisleH, 101, true, kind);
    } else {
      const rampW = Math.min(92, Math.max(66, o.w * 0.27));
      const rampX = halfW + side - rampW - 6;
      const parkW = rampX - fullLeft - 4;
      const bayD = Math.min(78, lotH * 0.57);
      const aisleH = lotH - bayD;
      if (parkW >= 92) {
        addParkingRowEmptyStalls(fullLeft, lotTop, parkW, bayD, aisleH, 127, true, kind);
      }
    }
  }

  return spots;
}

/** Pure mirror of `parking_lot` empty slots in WorldObjects.ts. */
function extractParkingLotSpots(
  o: TrafficWorldObjectLike,
  lanes: ReadonlyArray<TrafficLane>,
): TrafficResourceSpot[] {
  const spots: TrafficResourceSpot[] = [];
  const along = Math.max(o.w, o.h);
  const depth = Math.min(o.w, o.h);
  const horizontal = o.w >= o.h;
  if (depth / 2 - 14 < 56) return spots;

  const slot = 100;
  const slots = Math.floor(along / slot);
  if (slots < 1) return spots;
  const start = -along / 2 + (along - slots * slot) / 2 + slot;
  const x0 = o.x - o.w / 2;
  const y0 = o.y - o.h / 2;

  const num = parseInt(o.id.replace(/\D/g, ''), 10) || 0;
  const rnd = (k: number) => {
    const s = Math.sin(num * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };

  for (let k = 0; k < slots; k++) {
    const centre = start + k * slot - slot / 2;
    const fillRoll = rnd(k * 3 + 1);
    const hasStaticCars = o.params?.cars !== false && depth / 2 - 14 >= 72;
    const topEmpty = !hasStaticCars || fillRoll < 0.28;
    const botEmpty = !hasStaticCars || fillRoll < 0.28 || rnd(k * 3 + 5) <= 0.3;

    const addSlot = (side: 0 | 1) => {
      const stopX = horizontal ? o.x + centre : x0 + depth * (side === 0 ? 0.27 : 0.73);
      const stopY = horizontal ? y0 + depth * (side === 0 ? 0.27 : 0.73) : o.y + centre;
      const entryX = horizontal ? o.x + centre : o.x;
      const entryY = horizontal ? o.y : o.y + centre;
      // Face horizontally when horizontal lot, vertically when vertical lot
      const stopAngle = horizontal ? (side === 0 ? Math.PI / 2 : -Math.PI / 2) : side === 0 ? 0 : Math.PI;

      const attach = findNearestGroundLane(lanes, entryX, entryY, 440);
      if (!attach) return;

      spots.push({
        id: `lot:${o.id}:${k}:${side}`,
        objectId: o.id,
        kind: 'public_parking',
        entryX,
        entryY,
        stopX,
        stopY,
        stopAngle,
        exitX: entryX,
        exitY: entryY,
        driveThrough: false,
        heavyOnly: false,
        lightOnly: true,
        attachLaneId: attach.lane.id,
        attachS: attach.s,
        rejoinLaneId: attach.lane.id,
        rejoinS: Math.min(attach.lane.totalLength - 10, attach.s + 22),
      });
    };

    if (topEmpty) addSlot(0);
    if (botEmpty) addSlot(1);
  }

  return spots;
}

export function extractTrafficResources(
  worldObjects: ReadonlyArray<TrafficWorldObjectLike>,
  lanes: ReadonlyArray<TrafficLane>,
): TrafficResourceSpot[] {
  const spots: TrafficResourceSpot[] = [];
  for (const o of worldObjects) {
    if (o.type === 'gas_canopy') {
      spots.push(...extractGasStationSpots(o, lanes));
    } else if (o.type === 'building') {
      spots.push(...extractBuildingParkingSpots(o, lanes));
    } else if (o.type === 'parking_lot') {
      spots.push(...extractParkingLotSpots(o, lanes));
    }
  }
  return spots;
}

// ----------------------------------------------------------------------------
// Wide-Turn Swept-Path Prediction for Heavy Trucks + Trailers / Bitrens
// ----------------------------------------------------------------------------

/**
 * Predicts the swept corridor of the player's tractor + trailer(s), widening
 * laterally whenever the truck is steering significantly, articulated, or
 * swinging through an intersection so oncoming AI traffic anticipates the
 * truck crossing the center line.
 */
export function buildPlayerWideTurnEnvelope(
  rig: PlayerRigTelemetry,
  intersections: ReadonlyArray<TrafficIntersectionHint>,
): WideTurnEnvelope {
  const absSteer = Math.abs(rig.currentSteerAngle);
  const speed = Math.hypot(rig.vx, rig.vy);
  const hasTrailer = rig.trailer !== null;
  const trailerLen = (rig.trailer?.length ?? 0) + (rig.pupTrailer?.length ?? 0) * 0.7;

  // Measure tractor-trailer articulation angle (off-tracking indicator)
  let artRad = 0;
  if (rig.trailer) {
    artRad = Math.abs(angleDiff(rig.angle, rig.trailer.angle));
  }
  if (rig.pupTrailer && rig.trailer) {
    artRad = Math.max(artRad, Math.abs(angleDiff(rig.trailer.angle, rig.pupTrailer.angle)));
  }

  // Check proximity to any same-layer intersection
  let nearIntersection = false;
  for (const inter of intersections) {
    if (inter.layer !== rig.layer) continue;
    const d2 = distSq(rig.x, rig.y, inter.x, inter.y);
    const r = inter.radius + 150;
    if (d2 <= r * r) {
      nearIntersection = true;
      break;
    }
  }

  const isMoving = speed > 6 || Math.abs(rig.vLong) > 6;
  const isWideTurning =
    isMoving &&
    (absSteer > 0.12 ||
      artRad > 0.14 ||
      (hasTrailer && nearIntersection && (absSteer > 0.06 || speed > 10)) ||
      rig.vLong < -4);

  const discs: SweptDisc[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const pushDisc = (x: number, y: number, radius: number, swingWeight: number) => {
    discs.push({ x, y, radius, swingWeight });
    if (x - radius < minX) minX = x - radius;
    if (y - radius < minY) minY = y - radius;
    if (x + radius > maxX) maxX = x + radius;
    if (y + radius > maxY) maxY = y + radius;
  };

  // Current physical footprint discs for tractor + trailer + pup
  const addSegmentDiscs = (seg: PlayerRigSegment, extraMargin: number, swingWeight: number) => {
    const fwd = vehicleForward(seg.angle);
    const halfL = seg.length * 0.5;
    const r = seg.width * 0.56 + extraMargin;
    const steps = seg.length > 90 ? 3 : 2;
    for (let i = 0; i < steps; i++) {
      const frac = -0.68 + (1.36 * i) / (steps - 1);
      pushDisc(seg.x + fwd.x * halfL * frac, seg.y + fwd.y * halfL * frac, r, swingWeight);
    }
  };

  const baseSwing = clamp(absSteer / 0.42 + artRad / 0.5 + (nearIntersection && hasTrailer ? 0.35 : 0), 0, 1);

  addSegmentDiscs(
    { x: rig.x, y: rig.y, angle: rig.angle, width: rig.width, length: rig.length },
    isWideTurning ? 12 : 4,
    baseSwing,
  );
  if (rig.trailer) {
    addSegmentDiscs(rig.trailer, isWideTurning ? 14 : 5, Math.max(baseSwing, 0.45));
  }
  if (rig.pupTrailer) {
    addSegmentDiscs(rig.pupTrailer, isWideTurning ? 16 : 6, Math.max(baseSwing, 0.55));
  }

  // Forward (or reversing) kinematic bicycle arc prediction (only while actually moving!)
  if (isWideTurning || speed > 14) {
    const dirSign = rig.vLong < -4 ? -1 : 1;
    // Project smoothly ahead while moving through a wide turn so oncoming cars stop early
    const projSpeed = Math.max(Math.abs(rig.vLong), isWideTurning ? 64 : 35);
    const totalHorizonSec = isWideTurning ? (hasTrailer ? 2.4 : 1.8) : 1.1;
    const steps = 6;
    const stepDt = totalHorizonSec / steps;

    let simX = rig.x;
    let simY = rig.y;
    let simAng = rig.angle;
    const wb = Math.max(36, rig.wheelbase);
    const tanSteer = Math.tan(clamp(rig.currentSteerAngle, -0.62, 0.62));

    for (let i = 1; i <= steps; i++) {
      const ds = dirSign * projSpeed * stepDt;
      const dAng = (ds / wb) * tanSteer;
      simAng += dAng * 0.5;
      simX += Math.sin(simAng) * ds;
      simY += -Math.cos(simAng) * ds;
      simAng += dAng * 0.5;

      // Extra lateral swept clearance for trailer off-tracking & wide nose swing across opposing lane
      const tNorm = i / steps;
      const offTrackMargin =
        (hasTrailer ? Math.min(44, trailerLen * 0.14 * (Math.abs(tanSteer) + artRad * 0.6)) : 12 * Math.abs(tanSteer)) *
        (0.45 + 0.55 * tNorm);
      const discRadius = rig.width * 0.62 + offTrackMargin + (nearIntersection ? 10 : 0);

      // Offset slightly toward the inside of the turn where trailer axles cut across
      const right = vehicleRight(simAng);
      const insideShift = hasTrailer ? Math.sign(rig.currentSteerAngle) * offTrackMargin * 0.32 : 0;

      pushDisc(
        simX + right.x * insideShift,
        simY + right.y * insideShift,
        discRadius,
        clamp(baseSwing * (0.7 + 0.3 * tNorm), 0.25, 1),
      );
    }
  }

  return {
    active: discs.length > 0,
    isWideTurning,
    layer: rig.layer,
    tractorX: rig.x,
    tractorY: rig.y,
    tractorAngle: rig.angle,
    discs,
    minX,
    minY,
    maxX,
    maxY,
  };
}

export interface AiArticulatedEnvelopeInput {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  speed: number;
  width: number;
  length: number;
  layer: 0 | 1;
  isTurningArc: boolean;
  turnDirection: TurnDirection;
  trailer: {
    x: number;
    y: number;
    angle: number;
    width: number;
    length: number;
  };
}

/**
 * Builds a swept-path wide-turn envelope for an AI articulated semi-truck when swinging
 * wide on a turn or articulating on a narrow corner, so nearby AI cars yield and edge right.
 */
export function buildAiArticulatedWideTurnEnvelope(
  rig: AiArticulatedEnvelopeInput,
): WideTurnEnvelope {
  const artRad = Math.abs(angleDiff(rig.angle, rig.trailer.angle));
  const isWideTurning =
    rig.speed > 5 &&
    ((rig.isTurningArc && rig.turnDirection !== 'straight') || artRad > 0.16);

  if (!isWideTurning) {
    return {
      active: false,
      isWideTurning: false,
      layer: rig.layer,
      tractorX: rig.x,
      tractorY: rig.y,
      tractorAngle: rig.angle,
      discs: [],
      minX: rig.x,
      minY: rig.y,
      maxX: rig.x,
      maxY: rig.y,
    };
  }

  const discs: SweptDisc[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const pushDisc = (x: number, y: number, radius: number, swingWeight: number) => {
    discs.push({ x, y, radius, swingWeight });
    if (x - radius < minX) minX = x - radius;
    if (y - radius < minY) minY = y - radius;
    if (x + radius > maxX) maxX = x + radius;
    if (y + radius > maxY) maxY = y + radius;
  };

  const swingWeight = clamp(artRad / 0.55 + (rig.isTurningArc ? 0.42 : 0), 0.3, 1);
  const addSeg = (sx: number, sy: number, sAng: number, sw: number, sl: number, pad: number) => {
    const fwd = vehicleForward(sAng);
    const halfL = sl * 0.5;
    const r = sw * 0.56 + pad;
    const steps = sl > 95 ? 3 : 2;
    for (let i = 0; i < steps; i++) {
      const frac = -0.68 + (1.36 * i) / (steps - 1);
      pushDisc(sx + fwd.x * halfL * frac, sy + fwd.y * halfL * frac, r, swingWeight);
    }
  };

  addSeg(rig.x, rig.y, rig.angle, rig.width, rig.length, 10);
  addSeg(rig.trailer.x, rig.trailer.y, rig.trailer.angle, rig.trailer.width, rig.trailer.length, 12);

  // Project tractor nose forward along its active turn heading
  const fwd = vehicleForward(rig.angle);
  const right = vehicleRight(rig.angle);
  const turnSign = rig.turnDirection === 'right' ? 1 : rig.turnDirection === 'left' ? -1 : 0;
  const projDist = clamp(rig.speed * 1.15, 45, 115);
  for (let i = 1; i <= 3; i++) {
    const frac = i / 3;
    const latSwing = turnSign * 14 * frac;
    pushDisc(
      rig.x + fwd.x * projDist * frac + right.x * latSwing,
      rig.y + fwd.y * projDist * frac + right.y * latSwing,
      rig.width * 0.65 + 14 * frac,
      clamp(swingWeight * (0.7 + 0.3 * frac), 0.3, 1),
    );
  }

  return {
    active: true,
    isWideTurning: true,
    layer: rig.layer,
    tractorX: rig.x,
    tractorY: rig.y,
    tractorAngle: rig.angle,
    discs,
    minX,
    minY,
    maxX,
    maxY,
  };
}

export interface ArticulatedTurnClearanceObstacle {
  x: number;
  y: number;
  angle: number;
  width: number;
  length: number;
  speed: number;
}

export interface ArticulatedTurnClearanceInput {
  tractorX: number;
  tractorY: number;
  approachAngle: number;
  conn: LaneConnection;
  fromLane: TrafficLane;
  toLane: TrafficLane;
  waitTimerSec: number;
  obstacles: ReadonlyArray<ArticulatedTurnClearanceObstacle>;
}

export interface ArticulatedTurnClearanceDecision {
  shouldWait: boolean;
  needsWideSwing: boolean;
}

/**
 * Evaluates whether an articulated AI semi-truck can safely swing wide into a narrow
 * intersection corner without colliding with opposing traffic already occupying the swing lane.
 */
export function evaluateArticulatedTurnClearance(
  input: ArticulatedTurnClearanceInput,
): ArticulatedTurnClearanceDecision {
  const { tractorX, tractorY, approachAngle, conn, fromLane, toLane, waitTimerSec, obstacles } = input;
  if (conn.turn === 'straight' || fromLane.roundabout || toLane.roundabout) {
    return { shouldWait: false, needsWideSwing: false };
  }

  const fromPose = sampleLaneAtS(fromLane, conn.fromS);
  const toPose = sampleLaneAtS(toLane, conn.toS);
  const minW = Math.min(fromPose.w, toPose.w);
  const needsWideSwing = minW < 146;

  if (!needsWideSwing || waitTimerSec > 5.5) {
    return { shouldWait: false, needsWideSwing };
  }

  const fwd = vehicleForward(approachAngle);
  const right = vehicleRight(approachAngle);

  for (const obs of obstacles) {
    const rx = obs.x - tractorX;
    const ry = obs.y - tractorY;
    const along = rx * fwd.x + ry * fwd.y;
    const lat = rx * right.x + ry * right.y;
    if (along < -25 || along > 220) continue;

    const obsFwd = vehicleForward(obs.angle);
    const headingDot = fwd.x * obsFwd.x + fwd.y * obsFwd.y;

    // Oncoming vehicle in the opposing lane or corner pocket we need to borrow
    if (headingDot < -0.4 && Math.abs(lat) < Math.max(82, minW * 0.65)) {
      return { shouldWait: true, needsWideSwing: true };
    }
    // Cross-traffic vehicle stopped right inside the target destination throat on a narrow street
    const destDx = obs.x - toPose.x;
    const destDy = obs.y - toPose.y;
    if (destDx * destDx + destDy * destDy < 72 * 72 && obs.speed < 20) {
      return { shouldWait: true, needsWideSwing: true };
    }
  }

  return { shouldWait: false, needsWideSwing };
}

/**
 * Generates an expanded Bezier cornering arc for articulated AI semi-trucks on narrow corners:
 * - Right turns swing wider outward (borrowing opposing margin when clear) so the trailer
 *   rear axles clear the inside curb cleanly without clipping corners/poles.
 * - Left turns push deeper into the intersection before rotating so the trailer doesn't cut inside.
 */
export function buildArticulatedWideTurnConnection(
  conn: LaneConnection,
  fromLane: TrafficLane,
  toLane: TrafficLane,
  trailerLength: number,
): LaneConnection {
  if (conn.turn === 'straight' || fromLane.roundabout || toLane.roundabout) {
    return conn;
  }

  const pFromBase = sampleLaneAtS(fromLane, conn.fromS);
  const pToBase = sampleLaneAtS(toLane, conn.toS);
  const minW = Math.min(pFromBase.w, pToBase.w);
  const headingDot = pFromBase.tx * pToBase.tx + pFromBase.ty * pToBase.ty;

  if (minW >= 152 && headingDot > 0.45) {
    return conn;
  }

  const lenFactor = clamp(trailerLength / 185, 0.9, 1.2);
  const widthDeficit = clamp((152 - minW) / 52, 0.15, 1.0);
  const fromRightX = -pFromBase.ty;
  const fromRightY = pFromBase.tx;

  // Enter destination slightly deeper so the 185px trailer straightens behind the tractor cleanly
  const extraToS = clamp(18 * widthDeficit * lenFactor, 8, 28);
  const adjustedToS = Math.min(toLane.totalLength - 14, conn.toS + extraToS);
  const pTo = sampleLaneAtS(toLane, adjustedToS);

  const midBase = conn.arc[Math.floor(conn.arc.length * 0.5)] ?? {
    x: (pFromBase.x + pTo.x) * 0.5,
    y: (pFromBase.y + pTo.y) * 0.5,
  };

  // Recover the original quadratic Bezier control point from B(0.5) = 0.25*P0 + 0.5*C + 0.25*P2
  let pivotX = 2 * midBase.x - 0.5 * (pFromBase.x + pToBase.x);
  let pivotY = 2 * midBase.y - 0.5 * (pFromBase.y + pToBase.y);

  if (conn.turn === 'right') {
    // Swing slightly left/forward at the corner apex to pull trailer axles around the tight right curb
    const swingLeft = clamp(24 * widthDeficit * lenFactor, 8, 28);
    const swingFwd = clamp(16 * widthDeficit * lenFactor, 6, 20);
    pivotX += pFromBase.tx * swingFwd - fromRightX * swingLeft;
    pivotY += pFromBase.ty * swingFwd - fromRightY * swingLeft;
  } else {
    // Left turn: square the corner by carrying forward deeper before turning left
    const squareFwd = clamp(26 * widthDeficit * lenFactor, 10, 30);
    const swingRight = clamp(12 * widthDeficit * lenFactor, 4, 15);
    pivotX += pFromBase.tx * squareFwd + fromRightX * swingRight;
    pivotY += pFromBase.ty * squareFwd + fromRightY * swingRight;
  }

  const { arc, length } = buildQuadraticArc(
    pFromBase.x,
    pFromBase.y,
    pivotX,
    pivotY,
    pTo.x,
    pTo.y,
    12,
  );

  return {
    ...conn,
    toS: adjustedToS,
    arc,
    arcLength: length,
  };
}

/**
 * Evaluates whether an AI vehicle should yield early and edge toward the right
 * shoulder to accommodate the player truck's wide-turn swept path.
 */
export function evaluateWideTurnYield(
  aiX: number,
  aiY: number,
  aiAngle: number,
  aiHalfLen: number,
  aiHalfW: number,
  aiLayer: 0 | 1,
  envelope: WideTurnEnvelope,
): WideTurnYieldDecision {
  if (!envelope.active || aiLayer !== envelope.layer) {
    return { shouldYield: false, stopDistancePx: Infinity, shoulderOffsetPx: 0, urgency: 0 };
  }

  const fwd = vehicleForward(aiAngle);
  const right = vehicleRight(aiAngle);
  const playerFwd = vehicleForward(envelope.tractorAngle);
  const headingDot = fwd.x * playerFwd.x + fwd.y * playerFwd.y;
  const pDx = envelope.tractorX - aiX;
  const pDy = envelope.tractorY - aiY;
  const playerAlong = pDx * fwd.x + pDy * fwd.y;
  const playerLat = Math.abs(pDx * right.x + pDy * right.y);

  // When the player truck is driving behind this AI vehicle in roughly the same direction,
  // the AI car ahead must NEVER brake/stop for wide-turn prediction!
  if (headingDot > 0.45 && playerAlong < -aiHalfLen * 0.2) {
    return {
      shouldYield: false,
      stopDistancePx: Infinity,
      shoulderOffsetPx: 0,
      urgency: 0,
      playerFollowingBehind: playerAlong > -260 && playerLat < 56,
    };
  }

  if (!envelope.isWideTurning) {
    return { shouldYield: false, stopDistancePx: Infinity, shoulderOffsetPx: 0, urgency: 0 };
  }

  const lookahead = 260;
  // Fast AABB reject
  if (
    aiX + lookahead < envelope.minX ||
    aiX - lookahead > envelope.maxX ||
    aiY + lookahead < envelope.minY ||
    aiY - lookahead > envelope.maxY
  ) {
    return { shouldYield: false, stopDistancePx: Infinity, shoulderOffsetPx: 0, urgency: 0 };
  }

  let minStopDist = Infinity;
  let maxSwing = 0;

  for (const d of envelope.discs) {
    const rx = d.x - aiX;
    const ry = d.y - aiY;
    const along = rx * fwd.x + ry * fwd.y;
    // Ignore discs behind our bumper or beyond our lookahead corridor
    if (along < -aiHalfLen * 0.4 || along > lookahead + d.radius) continue;

    const lateral = Math.abs(rx * right.x + ry * right.y);
    const corridorHalfW = aiHalfW + d.radius + 10;
    if (lateral <= corridorHalfW) {
      const clearDist = Math.max(0, along - aiHalfLen - d.radius - 26);
      if (clearDist < minStopDist) {
        minStopDist = clearDist;
      }
      if (d.swingWeight > maxSwing) {
        maxSwing = d.swingWeight;
      }
    }
  }

  if (!Number.isFinite(minStopDist)) {
    return { shouldYield: false, stopDistancePx: Infinity, shoulderOffsetPx: 0, urgency: 0 };
  }

  const urgency = clamp(1 - minStopDist / 220, 0.25, 1);
  // Gently shift right (+8..14 px) to open lane margin for the wide-turning truck
  const shoulderOffsetPx = clamp(7 + 7 * maxSwing, 6, 14);
  return {
    shouldYield: true,
    stopDistancePx: minStopDist,
    shoulderOffsetPx,
    urgency,
  };
}

export interface FollowingTruckCourtesyInput {
  aiX: number;
  aiY: number;
  aiAngle: number;
  aiHalfLen: number;
  aiLayer: 0 | 1;
  playerRig: PlayerRigTelemetry;
  laneWidth: number;
  /** Per-vehicle/encounter randomized decision: whether this driver chooses to pull slightly right. */
  willingToPullRight: boolean;
  /** Optional 0..1 variation for how far right to edge. */
  offsetBias?: number;
}

export interface FollowingTruckCourtesyDecision {
  isPlayerBehind: boolean;
  /** Rightward shoulder offset (+px) when willingToPullRight is true; 0 otherwise. Never brakes. */
  shoulderOffsetPx: number;
}

/**
 * Checks if the player truck is following closely behind an AI vehicle in the same lane direction.
 * The AI vehicle NEVER brakes for a truck behind it, and only shifts slightly right probabilistically
 * while rolling forward.
 */
export function evaluateFollowingTruckCourtesy(
  input: FollowingTruckCourtesyInput,
): FollowingTruckCourtesyDecision {
  const { aiX, aiY, aiAngle, aiHalfLen, aiLayer, playerRig, laneWidth, willingToPullRight } = input;
  if (aiLayer !== playerRig.layer) {
    return { isPlayerBehind: false, shoulderOffsetPx: 0 };
  }

  const pSpeed = Math.hypot(playerRig.vx, playerRig.vy);
  if (pSpeed < 8) {
    return { isPlayerBehind: false, shoulderOffsetPx: 0 };
  }

  const fwd = vehicleForward(aiAngle);
  const right = vehicleRight(aiAngle);
  const pFwd = vehicleForward(playerRig.angle);
  const headingDot = fwd.x * pFwd.x + fwd.y * pFwd.y;
  if (headingDot < 0.55) {
    return { isPlayerBehind: false, shoulderOffsetPx: 0 };
  }

  const pDx = playerRig.x - aiX;
  const pDy = playerRig.y - aiY;
  const along = pDx * fwd.x + pDy * fwd.y;
  const maxFollowRange = aiHalfLen + playerRig.length * 0.5 + 220;
  if (along >= -aiHalfLen * 0.25 || along < -maxFollowRange) {
    return { isPlayerBehind: false, shoulderOffsetPx: 0 };
  }

  const lat = Math.abs(pDx * right.x + pDy * right.y);
  if (lat > Math.max(44, laneWidth * 0.45)) {
    return { isPlayerBehind: false, shoulderOffsetPx: 0 };
  }

  if (!willingToPullRight) {
    return { isPlayerBehind: true, shoulderOffsetPx: 0 };
  }

  const maxEdge = clamp(laneWidth * 0.16, 7, 14);
  const bias = clamp(input.offsetBias ?? 0.5, 0, 1);
  return {
    isPlayerBehind: true,
    shoulderOffsetPx: clamp(7 + (maxEdge - 7) * bias, 6, maxEdge),
  };
}

// ----------------------------------------------------------------------------
// Traffic Signal & Sign Obedience Helper (Pure & Unit-Testable)
// ----------------------------------------------------------------------------

export function isControlBlockingVehicle(kind: LaneControlKind, isHeavy: boolean): boolean {
  if (kind === 'no_entry') return true;
  if (kind === 'no_trucks' && isHeavy) return true;
  if (kind === 'trucks_only' && !isHeavy) return true;
  return false;
}

export function isConnectionForbiddenBySigns(
  conn: LaneConnection,
  laneById: ReadonlyMap<string, TrafficLane>,
  isHeavy: boolean,
): boolean {
  const dest = laneById.get(conn.toLaneId);
  if (!dest) return false;
  for (const ctrl of dest.controls) {
    if (!isControlBlockingVehicle(ctrl.kind, isHeavy)) continue;
    if (ctrl.s >= conn.toS - 55 && ctrl.s <= conn.toS + 300) {
      return true;
    }
    if (ctrl.kind === 'no_entry' && ctrl.s > conn.toS + 300 && ctrl.s <= conn.toS + 750) {
      const hasEarlierExit = dest.junctions.some(
        (j) => !j.isEndOfLane && j.entryS > conn.toS + 30 && j.entryS < ctrl.s - 20,
      );
      if (!hasEarlierExit) return true;
    }
  }
  return false;
}

export function isStraightContinuationForbiddenBySigns(
  lane: TrafficLane,
  junction: JunctionGroup,
  isHeavy: boolean,
): boolean {
  for (const ctrl of lane.controls) {
    if (!isControlBlockingVehicle(ctrl.kind, isHeavy)) continue;
    if (ctrl.s >= junction.entryS - 12 && ctrl.s <= junction.entryS + 300) {
      return true;
    }
  }
  return false;
}

export function hasBlockingSignAheadOnLane(
  lane: TrafficLane,
  s: number,
  isHeavy: boolean,
  lookaheadPx: number = 280,
): boolean {
  for (const ctrl of lane.controls) {
    if (!isControlBlockingVehicle(ctrl.kind, isHeavy)) continue;
    if (ctrl.s >= s - 24 && ctrl.s <= s + lookaheadPx) {
      return true;
    }
  }
  return false;
}

export interface TrafficControlEvalInput {
  lane: TrafficLane;
  currentS: number;
  currentSpeed: number;
  halfLength: number;
  emergencyActive: boolean;
  /** Whether this vehicle is heavy (uses trucks_only, blocked by no_trucks). */
  isHeavy?: boolean;
  /** Vehicle cruise speed cap when an explicit speed sign allows faster flow than street default. */
  cruiseSpeedPxS?: number;
  /** ID of STOP sign the vehicle has already completed a full stop for. */
  clearedStopId: string | null;
  getLightState: (group: 0 | 1) => 'green' | 'yellow' | 'red';
}

export interface TrafficControlEvalResult {
  targetSpeedPxS: number;
  mustStopAtDistPx: number | null;
  activeStopSignId: string | null;
  keepRightOffsetPx: number;
  reason:
    | 'clear'
    | 'red_light'
    | 'stop_sign'
    | 'yield_sign'
    | 'speed_zone'
    | 'forbidden_sign'
    | 'emergency_caution';
}

/**
 * Evaluates upcoming traffic lights, ALL road sign variants, crosswalks,
 * and roundabouts along the vehicle's current lane.
 */
export function evaluateTrafficControls(input: TrafficControlEvalInput): TrafficControlEvalResult {
  const {
    lane,
    currentS,
    currentSpeed,
    halfLength,
    emergencyActive,
    clearedStopId,
    getLightState,
  } = input;
  const isHeavy = input.isHeavy === true;
  let explicitSpeedSignPxS: number | null = null;
  let cautionSpeedCapPxS: number | null = null;
  let mustStopAtDistPx: number | null = null;
  let activeStopSignId: string | null = null;
  let keepRightOffsetPx = 0;
  let reason: TrafficControlEvalResult['reason'] = 'clear';

  const isSpeedSignZone = (kind: LaneControlKind): boolean =>
    kind === 'speed_30' || kind === 'speed_50' || kind === 'speed_80' || kind === 'speed_120';

  const isCautionZone = (kind: LaneControlKind): boolean =>
    kind === 'crosswalk' ||
    kind === 'roundabout' ||
    kind === 'roundabout_sign' ||
    kind === 'pedestrian' ||
    kind === 'parking' ||
    kind === 'keep_right' ||
    kind === 'danger_roundabout' ||
    kind === 'danger_curve' ||
    kind === 'danger_work' ||
    kind === 'steep_uphill' ||
    kind === 'steep_downhill';

  for (const ctrl of lane.controls) {
    // 1. Explicit speed limit sign zone (30 / 50 / 80 / 120)
    if (
      isSpeedSignZone(ctrl.kind) &&
      currentS >= ctrl.s - 95 &&
      currentS <= ctrl.s + ctrl.zoneLength
    ) {
      const signCap = ctrl.speedLimitPxS ?? 104;
      const effectiveSign = emergencyActive ? Math.max(signCap * 1.3, 128) : signCap;
      if (explicitSpeedSignPxS === null || effectiveSign < explicitSpeedSignPxS) {
        explicitSpeedSignPxS = effectiveSign;
      }
      continue;
    }

    // 2. Caution / hazard / slope / keep-right / crosswalk / roundabout zones
    if (
      isCautionZone(ctrl.kind) &&
      currentS >= ctrl.s - 95 &&
      currentS <= ctrl.s + ctrl.zoneLength
    ) {
      if (ctrl.kind === 'keep_right' && ctrl.lateralOffsetPx) {
        keepRightOffsetPx = Math.max(keepRightOffsetPx, ctrl.lateralOffsetPx);
      }
      const rawCap =
        isHeavy && ctrl.heavySpeedLimitPxS !== undefined
          ? ctrl.heavySpeedLimitPxS
          : (ctrl.speedLimitPxS ?? 76);
      const effectiveCap = emergencyActive ? Math.max(rawCap * 1.4, 118) : rawCap;
      if (cautionSpeedCapPxS === null || effectiveCap < cautionSpeedCapPxS) {
        cautionSpeedCapPxS = effectiveCap;
      }
      continue;
    }

    const distToLine = ctrl.s - (currentS + halfLength);
    // Once front bumper crosses 6px past the stop bar, always let vehicle finish clearing the junction
    if (distToLine < -6 || distToLine > 250) continue;

    // 3. Prohibitive / regulatory access signs (`no_entry`, `no_trucks`, `trucks_only`)
    if (isControlBlockingVehicle(ctrl.kind, isHeavy)) {
      const stopDist = Math.max(0, distToLine);
      if (mustStopAtDistPx === null || stopDist < mustStopAtDistPx) {
        mustStopAtDistPx = stopDist;
        reason = 'forbidden_sign';
      }
      continue;
    }

    // 4. Signalized intersections & regulatory priority signs
    if (ctrl.kind === 'traffic_light') {
      const phase = getLightState(ctrl.group ?? 0);
      if (phase === 'green') continue;

      if (emergencyActive) {
        // Emergency vehicles with siren & strobes slow cautiously through red lights
        const cautionCap = 72;
        if (cautionSpeedCapPxS === null || cautionCap < cautionSpeedCapPxS) {
          cautionSpeedCapPxS = cautionCap;
          reason = 'emergency_caution';
        }
        continue;
      }

      // Yellow point-of-no-return: if very close & moving fast, clear the junction cleanly
      if (phase === 'yellow' && distToLine < 26 && currentSpeed > 75) {
        continue;
      }

      const stopDist = Math.max(0, distToLine);
      if (mustStopAtDistPx === null || stopDist < mustStopAtDistPx) {
        mustStopAtDistPx = stopDist;
        reason = 'red_light';
      }
    } else if (ctrl.kind === 'stop') {
      if (clearedStopId === ctrl.id) continue;
      if (emergencyActive) {
        const cautionCap = 76;
        if (cautionSpeedCapPxS === null || cautionCap < cautionSpeedCapPxS) {
          cautionSpeedCapPxS = cautionCap;
          reason = 'emergency_caution';
        }
        continue;
      }
      const stopDist = Math.max(0, distToLine);
      if (mustStopAtDistPx === null || stopDist < mustStopAtDistPx) {
        mustStopAtDistPx = stopDist;
        activeStopSignId = ctrl.id;
        reason = 'stop_sign';
      }
    } else if (ctrl.kind === 'yield') {
      const cap = emergencyActive ? 108 : 54;
      if (distToLine < 140 && (cautionSpeedCapPxS === null || cap < cautionSpeedCapPxS)) {
        cautionSpeedCapPxS = cap;
        if (reason === 'clear') reason = 'yield_sign';
      }
    }
  }

  let targetSpeedPxS = lane.speedLimitPxS;
  if (explicitSpeedSignPxS !== null) {
    // Allow explicit higher speed limit signs on paved roads (capped by vehicle cruise ability), never overriding snow/ice/dirt safety
    const canRaiseLimit = lane.surface === 'asphalt' || lane.surface === 'cobble';
    const maxVehicle = input.cruiseSpeedPxS ?? explicitSpeedSignPxS;
    if (canRaiseLimit && explicitSpeedSignPxS > lane.speedLimitPxS) {
      targetSpeedPxS = Math.min(explicitSpeedSignPxS, maxVehicle);
    } else if (explicitSpeedSignPxS < targetSpeedPxS) {
      targetSpeedPxS = explicitSpeedSignPxS;
      if (reason === 'clear') reason = 'speed_zone';
    }
  }

  if (cautionSpeedCapPxS !== null && cautionSpeedCapPxS < targetSpeedPxS) {
    targetSpeedPxS = cautionSpeedCapPxS;
    if (reason === 'clear') reason = 'speed_zone';
  }

  return {
    targetSpeedPxS,
    mustStopAtDistPx,
    activeStopSignId,
    keepRightOffsetPx,
    reason,
  };
}

// ----------------------------------------------------------------------------
// Emergency Vehicle Overtaking Planner (Police & Ambulance in Urgent Mode)
// ----------------------------------------------------------------------------

export interface EmergencyOvertakeObstacle {
  x: number;
  y: number;
  angle: number;
  width: number;
  length: number;
  speed: number;
  isPlayer?: boolean;
}

export interface EmergencyOvertakeInput {
  x: number;
  y: number;
  laneAngle: number;
  width: number;
  length: number;
  emergencySpeed: number;
  currentLateralOffset: number;
  roadWidth: number;
  obstacles: ReadonlyArray<EmergencyOvertakeObstacle>;
}

export interface EmergencyOvertakeDecision {
  active: boolean;
  /** Desired lateral offset from our normal right-hand lane center (negative = shift left to pass). */
  targetLateralOffset: number;
  /** True when oncoming traffic physically blocks the passing corridor right now. */
  oncomingBlocked: boolean;
  /** Optional speed cap when threading a narrow gap or waiting for oncoming clearance. */
  passSpeedCap: number | null;
  turnSignal: 'none' | 'left' | 'right';
}

/**
 * Plans left-side overtaking for urgent police cars and ambulances when slower
 * or yielding vehicles occupy their lane. Checks oncoming traffic for safety
 * and threads the center corridor when both sides yield right.
 */
export function evaluateEmergencyOvertake(
  input: EmergencyOvertakeInput,
): EmergencyOvertakeDecision {
  const {
    x,
    y,
    laneAngle,
    width,
    length,
    emergencySpeed,
    currentLateralOffset,
    roadWidth,
    obstacles,
  } = input;

  const fwd = vehicleForward(laneAngle);
  const right = vehicleRight(laneAngle);
  const egoHalfW = width * 0.5;
  const egoHalfL = length * 0.5;

  // Recover the unshifted right-hand lane center point directly beside the emergency vehicle
  const laneOriginX = x - right.x * currentLateralOffset;
  const laneOriginY = y - right.y * currentLateralOffset;

  let hasSlowAhead = false;
  let leftmostSlowEdge = Infinity; // lane-frame lateral coordinate of blocking vehicle's left edge

  const oncomingHits: Array<{ along: number; rightEdge: number; leftEdge: number }> = [];

  for (const obs of obstacles) {
    const rx = obs.x - laneOriginX;
    const ry = obs.y - laneOriginY;
    const along = rx * fwd.x + ry * fwd.y;
    const obsLaneLat = rx * right.x + ry * right.y;
    const obsHalfW = obs.width * 0.5;
    const obsHalfL = obs.length * 0.5;

    const obsFwd = vehicleForward(obs.angle);
    const headingDot = fwd.x * obsFwd.x + fwd.y * obsFwd.y;

    if (headingDot > 0.35) {
      // Same-direction vehicle: check from slightly behind (still passing!) up to 275px ahead
      const minAlong = -(egoHalfL + obsHalfL + 28);
      const maxAlong = egoHalfL + obsHalfL + 275;
      if (along < minAlong || along > maxAlong) continue;

      // Does this slower vehicle intrude into our normal right-hand lane?
      const isSlower = obs.speed < emergencySpeed * 0.82 || along < egoHalfL + obsHalfL + 45;
      if (!isSlower) continue;

      const leftEdge = obsLaneLat - obsHalfW;
      const rightEdge = obsLaneLat + obsHalfW;
      if (leftEdge < egoHalfW + 8 && rightEdge > -egoHalfW - 6) {
        hasSlowAhead = true;
        if (leftEdge < leftmostSlowEdge) {
          leftmostSlowEdge = leftEdge;
        }
      }
    } else if (headingDot < -0.35) {
      // Oncoming vehicle in opposing lane
      if (along < -(egoHalfL + obsHalfL + 20) || along > egoHalfL + obsHalfL + 250) continue;
      oncomingHits.push({
        along,
        leftEdge: obsLaneLat - obsHalfW,
        rightEdge: obsLaneLat + obsHalfW,
      });
    }
  }

  if (!hasSlowAhead) {
    return {
      active: false,
      targetLateralOffset: 0,
      oncomingBlocked: false,
      passSpeedCap: null,
      turnSignal: currentLateralOffset < -6 ? 'right' : 'none',
    };
  }

  // Compute safe left-passing offset clearing the slow vehicle's left side with cushion
  const maxLeftSwing = Math.min(58, Math.max(34, roadWidth * 0.56));
  const rawDesired = leftmostSlowEdge - egoHalfW - 10;
  let desiredLat = clamp(rawDesired, -maxLeftSwing, -16);

  // Verify oncoming lane clearance along the desired pass corridor
  let oncomingBlocked = false;
  let passSpeedCap: number | null = null;
  let rightmostOncomingEdge = -Infinity;

  for (const inc of oncomingHits) {
    // Check overlap between our passing strip [desiredLat - egoHalfW - 4, desiredLat + egoHalfW + 4]
    // and the oncoming vehicle's strip [inc.leftEdge, inc.rightEdge]
    const overlaps =
      desiredLat - egoHalfW - 4 < inc.rightEdge && desiredLat + egoHalfW + 4 > inc.leftEdge;
    if (overlaps) {
      if (inc.rightEdge > rightmostOncomingEdge) {
        rightmostOncomingEdge = inc.rightEdge;
      }
    }
  }

  if (rightmostOncomingEdge > -Infinity) {
    // Check if there is a safe center corridor between the pulled-over slow car and oncoming car
    const centerGap = leftmostSlowEdge - rightmostOncomingEdge;
    if (centerGap >= width + 8) {
      // Thread smoothly down the center corridor at controlled passing speed
      desiredLat = clamp((leftmostSlowEdge + rightmostOncomingEdge) * 0.5, -maxLeftSwing, -12);
      passSpeedCap = Math.min(emergencySpeed, 128);
    } else {
      // Wait briefly just left of center until the oncoming vehicle passes
      oncomingBlocked = true;
      desiredLat = Math.max(-12, desiredLat);
      passSpeedCap = 65;
    }
  }

  const turnSignal: 'none' | 'left' | 'right' =
    currentLateralOffset > desiredLat + 5 ? 'left' : 'none';

  return {
    active: true,
    targetLateralOffset: desiredLat,
    oncomingBlocked,
    passSpeedCap,
    turnSignal,
  };
}

// ----------------------------------------------------------------------------
// General AI Traffic Gridlock Recovery (>10s Blocked -> Legal Overtake)
// ----------------------------------------------------------------------------

export interface TrafficOvertakeInput {
  x: number;
  y: number;
  lane: TrafficLane;
  currentS: number;
  egoWidth: number;
  egoLength: number;
  egoCruiseSpeed: number;
  currentLateralOffset: number;
  blockedSec: number;
  alreadyOvertaking: boolean;
  plannedConn: LaneConnection | null;
  isHeavy: boolean;
  clearedStopId: string | null;
  obstacles: ReadonlyArray<EmergencyOvertakeObstacle>;
  getLightState: (group: 0 | 1) => 'green' | 'yellow' | 'red';
}

export interface TrafficOvertakeDecision {
  active: boolean;
  targetLateralOffset: number;
  oncomingBlocked: boolean;
  passSpeedCap: number | null;
  turnSignal: 'none' | 'left' | 'right';
  reason:
    | 'not_blocked_long_enough'
    | 'roundabout_forbidden'
    | 'control_or_junction_forbidden'
    | 'no_road_room'
    | 'oncoming_blocked'
    | 'passing_clear'
    | 'merging_back';
}

/**
 * Evaluates whether a regular AI vehicle stuck in traffic for > 10 seconds can legally
 * overtake a stopped/slow blocker ahead while strictly respecting red lights, STOP/YIELD
 * signs, crosswalks, forbidden signs, intersections, pavement bounds, and oncoming traffic.
 */
export function evaluateTrafficOvertake(input: TrafficOvertakeInput): TrafficOvertakeDecision {
  const {
    x,
    y,
    lane,
    currentS,
    egoWidth,
    egoLength,
    egoCruiseSpeed,
    currentLateralOffset,
    blockedSec,
    alreadyOvertaking,
    plannedConn,
    isHeavy,
    clearedStopId,
    obstacles,
    getLightState,
  } = input;

  const mergeReturn = (reason: TrafficOvertakeDecision['reason']): TrafficOvertakeDecision => ({
    active: false,
    targetLateralOffset: 0,
    oncomingBlocked: false,
    passSpeedCap: null,
    turnSignal: currentLateralOffset < -6 ? 'right' : 'none',
    reason,
  });

  if (!alreadyOvertaking && blockedSec < 10.0) {
    return mergeReturn('not_blocked_long_enough');
  }

  if (lane.roundabout) {
    return mergeReturn('roundabout_forbidden');
  }

  // Never overtake into an upcoming turn or right at the end of a lane
  if (
    lane.totalLength - currentS < 105 ||
    (plannedConn && plannedConn.turn !== 'straight' && plannedConn.fromS - currentS < 175)
  ) {
    return mergeReturn('control_or_junction_forbidden');
  }

  // Respect traffic lights, STOP/YIELD signs, crosswalks, and prohibitive signs ahead
  for (const ctrl of lane.controls) {
    const ahead = ctrl.s - currentS;
    if (ahead < -20) continue;

    if (ctrl.kind === 'traffic_light' && ahead <= 290) {
      const phase = getLightState(ctrl.group ?? 0);
      if (phase !== 'green') {
        return mergeReturn('control_or_junction_forbidden');
      }
    }
    if ((ctrl.kind === 'stop' && clearedStopId !== ctrl.id && ahead <= 220) || (ctrl.kind === 'yield' && ahead <= 190)) {
      return mergeReturn('control_or_junction_forbidden');
    }
    if (
      (ctrl.kind === 'crosswalk' || ctrl.kind === 'pedestrian') &&
      currentS <= ctrl.s + ctrl.zoneLength + 12 &&
      ahead <= 195
    ) {
      return mergeReturn('control_or_junction_forbidden');
    }
    if (isControlBlockingVehicle(ctrl.kind, isHeavy) && ahead <= 250) {
      return mergeReturn('control_or_junction_forbidden');
    }
  }

  // Do not start or sustain an overtake through an upcoming junction box
  for (const j of lane.junctions) {
    const d = j.entryS - currentS;
    if (d >= -20 && d <= 135) {
      return mergeReturn('control_or_junction_forbidden');
    }
  }

  const pose = sampleLaneAtS(lane, currentS);
  const fwd = vehicleForward(pose.angle);
  const right = vehicleRight(pose.angle);
  const egoHalfW = egoWidth * 0.5;
  const egoHalfL = egoLength * 0.5;

  const laneOriginX = x - right.x * currentLateralOffset;
  const laneOriginY = y - right.y * currentLateralOffset;

  let hasBlockerAhead = false;
  let leftmostBlockerEdge = Infinity;
  let minBlockerAlong = Infinity;
  const oncomingHits: Array<{ along: number; leftEdge: number; rightEdge: number }> = [];

  for (const obs of obstacles) {
    const rx = obs.x - laneOriginX;
    const ry = obs.y - laneOriginY;
    const along = rx * fwd.x + ry * fwd.y;
    const obsLaneLat = rx * right.x + ry * right.y;
    const obsHalfW = obs.width * 0.5;
    const obsHalfL = obs.length * 0.5;

    const obsFwd = vehicleForward(obs.angle);
    const headingDot = fwd.x * obsFwd.x + fwd.y * obsFwd.y;

    if (headingDot > 0.35) {
      const minAlong = alreadyOvertaking ? -(egoHalfL + obsHalfL + 20) : 0;
      const maxAlong = egoHalfL + obsHalfL + (alreadyOvertaking ? 210 : 165);
      if (along < minAlong || along > maxAlong) continue;

      const isBlockedSlow =
        obs.speed < Math.max(20, egoCruiseSpeed * 0.45) ||
        (alreadyOvertaking && along < egoHalfL + obsHalfL + 36);
      if (!isBlockedSlow) continue;

      const leftEdge = obsLaneLat - obsHalfW;
      const rightEdge = obsLaneLat + obsHalfW;
      if (leftEdge < egoHalfW + 8 && rightEdge > -egoHalfW - 6) {
        hasBlockerAhead = true;
        if (leftEdge < leftmostBlockerEdge) leftmostBlockerEdge = leftEdge;
        if (along < minBlockerAlong) minBlockerAlong = along;
      }
    } else if (headingDot < -0.35) {
      if (along < -(egoHalfL + obsHalfL + 22) || along > egoHalfL + obsHalfL + 360) continue;
      oncomingHits.push({
        along,
        leftEdge: obsLaneLat - obsHalfW,
        rightEdge: obsLaneLat + obsHalfW,
      });
    }
  }

  if (!hasBlockerAhead) {
    return mergeReturn('merging_back');
  }

  // Keep vehicle strictly within paved road width when swinging left
  const laneOffFromCenter =
    pose.laneOffsetPx ?? (lane.oneWay ? 0 : clamp(pose.w * 0.25, 16, 44));
  const leftPavementLimit = laneOffFromCenter + pose.w * 0.5 - egoHalfW - 7;
  if (leftPavementLimit < 22) {
    return mergeReturn('no_road_room');
  }

  const rawDesired = leftmostBlockerEdge - egoHalfW - 10;
  const minSafePassLat = leftmostBlockerEdge - egoHalfW - 4;
  if (minSafePassLat < -leftPavementLimit) {
    return mergeReturn('no_road_room');
  }
  const desiredLat = clamp(rawDesired, -leftPavementLimit, -16);

  // Verify oncoming corridor clearance (longer safety margin than emergency vehicles)
  let rightmostOncomingEdge = -Infinity;
  let minOncomingAlong = Infinity;
  for (const inc of oncomingHits) {
    const overlaps =
      desiredLat - egoHalfW - 5 < inc.rightEdge && desiredLat + egoHalfW + 5 > inc.leftEdge;
    if (overlaps) {
      if (inc.rightEdge > rightmostOncomingEdge) {
        rightmostOncomingEdge = inc.rightEdge;
      }
      if (inc.along < minOncomingAlong) {
        minOncomingAlong = inc.along;
      }
    }
  }

  if (rightmostOncomingEdge > -Infinity) {
    // If already mid-pass beside the blocker and there's a wide center gap (or oncoming is still far), finish clearing cleanly
    const centerGap = leftmostBlockerEdge - rightmostOncomingEdge;
    if (
      alreadyOvertaking &&
      currentLateralOffset <= -10 &&
      minBlockerAlong < egoHalfL + 30 &&
      (centerGap >= egoWidth + 6 ||
        (currentLateralOffset <= leftmostBlockerEdge - egoHalfW * 0.4 &&
          minBlockerAlong < egoHalfL + 15 &&
          minOncomingAlong > egoHalfL + 140))
    ) {
      const centerLat =
        centerGap >= egoWidth + 6
          ? clamp((leftmostBlockerEdge + rightmostOncomingEdge) * 0.5, -leftPavementLimit, -12)
          : desiredLat;
      return {
        active: true,
        targetLateralOffset: centerLat,
        oncomingBlocked: false,
        passSpeedCap: Math.min(Math.max(egoCruiseSpeed * 1.1, 78), 115),
        turnSignal: 'none',
        reason: 'passing_clear',
      };
    }

    return {
      active: false,
      targetLateralOffset: 0,
      oncomingBlocked: true,
      passSpeedCap: null,
      turnSignal: currentLateralOffset < -6 ? 'right' : 'none',
      reason: 'oncoming_blocked',
    };
  }

  return {
    active: true,
    targetLateralOffset: desiredLat,
    oncomingBlocked: false,
    passSpeedCap: Math.min(Math.max(egoCruiseSpeed * 1.12, 85), 125),
    turnSignal: currentLateralOffset > desiredLat + 5 ? 'left' : 'none',
    reason: 'passing_clear',
  };
}

export interface OvertakePullOutInput {
  currentLateralOffset: number;
  targetLateralOffset: number;
  currentSpeed: number;
  baseTargetSpeed: number;
  passSpeedCap: number | null;
  passGap: number;
  passLeadSpeed: number;
  currentLaneGap: number;
  currentLaneLeadSpeed: number;
  rearGap: number;
  emergencyActive: boolean;
  isHeavy: boolean;
  hasTrailer: boolean;
  decel: number;
}

export interface OvertakePullOutPlan {
  targetSpeed: number;
  baseLatRate: number;
  maxSlope: number;
  maxYawTiltRad: number;
  isReversingToClear: boolean;
}

/**
 * Computes coordinated longitudinal speed (including brief reverse-for-room when
 * stopped too close behind a stalled vehicle) and lateral steering slope so an
 * overtaking vehicle reliably clears into the passing lane instead of stalling
 * against the blocker's rear bumper.
 */
export function evaluateOvertakePullOutManeuver(input: OvertakePullOutInput): OvertakePullOutPlan {
  const {
    currentLateralOffset,
    targetLateralOffset,
    currentSpeed,
    baseTargetSpeed,
    passSpeedCap,
    passGap,
    passLeadSpeed,
    currentLaneGap,
    currentLaneLeadSpeed,
    rearGap,
    emergencyActive,
    isHeavy,
    hasTrailer,
    decel,
  } = input;

  const passFollowBuffer = 16;
  let passCorridorCap = Infinity;
  if (passGap < 190) {
    const passStopDist = Math.max(0, passGap - passFollowBuffer);
    const passStopSpeed =
      passStopDist <= 4 ? 0 : Math.sqrt(2 * Math.max(40, decel) * (passStopDist - 4));
    passCorridorCap = Math.max(0, Math.min(passStopSpeed, passLeadSpeed + passGap * 0.55));
  }

  const desiredCruisePass =
    passSpeedCap !== null
      ? Math.min(Math.max(baseTargetSpeed, passSpeedCap), passSpeedCap)
      : baseTargetSpeed;
  const nominalPassSpeed = Math.min(desiredCruisePass, passCorridorCap);

  const latRemaining = currentLateralOffset - targetLateralOffset;
  if (latRemaining <= 3 || currentLaneGap >= 56) {
    return {
      targetSpeed: nominalPassSpeed,
      baseLatRate: emergencyActive ? 74 : 58,
      maxSlope: emergencyActive ? 1.15 : isHeavy ? 0.95 : 1.25,
      maxYawTiltRad: 0.44,
      isReversingToClear: false,
    };
  }

  const pullSlope = emergencyActive ? 1.32 : isHeavy ? 1.05 : 1.35;
  const baseLatRate = emergencyActive ? 78 : 62;
  const maxYawTiltRad = emergencyActive ? 0.56 : 0.54;
  const neededFwd = Math.max(2, (latRemaining - 5) / pullSlope);
  const noseBuffer = 7;
  const requiredGap = neededFwd + noseBuffer;

  const alreadyReversing = currentSpeed < -2;
  if (
    passGap >= 38 &&
    !hasTrailer &&
    currentLaneLeadSpeed < 24 &&
    rearGap > 11 &&
    (currentLaneGap < requiredGap || (alreadyReversing && currentLaneGap < requiredGap + 4))
  ) {
    const reverseSpeed = -Math.min(28, Math.max(12, (rearGap - 8.5) * 2.2));
    return {
      targetSpeed: reverseSpeed,
      baseLatRate,
      maxSlope: pullSlope,
      maxYawTiltRad,
      isReversingToClear: true,
    };
  }

  if (currentLaneLeadSpeed >= 24) {
    const movingPullCap = Math.max(44, currentLaneLeadSpeed + 22);
    return {
      targetSpeed: Math.min(nominalPassSpeed, movingPullCap),
      baseLatRate,
      maxSlope: pullSlope,
      maxYawTiltRad,
      isReversingToClear: false,
    };
  }

  if (currentLaneGap >= requiredGap) {
    const slopeMatchedCap = baseLatRate / pullSlope;
    const pullOutCap =
      currentLaneGap < 44
        ? Math.min(slopeMatchedCap, Math.max(24, currentLaneGap * 1.15))
        : nominalPassSpeed;
    return {
      targetSpeed: Math.min(nominalPassSpeed, pullOutCap),
      baseLatRate,
      maxSlope: pullSlope,
      maxYawTiltRad,
      isReversingToClear: false,
    };
  }

  // Boxed in from behind or articulated trailer close to blocker: try tight low-speed steering cut
  const tightSlope = isHeavy ? 1.25 : 1.75;
  const tightRequired = Math.max(2, (latRemaining - 7) / tightSlope) + 4.5;
  if (currentLaneGap >= tightRequired) {
    return {
      targetSpeed: Math.min(nominalPassSpeed, 26),
      baseLatRate,
      maxSlope: tightSlope,
      maxYawTiltRad: 0.58,
      isReversingToClear: false,
    };
  }

  return {
    targetSpeed: 0,
    baseLatRate,
    maxSlope: tightSlope,
    maxYawTiltRad,
    isReversingToClear: false,
  };
}

// ----------------------------------------------------------------------------
// Per-Intersection Maneuver Decision & Right-of-Way Rules (Código da Estrada)
// ----------------------------------------------------------------------------

export interface JunctionManeuverInput {
  junction: JunctionGroup;
  isHeavy: boolean;
  emergencyActive: boolean;
  /** Optional current lane & graph lookup to enforce downstream no_entry / no_trucks / trucks_only signs. */
  lane?: TrafficLane;
  laneById?: ReadonlyMap<string, TrafficLane>;
  /** Optional deterministic RNG in [0, 1) for unit testing (defaults to Math.random). */
  rng?: () => number;
}

export interface JunctionManeuverDecision {
  junctionId: string;
  direction: TurnDirection;
  /** Non-null when turning onto another lane (or taking an end-of-lane continuation); null when continuing straight on the current lane. */
  connection: LaneConnection | null;
}

/** Filters a JunctionGroup's straight & turning exits to obey prohibitive/mandatory/keep-right signs. */
export function filterJunctionForSigns(
  junction: JunctionGroup,
  isHeavy: boolean,
  lane?: TrafficLane,
  laneById?: ReadonlyMap<string, TrafficLane>,
): {
  canContinueStraight: boolean;
  connections: LaneConnection[];
} {
  let straightAllowed = junction.canContinueStraight;
  if (straightAllowed && lane && isStraightContinuationForbiddenBySigns(lane, junction, isHeavy)) {
    straightAllowed = false;
  }

  let validConns = laneById
    ? junction.connections.filter((c) => !isConnectionForbiddenBySigns(c, laneById, isHeavy))
    : [...junction.connections];

  // Enforce mandatory turn / straight arrows (`mandatory_straight`, `mandatory_right`, `mandatory_left`)
  const mTurn = junction.mandatoryTurn;
  if (mTurn) {
    if (mTurn === 'straight') {
      const straightOnly = validConns.filter((c) => c.turn === 'straight');
      if (straightAllowed || straightOnly.length > 0) {
        return { canContinueStraight: straightAllowed, connections: straightOnly };
      }
    } else {
      const matchingConns = validConns.filter((c) => c.turn === mTurn);
      if (matchingConns.length > 0) {
        return { canContinueStraight: false, connections: matchingConns };
      }
    }
  }

  // Enforce `keep_right` (disallows left turns when straight or right options exist)
  if (junction.keepRight) {
    const nonLeftConns = validConns.filter((c) => c.turn !== 'left');
    if (straightAllowed || nonLeftConns.length > 0) {
      validConns = nonLeftConns;
    }
  }

  return { canContinueStraight: straightAllowed, connections: validConns };
}

/**
 * Builds a U-turn connection anchored at the vehicle's CURRENT station `atS` on `lane`, curving
 * back onto the opposite carriageway. Used as an immediate "turn back at the sign" maneuver so a
 * vehicle blocked by a prohibitive sign (`no_entry` / `no_trucks` / `trucks_only`) never crosses it.
 * Returns null when no valid opposite lane exists (e.g. isolated one-way).
 */
export function buildImmediateUTurnConnection(
  lane: TrafficLane,
  laneById: ReadonlyMap<string, TrafficLane>,
  atS: number,
): LaneConnection | null {
  if (lane.oneWay) return null;
  const oppId = `${lane.roadId}:${lane.dir > 0 ? 'rev' : 'fwd'}`;
  const opp = laneById.get(oppId);
  if (!opp || opp.totalLength <= 60) return null;
  const fromS = clamp(atS, 6, lane.totalLength - 6);
  // Mirror the station onto the opposite lane so the vehicle ends up heading back the way it came.
  const toS = clamp(opp.totalLength - fromS, 12, opp.totalLength - 12);
  const pFrom = sampleLaneAtS(lane, fromS);
  const pTo = sampleLaneAtS(opp, toS);
  const pivotX = (pFrom.x + pTo.x) * 0.5 + pFrom.tx * 34;
  const pivotY = (pFrom.y + pTo.y) * 0.5 + pFrom.ty * 34;
  const { arc, length } = buildQuadraticArc(pFrom.x, pFrom.y, pivotX, pivotY, pTo.x, pTo.y, 8);
  return {
    fromLaneId: lane.id,
    fromS,
    toLaneId: opp.id,
    toS,
    turn: 'left',
    arc,
    arcLength: length,
    isMidRoad: false,
    isUTurn: true,
  };
}

/**
 * Decides ONCE per intersection which legal direction a vehicle will take
 * (straight, left, or right), respecting one-way streets, ALL road signs,
 * and lane topology with balanced weights.
 */
export function chooseJunctionManeuver(
  input: JunctionManeuverInput,
): JunctionManeuverDecision {
  const { junction, isHeavy, emergencyActive, lane, laneById } = input;
  const rng = input.rng ?? Math.random;

  const filtered = filterJunctionForSigns(junction, isHeavy, lane, laneById);
  // U-turns are a last resort and never part of the normal weighted choice.
  const straightConns = filtered.connections.filter((c) => c.turn === 'straight' && !c.isUTurn);
  const leftConns = filtered.connections.filter((c) => c.turn === 'left' && !c.isUTurn);
  const rightConns = filtered.connections.filter((c) => c.turn === 'right' && !c.isUTurn);

  const options: Array<{ dir: TurnDirection; weight: number; conns: Array<LaneConnection | null> }> = [];

  // Straight option: either staying on the current lane (mid-road) or taking an explicit straight end connection
  if (filtered.canContinueStraight) {
    const w = emergencyActive ? 55 : isHeavy ? 52 : 44;
    options.push({ dir: 'straight', weight: w, conns: [null] });
  } else if (straightConns.length > 0) {
    const w = emergencyActive ? 55 : isHeavy ? 52 : 44;
    options.push({ dir: 'straight', weight: w, conns: straightConns });
  }

  if (leftConns.length > 0) {
    const w = emergencyActive ? 22.5 : isHeavy ? 22 : 28;
    options.push({ dir: 'left', weight: w, conns: leftConns });
  }

  if (rightConns.length > 0) {
    const w = emergencyActive ? 22.5 : isHeavy ? 26 : 28;
    options.push({ dir: 'right', weight: w, conns: rightConns });
  }

  if (options.length === 0) {
    // No legal forward exit (all forbidden by signs / dead-end): turn back via the opposite
    // carriageway so the vehicle keeps circulating instead of stopping indefinitely.
    const uturn = junction.connections.find((c) => c.isUTurn);
    if (uturn) return { junctionId: junction.id, direction: 'left', connection: uturn };
    return { junctionId: junction.id, direction: 'straight', connection: null };
  }

  const totalWeight = options.reduce((acc, o) => acc + o.weight, 0);
  let roll = clamp(rng(), 0, 0.999999) * totalWeight;
  let chosen = options[options.length - 1];
  for (const opt of options) {
    roll -= opt.weight;
    if (roll <= 0) {
      chosen = opt;
      break;
    }
  }

  const pickIdx =
    chosen.conns.length <= 1
      ? 0
      : Math.min(chosen.conns.length - 1, Math.floor(clamp(rng(), 0, 0.999999) * chosen.conns.length));

  return {
    junctionId: junction.id,
    direction: chosen.dir,
    connection: chosen.conns[pickIdx] ?? null,
  };
}

export interface JunctionOtherVehicle {
  id: string;
  x: number;
  y: number;
  angle: number;
  speed: number;
  width: number;
  length: number;
  emergencyActive?: boolean;
  isPlayer?: boolean;
  inJunctionArc?: boolean;
}

export interface IntersectionRightOfWayInput {
  x: number;
  y: number;
  laneAngle: number;
  halfLength: number;
  currentS: number;
  junction: JunctionGroup;
  chosenTurn: TurnDirection;
  /** Target connection when turning onto another lane (used to align the left-turn wait point). */
  plannedConn: LaneConnection | null;
  emergencyActive: boolean;
  /** Active traffic light color on our approach when junction.controlKind === 'traffic_light'. */
  lightState: 'green' | 'yellow' | 'red' | null;
  /** Seconds already spent waiting for right-of-way at this junction (prevents 4-way deadlock). */
  waitTimerSec: number;
  others: ReadonlyArray<JunctionOtherVehicle>;
}

export interface IntersectionRightOfWayDecision {
  shouldYield: boolean;
  /** Distance (px) from ego front bumper to the waiting/yield line when shouldYield is true. */
  stopDistancePx: number | null;
  reason:
    | 'clear'
    | 'left_turn_oncoming'
    | 'stop_cross_traffic'
    | 'yield_cross_traffic'
    | 'right_hand_priority'
    | 'junction_occupied'
    | 'emergency_priority';
}

/**
 * Enforces European / Portuguese Highway Code right-of-way rules at intersections:
 *  - Left turns MUST yield to oncoming traffic (even on green traffic lights!).
 *  - STOP / YIELD signs yield to cross-traffic with priority (both sides for straight/left, left side for right turn).
 *  - Uncontrolled crossroads enforce right-hand priority ("prioridade à direita").
 *  - All vehicles yield to approaching urgent emergency vehicles and never T-bone a vehicle already inside the junction box.
 */
export function evaluateIntersectionRightOfWay(
  input: IntersectionRightOfWayInput,
): IntersectionRightOfWayDecision {
  const {
    x,
    y,
    laneAngle,
    halfLength,
    currentS,
    junction,
    chosenTurn,
    plannedConn,
    emergencyActive,
    lightState,
    waitTimerSec,
    others,
  } = input;

  // On a red traffic light, evaluateTrafficControls already holds us at the stop line
  if (!emergencyActive && junction.controlKind === 'traffic_light' && lightState === 'red') {
    return { shouldYield: false, stopDistancePx: null, reason: 'clear' };
  }

  // Left-turning vehicles on green can creep slightly closer to their turn entry point before waiting
  const waitLineS =
    chosenTurn === 'left' && junction.controlKind === 'traffic_light' && plannedConn
      ? Math.max(junction.yieldLineS, plannedConn.fromS - 12)
      : junction.yieldLineS;

  const frontS = currentS + halfLength;
  const distToWaitLine = waitLineS - frontS;

  // Only enforce entry yielding while approaching the junction (not far away, and not once committed inside)
  if (distToWaitLine > 175 || distToWaitLine < -26) {
    return { shouldYield: false, stopDistancePx: null, reason: 'clear' };
  }

  const fwd = vehicleForward(laneAngle);
  const right = vehicleRight(laneAngle);
  const boxRadius = junction.radius * 0.68;
  const maxCull = junction.roundabout ? Math.max(290, junction.roundabout.outerR + 85) : 290;

  let yieldReason: IntersectionRightOfWayDecision['reason'] = 'clear';
  const setYield = (r: IntersectionRightOfWayDecision['reason']) => {
    if (yieldReason === 'clear') yieldReason = r;
  };

  for (const other of others) {
    const ox = other.x - junction.centerX;
    const oy = other.y - junction.centerY;
    const distToCenter = Math.hypot(ox, oy);
    if (distToCenter > maxCull) continue;

    const otherFwd = vehicleForward(other.angle);
    const headingDot = fwd.x * otherFwd.x + fwd.y * otherFwd.y;
    const posFwd = ox * fwd.x + oy * fwd.y;
    const posRight = ox * right.x + oy * right.y;

    // Positive approachDot means the other vehicle is headed toward the intersection center
    const approachDot =
      distToCenter > 4
        ? (-ox * otherFwd.x - oy * otherFwd.y) / distToCenter
        : 1;

    // 1. Always yield to an urgent emergency vehicle approaching or crossing the junction
    if (!emergencyActive && other.emergencyActive) {
      if (distToCenter < maxCull - 25 && (approachDot > 0.22 || distToCenter < junction.radius)) {
        setYield('emergency_priority');
        break;
      }
    }

    // 2. Anti-T-bone protection: never enter onto a vehicle already physically inside the junction conflict zone
    const distToConflict = junction.roundabout
      ? Math.hypot(other.x - (x + fwd.x * 48), other.y - (y + fwd.y * 48))
      : distToCenter;
    const occRadius = junction.roundabout
      ? (emergencyActive ? 34 : 52)
      : (emergencyActive ? junction.radius * 0.52 : boxRadius);
    if (distToConflict < occRadius && headingDot < 0.55) {
      // If we are turning right and an oncoming vehicle is far on the opposite side of the box, no conflict
      if (!(chosenTurn === 'right' && headingDot < -0.55 && posRight < -18)) {
        setYield('junction_occupied');
        continue;
      }
    }

    // Urgent emergency vehicles proceed cautiously as long as the physical box is not blocked
    if (emergencyActive) continue;

    // 3. Anti-deadlock tie-breaker after waiting > 4.8s when box is empty and no fast imminent threat
    if (waitTimerSec > 4.8 && !other.isPlayer && distToConflict > junction.radius * 0.85) {
      continue;
    }

    const movingOrNear = other.speed > 8 || distToCenter < junction.radius * 0.9 || Boolean(other.inJunctionArc);

    // 4. Left turn MUST yield to oncoming traffic (applies at green lights, STOP, YIELD, and uncontrolled junctions!)
    if (chosenTurn === 'left' && headingDot < -0.52) {
      if (
        posFwd > -28 &&
        distToCenter < 220 &&
        (approachDot > 0.25 || distToCenter < junction.radius) &&
        movingOrNear
      ) {
        setYield('left_turn_oncoming');
        continue;
      }
    }

    // 5. STOP / YIELD / Roundabout priority rules: yield to cross-traffic or circulating roundabout vehicles
    if (junction.controlKind === 'stop' || junction.controlKind === 'yield') {
      const isCrossTraffic = Math.abs(headingDot) < 0.55;
      if (isCrossTraffic && distToCenter < 225 && (approachDot > 0.28 || distToCenter < junction.radius) && movingOrNear) {
        // Right turn only conflicts with cross-traffic approaching from our LEFT (entering our destination lane);
        // straight and left turns conflict with BOTH left and right cross-traffic.
        const fromLeft = posRight < -12;
        const fromRight = posRight > 12;
        if (chosenTurn === 'right' ? fromLeft : fromLeft || fromRight) {
          setYield(junction.controlKind === 'stop' ? 'stop_cross_traffic' : 'yield_cross_traffic');
          continue;
        }
      }
    } else if (junction.controlKind === 'roundabout') {
      // European roundabout rule: entering traffic yields to vehicles circulating from the LEFT inside the roundabout
      if (junction.roundabout) {
        const rb = junction.roundabout;
        const distFromCenter = Math.hypot(other.x - rb.cx, other.y - rb.cy);
        if (distFromCenter >= rb.islandR * 0.7 && distFromCenter <= rb.outerR + 34) {
          const entryTheta = Math.atan2(y - rb.cy, x - rb.cx);
          const otherTheta = Math.atan2(other.y - rb.cy, other.x - rb.cx);
          // Ring traffic decreases polar angle theta (CCW on screen); upstream vehicles approaching from our LEFT have +theta
          const upstreamDelta =
            (((otherTheta - entryTheta) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          if (
            upstreamDelta >= 0.04 &&
            upstreamDelta <= 1.38 &&
            (other.speed > 6 || Boolean(other.inJunctionArc) || upstreamDelta <= 0.72)
          ) {
            setYield('yield_cross_traffic');
            continue;
          }
        }
      } else {
        const isCrossOrCirculating = Math.abs(headingDot) < 0.65;
        const fromLeft = posRight < -10;
        if (
          isCrossOrCirculating &&
          fromLeft &&
          distToCenter < Math.max(195, junction.radius * 1.3) &&
          (approachDot > 0.2 || distToCenter < junction.radius) &&
          movingOrNear
        ) {
          setYield('yield_cross_traffic');
          continue;
        }
      }
    }

    // 6. Uncontrolled intersection: Right-Hand Priority ("Prioridade à Direita")
    //    Skipped completely when `priority_road` sign grants our approach priority!
    if (junction.controlKind === 'uncontrolled') {
      const isFromRight = posRight > 16 && Math.abs(headingDot) < 0.55;
      if (isFromRight && distToCenter < 190 && approachDot > 0.3 && movingOrNear) {
        setYield('right_hand_priority');
        continue;
      }
    }
  }

  if (yieldReason === 'clear') {
    return { shouldYield: false, stopDistancePx: null, reason: 'clear' };
  }

  return {
    shouldYield: true,
    stopDistancePx: Math.max(0, distToWaitLine),
    reason: yieldReason,
  };
}

// ============================================================================
// 11. Time-of-Day Traffic Density & Rush-Hour Curve (24h Cycle)
// ============================================================================

export type TrafficTimePeriodTag =
  | 'late_night'
  | 'early_morning'
  | 'morning_rush'
  | 'midday'
  | 'lunch_peak'
  | 'afternoon'
  | 'evening_rush'
  | 'evening';

export type TrafficBiomeKind = 'temperate' | 'alpine' | 'snow' | 'desert' | 'savanna';

export function isSparseTrafficBiome(biome: TrafficBiomeKind): boolean {
  return biome === 'snow' || biome === 'desert' || biome === 'savanna';
}

export function isSparseTrafficSurface(surface: RoadSurface): boolean {
  return surface === 'snow' || surface === 'ice' || surface === 'desert_sand';
}

export interface TrafficTimeDensityProfile {
  /** Normalized fractional hour in [0, 24). */
  hourOfDay: number;
  /** Smoothly interpolated traffic intensity in [0, 1]. */
  densityFactor: number;
  /** Target simultaneous active AI vehicles in the player's streaming bubble. */
  targetMaxVehicles: number;
  /** Initial road traffic seed count on scene start. */
  initialSeedVehicles: number;
  /** Spawn cadence in seconds when topping up below targetMaxVehicles. */
  spawnIntervalSec: number;
  /** Minimum spawn clearance between vehicles in world px (tighter at rush hour). */
  minSpawnClearancePx: number;
  /** Relative fleet weight for civilian commuter cars (compact + sedan). */
  commuterWeight: number;
  /** Relative fleet weight for commercial vehicles (delivery vans + rigid trucks). */
  commercialWeight: number;
  /** Probability that a spawned police/ambulance unit runs in urgent siren mode. */
  emergencyUrgentChance: number;
  /** Whether police and ambulance units are allowed to spawn/patrol in this regime. */
  allowEmergency: boolean;
  /** Climate/biome context used to scale density. */
  biome: TrafficBiomeKind;
  /** Semantic time-of-day traffic regime. */
  periodTag: TrafficTimePeriodTag;
  /** Local building count (within BUILDING_DENSITY_RADIUS_PX) used to thin remote areas. */
  buildingCount?: number;
  /** Building density multiplier in [0.16, 1.0]. */
  buildingDensityFactor?: number;
}

export const BUILDING_DENSITY_RADIUS_PX = 1800;
export const EMERGENCY_PATROL_RADIUS_PX = 2700;
export const EMERGENCY_STATION_ARRIVAL_RADIUS_PX = 240;

export function countBuildingsNear(
  x: number,
  y: number,
  buildings: ReadonlyArray<{ x: number; y: number }>,
  radiusPx: number = BUILDING_DENSITY_RADIUS_PX,
): number {
  const r2 = radiusPx * radiusPx;
  let count = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy <= r2) count++;
  }
  return count;
}

/**
 * Smooth scaling factor from local building density:
 *  - 0 buildings (isolated highways / quarry / forest): 0.16
 *  - 1..3 buildings (small villages / islands): 0.26..0.42
 *  - 4..11 buildings (suburban districts): 0.50..0.92
 *  - 12+ buildings (dense city cores): 1.0
 */
export function computeBuildingDensityFactor(buildingCount: number): number {
  const n = Math.max(0, buildingCount);
  if (n === 0) return 0.16;
  if (n <= 3) return Number((0.26 + (n - 1) * 0.08).toFixed(3));
  if (n < 12) return Number((0.5 + ((n - 4) / 7) * 0.42).toFixed(3));
  return 1;
}

function emergencyUnitToStationKind(
  vehicleKind: 'police' | 'ambulance' | 'fire_truck',
): TrafficEmergencyStation['kind'] {
  if (vehicleKind === 'ambulance') return 'hospital';
  if (vehicleKind === 'fire_truck') return 'fire_station';
  return 'police_station';
}

export function getNearestEmergencyStation(
  stations: ReadonlyArray<TrafficEmergencyStation>,
  vehicleKind: 'police' | 'ambulance' | 'fire_truck',
  x: number,
  y: number,
): TrafficEmergencyStation | null {
  if (stations.length === 0) return null;
  const preferredKind = emergencyUnitToStationKind(vehicleKind);
  const matching = stations.filter((s) => s.kind === preferredKind);
  const pool = matching.length > 0 ? matching : stations;

  let best: TrafficEmergencyStation | null = null;
  let bestD2 = Infinity;
  for (const s of pool) {
    const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = s;
    }
  }
  return best;
}

export function isWithinEmergencyPatrolZone(
  stations: ReadonlyArray<TrafficEmergencyStation>,
  vehicleKind: 'police' | 'ambulance' | 'fire_truck',
  x: number,
  y: number,
  radiusPx: number = EMERGENCY_PATROL_RADIUS_PX,
): boolean {
  const preferredKind = emergencyUnitToStationKind(vehicleKind);
  const matching = stations.filter((s) => s.kind === preferredKind);
  const pool = matching.length > 0 ? matching : stations;
  const r2 = radiusPx * radiusPx;
  for (const s of pool) {
    const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d2 <= r2) return true;
  }
  return false;
}

/**
 * Chooses the best legal intersection maneuver for an urgent emergency vehicle
 * returning to its target Hospital / Police Station using precomputed road-graph
 * distances (with Euclidean fallback when disconnected).
 */
export function chooseEmergencyRoutingConnection(input: {
  junction: JunctionGroup;
  lane: TrafficLane;
  laneById: ReadonlyMap<string, TrafficLane>;
  targetStation: TrafficEmergencyStation;
  isHeavy?: boolean;
}): JunctionManeuverDecision {
  const { junction, lane, laneById, targetStation } = input;
  const isHeavy = input.isHeavy === true;
  const filtered = filterJunctionForSigns(junction, isHeavy, lane, laneById);

  const scorePointToStation = (x: number, y: number): number =>
    Math.hypot(targetStation.x - x, targetStation.y - y);

  const scoreDirectStationOnLane = (
    l: TrafficLane,
    minS: number,
  ): number | null => {
    if (l.layer !== 0) return null;
    if (
      targetStation.x < l.minX - 500 ||
      targetStation.x > l.maxX + 500 ||
      targetStation.y < l.minY - 500 ||
      targetStation.y > l.maxY + 500
    ) {
      return null;
    }
    const proj = projectPointOntoLane(l, targetStation.x, targetStation.y);
    if (proj.dist <= 480 && proj.s >= minS - 40) {
      return Math.max(0, proj.s - minS) + proj.dist * 0.25;
    }
    return null;
  };

  interface CandidateOpt {
    direction: TurnDirection;
    connection: LaneConnection | null;
    score: number;
  }
  const candidates: CandidateOpt[] = [];

  if (filtered.canContinueStraight) {
    let straightScore = scoreDirectStationOnLane(lane, junction.entryS);
    if (straightScore === null) {
      let bestLater = Infinity;
      for (const later of lane.connections) {
        if (!lane.roundabout && later.fromS <= junction.entryS + 35) continue;
        if (lane.roundabout && Math.abs(later.fromS - junction.entryS) < 8) continue;
        const dest = laneById.get(later.toLaneId);
        if (!dest || isConnectionForbiddenBySigns(later, laneById, isHeavy)) continue;
        const directDest = scoreDirectStationOnLane(dest, later.toS);
        const destGraph =
          directDest ?? targetStation.distToStationByLane.get(dest.id);
        if (destGraph !== undefined && Number.isFinite(destGraph)) {
          const deltaS =
            later.fromS >= junction.entryS
              ? later.fromS - junction.entryS
              : lane.roundabout
                ? lane.totalLength - junction.entryS + later.fromS
                : later.fromS - junction.entryS;
          const total = deltaS + later.arcLength + destGraph;
          if (total < bestLater) bestLater = total;
        }
      }
      const aheadPt = sampleLaneAtS(
        lane,
        lane.roundabout
          ? (junction.entryS + 140) % lane.totalLength
          : Math.min(lane.totalLength, junction.entryS + 160),
      );
      const euclid = scorePointToStation(aheadPt.x, aheadPt.y);
      straightScore = Number.isFinite(bestLater) ? bestLater + euclid * 0.05 : 50_000 + euclid;
    }
    candidates.push({ direction: 'straight', connection: null, score: straightScore });
  }

  for (const conn of filtered.connections) {
    const dest = laneById.get(conn.toLaneId);
    if (!dest) continue;
    const aheadPt = sampleLaneAtS(dest, Math.min(dest.totalLength, conn.toS + 140));
    const euclid = scorePointToStation(aheadPt.x, aheadPt.y);
    const directDest = scoreDirectStationOnLane(dest, conn.toS);
    const destGraph = directDest ?? targetStation.distToStationByLane.get(dest.id);
    const score =
      destGraph !== undefined && Number.isFinite(destGraph)
        ? conn.arcLength + destGraph + euclid * 0.05
        : 50_000 + conn.arcLength + euclid;
    candidates.push({
      direction: conn.turn,
      connection: conn,
      score,
    });
  }

  if (candidates.length === 0) {
    return { junctionId: junction.id, direction: 'straight', connection: null };
  }

  candidates.sort((a, b) => a.score - b.score);
  return {
    junctionId: junction.id,
    direction: candidates[0].direction,
    connection: candidates[0].connection,
  };
}

interface TrafficHourKeyframe {
  hour: number;
  density: number;
  commuterWeight: number;
  commercialWeight: number;
}

/**
 * Realistic European / Portuguese urban-regional 24h traffic demand curve:
 * - 00:00–04:30: quiet late night (sparse cruisers + overnight freight)
 * - 05:30–07:00: early deliveries & waking commute
 * - 07:30–09:30: morning rush hour peak (~08:30)
 * - 10:30–12:00: moderate late-morning commercial flow
 * - 12:30–14:00: mild lunch-hour bump (~13:00)
 * - 14:30–16:00: steady afternoon flow
 * - 17:00–19:30: strongest daily evening rush hour peak (~18:00)
 * - 20:30–23:30: smooth evening wind-down into calm night
 */
const TRAFFIC_HOUR_KEYFRAMES: readonly TrafficHourKeyframe[] = [
  { hour: 0.0, density: 0.22, commuterWeight: 0.42, commercialWeight: 0.38 },
  { hour: 3.0, density: 0.14, commuterWeight: 0.30, commercialWeight: 0.50 },
  { hour: 5.0, density: 0.26, commuterWeight: 0.40, commercialWeight: 0.52 },
  { hour: 6.5, density: 0.54, commuterWeight: 0.56, commercialWeight: 0.42 },
  { hour: 7.5, density: 0.85, commuterWeight: 0.72, commercialWeight: 0.28 },
  { hour: 8.5, density: 0.98, commuterWeight: 0.76, commercialWeight: 0.24 },
  { hour: 9.75, density: 0.72, commuterWeight: 0.58, commercialWeight: 0.40 },
  { hour: 11.5, density: 0.62, commuterWeight: 0.54, commercialWeight: 0.44 },
  { hour: 13.0, density: 0.76, commuterWeight: 0.66, commercialWeight: 0.34 },
  { hour: 14.75, density: 0.60, commuterWeight: 0.54, commercialWeight: 0.44 },
  { hour: 16.5, density: 0.82, commuterWeight: 0.68, commercialWeight: 0.32 },
  { hour: 18.0, density: 1.0, commuterWeight: 0.78, commercialWeight: 0.22 },
  { hour: 19.25, density: 0.86, commuterWeight: 0.72, commercialWeight: 0.26 },
  { hour: 20.75, density: 0.52, commuterWeight: 0.62, commercialWeight: 0.34 },
  { hour: 22.5, density: 0.28, commuterWeight: 0.48, commercialWeight: 0.38 },
  { hour: 24.0, density: 0.22, commuterWeight: 0.42, commercialWeight: 0.38 },
];

function classifyTrafficPeriod(hour: number): TrafficTimePeriodTag {
  if (hour < 5.25 || hour >= 22.5) return 'late_night';
  if (hour < 7.25) return 'early_morning';
  if (hour < 9.75) return 'morning_rush';
  if (hour < 12.25) return 'midday';
  if (hour < 14.0) return 'lunch_peak';
  if (hour < 16.75) return 'afternoon';
  if (hour < 19.75) return 'evening_rush';
  return 'evening';
}

/**
 * Pure, deterministic evaluator mapping any fractional hour of the day
 * (`0..24`, safely wrapping negatives and values >= 24) to a smooth AI traffic
 * density, spawn cadence, spacing, and fleet composition profile.
 */
export function evaluateTrafficDensityForHour(hourOfDay: number): TrafficTimeDensityProfile {
  const safeHour = Number.isFinite(hourOfDay) ? ((hourOfDay % 24) + 24) % 24 : 12;

  let a = TRAFFIC_HOUR_KEYFRAMES[0];
  let b = TRAFFIC_HOUR_KEYFRAMES[TRAFFIC_HOUR_KEYFRAMES.length - 1];
  for (let i = 0; i < TRAFFIC_HOUR_KEYFRAMES.length - 1; i++) {
    const k0 = TRAFFIC_HOUR_KEYFRAMES[i];
    const k1 = TRAFFIC_HOUR_KEYFRAMES[i + 1];
    if (safeHour >= k0.hour && safeHour <= k1.hour) {
      a = k0;
      b = k1;
      break;
    }
  }

  const span = Math.max(0.0001, b.hour - a.hour);
  const u = Math.max(0, Math.min(1, (safeHour - a.hour) / span));
  // Smoothstep Hermite interpolation for organic rush-hour transitions
  const s = u * u * (3 - 2 * u);

  const densityFactor = Math.max(0, Math.min(1, a.density + (b.density - a.density) * s));
  const commuterWeight = a.commuterWeight + (b.commuterWeight - a.commuterWeight) * s;
  const commercialWeight = a.commercialWeight + (b.commercialWeight - a.commercialWeight) * s;

  // Ranges smoothly from ~7 vehicles at 03:00 (madrugada) to 32 at 18:00 (hora de ponta)
  const targetMaxVehicles = Math.max(5, Math.round(3 + densityFactor * 29));
  const initialSeedVehicles = Math.max(4, Math.round(targetMaxVehicles * 0.72));
  // Faster replenishment during peak hours (0.35s) vs relaxed cadence at late night (1.30s)
  const spawnIntervalSec = Number((1.45 - densityFactor * 1.1).toFixed(2));
  // Closer platoons during rush hour (140px) vs wide open gaps at night (240px)
  const minSpawnClearancePx = Math.round(255 - densityFactor * 115);
  const emergencyUrgentChance = Number((0.28 + densityFactor * 0.24).toFixed(2));

  return {
    hourOfDay: safeHour,
    densityFactor: Number(densityFactor.toFixed(4)),
    targetMaxVehicles,
    initialSeedVehicles,
    spawnIntervalSec,
    minSpawnClearancePx,
    commuterWeight: Number(commuterWeight.toFixed(3)),
    commercialWeight: Number(commercialWeight.toFixed(3)),
    emergencyUrgentChance,
    allowEmergency: true,
    biome: 'temperate',
    periodTag: classifyTrafficPeriod(safeHour),
  };
}

/**
 * Biome-aware AI traffic density evaluator:
 * - Main island ('temperate') & 'alpine' retain the full 24h urban-regional curve.
 * - Remote frontier biomes ('snow' & 'desert') have ultra-sparse traffic (1–3 vehicles
 *   across the entire streaming bubble, wide highway spacing) and ZERO emergency units.
 */
export function evaluateTrafficDensityForBiome(
  hourOfDay: number,
  biome: TrafficBiomeKind = 'temperate',
): TrafficTimeDensityProfile {
  const base = evaluateTrafficDensityForHour(hourOfDay);
  if (!isSparseTrafficBiome(biome)) {
    return { ...base, biome };
  }

  // Ultra-sparse frontier traffic: 1 at late night, 2 midday, max 3 during peak hours
  const targetMaxVehicles = Math.max(1, Math.min(3, Math.round(1 + base.densityFactor * 2)));
  const initialSeedVehicles = Math.max(1, Math.min(targetMaxVehicles, Math.round(targetMaxVehicles * 0.65)));
  const spawnIntervalSec = Number(Math.max(3.6, base.spawnIntervalSec * 3.8).toFixed(2));
  const minSpawnClearancePx = Math.max(680, Math.round(base.minSpawnClearancePx * 3.2));

  return {
    ...base,
    biome,
    densityFactor: Number((base.densityFactor * 0.12).toFixed(4)),
    targetMaxVehicles,
    initialSeedVehicles,
    spawnIntervalSec,
    minSpawnClearancePx,
    commuterWeight: 0.35,
    commercialWeight: 0.65,
    emergencyUrgentChance: 0,
    allowEmergency: false,
  };
}

/**
 * Full context-aware AI traffic density evaluator combining:
 * - Time of day (24h rush-hour vs night curve)
 * - Biome ('snow' / 'desert' ultra-sparse cap vs 'temperate' / 'alpine')
 * - Local building density (thins out traffic significantly in remote/low-building areas)
 */
export function evaluateTrafficDensityForContext(
  hourOfDay: number,
  biome: TrafficBiomeKind = 'temperate',
  buildingCount?: number,
): TrafficTimeDensityProfile {
  const base = evaluateTrafficDensityForBiome(hourOfDay, biome);
  if (buildingCount === undefined || !Number.isFinite(buildingCount)) {
    return {
      ...base,
      buildingCount: 12,
      buildingDensityFactor: 1,
    };
  }

  const safeCount = Math.max(0, Math.round(buildingCount));
  const bf = computeBuildingDensityFactor(safeCount);
  if (isSparseTrafficBiome(biome) || bf >= 0.999) {
    return {
      ...base,
      buildingCount: safeCount,
      buildingDensityFactor: bf,
    };
  }

  const targetMaxVehicles = Math.max(
    safeCount === 0 ? 2 : 3,
    Math.round(base.targetMaxVehicles * bf),
  );
  const initialSeedVehicles = Math.max(
    1,
    Math.min(targetMaxVehicles, Math.round(targetMaxVehicles * 0.7)),
  );
  const spawnIntervalSec = Number(
    clamp(base.spawnIntervalSec / Math.max(0.28, bf), base.spawnIntervalSec, 4.5).toFixed(2),
  );
  const minSpawnClearancePx = Math.max(
    base.minSpawnClearancePx,
    Math.round(base.minSpawnClearancePx / Math.max(0.42, Math.sqrt(bf))),
  );
  // Remote open roads carry more commercial freight vs city commuters
  const commercialShift = (1 - bf) * 0.16;
  const commuterWeight = Number(clamp(base.commuterWeight - commercialShift, 0.25, 0.85).toFixed(3));
  const commercialWeight = Number(clamp(base.commercialWeight + commercialShift, 0.15, 0.75).toFixed(3));

  return {
    ...base,
    densityFactor: Number((base.densityFactor * bf).toFixed(4)),
    targetMaxVehicles,
    initialSeedVehicles,
    spawnIntervalSec,
    minSpawnClearancePx,
    commuterWeight,
    commercialWeight,
    buildingCount: safeCount,
    buildingDensityFactor: bf,
  };
}

// ============================================================================
// 12. Articulated Semi-Truck AI Distribution & Combo Selection (6–8% Fleet)
// ============================================================================

const PORT_INDUSTRIAL_VARIANTS = new Set<string>([
  'warehouse_docks',
  'warehouse_big',
  'port_office',
  'hub_hq_harbor',
  'hub_hq_shipyard',
  'hub_hq_industrial',
  'hub_hq_quarry',
  'hub_hq_chemical',
  'hub_hq_oilfield',
  'hub_hq_east_cove',
  'warehouse',
  'silo',
]);

export function isPortOrIndustrialBuilding(variant: string): boolean {
  return PORT_INDUSTRIAL_VARIANTS.has(variant);
}

export function countPortOrIndustrialBuildingsNear(
  x: number,
  y: number,
  buildings: ReadonlyArray<TrafficBuildingPoint>,
  radiusPx: number = 1400,
): number {
  const r2 = radiusPx * radiusPx;
  let count = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isPortOrIndustrialBuilding(b.variant)) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy <= r2) count++;
  }
  return count;
}

export interface AiSemiSpawnContextInput {
  lane: TrafficLane;
  laneWidth: number;
  nearPortOrIndustrial: boolean;
  isSparseBiome: boolean;
  currentSemiCount: number;
  currentTotalCount: number;
  hasBlockingSignAhead: boolean;
}

export interface AiSemiSpawnContextResult {
  allowed: boolean;
  /** Probability [0..0.25] of spawning an articulated tractor+trailer for this road candidate. */
  probability: number;
  isHighway: boolean;
  isNarrowRoad: boolean;
}

/**
 * Evaluates whether a candidate lane can spawn an AI articulated semi-truck and with
 * what contextual probability: rare overall (~6-8% of fleet), significantly higher on
 * highways/expressways and near ports/industrial hubs, very rare on urban/narrow streets.
 */
export function evaluateAiSemiSpawnContext(
  input: AiSemiSpawnContextInput,
): AiSemiSpawnContextResult {
  const {
    lane,
    laneWidth,
    nearPortOrIndustrial,
    isSparseBiome,
    currentSemiCount,
    currentTotalCount,
    hasBlockingSignAhead,
  } = input;

  const isHighway =
    (lane.lanesPerDir ?? 1) >= 2 || lane.speedLimitPxS >= 145 || laneWidth >= 172;
  const isNarrowRoad = laneWidth < 118;

  if (
    lane.roundabout ||
    lane.totalLength < 240 ||
    laneWidth < 84 ||
    hasBlockingSignAhead ||
    lane.surface === 'ice'
  ) {
    return { allowed: false, probability: 0, isHighway, isNarrowRoad };
  }

  // Enforce global fleet ceiling (~8.5% soft cap; allow at most 1 semi while pool is small)
  const hardShareCap = isHighway || nearPortOrIndustrial ? 0.115 : 0.085;
  if (
    currentSemiCount >= 1 &&
    (currentSemiCount + 1) / Math.max(1, currentTotalCount + 1) > hardShareCap
  ) {
    return { allowed: false, probability: 0, isHighway, isNarrowRoad };
  }

  // Contextual weights balanced so global fleet averages ~6-8% articulated semis
  let probability = 0.042;
  if (isHighway && nearPortOrIndustrial) {
    probability = 0.17;
  } else if (isHighway) {
    probability = 0.13;
  } else if (nearPortOrIndustrial) {
    probability = 0.125;
  } else if (isNarrowRoad || isSparseBiome) {
    probability = 0.016;
  }

  return { allowed: true, probability, isHighway, isNarrowRoad };
}

export interface AiSemiComboChoice {
  tractorVariant: AiSemiTractorVariant;
  trailerVariant: AiSemiTrailerVariant;
}

/**
 * Selects a visually varied AI-exclusive tractor + existing semi-trailer pairing tailored
 * to the surrounding road tier (port logistics, long-haul highway, or regional urban).
 */
export function chooseAiSemiCombo(
  context: {
    isHighway: boolean;
    nearPortOrIndustrial: boolean;
    isNarrowRoad: boolean;
  },
  rng: () => number = Math.random,
): AiSemiComboChoice {
  const { isHighway, nearPortOrIndustrial, isNarrowRoad } = context;

  const rTractor = clamp(rng(), 0, 0.999999);
  let tractorVariant: AiSemiTractorVariant;
  if (nearPortOrIndustrial) {
    tractorVariant = rTractor < 0.45 ? 'cabover' : rTractor < 0.8 ? 'heavy' : 'highway';
  } else if (isHighway) {
    tractorVariant = rTractor < 0.52 ? 'highway' : rTractor < 0.84 ? 'cabover' : 'heavy';
  } else {
    tractorVariant = rTractor < 0.65 ? 'cabover' : rTractor < 0.9 ? 'highway' : 'heavy';
  }

  let pool: AiSemiTrailerVariant[];
  if (nearPortOrIndustrial && !isNarrowRoad) {
    pool = [
      'container',
      'container',
      'container',
      'flatbed_heavy',
      'tanker_fuel',
      'standard',
      'long_cargo',
      'tanker_hazmat',
      'reefer',
    ];
  } else if (isHighway && !isNarrowRoad) {
    pool = [
      'standard',
      'standard',
      'reefer',
      'reefer',
      'container',
      'tanker_milk',
      'tanker_fuel',
      'timber',
      'flatbed_heavy',
      'long_cargo',
      'fragile_glass',
    ];
  } else {
    // Urban / narrow roads: avoid extreme-length specialty trailers
    pool = [
      'standard',
      'standard',
      'reefer',
      'reefer',
      'container',
      'tanker_milk',
      'fragile_glass',
      'tanker_fuel',
      'timber',
    ];
  }

  const idx = Math.min(pool.length - 1, Math.floor(clamp(rng(), 0, 0.999999) * pool.length));
  return {
    tractorVariant,
    trailerVariant: pool[idx],
  };
}
