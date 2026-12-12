/**
 * Multi-vehicle autonomous AI Traffic system for RigMaster (Fase C).
 *
 * Features:
 *  - Multi-class fleet (compact cars, sedans, delivery vans, rigid trucks,
 *    police cruisers, ambulances) streamed cleanly around the player.
 *  - Right-hand lane following, one-way roads, smooth Bezier intersection turns,
 *    and ground/viaduct layer isolation (layer 0 vs layer 1).
 *  - Heavy-truck wide-turn swept-path prediction: oncoming/intersecting AI
 *    vehicles anticipate wide tractor+trailer/bitrem swings, stop early, and
 *    shift toward the right shoulder.
 *  - Police & Ambulance units operating both in normal patrol and in urgent
 *    emergency mode (alternating red/blue roof strobes, spatial two-tone
 *    siren, cautious red-light priority, regular traffic yielding right).
 *  - Active world resource usage: AI vehicles pull into gas station fuel lanes
 *    (LIGEIROS vs PESADOS) to refuel and park in empty supermarket, civic,
 *    hospital, police station, and public parking stalls.
 *  - Full traffic light & road sign compliance (red/yellow/green signals,
 *    STOP full stops, YIELD, 30 km/h zones, crosswalks, roundabouts).
 *  - Procedural Web Audio AI horns with visual acoustic waves on cutoffs,
 *    prolonged blocking, and collisions.
 */

import Phaser from 'phaser';
import { COLLISION_CAT, COLLISION_MASK } from '../physics/CollisionLayers';
import { RoadNetwork, type RoadSurface } from './RoadNetwork';
import type { WorldObjects } from '../world/WorldObjects';
import { AudioEngine, type EmergencySirenKind } from './AudioEngine';
import {
  AI_SEMI_TRACTOR_SPECS,
  AI_SEMI_TRAILER_SPECS,
  AI_TRACTOR_TINTS,
  AI_TRAILER_TINTS,
  BUILDING_DENSITY_RADIUS_PX,
  CIVILIAN_CAR_TINTS,
  DELIVERY_VAN_TINTS,
  EMERGENCY_PATROL_RADIUS_PX,
  EMERGENCY_STATION_ARRIVAL_RADIUS_PX,
  RIGID_TRUCK_TINTS,
  TRAFFIC_VEHICLE_SPECS,
  angleDiff,
  buildAiArticulatedWideTurnEnvelope,
  buildArticulatedWideTurnConnection,
  buildPlayerWideTurnEnvelope,
  buildImmediateUTurnConnection,
  buildTrafficLaneGraph,
  chooseAiSemiCombo,
  chooseEmergencyRoutingConnection,
  chooseJunctionManeuver,
  countBuildingsNear,
  countPortOrIndustrialBuildingsNear,
  evaluateAiSemiSpawnContext,
  evaluateArticulatedTurnClearance,
  evaluateEmergencyOvertake,
  evaluateFollowingTruckCourtesy,
  evaluateIntersectionRightOfWay,
  evaluateOvertakePullOutManeuver,
  evaluateTrafficControls,
  evaluateTrafficDensityForBiome,
  evaluateTrafficDensityForContext,
  evaluateTrafficDensityForHour,
  evaluateTrafficOvertake,
  evaluateWideTurnYield,
  filterJunctionForSigns,
  getNearestEmergencyStation,
  hasBlockingSignAheadOnLane,
  isConnectionForbiddenBySigns,
  isSparseTrafficBiome,
  isSparseTrafficSurface,
  isStraightContinuationForbiddenBySigns,
  isWithinEmergencyPatrolZone,
  normalizeAngle,
  sampleLaneAtS,
  stepFifthWheelTrailer,
  tangentToVehicleAngle,
  vehicleForward,
  vehicleRight,
  type AiSemiTractorVariant,
  type AiSemiTrailerSpec,
  type AiSemiTrailerVariant,
  type ArticulatedTurnClearanceObstacle,
  type EmergencyOvertakeDecision,
  type EmergencyOvertakeObstacle,
  type JunctionGroup,
  type JunctionOtherVehicle,
  type LaneConnection,
  type OvertakePullOutPlan,
  type PlayerRigTelemetry,
  type TrafficBiomeKind,
  type TrafficEmergencyStation,
  type TrafficLane,
  type TrafficLaneGraph,
  type TrafficOvertakeDecision,
  type TrafficResourceSpot,
  type TrafficTimeDensityProfile,
  type TrafficVehicleKind,
  type TrafficVehicleSpec,
  type TurnDirection,
  type WideTurnEnvelope,
} from './TrafficMath';

type TrafficBehaviorState =
  | 'cruising'
  | 'turning_arc'
  | 'yielding_wide_turn'
  | 'yielding_emergency'
  | 'overtaking_emergency'
  | 'overtaking_traffic'
  | 'entering_resource'
  | 'using_resource'
  | 'exiting_resource'
  | 'incident_pause';

interface ActiveTrafficTrailer {
  variant: AiSemiTrailerVariant;
  spec: AiSemiTrailerSpec;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  layer: 0 | 1;
  tint: number;
  sprite: Phaser.GameObjects.Image | null;
  body: MatterJS.BodyType;
}

interface ActiveTrafficVehicle {
  id: number;
  kind: TrafficVehicleKind;
  spec: TrafficVehicleSpec;
  tint: number;
  emergencyActive: boolean;
  emergencyToggleTimer: number;
  emergencyTargetStationId: string | null;

  // Pose & kinematics
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  speed: number;
  layer: 0 | 1;
  lateralOffset: number; // smooth shoulder shift (+ = right)
  targetLateralOffset: number;

  // Articulated fifth-wheel state (present only for tractor_semi)
  hitchOffsetY: number;
  tractorVariant?: AiSemiTractorVariant;
  narrowTurnWaitTimer: number;
  trailer: ActiveTrafficTrailer | null;

  // Navigation
  state: TrafficBehaviorState;
  laneId: string;
  s: number;
  plannedConn: LaneConnection | null;
  plannedJunction: JunctionGroup | null;
  plannedTurnDir: TurnDirection;
  decidedJunctionId: string | null;
  activeArc: LaneConnection | null;
  arcDist: number;
  roundaboutEntryRoadId: string | null;
  roundaboutTraveled: number;

  // Traffic rules
  stopSignId: string | null;
  stopSignWaitTimer: number;
  clearedStopId: string | null;
  junctionWaitTimer: number;

  // Probabilistic courtesy & deadlock recovery
  courtesyPullRight: boolean;
  courtesyOffsetBias: number;
  courtesyEncounterActive: boolean;
  courtesyResetTimer: number;
  trafficBlockedTimer: number;

  // Resource visit (gas station / parking stall)
  errandCooldown: number;
  resourceSpot: TrafficResourceSpot | null;
  resourceSubStep: number; // 0 = approach entry, 1 = move to stop
  resourceWaitTimer: number;
  reversingOut: boolean;

  // Lights & Horns
  braking: boolean;
  turnSignal: 'none' | 'left' | 'right' | 'hazard';
  hornCooldown: number;
  hornWaveTimer: number;
  blockedByPlayerTimer: number;
  incidentTimer: number;

  // Phaser & Matter handles
  sprite: Phaser.GameObjects.Image | null;
  body: MatterJS.BodyType;
}

export interface MinimapTrafficDot {
  x: number;
  y: number;
  kind: TrafficVehicleKind;
  emergencyActive: boolean;
}

export interface TrafficUpdateContext {
  timeMs: number;
  dt: number;
  playerRig: PlayerRigTelemetry;
  viewRect: Phaser.Geom.Rectangle;
  ambientDarkness: number; // 0..1
  /** Fractional in-game hour of day in [0, 24) used to modulate rush-hour vs night traffic volume. */
  hourOfDay: number;
  adverseWeather: boolean;
  isEditorMode: boolean;
  /** Optional world-coordinate biome classifier so remote Snow/Desert biomes stay ultra-sparse with zero emergency units. */
  biomeAt?: (x: number, y: number) => TrafficBiomeKind;
}

const SPAWN_MIN_DIST = 740;
const SPAWN_MAX_DIST = 2500;
const DESPAWN_DIST = 3400;
const EXCESS_TRIM_MIN_DIST = 1150;
const HORN_AUDIBLE_DIST = 1200;
const SIREN_AUDIBLE_DIST = 1750;
const BODY_LABEL_PREFIX = 'traffic_ai_';
const TRAILER_BODY_LABEL_PREFIX = 'traffic_ai_tr_';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class TrafficSystem {
  private scene: Phaser.Scene;
  private roadNetwork: RoadNetwork;
  private worldObjects: WorldObjects;
  private audio: AudioEngine;

  private graph: TrafficLaneGraph = {
    lanes: [],
    laneById: new Map(),
    resources: [],
    intersections: [],
    buildings: [],
    emergencyStations: [],
    noParkingZones: [],
  };
  private builtRoadVersion: number = -1;
  private builtObjVersion: number = -1;

  private vehicles: ActiveTrafficVehicle[] = [];
  private reservedSpotIds: Set<string> = new Set();
  private nextVehicleId: number = 1;
  private spawnTimer: number = 0;
  private excessTrimTimer: number = 0;
  private currentDensityProfile: TrafficTimeDensityProfile = evaluateTrafficDensityForHour(12);
  private currentBiomeAt: ((x: number, y: number) => TrafficBiomeKind) | null = null;
  private editorHidden: boolean = false;
  private initialSeedDone: boolean = false;

  // Two batched graphics layers: ground (depth 9.45) and elevated bridge (depth 20.45)
  private groundOverlayGfx: Phaser.GameObjects.Graphics;
  private bridgeOverlayGfx: Phaser.GameObjects.Graphics;

  private collisionHandler: ((event: MatterJS.IEventCollision<MatterJS.Engine>) => void) | null = null;

  constructor(
    scene: Phaser.Scene,
    roadNetwork: RoadNetwork,
    worldObjects: WorldObjects,
    audio: AudioEngine,
  ) {
    this.scene = scene;
    this.roadNetwork = roadNetwork;
    this.worldObjects = worldObjects;
    this.audio = audio;

    this.groundOverlayGfx = scene.add.graphics().setDepth(9.45).setLighting(false);
    this.bridgeOverlayGfx = scene.add.graphics().setDepth(20.45).setLighting(false);

    this.rebuildGraphIfNeeded();
    this.attachCollisionListener();
  }

  private attachCollisionListener(): void {
    this.collisionHandler = (event) => {
      if (this.editorHidden) return;
      for (const pair of event.pairs) {
        const aLabel = (pair.bodyA as unknown as { label?: string } | undefined)?.label ?? '';
        const bLabel = (pair.bodyB as unknown as { label?: string } | undefined)?.label ?? '';
        let trafficLabel = '';
        let otherLabel = '';
        if (aLabel.startsWith(BODY_LABEL_PREFIX)) {
          trafficLabel = aLabel;
          otherLabel = bLabel;
        } else if (bLabel.startsWith(BODY_LABEL_PREFIX)) {
          trafficLabel = bLabel;
          otherLabel = aLabel;
        } else {
          continue;
        }
        // Only react to collisions with player tractor/trailer (ignore AI-on-AI self/internal bodies)
        if (otherLabel.startsWith(BODY_LABEL_PREFIX)) continue;

        const id = trafficLabel.startsWith(TRAILER_BODY_LABEL_PREFIX)
          ? parseInt(trafficLabel.slice(TRAILER_BODY_LABEL_PREFIX.length), 10)
          : parseInt(trafficLabel.slice(BODY_LABEL_PREFIX.length), 10);
        const v = this.vehicles.find((item) => item.id === id);
        if (!v) continue;

        v.state = 'incident_pause';
        v.incidentTimer = 2.4;
        v.speed = 0;
        v.vx = 0;
        v.vy = 0;
        v.braking = true;
        v.turnSignal = 'hazard';
        this.triggerHorn(v, v.x, v.y, true);
      }
    };
    this.scene.matter.world.on('collisionstart', this.collisionHandler);
  }

  public rebuildGraphIfNeeded(): void {
    if (
      this.builtRoadVersion === this.roadNetwork.version &&
      this.builtObjVersion === this.worldObjects.version
    ) {
      return;
    }
    this.builtRoadVersion = this.roadNetwork.version;
    this.builtObjVersion = this.worldObjects.version;
    this.graph = buildTrafficLaneGraph(this.roadNetwork.roads, this.worldObjects.objects);

    // Despawn any vehicles referencing removed lanes/resources after map edit
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (!this.graph.laneById.has(v.laneId)) {
        this.removeVehicleAt(i);
      }
    }
  }

  public setEditorMode(active: boolean): void {
    if (this.editorHidden === active) return;
    this.editorHidden = active;
    for (const v of this.vehicles) {
      v.sprite?.setVisible(!active);
      v.trailer?.sprite?.setVisible(!active);
      // Move physics bodies out of collision mask while editing
      if (active) {
        v.body.collisionFilter.mask = 0;
        if (v.trailer) {
          v.trailer.body.collisionFilter.mask = 0;
        }
      } else {
        this.syncBodyLayerMask(v);
      }
    }
    if (active) {
      this.groundOverlayGfx.clear();
      this.bridgeOverlayGfx.clear();
      this.audio.updateEmergencySiren(false, 'police', 1, 0);
    }
  }

  public getMinimapVehicles(): MinimapTrafficDot[] {
    if (this.editorHidden) return [];
    const out: MinimapTrafficDot[] = [];
    for (const v of this.vehicles) {
      out.push({
        x: v.x,
        y: v.y,
        kind: v.kind,
        emergencyActive: v.emergencyActive,
      });
    }
    return out;
  }

  /** Returns active AI traffic vehicles on `layer` within `maxDist` px of `(cx, cy)` for real-time 2D shadows. */
  public getVehicleOccluders(
    layer: 0 | 1,
    cx: number,
    cy: number,
    maxDist: number,
    out?: Array<{ id: string; x: number; y: number; w: number; h: number; angle: number }>,
  ): Array<{ id: string; x: number; y: number; w: number; h: number; angle: number }> {
    const result = out ?? [];
    result.length = 0;
    if (this.editorHidden) return result;
    const maxDistSq = maxDist * maxDist;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.layer === layer) {
        const dx = v.x - cx;
        const dy = v.y - cy;
        if (dx * dx + dy * dy <= maxDistSq) {
          result.push({
            id: `dyn_ai_${v.id}`,
            x: v.x,
            y: v.y,
            w: v.spec.width,
            h: v.spec.length,
            angle: v.angle,
          });
        }
      }
      if (v.trailer && v.trailer.layer === layer) {
        const tdx = v.trailer.x - cx;
        const tdy = v.trailer.y - cy;
        if (tdx * tdx + tdy * tdy <= maxDistSq) {
          result.push({
            id: `dyn_ai_tr_${v.id}`,
            x: v.trailer.x,
            y: v.trailer.y,
            w: v.trailer.spec.width,
            h: v.trailer.spec.length,
            angle: v.trailer.angle,
          });
        }
      }
    }
    return result;
  }

  public update(ctx: TrafficUpdateContext): void {
    if (ctx.isEditorMode) {
      this.setEditorMode(true);
      return;
    }
    this.rebuildGraphIfNeeded();
    if (this.editorHidden) {
      this.setEditorMode(false);
    }

    if (this.graph.lanes.length === 0) {
      this.groundOverlayGfx.clear();
      this.bridgeOverlayGfx.clear();
      this.audio.updateEmergencySiren(false, 'police', 1, ctx.timeMs);
      return;
    }

    const dt = clamp(ctx.dt, 0.001, 0.05);
    const px = ctx.playerRig.x;
    const py = ctx.playerRig.y;

    // 0. Evaluate smooth 24h + biome + building-density traffic profile
    this.currentBiomeAt = ctx.biomeAt ?? null;
    const playerBiome: TrafficBiomeKind = ctx.biomeAt ? ctx.biomeAt(px, py) : 'temperate';
    const localBuildings = countBuildingsNear(
      px,
      py,
      this.graph.buildings,
      BUILDING_DENSITY_RADIUS_PX,
    );
    const densityProfile = evaluateTrafficDensityForContext(
      ctx.hourOfDay,
      playerBiome,
      localBuildings,
    );
    this.currentDensityProfile = densityProfile;

    // 1. Seed initial active traffic & resource users on first live frame
    if (!this.initialSeedDone) {
      this.initialSeedDone = true;
      this.seedInitialTraffic(px, py, ctx.viewRect, densityProfile);
    }

    // 2. Despawn far vehicles, gently trim off-screen surplus (and stray emergency units), & top up bubble
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      const dist = Math.hypot(v.x - px, v.y - py);
      if (dist > DESPAWN_DIST) {
        this.removeVehicleAt(i);
      }
    }

    const hasDisallowedEmergency = this.vehicles.some((v) => {
      if (!v.spec.emergencyCapable) return false;
      if (!densityProfile.allowEmergency) return true;
      if (v.emergencyActive) return false;
      const emKind = this.getEmergencyKind(v.kind);
      return !isWithinEmergencyPatrolZone(this.graph.emergencyStations, emKind, v.x, v.y);
    });

    if (this.vehicles.length > densityProfile.targetMaxVehicles || hasDisallowedEmergency) {
      this.excessTrimTimer -= dt;
      if (this.excessTrimTimer <= 0) {
        const surplus = this.vehicles.length - densityProfile.targetMaxVehicles;
        this.excessTrimTimer = surplus >= 5 || hasDisallowedEmergency ? 0.55 : 1.35;
        if (hasDisallowedEmergency) {
          if (!this.trimFarthestOffscreenVehicle(px, py, ctx.viewRect, true) && surplus > 0) {
            this.trimFarthestOffscreenVehicle(px, py, ctx.viewRect, false);
          }
        } else {
          this.trimFarthestOffscreenVehicle(px, py, ctx.viewRect, false);
        }
      }
    } else {
      this.excessTrimTimer = 0.6;
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.vehicles.length < densityProfile.targetMaxVehicles) {
      const fastCatchUp =
        densityProfile.allowEmergency && this.vehicles.length < densityProfile.targetMaxVehicles * 0.65;
      this.spawnTimer = fastCatchUp
        ? Math.min(0.28, densityProfile.spawnIntervalSec * 0.45)
        : densityProfile.spawnIntervalSec;
      this.trySpawnVehicle(px, py, ctx.viewRect, densityProfile);
    }

    // 3. Build swept-path wide-turn envelopes for the player rig + any wide-turning AI semis
    const wideEnvelope = buildPlayerWideTurnEnvelope(ctx.playerRig, this.graph.intersections);
    const aiWideEnvelopes: Array<{ ownerId: number; envelope: WideTurnEnvelope }> = [];
    for (let i = 0; i < this.vehicles.length; i++) {
      const sv = this.vehicles[i];
      if (!sv.trailer) continue;
      const env = buildAiArticulatedWideTurnEnvelope({
        x: sv.x,
        y: sv.y,
        angle: sv.angle,
        vx: sv.vx,
        vy: sv.vy,
        speed: sv.speed,
        width: sv.spec.width,
        length: sv.spec.length,
        layer: sv.layer,
        isTurningArc: sv.state === 'turning_arc',
        turnDirection: sv.activeArc?.turn ?? sv.plannedTurnDir,
        trailer: {
          x: sv.trailer.x,
          y: sv.trailer.y,
          angle: sv.trailer.angle,
          width: sv.trailer.spec.width,
          length: sv.trailer.spec.length,
        },
      });
      if (env.active) {
        aiWideEnvelopes.push({ ownerId: sv.id, envelope: env });
      }
    }

    // 4. Update every AI vehicle
    let closestSirenDist = Infinity;
    let closestSirenKind: EmergencySirenKind = 'police';

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      this.updateVehicle(v, dt, ctx.timeMs, ctx.playerRig, wideEnvelope, aiWideEnvelopes);

      if (v.emergencyActive && v.spec.emergencyCapable) {
        const d = Math.hypot(v.x - px, v.y - py);
        if (d < closestSirenDist) {
          closestSirenDist = d;
          closestSirenKind = this.getEmergencyKind(v.kind);
        }
      }
    }

    // 5. Spatial emergency siren audio (closest urgent ambulance/police)
    if (closestSirenDist < SIREN_AUDIBLE_DIST) {
      this.audio.updateEmergencySiren(
        true,
        closestSirenKind,
        closestSirenDist / SIREN_AUDIBLE_DIST,
        ctx.timeMs,
      );
    } else {
      this.audio.updateEmergencySiren(false, closestSirenKind, 1, ctx.timeMs);
    }

    // 6. Render batched overlays (liveries, headlights, brake lights, turn signals, strobes, horn rings)
    this.renderOverlays(ctx);
  }

  // --------------------------------------------------------------------------
  // Spawning & Fleet Composition
  // --------------------------------------------------------------------------

  public getTrafficDensityProfile(): TrafficTimeDensityProfile {
    return this.currentDensityProfile;
  }

  private isPointInSparseBiome(x: number, y: number, surface?: RoadSurface): boolean {
    if (surface && isSparseTrafficSurface(surface)) return true;
    if (this.currentBiomeAt && isSparseTrafficBiome(this.currentBiomeAt(x, y))) return true;
    return false;
  }

  private trimFarthestOffscreenVehicle(
    px: number,
    py: number,
    viewRect: Phaser.Geom.Rectangle,
    onlyDisallowedEmergency: boolean = false,
  ): boolean {
    const padView = onlyDisallowedEmergency ? 200 : 260;
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (onlyDisallowedEmergency && !v.spec.emergencyCapable) continue;
      // Never pop visible vehicles (or trailer tails) inside the player's camera viewport
      const tailPad = v.trailer ? 220 : 0;
      const inView = (x: number, y: number, extra: number) =>
        x >= viewRect.left - padView - extra &&
        x <= viewRect.right + padView + extra &&
        y >= viewRect.top - padView - extra &&
        y <= viewRect.bottom + padView + extra;
      if (inView(v.x, v.y, tailPad) || (v.trailer && inView(v.trailer.x, v.trailer.y, 80))) {
        continue;
      }
      const dist = Math.hypot(v.x - px, v.y - py);
      if (!onlyDisallowedEmergency && dist < EXCESS_TRIM_MIN_DIST) continue;

      const lane = this.graph.laneById.get(v.laneId);
      const emKind: EmergencySirenKind | null = v.spec.emergencyCapable
        ? this.getEmergencyKind(v.kind)
        : null;
      const outsidePatrolZone =
        emKind !== null &&
        !v.emergencyActive &&
        !isWithinEmergencyPatrolZone(this.graph.emergencyStations, emKind, v.x, v.y);
      const emergencyDisallowedHere =
        v.spec.emergencyCapable &&
        (!this.currentDensityProfile.allowEmergency ||
          this.isPointInSparseBiome(v.x, v.y, lane?.surface) ||
          outsidePatrolZone);

      // Prefer despawning disallowed emergency units first, otherwise farthest non-emergency vehicles
      const score = emergencyDisallowedHere
        ? dist + 5000
        : dist - (v.emergencyActive ? 900 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      this.removeVehicleAt(bestIdx);
      return true;
    }
    return false;
  }

  private seedInitialTraffic(
    px: number,
    py: number,
    viewRect: Phaser.Geom.Rectangle,
    profile: TrafficTimeDensityProfile,
  ): void {
    // Spawn initial road vehicles proportional to current hour-of-day, biome & building density demand
    const maxAttempts = Math.max(36, profile.initialSeedVehicles * 3);
    for (let attempt = 0; attempt < maxAttempts && this.vehicles.length < profile.initialSeedVehicles; attempt++) {
      this.trySpawnVehicle(px, py, viewRect, profile);
    }

    // Place 1..3 vehicles actively refuelling/parked at nearby gas stations or supermarkets
    // (in sparse Snow/Desert biomes, cap strictly so we never exceed minimal traffic or spawn emergency bays)
    const isLateNight = profile.hourOfDay < 6.5 || profile.hourOfDay >= 22.0;
    const nearbyResources = this.graph.resources.filter((r) => {
      const d = Math.hypot(r.stopX - px, r.stopY - py);
      if (d <= 420 || d >= 2400 || this.reservedSpotIds.has(r.id)) return false;
      const lane = this.graph.laneById.get(r.rejoinLaneId);
      const spotSparse = this.isPointInSparseBiome(r.stopX, r.stopY, lane?.surface);
      if ((!profile.allowEmergency || spotSparse) && r.preferredKind) return false;
      // Late at night prefer 24/7 gas stations & emergency bays over closed supermarket lots
      if (isLateNight && r.kind !== 'gas_station' && !r.preferredKind) return false;
      return true;
    });
    const maxResourceSeeds = profile.allowEmergency
      ? Math.max(1, Math.min(3, Math.round(0.8 + profile.densityFactor * 2.2)))
      : Math.min(1, Math.max(0, profile.targetMaxVehicles - this.vehicles.length));
    for (
      let k = 0;
      k < Math.min(maxResourceSeeds, nearbyResources.length) &&
      this.vehicles.length < profile.targetMaxVehicles;
      k++
    ) {
      const spot = nearbyResources[Math.floor(Math.random() * nearbyResources.length)];
      if (!spot || this.reservedSpotIds.has(spot.id)) continue;
      const lane = this.graph.laneById.get(spot.rejoinLaneId);
      if (!lane) continue;

      let kind: TrafficVehicleKind = 'car_sedan';
      if (spot.preferredKind === 'ambulance') kind = 'ambulance';
      else if (spot.preferredKind === 'police') kind = 'police';
      else if (spot.preferredKind === 'fire_truck') kind = 'fire_truck';
      else if (spot.heavyOnly) kind = 'truck_rigid';
      else kind = pickRandom(['car_compact', 'car_sedan', 'van_delivery'] as const);

      const v = this.createVehicle(kind, lane, spot.rejoinS, false);
      v.x = spot.stopX;
      v.y = spot.stopY;
      v.angle = spot.stopAngle;
      v.speed = 0;
      v.state = 'using_resource';
      v.resourceSpot = spot;
      v.resourceWaitTimer = 5 + Math.random() * 9;
      this.reservedSpotIds.add(spot.id);
      this.syncVehicleHandles(v);
    }
  }

  private chooseNextVehicleKind(
    profile: TrafficTimeDensityProfile,
    allowPolice: boolean = profile.allowEmergency,
    allowAmbulance: boolean = profile.allowEmergency,
    allowFireTruck: boolean = profile.allowEmergency,
  ): { kind: TrafficVehicleKind; emergencyActive: boolean } {
    if (!allowPolice && !allowAmbulance && !allowFireTruck) {
      // Frontier / out-of-patrol zones: zero emergency units — only civilian & commercial vehicles
      const totalW = Math.max(0.01, profile.commuterWeight + profile.commercialWeight);
      const commuterShare = profile.commuterWeight / totalW;
      const commercialShare = profile.commercialWeight / totalW;
      const roll = Math.random();
      if (roll < commuterShare * 0.42) return { kind: 'car_compact', emergencyActive: false };
      if (roll < commuterShare) return { kind: 'car_sedan', emergencyActive: false };
      if (roll < commuterShare + commercialShare * 0.55) {
        return { kind: 'van_delivery', emergencyActive: false };
      }
      return { kind: 'truck_rigid', emergencyActive: false };
    }

    let policeCount = 0;
    let ambulanceCount = 0;
    let fireTruckCount = 0;
    let urgentCount = 0;
    for (const v of this.vehicles) {
      if (v.kind === 'police') policeCount++;
      else if (v.kind === 'ambulance') ambulanceCount++;
      else if (v.kind === 'fire_truck') fireTruckCount++;
      if (v.emergencyActive) urgentCount++;
    }

    const maxPolice = profile.targetMaxVehicles >= 18 ? 2 : 1;
    const maxAmbulance = profile.targetMaxVehicles >= 18 ? 2 : 1;
    const maxFireTruck = 1;
    const maxUrgent = profile.targetMaxVehicles >= 16 ? 2 : 1;
    const urgentChance = profile.emergencyUrgentChance;

    // Ensure regular presence of police, ambulances & fire trucks inside their station patrol zones
    if (
      allowPolice &&
      policeCount < maxPolice &&
      Math.random() < (profile.densityFactor < 0.35 ? 0.14 : 0.2)
    ) {
      const urgent = urgentCount < maxUrgent ? Math.random() < urgentChance : false;
      return { kind: 'police', emergencyActive: urgent };
    }
    if (
      allowAmbulance &&
      ambulanceCount < maxAmbulance &&
      Math.random() < (profile.densityFactor < 0.35 ? 0.13 : 0.18)
    ) {
      const urgent = urgentCount < maxUrgent ? Math.random() < urgentChance : false;
      return { kind: 'ambulance', emergencyActive: urgent };
    }
    if (
      allowFireTruck &&
      fireTruckCount < maxFireTruck &&
      Math.random() < (profile.densityFactor < 0.35 ? 0.11 : 0.16)
    ) {
      const urgent = urgentCount < maxUrgent ? Math.random() < urgentChance : false;
      return { kind: 'fire_truck', emergencyActive: urgent };
    }

    // Time-of-day weighted civilian vs commercial fleet mix:
    // rush hours lean heavily toward commuter cars; early morning & midday feature more vans/rigid trucks
    const emergencyShare = 0.11;
    const nonEmergencyShare = 1 - emergencyShare;
    const totalW = Math.max(0.01, profile.commuterWeight + profile.commercialWeight);
    const commuterShare = nonEmergencyShare * (profile.commuterWeight / totalW);
    const commercialShare = nonEmergencyShare * (profile.commercialWeight / totalW);

    const roll = Math.random();
    if (roll < commuterShare * 0.5) return { kind: 'car_compact', emergencyActive: false };
    if (roll < commuterShare) return { kind: 'car_sedan', emergencyActive: false };
    if (roll < commuterShare + commercialShare * 0.58) {
      return { kind: 'van_delivery', emergencyActive: false };
    }
    if (roll < commuterShare + commercialShare) {
      return { kind: 'truck_rigid', emergencyActive: false };
    }
    if (roll < 0.935 && allowPolice) {
      return {
        kind: 'police',
        emergencyActive: urgentCount < maxUrgent && Math.random() < urgentChance * 0.85,
      };
    }
    if (roll < 0.97 && allowAmbulance) {
      return {
        kind: 'ambulance',
        emergencyActive: urgentCount < maxUrgent && Math.random() < urgentChance * 0.85,
      };
    }
    if (allowFireTruck) {
      return {
        kind: 'fire_truck',
        emergencyActive: urgentCount < maxUrgent && Math.random() < urgentChance * 0.85,
      };
    }
    return { kind: 'car_sedan', emergencyActive: false };
  }

  private trySpawnVehicle(
    px: number,
    py: number,
    viewRect: Phaser.Geom.Rectangle,
    profile: TrafficTimeDensityProfile,
  ): boolean {
    const candidates: Array<{
      lane: TrafficLane;
      s: number;
      x: number;
      y: number;
      isSparse: boolean;
      buildingCount: number;
    }> = [];
    const padView = 150;
    const minClearSq = profile.minSpawnClearancePx * profile.minSpawnClearancePx;
    const sparseMinClearSq = Math.max(minClearSq, 680 * 680);

    // Enforce sparse frontier & remote low-building caps per-candidate too so city borders never flood remote roads
    const sparseProfile = evaluateTrafficDensityForBiome(profile.hourOfDay, 'snow');
    const remoteZeroBuildingProfile = evaluateTrafficDensityForContext(
      profile.hourOfDay,
      'temperate',
      0,
    );
    let activeSparseCount = 0;
    let activeRemoteCount = 0;
    for (const v of this.vehicles) {
      const vLane = this.graph.laneById.get(v.laneId);
      if (this.isPointInSparseBiome(v.x, v.y, vLane?.surface)) {
        activeSparseCount++;
      } else if (
        countBuildingsNear(v.x, v.y, this.graph.buildings, BUILDING_DENSITY_RADIUS_PX) === 0
      ) {
        activeRemoteCount++;
      }
    }

    for (let i = 0; i < this.graph.lanes.length; i++) {
      const lane = this.graph.lanes[i];
      if (lane.totalLength < 110 || lane.roundabout) continue;
      if (
        px < lane.minX - SPAWN_MAX_DIST ||
        px > lane.maxX + SPAWN_MAX_DIST ||
        py < lane.minY - SPAWN_MAX_DIST ||
        py > lane.maxY + SPAWN_MAX_DIST
      ) {
        continue;
      }

      // Sample 2 candidate stations on this lane
      for (let t = 0; t < 2; t++) {
        const s = 40 + Math.random() * Math.max(10, lane.totalLength - 90);
        const pt = sampleLaneAtS(lane, s);
        const dist = Math.hypot(pt.x - px, pt.y - py);
        if (dist < SPAWN_MIN_DIST || dist > SPAWN_MAX_DIST) continue;

        const isSparse = this.isPointInSparseBiome(pt.x, pt.y, lane.surface);
        if (isSparse && activeSparseCount >= sparseProfile.targetMaxVehicles) {
          continue;
        }

        const candBuildings = isSparse
          ? 0
          : countBuildingsNear(pt.x, pt.y, this.graph.buildings, BUILDING_DENSITY_RADIUS_PX);
        if (!isSparse && candBuildings === 0 && activeRemoteCount >= remoteZeroBuildingProfile.targetMaxVehicles) {
          continue;
        }

        // Never spawn inside a road segment immediately blocked by `no_entry`
        if (
          hasBlockingSignAheadOnLane(lane, s, false, 260) &&
          hasBlockingSignAheadOnLane(lane, s, true, 260)
        ) {
          continue;
        }

        // Avoid spawning visibly inside the current camera viewport
        if (
          pt.x >= viewRect.left - padView &&
          pt.x <= viewRect.right + padView &&
          pt.y >= viewRect.top - padView &&
          pt.y <= viewRect.bottom + padView
        ) {
          continue;
        }

        // Keep time-of-day, building-density & biome clearance from existing AI vehicles
        const candProfile = evaluateTrafficDensityForContext(
          profile.hourOfDay,
          isSparse ? 'snow' : 'temperate',
          candBuildings,
        );
        const reqClearSq = isSparse
          ? sparseMinClearSq
          : Math.max(minClearSq, candProfile.minSpawnClearancePx ** 2);
        let clear = true;
        for (const other of this.vehicles) {
          if (other.layer !== lane.layer) continue;
          const d2 = (other.x - pt.x) ** 2 + (other.y - pt.y) ** 2;
          if (d2 < reqClearSq) {
            clear = false;
            break;
          }
        }
        if (clear) {
          candidates.push({ lane, s, x: pt.x, y: pt.y, isSparse, buildingCount: candBuildings });
        }
      }
    }

    if (candidates.length === 0) return false;
    const chosen = pickRandom(candidates);
    const allowBaseEm = profile.allowEmergency && !chosen.isSparse;
    const allowPolice =
      allowBaseEm &&
      isWithinEmergencyPatrolZone(this.graph.emergencyStations, 'police', chosen.x, chosen.y);
    const allowAmbulance =
      allowBaseEm &&
      isWithinEmergencyPatrolZone(this.graph.emergencyStations, 'ambulance', chosen.x, chosen.y);
    const allowFireTruck =
      allowBaseEm &&
      isWithinEmergencyPatrolZone(this.graph.emergencyStations, 'fire_truck', chosen.x, chosen.y);

    let { kind, emergencyActive } = this.chooseNextVehicleKind(
      profile,
      allowPolice,
      allowAmbulance,
      allowFireTruck,
    );

    // Rare contextual articulated semi-truck spawn (~6-8% global fleet share, boosted on highways & ports)
    let semiCombo: { tractorVariant: AiSemiTractorVariant; trailerVariant: AiSemiTrailerVariant } | undefined;
    if (!emergencyActive) {
      const pose = sampleLaneAtS(chosen.lane, chosen.s);
      const currentSemiCount = this.vehicles.reduce((acc, o) => acc + (o.kind === 'tractor_semi' ? 1 : 0), 0);
      const nearPortOrIndustrial =
        countPortOrIndustrialBuildingsNear(chosen.x, chosen.y, this.graph.buildings, 1400) > 0;
      const semiCtx = evaluateAiSemiSpawnContext({
        lane: chosen.lane,
        laneWidth: pose.w,
        nearPortOrIndustrial,
        isSparseBiome: chosen.isSparse,
        currentSemiCount,
        currentTotalCount: this.vehicles.length,
        hasBlockingSignAhead: hasBlockingSignAheadOnLane(chosen.lane, chosen.s, true, 320),
      });
      if (semiCtx.allowed && Math.random() < semiCtx.probability) {
        kind = 'tractor_semi';
        semiCombo = chooseAiSemiCombo({
          isHighway: semiCtx.isHighway,
          nearPortOrIndustrial,
          isNarrowRoad: semiCtx.isNarrowRoad,
        });
      }
    }

    // Ensure spawned vehicle kind is legal for upcoming `no_trucks` / `trucks_only` signs on this lane
    if (hasBlockingSignAheadOnLane(chosen.lane, chosen.s, TRAFFIC_VEHICLE_SPECS[kind].heavy, 280)) {
      const altHeavy = !TRAFFIC_VEHICLE_SPECS[kind].heavy;
      if (hasBlockingSignAheadOnLane(chosen.lane, chosen.s, altHeavy, 280)) {
        return false;
      }
      kind = altHeavy ? 'truck_rigid' : 'car_sedan';
      semiCombo = undefined;
      emergencyActive = false;
    }

    this.createVehicle(kind, chosen.lane, chosen.s, emergencyActive, semiCombo);
    return true;
  }

  private createVehicle(
    kind: TrafficVehicleKind,
    lane: TrafficLane,
    s: number,
    emergencyActive: boolean,
    semiCombo?: { tractorVariant: AiSemiTractorVariant; trailerVariant: AiSemiTrailerVariant },
  ): ActiveTrafficVehicle {
    const id = this.nextVehicleId++;
    let spec = TRAFFIC_VEHICLE_SPECS[kind];
    let hitchOffsetY = 0;
    let tractorVariant: AiSemiTractorVariant | undefined;

    if (kind === 'tractor_semi') {
      const resolvedCombo = semiCombo ?? chooseAiSemiCombo({
        isHighway: (lane.lanesPerDir ?? 1) >= 2 || lane.speedLimitPxS >= 120,
        nearPortOrIndustrial: false,
        isNarrowRoad: false,
      });
      tractorVariant = resolvedCombo.tractorVariant;
      const tSpec = AI_SEMI_TRACTOR_SPECS[tractorVariant];
      hitchOffsetY = tSpec.hitchOffsetY;
      spec = {
        ...spec,
        spriteKey: tSpec.spriteKey,
        width: tSpec.width,
        length: tSpec.length,
        cruiseSpeed: tSpec.cruiseSpeed,
        emergencySpeed: tSpec.cruiseSpeed,
        accel: tSpec.accel,
        emergencyAccel: tSpec.accel,
        decel: tSpec.decel,
      };
      semiCombo = resolvedCombo;
    }

    const pose = sampleLaneAtS(lane, s);

    let resolvedEmergency = emergencyActive && spec.emergencyCapable;
    let emergencyTargetStationId: string | null = null;
    if (resolvedEmergency) {
      const emKind = this.getEmergencyKind(kind);
      const station = getNearestEmergencyStation(
        this.graph.emergencyStations,
        emKind,
        pose.x,
        pose.y,
      );
      if (station && Math.hypot(pose.x - station.x, pose.y - station.y) > EMERGENCY_STATION_ARRIVAL_RADIUS_PX) {
        emergencyTargetStationId = station.id;
      } else {
        resolvedEmergency = false;
      }
    }

    let tint = 0xffffff;
    if (kind === 'car_compact' || kind === 'car_sedan') {
      tint = pickRandom(CIVILIAN_CAR_TINTS);
    } else if (kind === 'van_delivery') {
      tint = pickRandom(DELIVERY_VAN_TINTS);
    } else if (kind === 'truck_rigid') {
      tint = pickRandom(RIGID_TRUCK_TINTS);
    } else if (kind === 'tractor_semi') {
      tint = pickRandom(AI_TRACTOR_TINTS);
    } else if (kind === 'fire_truck' || kind === 'police' || kind === 'ambulance') {
      // Dedicated Portuguese emergency liveries (Bombeiros, PSP, INEM) stay un-tinted for full vibrancy
      tint = 0xffffff;
    } else {
      tint = 0xf8fafc;
    }

    let sprite: Phaser.GameObjects.Image | null = null;
    if (this.scene.textures.exists(spec.spriteKey)) {
      sprite = this.scene.add
        .image(pose.x, pose.y, spec.spriteKey)
        .setDisplaySize(spec.width, spec.length)
        .setRotation(pose.angle)
        .setTint(tint)
        .setDepth(lane.layer === 1 ? 20.2 : 9.2)
        .setLighting(false);
    }

    // Kinematic Matter body so collisions with player tractor/trailer register physically & trigger DamageSystem
    const body = this.scene.matter.add.rectangle(pose.x, pose.y, spec.width * 0.9, spec.length * 0.9, {
      isStatic: true,
      angle: pose.angle,
      label: `${BODY_LABEL_PREFIX}${id}`,
      collisionFilter: {
        category: lane.layer === 1 ? COLLISION_CAT.BLOCKER_L1 : COLLISION_CAT.BLOCKER_L0,
        mask: lane.layer === 1 ? COLLISION_MASK.BLOCKER_L1 : COLLISION_MASK.BLOCKER_L0,
        group: 0,
      },
    });

    let trailer: ActiveTrafficTrailer | null = null;
    if (kind === 'tractor_semi' && semiCombo) {
      const trSpec = AI_SEMI_TRAILER_SPECS[semiCombo.trailerVariant];
      const trTint = pickRandom(AI_TRAILER_TINTS);
      const backS = Math.max(0, s - hitchOffsetY - trSpec.kingpinDist);
      const backPose = sampleLaneAtS(lane, backS);
      const initStep = stepFifthWheelTrailer({
        tractorX: pose.x,
        tractorY: pose.y,
        tractorAngle: pose.angle,
        hitchOffsetY,
        prevTrailerX: backPose.x,
        prevTrailerY: backPose.y,
        prevTrailerAngle: backPose.angle,
        kingpinDist: trSpec.kingpinDist,
        rearAxleY: trSpec.rearAxleY,
      });

      let trSprite: Phaser.GameObjects.Image | null = null;
      if (this.scene.textures.exists(trSpec.spriteKey)) {
        trSprite = this.scene.add
          .image(initStep.x, initStep.y, trSpec.spriteKey)
          .setDisplaySize(trSpec.width, trSpec.length)
          .setRotation(initStep.angle)
          .setTint(trTint)
          .setDepth(lane.layer === 1 ? 20.3 : 9.3)
          .setLighting(false);
      }

      const trBody = this.scene.matter.add.rectangle(
        initStep.x,
        initStep.y,
        trSpec.width * 0.92,
        trSpec.length * 0.94,
        {
          isStatic: true,
          angle: initStep.angle,
          label: `${TRAILER_BODY_LABEL_PREFIX}${id}`,
          collisionFilter: {
            category: lane.layer === 1 ? COLLISION_CAT.BLOCKER_L1 : COLLISION_CAT.BLOCKER_L0,
            mask: lane.layer === 1 ? COLLISION_MASK.BLOCKER_L1 : COLLISION_MASK.BLOCKER_L0,
            group: 0,
          },
        },
      );

      trailer = {
        variant: trSpec.variant,
        spec: trSpec,
        x: initStep.x,
        y: initStep.y,
        angle: initStep.angle,
        vx: 0,
        vy: 0,
        layer: lane.layer,
        tint: trTint,
        sprite: trSprite,
        body: trBody,
      };
    }

    const v: ActiveTrafficVehicle = {
      id,
      kind,
      spec,
      tint,
      emergencyActive: resolvedEmergency,
      emergencyToggleTimer: spec.emergencyCapable ? 22 + Math.random() * 28 : 9999,
      emergencyTargetStationId,
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
      vx: 0,
      vy: 0,
      speed: Math.min(lane.speedLimitPxS, resolvedEmergency ? spec.emergencySpeed : spec.cruiseSpeed) * 0.72,
      layer: lane.layer,
      lateralOffset: 0,
      targetLateralOffset: 0,
      hitchOffsetY,
      tractorVariant,
      narrowTurnWaitTimer: 0,
      trailer,
      state: 'cruising',
      laneId: lane.id,
      s,
      plannedConn: null,
      plannedJunction: null,
      plannedTurnDir: 'straight',
      decidedJunctionId: null,
      activeArc: null,
      arcDist: 0,
      roundaboutEntryRoadId: null,
      roundaboutTraveled: 0,
      stopSignId: null,
      stopSignWaitTimer: 0,
      clearedStopId: null,
      junctionWaitTimer: 0,
      courtesyPullRight: Math.random() < 0.48,
      courtesyOffsetBias: Math.random(),
      courtesyEncounterActive: false,
      courtesyResetTimer: 0,
      trafficBlockedTimer: 0,
      errandCooldown: 14 + Math.random() * 34,
      resourceSpot: null,
      resourceSubStep: 0,
      resourceWaitTimer: 0,
      reversingOut: false,
      braking: false,
      turnSignal: 'none',
      hornCooldown: 0,
      hornWaveTimer: 0,
      blockedByPlayerTimer: 0,
      incidentTimer: 0,
      sprite,
      body,
    };

    this.vehicles.push(v);
    return v;
  }

  private removeVehicleAt(index: number): void {
    const v = this.vehicles[index];
    if (!v) return;
    if (v.resourceSpot) {
      this.reservedSpotIds.delete(v.resourceSpot.id);
      v.resourceSpot = null;
    }
    v.sprite?.destroy();
    v.sprite = null;
    v.trailer?.sprite?.destroy();
    if (v.trailer) v.trailer.sprite = null;
    if (this.scene.matter?.world) {
      this.scene.matter.world.remove(v.body);
      if (v.trailer) {
        this.scene.matter.world.remove(v.trailer.body);
      }
    }
    this.vehicles.splice(index, 1);
  }

  private syncBodyLayerMask(v: ActiveTrafficVehicle): void {
    v.body.collisionFilter.category = v.layer === 1 ? COLLISION_CAT.BLOCKER_L1 : COLLISION_CAT.BLOCKER_L0;
    v.body.collisionFilter.mask = v.layer === 1 ? COLLISION_MASK.BLOCKER_L1 : COLLISION_MASK.BLOCKER_L0;
    v.sprite?.setDepth(v.layer === 1 ? 20.2 : 9.2);
    if (v.trailer) {
      v.trailer.body.collisionFilter.category =
        v.trailer.layer === 1 ? COLLISION_CAT.BLOCKER_L1 : COLLISION_CAT.BLOCKER_L0;
      v.trailer.body.collisionFilter.mask =
        v.trailer.layer === 1 ? COLLISION_MASK.BLOCKER_L1 : COLLISION_MASK.BLOCKER_L0;
      v.trailer.sprite?.setDepth(v.trailer.layer === 1 ? 20.3 : 9.3);
    }
  }

  private syncVehicleHandles(v: ActiveTrafficVehicle, dt: number = 1 / 60): void {
    if (v.sprite) {
      v.sprite.setPosition(v.x, v.y);
      v.sprite.setRotation(v.angle);
    }
    this.scene.matter.body.setPosition(v.body, { x: v.x, y: v.y });
    this.scene.matter.body.setAngle(v.body, v.angle);
    // Provide 60Hz-normalized Matter step velocity (intentionally paired with `* 60` in
    // DamageSystem.computeNormalImpactSpeedPxS so relative impact speed is independent of frame rate)
    const matterStepSec = 1 / 60;
    this.scene.matter.body.setVelocity(v.body, { x: v.vx * matterStepSec, y: v.vy * matterStepSec });

    if (v.trailer) {
      const tr = v.trailer;
      const step = stepFifthWheelTrailer({
        tractorX: v.x,
        tractorY: v.y,
        tractorAngle: v.angle,
        hitchOffsetY: v.hitchOffsetY,
        prevTrailerX: tr.x,
        prevTrailerY: tr.y,
        prevTrailerAngle: tr.angle,
        kingpinDist: tr.spec.kingpinDist,
        rearAxleY: tr.spec.rearAxleY,
      });
      const safeDt = Math.max(dt, 0.001);
      tr.vx = (step.x - tr.x) / safeDt;
      tr.vy = (step.y - tr.y) / safeDt;
      tr.x = step.x;
      tr.y = step.y;
      tr.angle = step.angle;
      if (tr.sprite) {
        tr.sprite.setPosition(tr.x, tr.y);
        tr.sprite.setRotation(tr.angle);
      }
      this.scene.matter.body.setPosition(tr.body, { x: tr.x, y: tr.y });
      this.scene.matter.body.setAngle(tr.body, tr.angle);
      this.scene.matter.body.setVelocity(tr.body, {
        x: tr.vx * matterStepSec,
        y: tr.vy * matterStepSec,
      });
    }
  }

  // --------------------------------------------------------------------------
  // Per-Vehicle AI Behavior Update
  // --------------------------------------------------------------------------

  private updateVehicle(
    v: ActiveTrafficVehicle,
    dt: number,
    _timeMs: number,
    playerRig: PlayerRigTelemetry,
    wideEnvelope: WideTurnEnvelope,
    aiWideEnvelopes: ReadonlyArray<{ ownerId: number; envelope: WideTurnEnvelope }>,
  ): void {
    v.hornCooldown = Math.max(0, v.hornCooldown - dt);
    v.hornWaveTimer = Math.max(0, v.hornWaveTimer - dt);
    v.errandCooldown = Math.max(0, v.errandCooldown - dt);
    v.courtesyResetTimer = Math.max(0, v.courtesyResetTimer - dt);

    // Emergency dispatch, restricted patrol lifecycle, and station-arrival conclusion
    if (v.spec.emergencyCapable) {
      const curLane = this.graph.laneById.get(v.laneId);
      const inSparse = this.isPointInSparseBiome(v.x, v.y, curLane?.surface);
      const targetStation = this.resolveEmergencyStation(v);

      if (!targetStation || inSparse || !this.currentDensityProfile.allowEmergency) {
        v.emergencyActive = false;
        v.emergencyTargetStationId = null;
      } else if (v.emergencyActive) {
        v.emergencyTargetStationId = targetStation.id;
        const distToStation = Math.hypot(v.x - targetStation.x, v.y - targetStation.y);
        if (v.layer === 0 && distToStation <= EMERGENCY_STATION_ARRIVAL_RADIUS_PX) {
          // Arrived at target Hospital / Police Station -> terminate emergency response cleanly
          v.emergencyActive = false;
          v.emergencyTargetStationId = null;
          v.emergencyToggleTimer = 34 + Math.random() * 28;
          v.errandCooldown = Math.min(v.errandCooldown, 1.5);
        } else {
          // Failsafe timeout only if route is physically unreachable for >140s
          v.emergencyToggleTimer -= dt;
          if (v.emergencyToggleTimer <= -140) {
            v.emergencyActive = false;
            v.emergencyTargetStationId = null;
            v.emergencyToggleTimer = 30 + Math.random() * 25;
          }
        }
      } else if (v.state === 'cruising') {
        v.emergencyToggleTimer -= dt;
        if (v.emergencyToggleTimer <= 0) {
          v.emergencyToggleTimer = 26 + Math.random() * 34;
          const activeUrgents = this.vehicles.filter((o) => o.emergencyActive).length;
          const distToStation = Math.hypot(v.x - targetStation.x, v.y - targetStation.y);
          const emKind = this.getEmergencyKind(v.kind);
          const inZone = isWithinEmergencyPatrolZone(
            this.graph.emergencyStations,
            emKind,
            v.x,
            v.y,
          );
          if (inZone && distToStation >= 480 && activeUrgents < 2 && Math.random() < 0.45) {
            v.emergencyActive = true;
            v.emergencyTargetStationId = targetStation.id;
            v.emergencyToggleTimer = 0;
          }
        }
      }
    }

    // 1. Incident pause after a collision with player
    if (v.state === 'incident_pause') {
      v.incidentTimer -= dt;
      v.speed = 0;
      v.vx = 0;
      v.vy = 0;
      v.braking = true;
      v.turnSignal = 'hazard';
      v.trafficBlockedTimer = 0;
      if (v.incidentTimer <= 0) {
        v.state = v.resourceSpot ? 'exiting_resource' : 'cruising';
        v.turnSignal = 'none';
      }
      this.syncVehicleHandles(v, dt);
      return;
    }

    // 2. Resource visit states (gas station refuel / supermarket & civic parking)
    if (
      v.state === 'entering_resource' ||
      v.state === 'using_resource' ||
      v.state === 'exiting_resource'
    ) {
      v.trafficBlockedTimer = 0;
      this.updateResourceBehavior(v, dt, playerRig);
      this.syncVehicleHandles(v, dt);
      return;
    }

    const lane = this.graph.laneById.get(v.laneId);
    if (!lane) return;

    // 3. Evaluate obstacles, wide-turn yield, emergency yield, traffic controls, and >10s overtake
    const maxDesired = v.emergencyActive
      ? Math.max(v.spec.emergencySpeed, lane.speedLimitPxS * 1.25)
      : Math.min(v.spec.cruiseSpeed, lane.speedLimitPxS);

    let targetSpeed = maxDesired;
    v.targetLateralOffset = 0;
    let isPatientYield = false;
    let blockedByPlayer = false;
    let hardCutOff = false;
    let overtakeDecision: EmergencyOvertakeDecision | null = null;
    let trafficOvertakeDecision: TrafficOvertakeDecision | null = null;
    const lanePoseHere = sampleLaneAtS(lane, v.s);

    // 3a. Regular vehicles pull right smoothly WITHOUT stopping when an urgent emergency vehicle approaches;
    //     urgent police/ambulances actively plan left-side overtaking around slower/yielding vehicles!
    if (!v.emergencyActive) {
      const emYield = this.checkApproachingEmergency(v);
      if (emYield) {
        const maxRightShift = lane.oneWay
          ? clamp(lanePoseHere.w * 0.34, 14, 24)
          : clamp(lanePoseHere.w * 0.25 - v.spec.width * 0.25, 14, 22);
        const rollingYieldSpeed = Math.max(48, maxDesired * 0.65);
        targetSpeed = Math.min(targetSpeed, rollingYieldSpeed);
        v.targetLateralOffset = maxRightShift;
        isPatientYield = true;
        if (v.state === 'cruising') v.state = 'yielding_emergency';
      } else if (v.state === 'yielding_emergency') {
        v.state = 'cruising';
      }
    } else if (v.state !== 'turning_arc') {
      overtakeDecision = this.planEmergencyOvertake(v, lane, playerRig);
      if (overtakeDecision.active) {
        v.targetLateralOffset = overtakeDecision.targetLateralOffset;
        if (overtakeDecision.passSpeedCap !== null && overtakeDecision.oncomingBlocked) {
          targetSpeed = Math.min(targetSpeed, overtakeDecision.passSpeedCap);
        }
        if (v.state === 'cruising') v.state = 'overtaking_emergency';
      } else {
        v.targetLateralOffset = 0;
        if (v.state === 'overtaking_emergency' && Math.abs(v.lateralOffset) < 4) {
          v.state = 'cruising';
        }
      }
    }

    // 3b. Wide-turn swept-path prediction (player rig + wide-turning AI semis) + probabilistic courtesy
    let wideDecision = evaluateWideTurnYield(
      v.x,
      v.y,
      v.angle,
      v.spec.length * 0.5,
      v.spec.width * 0.5,
      v.layer,
      wideEnvelope,
    );
    for (let k = 0; k < aiWideEnvelopes.length; k++) {
      const item = aiWideEnvelopes[k];
      if (item.ownerId === v.id) continue;
      const d = evaluateWideTurnYield(
        v.x,
        v.y,
        v.angle,
        v.spec.length * 0.5,
        v.spec.width * 0.5,
        v.layer,
        item.envelope,
      );
      if (d.shouldYield && (!wideDecision.shouldYield || d.stopDistancePx < wideDecision.stopDistancePx)) {
        wideDecision = d;
      }
    }
    if (wideDecision.shouldYield) {
      isPatientYield = true;
      v.targetLateralOffset = Math.max(v.targetLateralOffset, wideDecision.shoulderOffsetPx);
      const stopSpeed = this.speedForStopDistance(wideDecision.stopDistancePx, v.spec.decel * 0.85);
      targetSpeed = Math.min(targetSpeed, stopSpeed);
      if (v.state === 'cruising') v.state = 'yielding_wide_turn';
    } else {
      if (v.state === 'yielding_wide_turn') {
        v.state = 'cruising';
      }
      if (!v.emergencyActive && v.state !== 'turning_arc' && v.state !== 'overtaking_traffic') {
        const courtesy = evaluateFollowingTruckCourtesy({
          aiX: v.x,
          aiY: v.y,
          aiAngle: v.angle,
          aiHalfLen: v.spec.length * 0.5,
          aiLayer: v.layer,
          playerRig,
          laneWidth: lanePoseHere.w,
          willingToPullRight: v.courtesyPullRight,
          offsetBias: v.courtesyOffsetBias,
        });
        if (courtesy.isPlayerBehind) {
          if (!v.courtesyEncounterActive) {
            if (v.courtesyResetTimer <= 0) {
              v.courtesyPullRight = Math.random() < 0.48;
              v.courtesyOffsetBias = Math.random();
            }
            v.courtesyEncounterActive = true;
          }
          v.courtesyResetTimer = 6.0;
          const preparingLeftTurn = Boolean(
            v.plannedConn &&
              v.plannedConn.turn === 'left' &&
              v.plannedConn.fromS - v.s >= -10 &&
              v.plannedConn.fromS - v.s < 180,
          );
          if (v.courtesyPullRight && courtesy.shoulderOffsetPx > 0 && !preparingLeftTurn) {
            v.targetLateralOffset = Math.max(v.targetLateralOffset, courtesy.shoulderOffsetPx);
          }
        } else if (v.courtesyResetTimer <= 0) {
          v.courtesyEncounterActive = false;
        }
      }
    }

    // 3c. Traffic lights & ALL road signs (only when on main lane, not mid-arc)
    let waitingAtControl = false;
    if (v.state !== 'turning_arc') {
      const ctrl = evaluateTrafficControls({
        lane,
        currentS: v.s,
        currentSpeed: v.speed,
        halfLength: v.spec.length * 0.5,
        emergencyActive: v.emergencyActive,
        isHeavy: v.spec.heavy,
        cruiseSpeedPxS: v.emergencyActive ? v.spec.emergencySpeed : v.spec.cruiseSpeed,
        clearedStopId: v.clearedStopId,
        getLightState: (group) => {
          const st = this.worldObjects.lightState(group);
          return st.green ? 'green' : st.amber ? 'yellow' : 'red';
        },
      });

      targetSpeed = Math.min(targetSpeed, ctrl.targetSpeedPxS);
      if (ctrl.keepRightOffsetPx > 0 && !overtakeDecision?.active) {
        v.targetLateralOffset = Math.max(v.targetLateralOffset, ctrl.keepRightOffsetPx);
      }
      if (ctrl.mustStopAtDistPx !== null) {
        // Prohibitive access signs (`no_entry` / `no_trucks` / `trucks_only`) never "clear" like a
        // STOP sign. Rather than stopping (and freezing) or crossing the sign, make an immediate
        // U-turn back onto the opposite carriageway right here, before the sign.
        const uturn =
          ctrl.reason === 'forbidden_sign' && (!v.trailer || lanePoseHere.w >= 145)
            ? buildImmediateUTurnConnection(lane, this.graph.laneById, v.s)
            : null;
        if (uturn) {
          v.activeArc = uturn;
          v.plannedConn = null;
          v.plannedJunction = null;
          v.plannedTurnDir = 'straight';
          v.arcDist = 0;
          v.lateralOffset = 0;
          v.targetLateralOffset = 0;
          v.state = 'turning_arc';
          v.clearedStopId = null;
          v.stopSignId = null;
          v.junctionWaitTimer = 0;
          v.trafficBlockedTimer = 0;
          this.advanceAlongArc(v, 0.001);
          return;
        }
        waitingAtControl = true;
        const stopSpd = this.speedForStopDistance(ctrl.mustStopAtDistPx, v.spec.decel * 0.9);
        targetSpeed = Math.min(targetSpeed, stopSpd);

        // STOP sign real full-stop timer (~1.15s) before clearing
        if (ctrl.activeStopSignId) {
          if (ctrl.mustStopAtDistPx < 24 && v.speed < 6) {
            if (v.stopSignId !== ctrl.activeStopSignId) {
              v.stopSignId = ctrl.activeStopSignId;
              v.stopSignWaitTimer = 1.15;
            } else {
              v.stopSignWaitTimer -= dt;
              if (v.stopSignWaitTimer <= 0) {
                v.clearedStopId = ctrl.activeStopSignId;
                v.stopSignId = null;
              }
            }
          }
        }
      }

      // 3c-bis. Pre-decide upcoming intersection maneuver ONCE per junction (straight / left / right)
      //         and enforce Highway Code right-of-way + narrow-road wide-turn clearance for AI semis
      this.updateJunctionDecision(v, lane);
      if (v.plannedJunction) {
        const j = v.plannedJunction;
        const jLightState =
          j.controlKind === 'traffic_light' && j.lightGroup !== undefined
            ? (() => {
                const st = this.worldObjects.lightState(j.lightGroup);
                return st.green ? 'green' : st.amber ? 'yellow' : 'red';
              })()
            : null;
        const row = this.checkIntersectionRightOfWay(v, lane, j, jLightState, playerRig);
        if (row.shouldYield && row.stopDistancePx !== null) {
          waitingAtControl = true;
          const rowStopSpd = this.speedForStopDistance(row.stopDistancePx, v.spec.decel * 0.92);
          targetSpeed = Math.min(targetSpeed, rowStopSpd);
          if (v.speed < 12) {
            v.junctionWaitTimer += dt;
          }
        } else {
          v.junctionWaitTimer = Math.max(0, v.junctionWaitTimer - dt * 2);
        }

        // Narrow-road wide-turn clearance for articulated AI semi-trucks
        if (v.trailer && v.plannedConn && v.plannedConn.turn !== 'straight') {
          const toLane = this.graph.laneById.get(v.plannedConn.toLaneId);
          const distToTurn = v.plannedConn.fromS - (v.s + v.spec.length * 0.5);
          if (toLane && distToTurn >= -8 && distToTurn <= 95) {
            const obs = this.collectClearanceObstacles(v, playerRig);
            const clearDec = evaluateArticulatedTurnClearance({
              tractorX: v.x,
              tractorY: v.y,
              approachAngle: lanePoseHere.angle,
              conn: v.plannedConn,
              fromLane: lane,
              toLane,
              waitTimerSec: v.narrowTurnWaitTimer,
              obstacles: obs,
            });
            if (clearDec.shouldWait) {
              waitingAtControl = true;
              const waitStopSpd = this.speedForStopDistance(Math.max(0, distToTurn), v.spec.decel * 0.92);
              targetSpeed = Math.min(targetSpeed, waitStopSpd);
              if (v.speed < 14) {
                v.narrowTurnWaitTimer += dt;
              }
            } else {
              v.narrowTurnWaitTimer = Math.max(0, v.narrowTurnWaitTimer - dt * 2);
            }
          } else {
            v.narrowTurnWaitTimer = 0;
          }
        }
      } else {
        v.junctionWaitTimer = 0;
        v.narrowTurnWaitTimer = 0;
      }

      // 3c-ter. General >10s traffic blockage recovery (rule-compliant overtake; skip on tight 2-way roads for articulated semis)
      const allowTrafficOvertake = !v.trailer || lane.oneWay || lanePoseHere.w >= 145;
      if (!v.emergencyActive && !waitingAtControl && !isPatientYield && allowTrafficOvertake) {
        if (v.trafficBlockedTimer >= 10.0 || v.state === 'overtaking_traffic') {
          trafficOvertakeDecision = this.planTrafficOvertake(v, lane, playerRig);
          if (trafficOvertakeDecision.active) {
            v.state = 'overtaking_traffic';
            v.targetLateralOffset = trafficOvertakeDecision.targetLateralOffset;
          } else if (v.state === 'overtaking_traffic') {
            v.targetLateralOffset = 0;
            if (Math.abs(v.lateralOffset) < 4) {
              v.state = 'cruising';
              if (
                trafficOvertakeDecision.reason === 'merging_back' ||
                trafficOvertakeDecision.reason === 'control_or_junction_forbidden' ||
                trafficOvertakeDecision.reason === 'roundabout_forbidden'
              ) {
                v.trafficBlockedTimer = 0;
              }
            }
          }
        }
      } else if (v.state === 'overtaking_traffic') {
        v.targetLateralOffset = 0;
        if (Math.abs(v.lateralOffset) < 4) {
          v.state = 'cruising';
          v.trafficBlockedTimer = 0;
        }
      }
    }

    // 3d. Car-following & coordinated overtake pull-out (reverse-for-room when pinned close behind
    //     a stalled vehicle + lane-aligned passing corridor tracking)
    const activeOvertake = overtakeDecision ?? trafficOvertakeDecision;
    const activelyOvertaking = Boolean(
      activeOvertake && activeOvertake.active && !activeOvertake.oncomingBlocked,
    );
    const activePassTrackShift = activelyOvertaking
      ? activeOvertake!.targetLateralOffset - v.lateralOffset
      : 0;
    const laneAngleRef = v.state !== 'turning_arc' ? lanePoseHere.angle : undefined;

    let gapInfo = this.measureForwardClearance(v, playerRig, 0, laneAngleRef);
    let pullOutPlan: OvertakePullOutPlan | null = null;

    if (activelyOvertaking && activeOvertake && v.state !== 'turning_arc') {
      const passGapInfo =
        activePassTrackShift < -3
          ? this.measureForwardClearance(v, playerRig, activePassTrackShift, laneAngleRef)
          : gapInfo;
      const rearClear = this.measureRearClearance(v, playerRig, lanePoseHere.angle);
      const laneStartRoom = lane.roundabout ? Infinity : Math.max(0, v.s - 2);
      pullOutPlan = evaluateOvertakePullOutManeuver({
        currentLateralOffset: v.lateralOffset,
        targetLateralOffset: activeOvertake.targetLateralOffset,
        currentSpeed: v.speed,
        baseTargetSpeed: targetSpeed,
        passSpeedCap: activeOvertake.passSpeedCap,
        passGap: passGapInfo.gap,
        passLeadSpeed: passGapInfo.leadSpeed,
        currentLaneGap: gapInfo.gap,
        currentLaneLeadSpeed: gapInfo.leadSpeed,
        rearGap: Math.min(laneStartRoom, rearClear),
        emergencyActive: v.emergencyActive,
        isHeavy: v.spec.heavy,
        hasTrailer: Boolean(v.trailer),
        decel: v.spec.decel,
      });
      if (waitingAtControl || isPatientYield) {
        targetSpeed = Math.min(targetSpeed, Math.max(0, pullOutPlan.targetSpeed));
      } else {
        targetSpeed = pullOutPlan.targetSpeed;
      }
      gapInfo = passGapInfo;
    } else if (gapInfo.gap < 190) {
      const followBuffer = 28;
      const followSpeed = this.speedForStopDistance(Math.max(0, gapInfo.gap - followBuffer), v.spec.decel);
      if (gapInfo.isPlayer && gapInfo.gap < 95 && v.speed > 65 && followSpeed < v.speed - 45) {
        hardCutOff = true;
      }
      targetSpeed = Math.min(targetSpeed, Math.max(0, Math.min(followSpeed, gapInfo.leadSpeed + gapInfo.gap * 0.55)));
      if (
        !waitingAtControl &&
        v.state === 'overtaking_traffic' &&
        v.lateralOffset < -4 &&
        v.targetLateralOffset === 0 &&
        gapInfo.gap > 10 &&
        gapInfo.gap < 30
      ) {
        // Gentle roll-in creep so an aborted pull-out tucks smoothly back to lane center
        targetSpeed = Math.max(targetSpeed, Math.min(18, (gapInfo.gap - 9) * 2.2));
      }
      if (gapInfo.isPlayer && gapInfo.gap < 85 && targetSpeed < 10) {
        blockedByPlayer = true;
      }
    }

    // Track continuous blocked time in traffic (excludes legal red-light/STOP/yield waits)
    if (waitingAtControl || v.state === 'turning_arc' || isPatientYield) {
      if (waitingAtControl) {
        v.trafficBlockedTimer = 0;
      }
    } else if (v.state !== 'overtaking_traffic') {
      if (gapInfo.gap < 95 && gapInfo.leadSpeed < 16 && v.speed < 15) {
        v.trafficBlockedTimer += dt;
      } else if (v.speed >= 22) {
        v.trafficBlockedTimer = Math.max(0, v.trafficBlockedTimer - dt * 2.5);
      }
    }

    // 3e. Horn logic (cut off suddenly OR blocked by player while not patiently yielding to a wide turn / red light)
    if (hardCutOff && !isPatientYield) {
      this.triggerHorn(v, playerRig.x, playerRig.y, false);
    } else if (blockedByPlayer && !isPatientYield && !waitingAtControl && !pullOutPlan?.isReversingToClear && v.speed < 8) {
      v.blockedByPlayerTimer += dt;
      if (v.blockedByPlayerTimer >= 3.2) {
        v.blockedByPlayerTimer = 0.6;
        this.triggerHorn(v, playerRig.x, playerRig.y, v.emergencyActive || Math.random() < 0.35);
      }
    } else {
      v.blockedByPlayerTimer = Math.max(0, v.blockedByPlayerTimer - dt * 1.5);
    }

    // 3f. Smooth longitudinal speed integration
    const prevSpeed = v.speed;
    const accelRate = v.emergencyActive ? v.spec.emergencyAccel : v.spec.accel;
    const decelRate = v.spec.decel;
    if (targetSpeed > v.speed) {
      v.speed = Math.min(targetSpeed, v.speed + accelRate * dt);
    } else {
      v.speed = Math.max(targetSpeed, v.speed - decelRate * dt);
    }
    v.braking =
      v.speed < prevSpeed - 8 * dt ||
      v.speed < -1 ||
      (v.speed < 4 && (waitingAtControl || isPatientYield || blockedByPlayer));

    // Natural steering-coupled lateral shift: vehicles ONLY translate laterally while moving
    // forward and steering their heading (never crabbing sideways while stopped at red lights!)
    const prevLat = v.lateralOffset;
    if (waitingAtControl && v.speed < 8) {
      // Hold lateral position cleanly while stopped at a red light / STOP / yield control
    } else if (Math.abs(v.targetLateralOffset - v.lateralOffset) > 0.05) {
      const baseLatRate = pullOutPlan
        ? pullOutPlan.baseLatRate
        : v.emergencyActive
          ? 68
          : v.state === 'overtaking_traffic'
            ? 54
            : 34;
      const maxSlope = pullOutPlan
        ? pullOutPlan.maxSlope
        : v.emergencyActive
          ? 0.95
          : v.state === 'overtaking_traffic'
            ? 1.15
            : 0.46;
      const kinematicLatRate = v.speed > 2.0 ? v.speed * maxSlope : 0;
      const latStep = Math.min(baseLatRate, kinematicLatRate) * dt;
      if (latStep > 0) {
        if (v.lateralOffset < v.targetLateralOffset) {
          v.lateralOffset = Math.min(v.targetLateralOffset, v.lateralOffset + latStep);
        } else if (v.lateralOffset > v.targetLateralOffset) {
          v.lateralOffset = Math.max(v.targetLateralOffset, v.lateralOffset - latStep);
        }
      }
    }
    const latVel = (v.lateralOffset - prevLat) / Math.max(dt, 0.001);

    // 4. Advance position along Bezier turn arc OR along current TrafficLane
    if (v.state === 'turning_arc' && v.activeArc) {
      this.advanceAlongArc(v, dt);
    } else {
      this.advanceAlongLane(
        v,
        lane,
        dt,
        latVel,
        activeOvertake?.turnSignal ?? 'none',
        pullOutPlan?.maxYawTiltRad ?? (v.state === 'overtaking_traffic' || v.state === 'overtaking_emergency' ? 0.5 : 0.38),
      );
    }

    this.syncVehicleHandles(v, dt);
  }

  private resolveActiveConnectionForVehicle(
    v: ActiveTrafficVehicle,
    rawConn: LaneConnection,
    fromLane: TrafficLane,
  ): LaneConnection {
    if (!v.trailer || rawConn.turn === 'straight' || rawConn.isUTurn) {
      return rawConn;
    }
    const toLane = this.graph.laneById.get(rawConn.toLaneId);
    if (!toLane) return rawConn;
    return buildArticulatedWideTurnConnection(rawConn, fromLane, toLane, v.trailer.spec.length);
  }

  private advanceAlongLane(
    v: ActiveTrafficVehicle,
    lane: TrafficLane,
    dt: number,
    latVel: number = 0,
    overtakeSignal: 'none' | 'left' | 'right' = 'none',
    maxYawTiltRad: number = 0.38,
  ): void {
    // Check if vehicle wants to pull into an available nearby gas station or parking spot
    // (articulated semi-trucks skip tight parking spots and keep circulating on routes)
    if (
      !v.emergencyActive &&
      !v.trailer &&
      v.layer === 0 &&
      v.errandCooldown <= 0 &&
      !v.plannedConn &&
      v.state === 'cruising' &&
      v.speed > 0
    ) {
      const spot = this.findNearbyAvailableResource(v, lane);
      if (spot) {
        this.reservedSpotIds.add(spot.id);
        v.resourceSpot = spot;
        v.resourceSubStep = 0;
        v.state = 'entering_resource';
        v.reversingOut = false;
        v.turnSignal = this.computeSideTurnSignal(v.x, v.y, v.angle, spot.entryX, spot.entryY);
        return;
      }
    }

    // Ensure upcoming junction decision is up to date (one clean decision per intersection)
    this.updateJunctionDecision(v, lane);

    // Turn signal preview (~185 px before turn start, including while waiting to turn left, or overtake indicator)
    const isRoundaboutRing = Boolean(lane.roundabout);
    const wrapFwd = (toS: number, fromS: number): number => {
      if (!isRoundaboutRing) return toS - fromS;
      let d = (toS - fromS) % lane.totalLength;
      if (d < 0) d += lane.totalLength;
      return d;
    };

    if (overtakeSignal !== 'none') {
      v.turnSignal = overtakeSignal;
    } else if (v.plannedConn && wrapFwd(v.plannedConn.fromS, v.s) < 185 && v.plannedConn.turn !== 'straight') {
      v.turnSignal = v.plannedConn.turn;
    } else if (isRoundaboutRing && v.roundaboutEntryRoadId) {
      v.turnSignal = 'left';
    } else {
      v.turnSignal = 'none';
    }

    // Advance (or reverse-for-room) along current lane
    const ds = v.speed * dt;
    const prevS = v.s;
    let reachedPlannedConn = false;
    if (v.plannedConn && ds > 0) {
      if (isRoundaboutRing) {
        const distBefore = wrapFwd(v.plannedConn.fromS, prevS);
        reachedPlannedConn = distBefore <= ds + 0.001;
      } else {
        reachedPlannedConn = prevS + ds >= v.plannedConn.fromS;
      }
    }
    if (isRoundaboutRing) {
      let nextS = (prevS + ds) % lane.totalLength;
      if (nextS < 0) nextS += lane.totalLength;
      v.s = nextS;
      if (ds > 0) v.roundaboutTraveled += ds;
    } else {
      v.s = Math.max(2, prevS + ds);
    }

    // Trigger Bezier turn transition when reaching plannedConn.fromS
    if (v.plannedConn && reachedPlannedConn) {
      v.activeArc = this.resolveActiveConnectionForVehicle(v, v.plannedConn, lane);
      v.plannedConn = null;
      v.plannedJunction = null;
      v.plannedTurnDir = 'straight';
      v.arcDist = 0;
      v.lateralOffset = 0;
      v.targetLateralOffset = 0;
      v.state = 'turning_arc';
      v.clearedStopId = null;
      v.stopSignId = null;
      v.junctionWaitTimer = 0;
      v.narrowTurnWaitTimer = 0;
      this.advanceAlongArc(v, 0.001);
      return;
    }

    // Wrap closed roundabout rings seamlessly across totalLength -> 0 without treating seam as dead-end
    if (isRoundaboutRing) {
      if (prevS + ds >= lane.totalLength) {
        v.decidedJunctionId = null;
        v.clearedStopId = null;
      }
    } else if (ds >= 0 && v.s >= lane.totalLength - 4) {
      // Reached end of open lane without a planned connection — pick from end junction or wrap smoothly
      const endJunction = lane.junctions.find((j) => j.isEndOfLane);
      const rawEndConns = endJunction ? endJunction.connections : lane.connections.filter((c) => !c.isMidRoad);
      let filteredEndConns = rawEndConns.filter(
        (c) => !c.isUTurn && !isConnectionForbiddenBySigns(c, this.graph.laneById, v.spec.heavy),
      );
      if (filteredEndConns.length === 0) {
        // No legal way forward (every exit forbidden by signs, or a dead-end): turn back via the
        // opposite carriageway (last-resort U-turn) and continue, rather than stopping or breaking signs.
        const uturn = rawEndConns.find((c) => c.isUTurn);
        if (uturn) filteredEndConns = [uturn];
      }

      if (v.spec.emergencyCapable) {
        if (v.emergencyActive) {
          const targetStation = this.resolveEmergencyStation(v);
          if (targetStation && endJunction) {
            const routed = chooseEmergencyRoutingConnection({
              junction: endJunction,
              lane,
              laneById: this.graph.laneById,
              targetStation,
              isHeavy: v.spec.heavy,
            });
            if (routed.connection) {
              v.activeArc = routed.connection;
              v.plannedConn = null;
              v.plannedJunction = null;
              v.plannedTurnDir = 'straight';
              v.arcDist = 0;
              v.lateralOffset = 0;
              v.targetLateralOffset = 0;
              v.state = 'turning_arc';
              v.clearedStopId = null;
              v.junctionWaitTimer = 0;
              return;
            }
          }
        }
        filteredEndConns = this.filterConnectionsForEmergency(v, filteredEndConns);
      }

      if (filteredEndConns.length > 0) {
        const picked = endJunction
          ? chooseJunctionManeuver({
              junction:
                filteredEndConns.length === endJunction.connections.length
                  ? endJunction
                  : { ...endJunction, connections: filteredEndConns },
              isHeavy: v.spec.heavy,
              emergencyActive: v.emergencyActive,
              lane,
              laneById: this.graph.laneById,
            }).connection ?? pickRandom(filteredEndConns)
          : pickRandom(filteredEndConns);
        v.activeArc = this.resolveActiveConnectionForVehicle(v, picked, lane);
        v.plannedConn = null;
        v.plannedJunction = null;
        v.plannedTurnDir = 'straight';
        v.arcDist = 0;
        v.lateralOffset = 0;
        v.targetLateralOffset = 0;
        v.state = 'turning_arc';
        v.clearedStopId = null;
        v.junctionWaitTimer = 0;
        v.narrowTurnWaitTimer = 0;
        return;
      }
      // Fallback: gently wrap to start if isolated loop
      v.s = 4;
      v.clearedStopId = null;
      v.decidedJunctionId = null;
      v.plannedJunction = null;
      v.plannedConn = null;
      v.plannedTurnDir = 'straight';
    }

    const pose = sampleLaneAtS(lane, v.s);
    const right = vehicleRight(pose.angle);
    const nx = pose.x + right.x * v.lateralOffset;
    const ny = pose.y + right.y * v.lateralOffset;
    v.vx = (nx - v.x) / Math.max(dt, 0.001);
    v.vy = (ny - v.y) / Math.max(dt, 0.001);
    v.x = nx;
    v.y = ny;

    // Smooth steering angle interpolation including natural lane-change yaw while moving forward
    const yawTilt =
      Math.abs(latVel) > 1.5 && v.speed > 6
        ? clamp(Math.atan2(latVel, Math.max(22, v.speed)) * 0.9, -maxYawTiltRad, maxYawTiltRad)
        : 0;
    const desiredHeading = normalizeAngle(pose.angle + yawTilt);
    const dAng = angleDiff(desiredHeading, v.angle);
    const maxYawRate = v.trailer ? 4.2 : Math.abs(latVel) > 12 ? 7.8 : 6.5;
    v.angle = normalizeAngle(v.angle + clamp(dAng, -maxYawRate * dt, maxYawRate * dt));
  }

  private advanceAlongArc(v: ActiveTrafficVehicle, dt: number): void {
    const conn = v.activeArc;
    if (!conn) {
      v.state = 'cruising';
      return;
    }

    // Moderate cornering speed on left/right turns (gentler for articulated semi-trailers)
    const cornerCap =
      conn.turn === 'straight'
        ? (v.trailer ? 120 : 140)
        : v.emergencyActive
          ? 115
          : v.trailer
            ? 58
            : 74;
    if (v.speed > cornerCap) {
      v.speed = Math.max(cornerCap, v.speed - v.spec.decel * dt);
    }
    v.turnSignal = conn.turn === 'straight' ? 'none' : conn.turn;

    v.arcDist += v.speed * dt;

    // When climbing from ground (layer 0) onto a viaduct ramp (layer 1), promote depth/layer
    // midway across the ramp seam so the vehicle never renders briefly underneath the bridge deck
    if (v.layer === 0 && v.arcDist >= conn.arcLength * 0.4) {
      const targetLane = this.graph.laneById.get(conn.toLaneId);
      if (targetLane && targetLane.layer === 1) {
        v.layer = 1;
        this.syncBodyLayerMask(v);
      }
    }
    if (v.trailer && v.trailer.layer !== v.layer && v.arcDist >= conn.arcLength * 0.72) {
      v.trailer.layer = v.layer;
      this.syncBodyLayerMask(v);
    }

    if (v.arcDist >= conn.arcLength) {
      const prevLane = this.graph.laneById.get(conn.fromLaneId);
      const nextLane = this.graph.laneById.get(conn.toLaneId);
      v.activeArc = null;
      v.state = 'cruising';
      v.turnSignal = 'none';
      if (nextLane) {
        if (nextLane.roundabout && !prevLane?.roundabout) {
          v.roundaboutEntryRoadId = prevLane?.roadId ?? null;
          v.roundaboutTraveled = 0;
        } else if (!nextLane.roundabout) {
          v.roundaboutEntryRoadId = null;
          v.roundaboutTraveled = 0;
        }
        v.laneId = nextLane.id;
        v.s = conn.toS;
        v.decidedJunctionId = null;
        v.plannedJunction = null;
        v.plannedConn = null;
        v.plannedTurnDir = 'straight';
        v.junctionWaitTimer = 0;
        v.narrowTurnWaitTimer = 0;
        if (v.layer !== nextLane.layer || (v.trailer && v.trailer.layer !== nextLane.layer)) {
          v.layer = nextLane.layer;
          if (v.trailer) v.trailer.layer = nextLane.layer;
          this.syncBodyLayerMask(v);
        }
        const pose = sampleLaneAtS(nextLane, v.s);
        v.x = pose.x;
        v.y = pose.y;
        v.angle = pose.angle;
      }
      return;
    }

    // Interpolate along arc polyline
    const pts = conn.arc;
    let rem = v.arcDist;
    let nx = v.x;
    let ny = v.y;
    let targetAngle = v.angle;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 0.01) continue;
      if (rem <= segLen || i === pts.length - 2) {
        const t = clamp(rem / segLen, 0, 1);
        nx = a.x + (b.x - a.x) * t;
        ny = a.y + (b.y - a.y) * t;
        targetAngle = tangentToVehicleAngle((b.x - a.x) / segLen, (b.y - a.y) / segLen);
        break;
      }
      rem -= segLen;
    }

    v.vx = (nx - v.x) / Math.max(dt, 0.001);
    v.vy = (ny - v.y) / Math.max(dt, 0.001);
    v.x = nx;
    v.y = ny;
    const dAng = angleDiff(targetAngle, v.angle);
    const maxArcYaw = v.trailer ? 4.0 : 6.5;
    v.angle = normalizeAngle(v.angle + clamp(dAng, -maxArcYaw * dt, maxArcYaw * dt));
  }

  // --------------------------------------------------------------------------
  // Resource Visit Behavior (Gas Stations, Supermarkets, Parking Lots)
  // --------------------------------------------------------------------------

  private findNearbyAvailableResource(v: ActiveTrafficVehicle, lane: TrafficLane): TrafficResourceSpot | null {
    for (const spot of this.graph.resources) {
      if (spot.attachLaneId !== lane.id) continue;
      if (this.reservedSpotIds.has(spot.id)) continue;

      // Vehicle-type compatibility checks
      if (spot.heavyOnly && !v.spec.heavy) continue;
      if (spot.lightOnly && v.spec.heavy) continue;
      if (spot.preferredKind && spot.preferredKind !== v.kind) {
        // Reserve ambulance hospital bay for ambulances and police patrol bay for police
        continue;
      }

      const ahead = spot.attachS - v.s;
      if (ahead >= 12 && ahead <= 135) {
        // Gas stations & emergency bays remain active 24/7; supermarket parking slows down late at night
        const isLateNight =
          this.currentDensityProfile.hourOfDay < 6.5 || this.currentDensityProfile.hourOfDay >= 22.0;
        const baseChance =
          spot.kind === 'gas_station' || spot.preferredKind === v.kind
            ? isLateNight
              ? 0.44
              : 0.52
            : isLateNight
              ? 0.1
              : 0.36;
        const chance = spot.hasParkingSignBoost ? Math.min(0.85, baseChance * 1.65) : baseChance;
        if (Math.random() < chance) {
          return spot;
        }
        v.errandCooldown = 8; // brief retry cooldown so we don't roll every frame
        return null;
      }
    }
    return null;
  }

  private updateResourceBehavior(
    v: ActiveTrafficVehicle,
    dt: number,
    playerRig: PlayerRigTelemetry,
  ): void {
    const spot = v.resourceSpot;
    if (!spot) {
      v.state = 'cruising';
      return;
    }

    // Pause gently if player rig is blocking the gas lane or parking bay right in front of us
    const gapInfo = this.measureForwardClearance(v, playerRig);
    const playerBlocking = gapInfo.isPlayer && gapInfo.gap < 52 && v.state !== 'using_resource';

    if (v.state === 'entering_resource') {
      const tx = v.resourceSubStep === 0 ? spot.entryX : spot.stopX;
      const ty = v.resourceSubStep === 0 ? spot.entryY : spot.stopY;
      const dx = tx - v.x;
      const dy = ty - v.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 10) {
        if (v.resourceSubStep === 0) {
          v.resourceSubStep = 1;
        } else {
          v.x = spot.stopX;
          v.y = spot.stopY;
          v.angle = spot.stopAngle;
          v.speed = 0;
          v.vx = 0;
          v.vy = 0;
          v.braking = false;
          v.turnSignal = 'none';
          v.state = 'using_resource';
          v.resourceWaitTimer =
            spot.kind === 'gas_station' ? 5.2 + Math.random() * 3.8 : 8.5 + Math.random() * 7.5;
        }
        return;
      }

      const desiredSpd = playerBlocking ? 0 : clamp(dist * 1.15, 18, 56);
      v.speed += clamp(desiredSpd - v.speed, -v.spec.decel * dt, v.spec.accel * 0.7 * dt);
      v.braking = playerBlocking || desiredSpd < v.speed - 4;
      const dirAngle = tangentToVehicleAngle(dx / dist, dy / dist);
      v.angle = normalizeAngle(v.angle + clamp(angleDiff(dirAngle, v.angle), -5.0 * dt, 5.0 * dt));
      const move = Math.min(dist, v.speed * dt);
      const nx = v.x + (dx / dist) * move;
      const ny = v.y + (dy / dist) * move;
      v.vx = (nx - v.x) / dt;
      v.vy = (ny - v.y) / dt;
      v.x = nx;
      v.y = ny;
      return;
    }

    if (v.state === 'using_resource') {
      v.speed = 0;
      v.vx = 0;
      v.vy = 0;
      v.braking = false;
      v.turnSignal = 'none';
      v.resourceWaitTimer -= dt;
      if (v.resourceWaitTimer <= 0) {
        v.state = 'exiting_resource';
        v.resourceSubStep = 0;
        v.reversingOut = !spot.driveThrough;
        v.turnSignal = 'right';
      }
      return;
    }

    // exiting_resource: step 0 -> exit waypoint (reversing out if parking bay), step 1 -> rejoin road lane
    const rejoinLane = this.graph.laneById.get(spot.rejoinLaneId);
    const rejoinPose = rejoinLane ? sampleLaneAtS(rejoinLane, spot.rejoinS) : null;
    const tx = v.resourceSubStep === 0 ? spot.exitX : (rejoinPose?.x ?? spot.exitX);
    const ty = v.resourceSubStep === 0 ? spot.exitY : (rejoinPose?.y ?? spot.exitY);
    const dx = tx - v.x;
    const dy = ty - v.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 14) {
      if (v.resourceSubStep === 0 && rejoinPose) {
        v.resourceSubStep = 1;
        v.reversingOut = false;
      } else {
        this.reservedSpotIds.delete(spot.id);
        v.resourceSpot = null;
        v.reversingOut = false;
        v.state = 'cruising';
        v.turnSignal = 'none';
        v.errandCooldown = 36 + Math.random() * 44;
        if (rejoinLane) {
          v.laneId = rejoinLane.id;
          v.s = spot.rejoinS;
          v.decidedJunctionId = null;
          v.plannedJunction = null;
          v.plannedConn = null;
          v.plannedTurnDir = 'straight';
          v.junctionWaitTimer = 0;
        }
      }
      return;
    }

    const backing = v.resourceSubStep === 0 && v.reversingOut;
    const desiredSpd = playerBlocking ? 0 : backing ? 28 : clamp(dist * 1.1, 24, 58);
    v.speed += clamp(desiredSpd - v.speed, -v.spec.decel * dt, v.spec.accel * 0.7 * dt);
    v.braking = playerBlocking;

    const travelAngle = tangentToVehicleAngle(dx / dist, dy / dist);
    const targetHeading = backing ? normalizeAngle(travelAngle + Math.PI) : travelAngle;
    v.angle = normalizeAngle(v.angle + clamp(angleDiff(targetHeading, v.angle), -4.5 * dt, 4.5 * dt));

    const move = Math.min(dist, v.speed * dt);
    const nx = v.x + (dx / dist) * move;
    const ny = v.y + (dy / dist) * move;
    v.vx = (nx - v.x) / dt;
    v.vy = (ny - v.y) / dt;
    v.x = nx;
    v.y = ny;
  }

  // --------------------------------------------------------------------------
  // Sensors, Connections & Horns
  // --------------------------------------------------------------------------

  private getEmergencyKind(kind: TrafficVehicleKind): EmergencySirenKind {
    if (kind === 'ambulance') return 'ambulance';
    if (kind === 'fire_truck') return 'fire_truck';
    return 'police';
  }

  private resolveEmergencyStation(v: ActiveTrafficVehicle): TrafficEmergencyStation | null {
    if (!v.spec.emergencyCapable || this.graph.emergencyStations.length === 0) return null;
    if (v.emergencyTargetStationId) {
      const existing = this.graph.emergencyStations.find(
        (s) => s.id === v.emergencyTargetStationId,
      );
      if (existing) return existing;
    }
    const emKind = this.getEmergencyKind(v.kind);
    return getNearestEmergencyStation(this.graph.emergencyStations, emKind, v.x, v.y);
  }

  private isConnectionEnteringSparseBiome(conn: LaneConnection): boolean {
    const destLane = this.graph.laneById.get(conn.toLaneId);
    if (!destLane) return false;
    if (isSparseTrafficSurface(destLane.surface)) return true;
    const probeS = Math.min(destLane.totalLength, conn.toS + 140);
    const pt = sampleLaneAtS(destLane, probeS);
    return this.isPointInSparseBiome(pt.x, pt.y, destLane.surface);
  }

  private isPointAllowedForEmergencyPatrol(
    v: ActiveTrafficVehicle,
    x: number,
    y: number,
    surface?: RoadSurface,
  ): boolean {
    if (this.isPointInSparseBiome(x, y, surface)) return false;
    const emKind = this.getEmergencyKind(v.kind);
    if (this.graph.emergencyStations.length === 0) return true;
    if (isWithinEmergencyPatrolZone(this.graph.emergencyStations, emKind, x, y, EMERGENCY_PATROL_RADIUS_PX)) {
      return true;
    }
    // If vehicle has already drifted outside patrol zone, allow moves that bring it closer to its nearest station
    const station = this.resolveEmergencyStation(v);
    if (!station) return true;
    const curD2 = (v.x - station.x) ** 2 + (v.y - station.y) ** 2;
    const nextD2 = (x - station.x) ** 2 + (y - station.y) ** 2;
    return nextD2 < curD2;
  }

  private filterConnectionsForEmergency(
    v: ActiveTrafficVehicle,
    conns: LaneConnection[],
  ): LaneConnection[] {
    const inZone = conns.filter((c) => {
      const destLane = this.graph.laneById.get(c.toLaneId);
      if (!destLane) return false;
      const probeS = Math.min(destLane.totalLength, c.toS + 140);
      const pt = sampleLaneAtS(destLane, probeS);
      return this.isPointAllowedForEmergencyPatrol(v, pt.x, pt.y, destLane.surface);
    });
    if (inZone.length > 0) return inZone;
    const nonSparse = conns.filter((c) => !this.isConnectionEnteringSparseBiome(c));
    return nonSparse.length > 0 ? nonSparse : conns;
  }

  /**
   * Decides ONCE per upcoming intersection whether this vehicle goes straight,
   * turns left, or turns right — respecting ALL traffic signs, patrol zones,
   * and routing urgent emergency units back to their Hospital / Police Station.
   */
  private updateJunctionDecision(v: ActiveTrafficVehicle, lane: TrafficLane): void {
    const isRoundaboutRing = Boolean(lane.roundabout);
    const wrapFwd = (toS: number, fromS: number): number => {
      if (!isRoundaboutRing) return toS - fromS;
      let d = (toS - fromS) % lane.totalLength;
      if (d < 0) d += lane.totalLength;
      return d;
    };

    // Clear passed straight-through junction so the next junction ahead can be planned
    if (v.plannedJunction && !v.plannedConn) {
      const passedDelta = isRoundaboutRing
        ? wrapFwd(v.s, v.plannedJunction.entryS)
        : v.s - v.plannedJunction.entryS;
      if (passedDelta > 75 && (!isRoundaboutRing || passedDelta < lane.totalLength * 0.5)) {
        v.plannedJunction = null;
        v.plannedTurnDir = 'straight';
        v.junctionWaitTimer = 0;
      }
    }

    // If we already have an active upcoming junction decision, keep it locked!
    if (v.plannedJunction) return;

    // On closed roundabout rings, scan junctions in wraparound forward order from v.s
    let orderedJunctions: JunctionGroup[] = lane.junctions;
    if (isRoundaboutRing && lane.junctions.length > 1) {
      orderedJunctions = [...lane.junctions].sort(
        (a, b) => wrapFwd(a.entryS, v.s) - wrapFwd(b.entryS, v.s),
      );
    }

    for (const j of orderedJunctions) {
      if (j.id === v.decidedJunctionId) continue;
      let distAhead: number;
      if (isRoundaboutRing) {
        const fwd = wrapFwd(j.entryS, v.s);
        distAhead = fwd > lane.totalLength - 12 ? fwd - lane.totalLength : fwd;
      } else {
        distAhead = j.entryS - v.s;
      }
      if (distAhead < -12) continue;
      if (distAhead > 340) {
        if (!isRoundaboutRing) break;
        continue;
      }

      // 1. Urgent emergency vehicle actively returning to Hospital / Police / Fire Station
      if (v.spec.emergencyCapable && v.emergencyActive) {
        const targetStation = this.resolveEmergencyStation(v);
        if (targetStation) {
          const routed = chooseEmergencyRoutingConnection({
            junction: j,
            lane,
            laneById: this.graph.laneById,
            targetStation,
            isHeavy: v.spec.heavy,
          });
          v.decidedJunctionId = j.id;
          v.plannedJunction = j;
          v.plannedTurnDir = routed.direction;
          v.plannedConn = routed.connection;
          v.junctionWaitTimer = 0;
          return;
        }
      }

      // 1b. Dedicated roundabout circulation & multi-exit planning (avoids unintended immediate U-turn
      //     back onto entry road on 1st loop while forcing legal exit before completing a full lap)
      if (isRoundaboutRing) {
        const signFiltered = filterJunctionForSigns(j, v.spec.heavy, lane, this.graph.laneById);
        let legalExits = signFiltered.connections.filter((c) => !c.isUTurn);
        if (v.spec.emergencyCapable) {
          const zoneExits = this.filterConnectionsForEmergency(v, legalExits);
          if (zoneExits.length > 0) legalExits = zoneExits;
        }

        const otherExitsCount = lane.junctions.filter((otherJ) => {
          if (otherJ.id === j.id) return false;
          return otherJ.connections.some((c) => {
            const dest = this.graph.laneById.get(c.toLaneId);
            return (
              dest &&
              dest.roadId !== v.roundaboutEntryRoadId &&
              !isConnectionForbiddenBySigns(c, this.graph.laneById, v.spec.heavy)
            );
          });
        }).length;

        const pickedExit = legalExits[0] ?? null;
        if (pickedExit) {
          const dest = this.graph.laneById.get(pickedExit.toLaneId);
          const isBackToEntry =
            v.roundaboutEntryRoadId !== null && dest?.roadId === v.roundaboutEntryRoadId;
          const forcedFullLapExit = v.roundaboutTraveled >= lane.totalLength * 0.65;

          // Skip exiting onto the road we just entered unless we've nearly completed a full lap or no other exits exist
          const shouldTakeExit =
            isBackToEntry && !forcedFullLapExit && otherExitsCount > 0
              ? false
              : forcedFullLapExit || otherExitsCount === 0
                ? true
                : Math.random() < 0.48;

          if (shouldTakeExit) {
            v.decidedJunctionId = j.id;
            v.plannedJunction = j;
            v.plannedTurnDir = pickedExit.turn;
            v.plannedConn = pickedExit;
            v.junctionWaitTimer = 0;
            return;
          }
        }

        v.decidedJunctionId = j.id;
        v.plannedJunction = j;
        v.plannedTurnDir = 'straight';
        v.plannedConn = null;
        v.junctionWaitTimer = 0;
        return;
      }

      // 2. Normal patrolling police, ambulance & fire truck stay within their station patrol zone
      let evalJunction = j;
      if (v.spec.emergencyCapable && (j.connections.length > 0 || j.canContinueStraight)) {
        const signFiltered = filterJunctionForSigns(j, v.spec.heavy, lane, this.graph.laneById);
        const zoneConns = this.filterConnectionsForEmergency(v, signFiltered.connections);
        const straightAheadPose = sampleLaneAtS(lane, Math.min(lane.totalLength, j.entryS + 180));
        const straightSafe =
          signFiltered.canContinueStraight &&
          !isStraightContinuationForbiddenBySigns(lane, j, v.spec.heavy) &&
          this.isPointAllowedForEmergencyPatrol(
            v,
            straightAheadPose.x,
            straightAheadPose.y,
            lane.surface,
          );
        if (zoneConns.length > 0 || straightSafe) {
          evalJunction = {
            ...j,
            canContinueStraight: straightSafe,
            connections: zoneConns,
          };
        }
      }

      const decision = chooseJunctionManeuver({
        junction: evalJunction,
        isHeavy: v.spec.heavy,
        emergencyActive: v.emergencyActive,
        lane,
        laneById: this.graph.laneById,
      });
      v.decidedJunctionId = j.id;
      v.plannedJunction = j;
      v.plannedTurnDir = decision.direction;
      v.plannedConn = decision.connection;
      v.junctionWaitTimer = 0;
      return;
    }
  }

  private checkIntersectionRightOfWay(
    v: ActiveTrafficVehicle,
    lane: TrafficLane,
    junction: JunctionGroup,
    lightState: 'green' | 'yellow' | 'red' | null,
    playerRig: PlayerRigTelemetry,
  ) {
    const lanePose = sampleLaneAtS(lane, v.s);
    const others: JunctionOtherVehicle[] = [];
    const maxR = junction.roundabout ? junction.roundabout.outerR + 120 : 310;
    const maxR2 = maxR * maxR;

    for (const o of this.vehicles) {
      if (o.id === v.id || o.layer !== v.layer) continue;
      const dx = o.x - junction.centerX;
      const dy = o.y - junction.centerY;
      if (dx * dx + dy * dy <= maxR2) {
        others.push({
          id: String(o.id),
          x: o.x,
          y: o.y,
          angle: o.angle,
          speed: o.speed,
          width: o.spec.width,
          length: o.spec.length,
          emergencyActive: o.emergencyActive,
          inJunctionArc: o.state === 'turning_arc',
        });
      }
      if (o.trailer && o.trailer.layer === v.layer) {
        const tdx = o.trailer.x - junction.centerX;
        const tdy = o.trailer.y - junction.centerY;
        if (tdx * tdx + tdy * tdy <= maxR2) {
          others.push({
            id: `${o.id}_tr`,
            x: o.trailer.x,
            y: o.trailer.y,
            angle: o.trailer.angle,
            speed: o.speed,
            width: o.trailer.spec.width,
            length: o.trailer.spec.length,
            inJunctionArc: o.state === 'turning_arc',
          });
        }
      }
    }

    if (playerRig.layer === v.layer) {
      const pSpeed = Math.hypot(playerRig.vx, playerRig.vy);
      if ((playerRig.x - junction.centerX) ** 2 + (playerRig.y - junction.centerY) ** 2 <= maxR2) {
        others.push({
          id: 'player_truck',
          x: playerRig.x,
          y: playerRig.y,
          angle: playerRig.angle,
          speed: pSpeed,
          width: playerRig.width,
          length: playerRig.length,
          isPlayer: true,
        });
      }
      if (
        playerRig.trailer &&
        (playerRig.trailer.x - junction.centerX) ** 2 + (playerRig.trailer.y - junction.centerY) ** 2 <= maxR2
      ) {
        others.push({
          id: 'player_trailer',
          x: playerRig.trailer.x,
          y: playerRig.trailer.y,
          angle: playerRig.trailer.angle,
          speed: pSpeed,
          width: playerRig.trailer.width,
          length: playerRig.trailer.length,
          isPlayer: true,
        });
      }
      if (
        playerRig.pupTrailer &&
        (playerRig.pupTrailer.x - junction.centerX) ** 2 + (playerRig.pupTrailer.y - junction.centerY) ** 2 <= maxR2
      ) {
        others.push({
          id: 'player_pup',
          x: playerRig.pupTrailer.x,
          y: playerRig.pupTrailer.y,
          angle: playerRig.pupTrailer.angle,
          speed: pSpeed,
          width: playerRig.pupTrailer.width,
          length: playerRig.pupTrailer.length,
          isPlayer: true,
        });
      }
    }

    return evaluateIntersectionRightOfWay({
      x: v.x,
      y: v.y,
      laneAngle: lanePose.angle,
      halfLength: v.spec.length * 0.5,
      currentS: v.s,
      junction,
      chosenTurn: v.plannedTurnDir,
      plannedConn: v.plannedConn,
      emergencyActive: v.emergencyActive,
      lightState,
      waitTimerSec: v.junctionWaitTimer,
      others,
    });
  }

  private checkApproachingEmergency(v: ActiveTrafficVehicle): boolean {
    for (const other of this.vehicles) {
      if (other.id === v.id || !other.emergencyActive || other.layer !== v.layer) continue;
      const dx = v.x - other.x;
      const dy = v.y - other.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 420 * 420) continue;

      const emFwd = vehicleForward(other.angle);
      const alongEm = dx * emFwd.x + dy * emFwd.y;
      // Stay pulled over from well ahead until the urgent vehicle has cleanly cleared past us (-85 px)
      if (alongEm > -85 && alongEm < 390) {
        const emRight = vehicleRight(other.angle);
        const lat = Math.abs(dx * emRight.x + dy * emRight.y);
        if (lat < 135) return true;
      }
    }
    return false;
  }

  private collectClearanceObstacles(
    v: ActiveTrafficVehicle,
    playerRig: PlayerRigTelemetry,
  ): ArticulatedTurnClearanceObstacle[] {
    const out: ArticulatedTurnClearanceObstacle[] = [];
    for (const o of this.vehicles) {
      if (o.id === v.id || o.layer !== v.layer) continue;
      const dx = o.x - v.x;
      const dy = o.y - v.y;
      if (dx * dx + dy * dy <= 340 * 340) {
        out.push({
          x: o.x,
          y: o.y,
          angle: o.angle,
          width: o.spec.width,
          length: o.spec.length,
          speed: o.speed,
        });
      }
    }
    if (playerRig.layer === v.layer) {
      const pSpeed = Math.hypot(playerRig.vx, playerRig.vy);
      if ((playerRig.x - v.x) ** 2 + (playerRig.y - v.y) ** 2 <= 360 * 360) {
        out.push({
          x: playerRig.x,
          y: playerRig.y,
          angle: playerRig.angle,
          width: playerRig.width,
          length: playerRig.length,
          speed: pSpeed,
        });
      }
    }
    return out;
  }

  private collectNearbyObstacles(
    v: ActiveTrafficVehicle,
    playerRig: PlayerRigTelemetry,
  ): EmergencyOvertakeObstacle[] {
    const obstacles: EmergencyOvertakeObstacle[] = [];

    for (const o of this.vehicles) {
      if (o.id === v.id || o.layer !== v.layer) continue;
      const dx = o.x - v.x;
      const dy = o.y - v.y;
      if (dx * dx + dy * dy <= 420 * 420) {
        obstacles.push({
          x: o.x,
          y: o.y,
          angle: o.angle,
          width: o.spec.width,
          length: o.spec.length,
          speed: o.speed,
        });
      }
      if (o.trailer && o.trailer.layer === v.layer) {
        const tdx = o.trailer.x - v.x;
        const tdy = o.trailer.y - v.y;
        if (tdx * tdx + tdy * tdy <= 460 * 460) {
          obstacles.push({
            x: o.trailer.x,
            y: o.trailer.y,
            angle: o.trailer.angle,
            width: o.trailer.spec.width,
            length: o.trailer.spec.length,
            speed: o.speed,
          });
        }
      }
    }

    if (playerRig.layer === v.layer) {
      const pSpeed = Math.hypot(playerRig.vx, playerRig.vy);
      if ((playerRig.x - v.x) ** 2 + (playerRig.y - v.y) ** 2 < 420 * 420) {
        obstacles.push({
          x: playerRig.x,
          y: playerRig.y,
          angle: playerRig.angle,
          width: playerRig.width,
          length: playerRig.length,
          speed: pSpeed,
          isPlayer: true,
        });
      }
      if (playerRig.trailer && (playerRig.trailer.x - v.x) ** 2 + (playerRig.trailer.y - v.y) ** 2 < 450 * 450) {
        obstacles.push({
          x: playerRig.trailer.x,
          y: playerRig.trailer.y,
          angle: playerRig.trailer.angle,
          width: playerRig.trailer.width,
          length: playerRig.trailer.length,
          speed: pSpeed,
          isPlayer: true,
        });
      }
      if (playerRig.pupTrailer && (playerRig.pupTrailer.x - v.x) ** 2 + (playerRig.pupTrailer.y - v.y) ** 2 < 450 * 450) {
        obstacles.push({
          x: playerRig.pupTrailer.x,
          y: playerRig.pupTrailer.y,
          angle: playerRig.pupTrailer.angle,
          width: playerRig.pupTrailer.width,
          length: playerRig.pupTrailer.length,
          speed: pSpeed,
          isPlayer: true,
        });
      }
    }

    return obstacles;
  }

  private planEmergencyOvertake(
    v: ActiveTrafficVehicle,
    lane: TrafficLane,
    playerRig: PlayerRigTelemetry,
  ): EmergencyOvertakeDecision {
    // Merge cleanly back before entering a sharp left/right intersection turn arc
    if (v.plannedConn && v.plannedConn.turn !== 'straight' && v.plannedConn.fromS - v.s < 85) {
      return {
        active: false,
        targetLateralOffset: 0,
        oncomingBlocked: false,
        passSpeedCap: null,
        turnSignal: v.lateralOffset < -6 ? 'right' : 'none',
      };
    }

    const lanePose = sampleLaneAtS(lane, v.s);
    const obstacles = this.collectNearbyObstacles(v, playerRig);

    return evaluateEmergencyOvertake({
      x: v.x,
      y: v.y,
      laneAngle: lanePose.angle,
      width: v.spec.width,
      length: v.spec.length,
      emergencySpeed: v.spec.emergencySpeed,
      currentLateralOffset: v.lateralOffset,
      roadWidth: lanePose.w,
      obstacles,
    });
  }

  private planTrafficOvertake(
    v: ActiveTrafficVehicle,
    lane: TrafficLane,
    playerRig: PlayerRigTelemetry,
  ): TrafficOvertakeDecision {
    const obstacles = this.collectNearbyObstacles(v, playerRig);
    return evaluateTrafficOvertake({
      x: v.x,
      y: v.y,
      lane,
      currentS: v.s,
      egoWidth: v.spec.width,
      egoLength: v.spec.length,
      egoCruiseSpeed: Math.min(v.spec.cruiseSpeed, lane.speedLimitPxS),
      currentLateralOffset: v.lateralOffset,
      blockedSec: v.trafficBlockedTimer,
      alreadyOvertaking: v.state === 'overtaking_traffic',
      plannedConn: v.plannedConn,
      isHeavy: v.spec.heavy,
      clearedStopId: v.clearedStopId,
      obstacles,
      getLightState: (group) => {
        const st = this.worldObjects.lightState(group);
        return st.green ? 'green' : st.amber ? 'yellow' : 'red';
      },
    });
  }

  private measureForwardClearance(
    v: ActiveTrafficVehicle,
    playerRig: PlayerRigTelemetry,
    plannedPassLatShift: number = 0,
    laneAngleOverride?: number,
  ): { gap: number; leadSpeed: number; isPlayer: boolean } {
    const refAngle = laneAngleOverride !== undefined ? laneAngleOverride : v.angle;
    const fwd = vehicleForward(refAngle);
    const right = vehicleRight(refAngle);
    const myHalfL = v.spec.length * 0.5;
    const myHalfW = v.spec.width * 0.5;
    const activelyPassing = plannedPassLatShift < -3;
    const isOvertakingMode =
      v.state === 'overtaking_emergency' ||
      v.state === 'overtaking_traffic' ||
      activelyPassing;

    let minGap = Infinity;
    let leadSpeed = 200;
    let isPlayer = false;
    const myLane = this.graph.laneById.get(v.laneId);
    const onRing = Boolean(myLane?.roundabout && v.state !== 'turning_arc');

    // 1. Check other AI vehicles on the same layer
    for (const o of this.vehicles) {
      if (o.id === v.id || o.layer !== v.layer) continue;

      // On curved roundabout rings, linear chord lateral checks miss cars curving ~45-90deg ahead;
      // measure true circular arc distance along the same ring lane.
      if (onRing && o.laneId === v.laneId && myLane && o.state !== 'turning_arc') {
        let arcDist = (o.s - v.s) % myLane.totalLength;
        if (arcDist < 0) arcDist += myLane.totalLength;
        if (arcDist > 0 && arcDist <= 220) {
          const arcGap = Math.max(0, arcDist - myHalfL - o.spec.length * 0.5);
          if (arcGap < minGap) {
            minGap = arcGap;
            leadSpeed = Math.max(0, o.speed);
            isPlayer = false;
          }
          continue;
        }
      }

      const rx = o.x - v.x;
      const ry = o.y - v.y;
      const along = rx * fwd.x + ry * fwd.y;
      if (along <= 0 || along > 240) continue;

      const rawLat = rx * right.x + ry * right.y;
      const lat = Math.abs(rawLat);
      const halfSpan = isOvertakingMode
        ? myHalfW + o.spec.width * 0.5 + 2
        : myHalfW + o.spec.width * 0.52 + 4;
      const gap = Math.max(0, along - myHalfL - o.spec.length * 0.5);

      if (activelyPassing) {
        const shiftedLat = Math.abs(rawLat - plannedPassLatShift);
        if (shiftedLat > myHalfW + o.spec.width * 0.5 + 2) continue;
      } else if (lat > halfSpan) {
        continue;
      }

      // Ignore oncoming vehicles neatly separated in opposite lane unless overlapping laterally
      const headingDot =
        fwd.x * Math.sin(o.angle) + fwd.y * -Math.cos(o.angle);
      if (headingDot < -0.55 && (activelyPassing ? Math.abs(rawLat - plannedPassLatShift) : lat) > myHalfW + o.spec.width * 0.35) {
        continue;
      }

      if (gap < minGap) {
        minGap = gap;
        leadSpeed = Math.max(0, o.speed * Math.max(0, headingDot));
        isPlayer = false;
      }

      // Check coupled AI semi-trailer hull points so following cars stop behind the trailer bumper
      if (o.trailer && o.trailer.layer === v.layer) {
        const tr = o.trailer;
        const tfwd = vehicleForward(tr.angle);
        const thalfL = tr.spec.length * 0.5;
        const trRad = isOvertakingMode ? tr.spec.width * 0.5 : tr.spec.width * 0.52;
        const trMargin = isOvertakingMode ? 2 : 5;
        const tHeadingDot = fwd.x * tfwd.x + fwd.y * tfwd.y;
        for (let k = 0; k < 3; k++) {
          const frac = -0.68 + 0.68 * k;
          const cx = tr.x + tfwd.x * thalfL * frac;
          const cy = tr.y + tfwd.y * thalfL * frac;
          const trx = cx - v.x;
          const try_ = cy - v.y;
          const talong = trx * fwd.x + try_ * fwd.y;
          if (talong <= 0 || talong > 260) continue;
          const trawLat = trx * right.x + try_ * right.y;
          const tlat = Math.abs(trawLat);
          const tgap = Math.max(0, talong - myHalfL - trRad);
          if (activelyPassing) {
            const shiftedLat = Math.abs(trawLat - plannedPassLatShift);
            if (shiftedLat > myHalfW + trRad + 2) continue;
          } else if (tlat > myHalfW + trRad + trMargin) {
            continue;
          }
          if (tHeadingDot < -0.55 && (activelyPassing ? Math.abs(trawLat - plannedPassLatShift) : tlat) > myHalfW + trRad * 0.7) {
            continue;
          }
          if (tgap < minGap) {
            minGap = tgap;
            leadSpeed = Math.max(0, o.speed * Math.max(0, tHeadingDot));
            isPlayer = false;
          }
        }
      }
    }

    // 2. Check player tractor + trailer + pup segments on the same layer
    if (playerRig.layer === v.layer) {
      const checkPlayerSeg = (sx: number, sy: number, sAng: number, sw: number, sl: number) => {
        const sfwd = vehicleForward(sAng);
        const halfL = sl * 0.5;
        const sampleCount = sl > 95 ? 3 : 2;
        const r = isOvertakingMode ? sw * 0.5 : sw * 0.55;
        const segMargin = isOvertakingMode ? 2 : 5;
        for (let k = 0; k < sampleCount; k++) {
          const frac = -0.68 + (1.36 * k) / (sampleCount - 1);
          const cx = sx + sfwd.x * halfL * frac;
          const cy = sy + sfwd.y * halfL * frac;
          const rx = cx - v.x;
          const ry = cy - v.y;
          const along = rx * fwd.x + ry * fwd.y;
          if (along <= 0 || along > 260) continue;
          const rawLat = rx * right.x + ry * right.y;
          const lat = Math.abs(rawLat);
          const gap = Math.max(0, along - myHalfL - r);

          if (activelyPassing) {
            const shiftedLat = Math.abs(rawLat - plannedPassLatShift);
            if (shiftedLat > myHalfW + r + 2) continue;
          } else if (lat > myHalfW + r + segMargin) {
            continue;
          }

          if (gap < minGap) {
            minGap = gap;
            const projPlayerSpeed = playerRig.vx * fwd.x + playerRig.vy * fwd.y;
            leadSpeed = Math.max(0, projPlayerSpeed);
            isPlayer = true;
          }
        }
      };

      checkPlayerSeg(
        playerRig.x,
        playerRig.y,
        playerRig.angle,
        playerRig.width,
        playerRig.length,
      );
      if (playerRig.trailer) {
        checkPlayerSeg(
          playerRig.trailer.x,
          playerRig.trailer.y,
          playerRig.trailer.angle,
          playerRig.trailer.width,
          playerRig.trailer.length,
        );
      }
      if (playerRig.pupTrailer) {
        checkPlayerSeg(
          playerRig.pupTrailer.x,
          playerRig.pupTrailer.y,
          playerRig.pupTrailer.angle,
          playerRig.pupTrailer.width,
          playerRig.pupTrailer.length,
        );
      }
    }

    return { gap: minGap, leadSpeed, isPlayer };
  }

  private measureRearClearance(
    v: ActiveTrafficVehicle,
    playerRig: PlayerRigTelemetry,
    laneAngle: number,
  ): number {
    const fwd = vehicleForward(laneAngle);
    const right = vehicleRight(laneAngle);
    const myHalfL = v.spec.length * 0.5;
    const myHalfW = v.spec.width * 0.5;
    let minRearGap = Infinity;

    for (const o of this.vehicles) {
      if (o.id === v.id || o.layer !== v.layer) continue;
      const rx = o.x - v.x;
      const ry = o.y - v.y;
      const along = rx * fwd.x + ry * fwd.y;
      if (along < 0 && along >= -150) {
        const lat = Math.abs(rx * right.x + ry * right.y);
        if (lat <= myHalfW + o.spec.width * 0.5 + 3) {
          const gap = Math.max(0, -along - myHalfL - o.spec.length * 0.5);
          if (gap < minRearGap) minRearGap = gap;
        }
      }
      if (o.trailer && o.trailer.layer === v.layer) {
        const tr = o.trailer;
        const tfwd = vehicleForward(tr.angle);
        const thalfL = tr.spec.length * 0.5;
        const trRad = tr.spec.width * 0.5;
        for (let k = 0; k < 3; k++) {
          const frac = -0.68 + 0.68 * k;
          const cx = tr.x + tfwd.x * thalfL * frac;
          const cy = tr.y + tfwd.y * thalfL * frac;
          const trx = cx - v.x;
          const try_ = cy - v.y;
          const talong = trx * fwd.x + try_ * fwd.y;
          if (talong < 0 && talong >= -160) {
            const tlat = Math.abs(trx * right.x + try_ * right.y);
            if (tlat <= myHalfW + trRad + 3) {
              const tgap = Math.max(0, -talong - myHalfL - trRad);
              if (tgap < minRearGap) minRearGap = tgap;
            }
          }
        }
      }
    }

    if (playerRig.layer === v.layer) {
      const checkPlayerRear = (sx: number, sy: number, sAng: number, sw: number, sl: number) => {
        const sfwd = vehicleForward(sAng);
        const halfL = sl * 0.5;
        const sampleCount = sl > 95 ? 3 : 2;
        const r = sw * 0.52;
        for (let k = 0; k < sampleCount; k++) {
          const frac = -0.68 + (1.36 * k) / (sampleCount - 1);
          const cx = sx + sfwd.x * halfL * frac;
          const cy = sy + sfwd.y * halfL * frac;
          const rx = cx - v.x;
          const ry = cy - v.y;
          const along = rx * fwd.x + ry * fwd.y;
          if (along >= 0 || along < -160) continue;
          const lat = Math.abs(rx * right.x + ry * right.y);
          if (lat > myHalfW + r + 3) continue;
          const gap = Math.max(0, -along - myHalfL - r);
          if (gap < minRearGap) minRearGap = gap;
        }
      };
      checkPlayerRear(playerRig.x, playerRig.y, playerRig.angle, playerRig.width, playerRig.length);
      if (playerRig.trailer) {
        checkPlayerRear(
          playerRig.trailer.x,
          playerRig.trailer.y,
          playerRig.trailer.angle,
          playerRig.trailer.width,
          playerRig.trailer.length,
        );
      }
      if (playerRig.pupTrailer) {
        checkPlayerRear(
          playerRig.pupTrailer.x,
          playerRig.pupTrailer.y,
          playerRig.pupTrailer.angle,
          playerRig.pupTrailer.width,
          playerRig.pupTrailer.length,
        );
      }
    }

    return minRearGap;
  }

  private speedForStopDistance(distPx: number, decel: number): number {
    if (distPx <= 4) return 0;
    return Math.sqrt(2 * Math.max(40, decel) * (distPx - 4));
  }

  private computeSideTurnSignal(
    vx: number,
    vy: number,
    vAngle: number,
    tx: number,
    ty: number,
  ): 'left' | 'right' {
    const right = vehicleRight(vAngle);
    const dot = (tx - vx) * right.x + (ty - vy) * right.y;
    return dot >= 0 ? 'right' : 'left';
  }

  private triggerHorn(
    v: ActiveTrafficVehicle,
    playerX: number,
    playerY: number,
    doubleTap: boolean,
  ): void {
    if (v.hornCooldown > 0) return;
    v.hornCooldown = 2.8 + Math.random() * 1.4;
    v.hornWaveTimer = doubleTap ? 0.72 : 0.5;
    const dist = Math.hypot(v.x - playerX, v.y - playerY);
    if (dist < HORN_AUDIBLE_DIST) {
      this.audio.playTrafficHorn(v.spec.hornKind, dist / HORN_AUDIBLE_DIST, doubleTap);
    }
  }

  // --------------------------------------------------------------------------
  // Batched Overlay Rendering (Liveries, Lights, Strobes, Horn Waves)
  // --------------------------------------------------------------------------

  private renderOverlays(ctx: TrafficUpdateContext): void {
    this.groundOverlayGfx.clear();
    this.bridgeOverlayGfx.clear();

    const pad = 260;
    const minX = ctx.viewRect.left - pad;
    const maxX = ctx.viewRect.right + pad;
    const minY = ctx.viewRect.top - pad;
    const maxY = ctx.viewRect.bottom + pad;

    const headlightsOn = ctx.ambientDarkness > 0.25 || ctx.adverseWeather;
    const blinkOn = Math.floor(ctx.timeMs / 360) % 2 === 0;
    const strobePhase = Math.floor(ctx.timeMs / 135) % 2 === 0;

    for (const v of this.vehicles) {
      const tr = v.trailer;
      const tractorVisible = v.x >= minX && v.x <= maxX && v.y >= minY && v.y <= maxY;
      const trailerVisible = Boolean(
        tr && tr.x >= minX && tr.x <= maxX && tr.y >= minY && tr.y <= maxY,
      );
      if (!tractorVisible && !trailerVisible) continue;

      const g = v.layer === 1 ? this.bridgeOverlayGfx : this.groundOverlayGfx;
      const fwd = vehicleForward(v.angle);
      const right = vehicleRight(v.angle);
      const halfL = v.spec.length * 0.5;
      const halfW = v.spec.width * 0.5;

      const toWorld = (lx: number, ly: number) => ({
        x: v.x + right.x * lx + fwd.x * ly,
        y: v.y + right.y * lx + fwd.y * ly,
      });

      // Lazy-attach Tier-2 sprites as soon as async texture load completes
      if (!v.sprite && this.scene.textures.exists(v.spec.spriteKey)) {
        v.sprite = this.scene.add
          .image(v.x, v.y, v.spec.spriteKey)
          .setDisplaySize(v.spec.width, v.spec.length)
          .setRotation(v.angle)
          .setTint(v.tint)
          .setDepth(v.layer === 1 ? 20.2 : 9.2)
          .setLighting(false);
      }

      if (tr && !tr.sprite && this.scene.textures.exists(tr.spec.spriteKey)) {
        tr.sprite = this.scene.add
          .image(tr.x, tr.y, tr.spec.spriteKey)
          .setDisplaySize(tr.spec.width, tr.spec.length)
          .setRotation(tr.angle)
          .setTint(tr.tint)
          .setDepth(tr.layer === 1 ? 20.3 : 9.3)
          .setLighting(false);
      }

      // Fallback vector bodies if sprite texture isn't ready yet
      if (!v.sprite) {
        this.drawFallbackBody(
          g,
          toWorld,
          halfW,
          halfL,
          v.kind === 'fire_truck'
            ? 0xdc2626
            : v.kind === 'police' || v.kind === 'ambulance'
              ? 0xf8fafc
              : v.tint,
        );
      }

      if (tr && !tr.sprite) {
        const tg = tr.layer === 1 ? this.bridgeOverlayGfx : this.groundOverlayGfx;
        const tfwd = vehicleForward(tr.angle);
        const tright = vehicleRight(tr.angle);
        const toTrailerWorld = (lx: number, ly: number) => ({
          x: tr.x + tright.x * lx + tfwd.x * ly,
          y: tr.y + tright.y * lx + tfwd.y * ly,
        });
        this.drawFallbackBody(
          tg,
          toTrailerWorld,
          tr.spec.width * 0.5,
          tr.spec.length * 0.5,
          0xe2e8f0,
        );
      }

      // 1. Police, Ambulance & Bombeiros livery markings + roof lightbars
      if (v.kind === 'police') {
        this.drawPoliceLivery(g, toWorld, halfW, halfL, v.emergencyActive, strobePhase, !v.sprite);
      } else if (v.kind === 'ambulance') {
        this.drawAmbulanceLivery(g, toWorld, halfW, halfL, v.emergencyActive, strobePhase, !v.sprite);
      } else if (v.kind === 'fire_truck') {
        this.drawFireTruckLivery(
          g,
          toWorld,
          halfW,
          halfL,
          v.emergencyActive,
          strobePhase,
          !v.sprite,
        );
      }

      // 2. Headlights & soft forward cones (night / rain / fog / storm, or always on urgent emergency)
      if (headlightsOn || v.emergencyActive) {
        const beamAlpha = v.emergencyActive
          ? Math.max(0.12, ctx.ambientDarkness * 0.2)
          : ctx.ambientDarkness * 0.19 + (ctx.adverseWeather ? 0.06 : 0);
        const beamLen = v.spec.heavy ? 92 : 76;
        const beamSpread = halfW * 1.45;
        const fl = toWorld(-halfW * 0.62, halfL - 1);
        const fr = toWorld(halfW * 0.62, halfL - 1);
        const bl = toWorld(-beamSpread, halfL + beamLen);
        const br = toWorld(beamSpread, halfL + beamLen);

        g.fillStyle(0xfef9c3, clamp(beamAlpha, 0.05, 0.24));
        g.beginPath();
        g.moveTo(fl.x, fl.y);
        g.lineTo(fr.x, fr.y);
        g.lineTo(br.x, br.y);
        g.lineTo(bl.x, bl.y);
        g.closePath();
        g.fillPath();

        // Crisp headlight bulbs
        g.fillStyle(0xfefce8, 0.95);
        g.fillCircle(fl.x, fl.y, 2.3);
        g.fillCircle(fr.x, fr.y, 2.3);
      }

      // 3. Tail / Brake lights + Reverse lights (shifted to trailer rear when articulated)
      const tailG = tr && tr.layer === 1 ? this.bridgeOverlayGfx : g;
      const tailHalfW = tr ? tr.spec.width * 0.5 : halfW;
      const tailHalfL = tr ? tr.spec.length * 0.5 : halfL;
      const toTailWorld = tr
        ? (() => {
            const tfwd = vehicleForward(tr.angle);
            const tright = vehicleRight(tr.angle);
            return (lx: number, ly: number) => ({
              x: tr.x + tright.x * lx + tfwd.x * ly,
              y: tr.y + tright.y * lx + tfwd.y * ly,
            });
          })()
        : toWorld;

      const rl = toTailWorld(-tailHalfW * 0.65, -tailHalfL + 1.5);
      const rr = toTailWorld(tailHalfW * 0.65, -tailHalfL + 1.5);
      if (v.braking) {
        tailG.fillStyle(0xef4444, 0.96);
        tailG.fillCircle(rl.x, rl.y, 3.0);
        tailG.fillCircle(rr.x, rr.y, 3.0);
        tailG.fillStyle(0xff2a2a, 0.32);
        tailG.fillCircle(rl.x, rl.y, 6.2);
        tailG.fillCircle(rr.x, rr.y, 6.2);
      } else if (headlightsOn) {
        tailG.fillStyle(0xdc2626, 0.78);
        tailG.fillCircle(rl.x, rl.y, 2.0);
        tailG.fillCircle(rr.x, rr.y, 2.0);
      }

      if (v.reversingOut && v.state === 'exiting_resource') {
        const revL = toTailWorld(-tailHalfW * 0.35, -tailHalfL + 1.5);
        const revR = toTailWorld(tailHalfW * 0.35, -tailHalfL + 1.5);
        tailG.fillStyle(0xf8fafc, 0.95);
        tailG.fillCircle(revL.x, revL.y, 2.4);
        tailG.fillCircle(revR.x, revR.y, 2.4);
      }

      // 4. Blinking amber turn signals & hazard flashers (front on tractor, rear on trailer if coupled)
      if (blinkOn && v.turnSignal !== 'none') {
        const showLeft = v.turnSignal === 'left' || v.turnSignal === 'hazard';
        const showRight = v.turnSignal === 'right' || v.turnSignal === 'hazard';
        g.fillStyle(0xfbbf24, 0.95);
        tailG.fillStyle(0xfbbf24, 0.95);
        if (showLeft) {
          const fl = toWorld(-halfW * 0.88, halfL - 3);
          const bl = toTailWorld(-tailHalfW * 0.88, -tailHalfL + 3);
          g.fillCircle(fl.x, fl.y, 2.4);
          tailG.fillCircle(bl.x, bl.y, 2.4);
        }
        if (showRight) {
          const fr = toWorld(halfW * 0.88, halfL - 3);
          const br = toTailWorld(tailHalfW * 0.88, -tailHalfL + 3);
          g.fillCircle(fr.x, fr.y, 2.4);
          tailG.fillCircle(br.x, br.y, 2.4);
        }
      }

      // 5. Subtle fuel-pump indicator ring while refuelling at a gas station
      if (v.state === 'using_resource' && v.resourceSpot?.kind === 'gas_station') {
        const pulse = 0.45 + 0.35 * Math.sin(ctx.timeMs * 0.007);
        const sideDot = toWorld(halfW + 4, 0);
        g.fillStyle(0x22c55e, pulse);
        g.fillCircle(sideDot.x, sideDot.y, 3.2);
      }

      // 6. Visual acoustic horn wave arcs at front bumper when honking
      if (v.hornWaveTimer > 0) {
        const t = 1 - clamp(v.hornWaveTimer / 0.55, 0, 1);
        const nose = toWorld(0, halfL + 4);
        const facingAngle = v.angle - Math.PI / 2;
        for (let ring = 0; ring < 2; ring++) {
          const r = 10 + t * 28 + ring * 9;
          const alpha = clamp((1 - t) * (ring === 0 ? 0.85 : 0.45), 0, 0.85);
          g.lineStyle(2.2 - ring * 0.6, 0xfef08a, alpha);
          g.beginPath();
          g.arc(nose.x, nose.y, r, facingAngle - 0.55, facingAngle + 0.55, false);
          g.strokePath();
        }
      }
    }
  }

  private drawFallbackBody(
    g: Phaser.GameObjects.Graphics,
    toWorld: (lx: number, ly: number) => { x: number; y: number },
    halfW: number,
    halfL: number,
    color: number,
  ): void {
    const p1 = toWorld(-halfW, -halfL);
    const p2 = toWorld(halfW, -halfL);
    const p3 = toWorld(halfW, halfL);
    const p4 = toWorld(-halfW, halfL);
    g.fillStyle(color, 1);
    g.beginPath();
    g.moveTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.lineTo(p3.x, p3.y);
    g.lineTo(p4.x, p4.y);
    g.closePath();
    g.fillPath();
  }

  private drawPoliceLivery(
    g: Phaser.GameObjects.Graphics,
    toWorld: (lx: number, ly: number) => { x: number; y: number },
    halfW: number,
    halfL: number,
    emergencyActive: boolean,
    strobePhase: boolean,
    drawVectorFallbackDetails: boolean,
  ): void {
    // Deep police navy hood & trunk stripes (only when procedural fallback body is drawn)
    const drawStrip = (y0: number, y1: number, wFrac: number, color: number, alpha: number = 0.92) => {
      const a = toWorld(-halfW * wFrac, y0);
      const b = toWorld(halfW * wFrac, y0);
      const c = toWorld(halfW * wFrac, y1);
      const d = toWorld(-halfW * wFrac, y1);
      g.fillStyle(color, alpha);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.lineTo(c.x, c.y);
      g.lineTo(d.x, d.y);
      g.closePath();
      g.fillPath();
    };

    if (drawVectorFallbackDetails) {
      drawStrip(halfL * 0.28, halfL * 0.78, 0.72, 0x1d4ed8, 0.88);
      drawStrip(-halfL * 0.82, -halfL * 0.42, 0.72, 0x1d4ed8, 0.88);
      // Lightbar housing across roof center
      drawStrip(-2.5, 4.5, 0.68, 0x0f172a, 0.95);
    }

    const leftBar = toWorld(-halfW * 0.28, halfL * 0.06);
    const rightBar = toWorld(halfW * 0.28, halfL * 0.06);

    if (emergencyActive) {
      const leftCol = strobePhase ? 0x3b82f6 : 0xef4444;
      const rightCol = strobePhase ? 0xef4444 : 0x3b82f6;
      // Soft ground strobe glow halo
      g.fillStyle(leftCol, 0.24);
      g.fillCircle(leftBar.x, leftBar.y, 26);
      g.fillStyle(rightCol, 0.24);
      g.fillCircle(rightBar.x, rightBar.y, 26);
      // Bright LED cores
      g.fillStyle(leftCol, 1);
      g.fillCircle(leftBar.x, leftBar.y, 4.0);
      g.fillStyle(rightCol, 1);
      g.fillCircle(rightBar.x, rightBar.y, 4.0);
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(strobePhase ? leftBar.x : rightBar.x, strobePhase ? leftBar.y : rightBar.y, 2.0);
    } else if (drawVectorFallbackDetails) {
      // Inactive blue/red roof bar lenses in normal patrol (sprite already renders realistic unlit bar)
      g.fillStyle(0x2563eb, 0.85);
      g.fillCircle(leftBar.x, leftBar.y, 2.6);
      g.fillStyle(0xdc2626, 0.85);
      g.fillCircle(rightBar.x, rightBar.y, 2.6);
    }
  }

  private drawAmbulanceLivery(
    g: Phaser.GameObjects.Graphics,
    toWorld: (lx: number, ly: number) => { x: number; y: number },
    halfW: number,
    halfL: number,
    emergencyActive: boolean,
    strobePhase: boolean,
    drawVectorFallbackDetails: boolean,
  ): void {
    const drawRect = (x0: number, x1: number, y0: number, y1: number, color: number, alpha: number = 0.92) => {
      const a = toWorld(x0, y0);
      const b = toWorld(x1, y0);
      const c = toWorld(x1, y1);
      const d = toWorld(x0, y1);
      g.fillStyle(color, alpha);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.lineTo(c.x, c.y);
      g.lineTo(d.x, d.y);
      g.closePath();
      g.fillPath();
    };

    if (drawVectorFallbackDetails) {
      // High-visibility emergency red/amber side stripes along box sides
      drawRect(-halfW * 0.92, -halfW * 0.66, -halfL * 0.8, halfL * 0.45, 0xdc2626, 0.9);
      drawRect(halfW * 0.66, halfW * 0.92, -halfL * 0.8, halfL * 0.45, 0xdc2626, 0.9);
      // Crisp red medical cross on roof box
      drawRect(-2.4, 2.4, -halfL * 0.48, -halfL * 0.04, 0xdc2626, 0.95);
      drawRect(-halfW * 0.44, halfW * 0.44, -halfL * 0.32, -halfL * 0.2, 0xdc2626, 0.95);
      drawRect(-halfW * 0.62, halfW * 0.62, halfL * 0.34, halfL * 0.48, 0x0f172a, 0.92);
    }

    // Front cab roof emergency lightbar matching `ambulance.webp`
    const leftBar = toWorld(-halfW * 0.34, halfL * 0.42);
    const rightBar = toWorld(halfW * 0.34, halfL * 0.42);

    if (emergencyActive) {
      const activePt = strobePhase ? leftBar : rightBar;
      const otherPt = strobePhase ? rightBar : leftBar;
      g.fillStyle(0x38bdf8, 0.26);
      g.fillCircle(activePt.x, activePt.y, 28);
      g.fillStyle(0x2563eb, 0.16);
      g.fillCircle(otherPt.x, otherPt.y, 18);
      g.fillStyle(0x38bdf8, 1);
      g.fillCircle(activePt.x, activePt.y, 4.2);
      g.fillStyle(0x2563eb, 0.95);
      g.fillCircle(otherPt.x, otherPt.y, 3.2);
      g.fillStyle(0xffffff, 0.92);
      g.fillCircle(activePt.x, activePt.y, 2.0);
    } else if (drawVectorFallbackDetails) {
      g.fillStyle(0x2563eb, 0.82);
      g.fillCircle(leftBar.x, leftBar.y, 2.5);
      g.fillStyle(0x2563eb, 0.82);
      g.fillCircle(rightBar.x, rightBar.y, 2.5);
    }
  }

  private drawFireTruckLivery(
    g: Phaser.GameObjects.Graphics,
    toWorld: (lx: number, ly: number) => { x: number; y: number },
    halfW: number,
    halfL: number,
    emergencyActive: boolean,
    strobePhase: boolean,
    drawVectorFallbackDetails: boolean,
  ): void {
    const drawRect = (x0: number, x1: number, y0: number, y1: number, color: number, alpha: number = 0.92) => {
      const a = toWorld(x0, y0);
      const b = toWorld(x1, y0);
      const c = toWorld(x1, y1);
      const d = toWorld(x0, y1);
      g.fillStyle(color, alpha);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.lineTo(c.x, c.y);
      g.lineTo(d.x, d.y);
      g.closePath();
      g.fillPath();
    };

    if (drawVectorFallbackDetails) {
      // Portuguese Bombeiros white cab roof, silver pump deck & aluminum ladder fallback
      drawRect(-halfW * 0.72, halfW * 0.72, halfL * 0.25, halfL * 0.65, 0xf8fafc, 0.95);
      drawRect(-halfW * 0.65, halfW * 0.65, -halfL * 0.85, halfL * 0.14, 0xcbd5e1, 0.95);
      drawRect(-halfW * 0.56, -halfW * 0.26, -halfL * 0.82, halfL * 0.1, 0x94a3b8, 0.96);
    }

    // Blue cab-roof emergency lightbar strobes matching `fire_truck.webp`
    const leftBar = toWorld(-halfW * 0.42, halfL * 0.48);
    const rightBar = toWorld(halfW * 0.42, halfL * 0.48);

    if (emergencyActive) {
      const activePt = strobePhase ? leftBar : rightBar;
      const otherPt = strobePhase ? rightBar : leftBar;
      g.fillStyle(0x38bdf8, 0.28);
      g.fillCircle(activePt.x, activePt.y, 32);
      g.fillStyle(0x2563eb, 0.2);
      g.fillCircle(otherPt.x, otherPt.y, 20);
      g.fillStyle(0x38bdf8, 1);
      g.fillCircle(activePt.x, activePt.y, 4.6);
      g.fillStyle(0x1d4ed8, 0.95);
      g.fillCircle(otherPt.x, otherPt.y, 3.4);
      g.fillStyle(0xffffff, 0.95);
      g.fillCircle(activePt.x, activePt.y, 2.2);
    } else {
      g.fillStyle(0x2563eb, 0.72);
      g.fillCircle(leftBar.x, leftBar.y, 2.2);
      g.fillStyle(0x2563eb, 0.72);
      g.fillCircle(rightBar.x, rightBar.y, 2.2);
    }
  }

  public destroy(): void {
    if (this.collisionHandler && this.scene.matter?.world) {
      this.scene.matter.world.off('collisionstart', this.collisionHandler);
      this.collisionHandler = null;
    }
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      this.removeVehicleAt(i);
    }
    this.reservedSpotIds.clear();
    this.groundOverlayGfx?.destroy();
    this.bridgeOverlayGfx?.destroy();
    this.audio.updateEmergencySiren(false, 'police', 1, 0);
  }
}
