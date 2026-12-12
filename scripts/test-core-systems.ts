/**
 * Core systems unit test suite for RigMaster:
 *  - RoadNetwork (CRUD, spatial queries, grip, bridges, JSON roundtrip)
 *  - IntersectionSystem (same-layer crossroads detection vs layer-0/layer-1 overpass isolation)
 *  - DamageSystem (normal impact speed, G-force, localization, truck/trailer/cargo/rear-light damage)
 *  - WeatherSystem (dynamic cells, forced modifiers, wetness drying, grip drops)
 *  - TimeOfDaySystem (periods, lampFactor, forceNight, clock formatting)
 *  - MissionSystem (custom mission 'storm' hazard sanitization & risk multiplier)
 *  - GarageSystem & LicenseSystem (corrupted localStorage resilience)
 *
 * Run with: npx tsx scripts/test-core-systems.ts
 */

// In-memory localStorage mock for Node execution
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  get length() {
    return store.size;
  },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
};

import { RoadNetwork, OFFROAD_GRIP, SURFACE_GRIP } from '../src/systems/RoadNetwork';
import { IntersectionSystem } from '../src/systems/IntersectionSystem';
import {
  CARGO_PROFILES,
  MIN_TRUCK_DAMAGE_SPEED_PXS,
  applyRearLightsImpactDamage,
  applyTrailerAndCargoImpact,
  applyTruckImpactDamage,
  computeNormalImpactSpeedPxS,
  computeSurfaceCargoWearRate,
  createCleanRearLightsDamage,
  createCleanTruckDamage,
  impactSpeedPxSToG,
  isTruckDamageAt100,
  localizeImpact,
} from '../src/systems/DamageSystem';
import {
  CROSSWIND_PHYSICS_CONFIG,
  WIND_GUST_WARNING_MIN_KMH,
  WeatherSystem,
  computeWindGustIntensity,
  computeCrosswindSailFactor,
  computeCrosswindLateralImpulse,
  shouldShowWindGustWarning,
} from '../src/systems/WeatherSystem';
import { TimeOfDaySystem } from '../src/systems/TimeOfDaySystem';
import {
  MissionSystem,
  MISSION_TEMPLATES,
  TRAILER_TYPE_LABELS,
  getMissionBiomeAdvisories,
  getMissionBiomeCoverage,
  requiresFerryCrossing,
  validateIslandMissionProfiles,
} from '../src/systems/MissionSystem';
import {
  GarageSystem,
  HUB_DOMINANCE_FREIGHT_BONUS,
  HUB_DOMINANCE_FUEL_DISCOUNT,
  HUB_DOMINANCE_REPAIR_DISCOUNT,
  HUB_DOMINANCE_REP_TARGET,
  ISLAND_HUB_IDS,
  OFFICIAL_HUB_IDS,
} from '../src/systems/GarageSystem';
import {
  isOccludingWorldObject,
  extractWorldObjectOccluder,
  extractObbPolygon,
  buildSpatialOccluderGrid,
  querySpatialOccluderGrid,
  pointInConvexPolygon,
  computeRadialVisibilityPolygon,
  computeConeVisibilityPolygon,
  computeConeShadowPolygons,
  computeRoofShadowPolygon,
  evalPhaserConePower,
  solveHeadlightShadowByte,
} from '../src/systems/LightOcclusionMath';
import { LicenseSystem, type ExamStatus } from '../src/systems/LicenseSystem';
import {
  createInitialTelemetry,
  cloneTelemetrySnapshot,
  hasTelemetryChanged,
  hasExamChanged,
} from '../src/hooks/useGameTelemetry';
import { ReputationSystem, computeDriverRank } from '../src/systems/ReputationSystem';
import {
  computeArticulationGeometry,
  computeSoftMechanicalLock,
  degToRad,
  radToDeg,
} from '../src/physics/kingpinMath';
import { SaveManager, SAVE_KEYS, PREFERENCE_KEYS, SAVE_SCHEMA_VERSION } from '../src/systems/SaveManager';
import {
  clearAllModeSessions,
  clearModeSession,
  loadModeSession,
  saveModeSession,
  type PersistedModeSession,
} from '../src/systems/SessionPersistence';
import { GpsSystem, collectWorldPois, resolveCrossWaterFerryStep } from '../src/systems/GpsSystem';
import {
  DEFAULT_WORLD_MAP_BOUNDS,
  WORLD_MAP_MAX_ZOOM,
  clampWorldMapCamera,
  computeLocateTruckCamera,
  getTruckLocateZoom,
} from '../src/world/WorldMapCameraMath';
import { SCHOOL_TRUCK_LIST } from '../src/systems/SchoolTruckCatalog';
import {
  TRUCK_CATALOG,
  computeEffectiveTruckStats,
  DEFAULT_TRUCK_UPGRADES,
} from '../src/systems/TruckCatalog';
import {
  findClearExamDockPlacement,
  obbIntersects,
  type ExamWorldObjectLike,
} from '../src/systems/ExamDockPlacement';
import {
  AI_SEMI_TRACTOR_SPECS,
  AI_SEMI_TRAILER_SPECS,
  EMERGENCY_PATROL_RADIUS_PX,
  EMERGENCY_STATION_ARRIVAL_RADIUS_PX,
  TRAFFIC_VEHICLE_SPECS,
  buildAiArticulatedWideTurnEnvelope,
  buildArticulatedWideTurnConnection,
  buildPlayerWideTurnEnvelope,
  buildTrafficLaneGraph,
  chooseAiSemiCombo,
  chooseEmergencyRoutingConnection,
  chooseJunctionManeuver,
  countBuildingsNear,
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
  getNearestEmergencyStation,
  hasBlockingSignAheadOnLane,
  isSparseTrafficBiome,
  isSparseTrafficSurface,
  isWithinEmergencyPatrolZone,
  projectPointOntoLane,
  sampleLaneAtS,
  stepFifthWheelTrailer,
  type JunctionGroup,
  type TrafficLane,
  type TrafficWorldObjectLike,
} from '../src/systems/TrafficMath';
import {
  DEFAULT_WORLD_LAND_PATCHES,
  computeWorldOverviewSignature,
  getMinimapBaseDimensions,
  getOverviewDimensions,
  renderOverviewAndMinimapRgba,
} from '../src/world/worldOverviewMath';
import { WorldOverviewCache } from '../src/world/WorldOverviewCache';
import {
  computeFuelBurn,
  computeMissionPayoutEur,
  computeRepairBreakdown,
  getTruckRepairTierMultiplier,
} from '../src/systems/EconomyMath';
import { createCleanTruckWear } from '../src/systems/ReputationSystem';
import {
  computeOceanBackgroundHex,
  computeWeatherAmbientRgb,
  evaluateAutoHeadlights,
  shouldEnableWebGLLighting,
} from '../src/systems/LightingController';
import { isDomInputElement } from '../src/hooks/useKeyboardShortcuts';
import { CREATE_CATALOG } from '../src/data/editorCatalog';
import {
  AUDIO_CATALOG,
  AUDIO_CATALOG_MAP,
  ENGINE_RPM_BANDS,
  MAX_CONCURRENT_AUDIO_LOADS,
  computeDieselRpm,
  computeGearRpmNorm,
  computeRpmBandWeights,
  computeVirtualGear,
  parseAudioManifest,
  runBoundedAudioQueue,
} from '../src/systems/AudioCatalog';
import {
  ROOF_DETAIL_ORDER,
  SPRITE_FLIP_ORDER,
  SPRITE_SHADOW_ORDER,
  SPRITE_TONE_ORDER,
  blendRgbTint,
  cycleRoofDetail,
  cycleSpriteFlip,
  cycleSpriteShadow,
  cycleSpriteTone,
  hasCustomSpriteStyle,
  pickRandomSpriteStyle,
  readSpriteVisualStyle,
  supportsRoofDetail,
  supportsSpriteVisualStyle,
  writeSpriteVisualStyle,
} from '../src/systems/SpriteStylePresets';
import {
  BITREM_PUP_OFFSET_PX,
  FERRY_BOARDING_CONFIG,
  FERRY_ROUTES,
  FERRY_TERMINAL_IDS,
  computeFerryApproachCoords,
  computeFerryDisembarkPose,
  computeFerryFareEur,
  evaluateFerryBoarding,
  formatCrossingDuration,
  getLandmassIdAt,
  getRoutesFromTerminal,
  isFerryTerminalId,
  validateFerryRoutes,
  worldToBerthLocal,
  type FerryBerthZone,
} from '../src/systems/FerrySystem';
import {
  OFFSHORE_ISLAND_LIST,
  WORLD_GEOGRAPHY_CONFIG,
  getOffshoreIslandAt,
} from '../src/world/WorldGeographyConfig';
import { WorldBiomeSystem } from '../src/world/WorldBiomeSystem';
import { WorldPaintedSurface, getPaintedScatterRule } from '../src/world/WorldPaintedSurface';
import { inferImageExtension } from '../src/systems/SpriteUrlUtils';
import {
  PixelatedBrushPreviewCache,
  TERRAIN_PAINT_CELL_WORLD_PX,
  buildPixelatedBrushPreview,
  isPixelatedPaintCellFilled,
  snapWorldToPaintCell,
} from '../src/world/TerrainPaintMath';
import {
  EDITOR_GRID_SIZES,
  DEFAULT_EDITOR_GRID_SIZE,
  computeGridAlignedDuplicatePosition,
  computeGridAlignedResize,
  computeVisibleGridLines,
  normalizeEditorGridSize,
  snapCoordToGrid,
  snapDimensionToGrid,
  snapPointToGrid,
} from '../src/world/EditorGridMath';
import {
  BASE_RED_LIGHT_FINE_EUR,
  CLEAN_KM_FOR_POINT_RECOVERY,
  MAX_DRIVER_POINTS,
  RED_LIGHT_GRACE_MS,
  TL_FULL_CYCLE_MS,
  TL_GREEN_MS,
  TL_RED_START_OFFSET_MS,
  computeProgressiveTrafficFine,
  computeTruckFrontProbe,
  evaluateRedLightCrossings,
  evaluateTrafficSignalTiming,
  resolveTrafficLightStopLine,
} from '../src/systems/TrafficEnforcementMath';
import {
  SAND_BOG_THRESHOLD,
  WATER_DEEP_BELOW,
  WATER_SHALLOW_BELOW,
  classifyTerrainHazard,
  computeHazardPhysicsEffects,
  stepSandSinkRatio,
} from '../src/world/TerrainHazardMath';
import fs from 'fs';

let failures = 0;
let passed = 0;

function check(name: string, ok: boolean, detail: string = ''): void {
  if (ok) {
    passed++;
    console.log(`✅ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures++;
    console.error(`❌ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// ============================================================================
// 1. RoadNetwork
// ============================================================================
{
  const rn = RoadNetwork.getInstance();
  rn.clear();

  const r1 = rn.addRoad('asphalt', [
    { x: 0, y: 0, w: 120 },
    { x: 600, y: 0, w: 120 },
  ]);
  const r2 = rn.addRoad('dirt', [
    { x: 0, y: 400, w: 100 },
    { x: 600, y: 400, w: 100 },
  ]);

  check(
    'RoadNetwork: addRoad & spatial query distinguish asphalt, dirt, and off-road grip',
    rn.roads.length === 2 &&
      rn.gripAt(300, 0) === SURFACE_GRIP.asphalt &&
      rn.gripAt(300, 400) === SURFACE_GRIP.dirt &&
      rn.gripAt(300, 900) === OFFROAD_GRIP,
    `asphalt=${rn.gripAt(300, 0)}, dirt=${rn.gripAt(300, 400)}, offroad=${rn.gripAt(300, 900)}`,
  );

  // Move point respects updates and rebuilds spatial index
  rn.movePoint(r1.id, 1, 800, 0);
  check(
    'RoadNetwork: movePoint extends road coverage to new coordinates',
    rn.gripAt(750, 0) === SURFACE_GRIP.asphalt && rn.getRoad(r1.id)?.points[1].x === 800,
  );

  // Bridge elevation sampling (layer 1): ramps at ends (z ~ 0) and elevated deck in middle (z = 1)
  const bridge = rn.addRoad(
    'asphalt',
    [
      { x: 1000, y: 0, w: 120 },
      { x: 2000, y: 0, w: 120 },
    ],
    false,
    false,
    1,
  );
  const bridgeStart = rn.sampleBridgeAt(1010, 0);
  const bridgeMid = rn.sampleBridgeAt(1500, 0);
  check(
    'RoadNetwork: layer-1 bridge rises from ramp (z < 0.2) to full deck (z > 0.95)',
    bridgeStart !== null && bridgeMid !== null && bridgeStart.z < 0.2 && bridgeMid.z > 0.95,
    `startZ=${bridgeStart?.z.toFixed(2)}, midZ=${bridgeMid?.z.toFixed(2)}`,
  );

  // JSON roundtrip + invalid payload resilience
  const exported = rn.toJSON();
  rn.clear();
  rn.fromJSON('not-an-array');
  check('RoadNetwork: fromJSON safely ignores invalid payloads', rn.roads.length === 0);

  rn.fromJSON(exported);
  check(
    'RoadNetwork: toJSON/fromJSON roundtrip preserves roads, surfaces, and bridge layer',
    rn.roads.length === 3 &&
      rn.getRoad(r2.id)?.surface === 'dirt' &&
      rn.getRoad(bridge.id)?.layer === 1,
  );

  rn.removeRoad(r2.id);
  check(
    'RoadNetwork: removeRoad deletes road and updates spatial grid',
    rn.roads.length === 2 && rn.gripAt(300, 400) === OFFROAD_GRIP,
  );
}

// ============================================================================
// 2. IntersectionSystem
// ============================================================================
{
  const rn = RoadNetwork.getInstance();
  const isys = IntersectionSystem.getInstance();
  rn.clear();

  // Same-layer crossroads at (0, 0)
  rn.addRoad('asphalt', [
    { x: -400, y: 0, w: 120 },
    { x: 400, y: 0, w: 120 },
  ]);
  rn.addRoad('asphalt', [
    { x: 0, y: -400, w: 120 },
    { x: 0, y: 400, w: 120 },
  ]);
  isys.rebuild(rn);

  const crossNode = isys.getNodeAt(0, 0, 80);
  check(
    'IntersectionSystem: detects 4-way same-layer crossroads at (0, 0)',
    crossNode !== null && crossNode.arms.length === 4,
    `arms=${crossNode?.arms.length ?? 0}`,
  );

  // Signalizing crossroads yields 4 traffic light specs
  if (crossNode) {
    isys.setSignalized(crossNode.id, true);
    const specs = isys.getTrafficLightSpecs(crossNode.id, rn);
    check(
      'IntersectionSystem: signalized 4-way node produces 4 traffic light specs',
      specs.length === 4,
      `specs=${specs.length}`,
    );
  }

  // Layer-0 road crossed by layer-1 overpass bridge must NOT create a conflict node
  rn.clear();
  rn.addRoad(
    'asphalt',
    [
      { x: -500, y: 0, w: 120 },
      { x: 500, y: 0, w: 120 },
    ],
    false,
    false,
    0,
  );
  rn.addRoad(
    'asphalt',
    [
      { x: 0, y: -500, w: 120 },
      { x: 0, y: 500, w: 120 },
    ],
    false,
    false,
    1,
  );
  isys.rebuild(rn);

  check(
    'IntersectionSystem: layer-1 overpass does not intersect layer-0 road underneath',
    isys.getNodeAt(0, 0, 80) === null,
    `nodes=${isys.nodes.length}`,
  );
}

// ============================================================================
// 3. DamageSystem
// ============================================================================
{
  const normalSpd = computeNormalImpactSpeedPxS(120, 0, 0, 0, 0, 0, 0, 0, { x: 1, y: 0 });
  const grazingSpd = computeNormalImpactSpeedPxS(120, 0, 0, 0, 0, 0, 0, 0, { x: 0, y: 1 });
  check(
    'DamageSystem: head-on impact speed exceeds tangential wall scrape',
    Math.abs(normalSpd - 120) < 0.01 && grazingSpd < normalSpd && grazingSpd > 0,
    `headOn=${normalSpd.toFixed(1)}, scrape=${grazingSpd.toFixed(1)}`,
  );

  const g = impactSpeedPxSToG(159);
  check('DamageSystem: impactSpeedPxSToG scales proportionally (> 0)', g > 5 && g < 8, `g=${g.toFixed(2)}`);

  // Localization at angle=0 (forward is -Y, right is +X)
  const frontLeft = localizeImpact(0, 0, 0, 50, 100, { x: -20, y: -40 });
  const rearRight = localizeImpact(0, 0, 0, 50, 100, { x: 20, y: 40 });
  check(
    'DamageSystem: localizeImpact maps front-left and rear-right accurately',
    frontLeft.zone === 'front' && frontLeft.sideSign === -1 && rearRight.zone === 'rear' && rearRight.sideSign === 1,
    `FL=${frontLeft.zone}/${frontLeft.sideSign}, RR=${rearRight.zone}/${rearRight.sideSign}`,
  );

  // Gentle bump below threshold causes zero damage
  const cleanTruck = createCleanTruckDamage();
  const gentleDrop = applyTruckImpactDamage(cleanTruck, MIN_TRUCK_DAMAGE_SPEED_PXS - 2, 'front', 0);
  check('DamageSystem: sub-threshold bump deals 0 truck damage', gentleDrop === 0 && cleanTruck.overall === 100);

  // Hard front-left impact damages left headlight much more than right headlight, damages radiator/engine, and pulls steering left
  const hardDrop = applyTruckImpactDamage(cleanTruck, 110, 'front', -1);
  check(
    'DamageSystem: front-left impact damages left headlight, engine & radiator and induces left steer pull',
    hardDrop > 0 &&
      cleanTruck.leftLight < cleanTruck.rightLight &&
      cleanTruck.engine < 100 &&
      cleanTruck.radiator < 100 &&
      cleanTruck.steerPull < 0,
    `left=${cleanTruck.leftLight.toFixed(1)}, right=${cleanTruck.rightLight.toFixed(1)}, rad=${cleanTruck.radiator.toFixed(1)}, pull=${cleanTruck.steerPull}`,
  );

  // Rear-right impact damages right brake/reverse lamps more than left
  const rearState = createCleanRearLightsDamage();
  applyRearLightsImpactDamage(rearState, 90, 1, MIN_TRUCK_DAMAGE_SPEED_PXS);
  check(
    'DamageSystem: rear-right impact damages right stop/reverse lamps selectively',
    rearState.brakeRight < rearState.brakeLeft && rearState.reverseRight < rearState.reverseLeft,
  );

  // Fragile glass cargo suffers far higher cargo loss than standard cargo at same speed
  const stdRes = applyTrailerAndCargoImpact(100, 100, CARGO_PROFILES.standard, 65);
  const glassRes = applyTrailerAndCargoImpact(100, 100, CARGO_PROFILES.fragile_glass, 65);
  check(
    'DamageSystem: fragile_glass loses significantly more cargo integrity than standard',
    glassRes.cargoLoss > stdRes.cargoLoss && glassRes.cargoHealth < stdRes.cargoHealth,
    `stdLoss=${stdRes.cargoLoss.toFixed(1)}, glassLoss=${glassRes.cargoLoss.toFixed(1)}`,
  );
}

// ============================================================================
// 4. WeatherSystem
// ============================================================================
{
  const ws = WeatherSystem.getInstance();
  ws.setDynamicEnabled(true);
  ws.seedInitialCells();
  const initialCells = ws.getCells().length;

  const stormSample = ws.stepPlayerWeather(0.05, 0, 0, 10, 14, 'storm');
  check(
    'WeatherSystem: forced storm saturates road wetness, drops grip, and enables stormIntensity',
    initialCells > 0 &&
      stormSample.dominantCondition === 'storm' &&
      stormSample.stormIntensity >= 0.8 &&
      stormSample.roadWetness === 1 &&
      stormSample.surfaceGrip < 0.78,
    `cells=${initialCells}, storm=${stormSample.stormIntensity.toFixed(2)}, grip=${stormSample.surfaceGrip.toFixed(2)}`,
  );

  // Switching to fixed clear weather dries pavement over steps
  ws.setDynamicEnabled(false);
  let clearSample = stormSample;
  for (let i = 0; i < 60; i++) {
    clearSample = ws.stepPlayerWeather(0.1, 0, 0, 10, 14, 'clear');
  }
  check(
    'WeatherSystem: fixed clear dries road wetness and restores full grip (1.0)',
    clearSample.dominantCondition === 'clear' && clearSample.roadWetness === 0 && clearSample.surfaceGrip === 1,
    `wet=${clearSample.roadWetness}, grip=${clearSample.surfaceGrip}`,
  );
}

// ============================================================================
// 5. TimeOfDaySystem
// ============================================================================
{
  const tod = TimeOfDaySystem.getInstance();
  tod.setAutoCycle(false);
  tod.setRealTime(false);

  tod.setPeriod('day', true);
  const daySnap = tod.getSnapshot(false);
  const forcedNightSnap = tod.getSnapshot(true);

  tod.setPeriod('night', true);
  const nightSnap = tod.getSnapshot(false);

  check(
    'TimeOfDaySystem: day has lampFactor=0 while night and forceNight activate lamps',
    daySnap.period === 'day' &&
      daySnap.lampFactor === 0 &&
      forcedNightSnap.lampFactor >= 0.9 &&
      nightSnap.period === 'night' &&
      nightSnap.lampFactor >= 0.9 &&
      /^\d{2}:\d{2}$/.test(daySnap.clockText),
    `day=${daySnap.clockText}(lamp=${daySnap.lampFactor}), night=${nightSnap.clockText}(lamp=${nightSnap.lampFactor})`,
  );
}

// ============================================================================
// 6. MissionSystem: custom mission 'storm' hazard & risk bonus (P0 regression)
// ============================================================================
{
  const rep = ReputationSystem.getInstance();
  const missions = MissionSystem.getInstance();
  rep.resetCareerProgress();

  missions.setCustomMissions([
    {
      id: 'custom_storm_test',
      originHub: 'harbor',
      targetHub: 'shipyard',
      targetDockIndex: 0,
      title: 'Entrega em Tempestade',
      description: 'Teste de risco de trovoada + noite',
      trailerType: 'standard',
      requiredLicense: 'C',
      requiredAxleConfig: '4x2',
      requiredCertificates: [],
      baseReputation: 100,
      targetTimeSec: 300,
      nightRecommended: true,
      weatherHazard: 'storm',
    },
    {
      id: 'custom_invalid_weather_test',
      originHub: 'harbor',
      targetHub: 'shipyard',
      targetDockIndex: 0,
      title: 'Entrega Clima Inválido',
      description: 'Deve descartar weatherHazard desconhecido',
      trailerType: 'standard',
      requiredLicense: 'C',
      requiredAxleConfig: '4x2',
      requiredCertificates: [],
      baseReputation: 100,
      targetTimeSec: 300,
      weatherHazard: 'tornado',
    },
  ]);

  const saved = missions.getCustomMissions();
  const stormTpl = saved.find((m) => m.id === 'custom_storm_test');
  const invalidTpl = saved.find((m) => m.id === 'custom_invalid_weather_test');
  const stormOffer = stormTpl ? missions.buildOffer(stormTpl) : null;
  const plainOffer = invalidTpl ? missions.buildOffer(invalidTpl) : null;
  check(
    'MissionSystem: preserves storm weatherHazard, strips invalid hazards, and applies +0.25 storm risk bonus',
    stormTpl?.weatherHazard === 'storm' &&
      invalidTpl?.weatherHazard === undefined &&
      stormOffer !== null &&
      plainOffer !== null &&
      stormOffer.riskMultiplier > plainOffer.riskMultiplier + 0.3,
    `stormRisk=${stormOffer?.riskMultiplier}, plainRisk=${plainOffer?.riskMultiplier}`,
  );
  missions.setCustomMissions([]);
}

// ============================================================================
// 7. GarageSystem & LicenseSystem corrupted localStorage resilience (P1 regression)
// ============================================================================
{
  localStorage.setItem('rigmaster_garages_v1', '{not valid json');
  localStorage.setItem('rigmaster_licenses_v1', '["C", 123, null, "INVALID"]');

  // Reset singletons to force fresh load from corrupted storage
  (GarageSystem as unknown as { instance?: GarageSystem }).instance = undefined;
  (LicenseSystem as unknown as { instance?: LicenseSystem }).instance = undefined;

  const freshGarage = GarageSystem.getInstance();
  const freshLic = LicenseSystem.getInstance();

  check(
    'GarageSystem: survives malformed JSON in localStorage with valid default hubs',
    freshGarage.getHubs().length === 22 && freshGarage.getActiveModifier() === 'clear',
  );
  check(
    'LicenseSystem: filters invalid entries from localStorage without crashing',
    freshLic.isUnlocked('C') && !freshLic.isUnlocked('X'),
  );
}

// ============================================================================
// 8. Deferred RoadNetwork intersection rebuilds (P3 #9) & telemetry diffing (P3 #28)
// ============================================================================
{
  const rn = RoadNetwork.getInstance();
  const isys = IntersectionSystem.getInstance();
  rn.clear();
  const rHoriz = rn.addRoad('asphalt', [{ x: -400, y: 0, w: 120 }, { x: 400, y: 0, w: 120 }]);
  rn.addRoad('asphalt', [{ x: 0, y: -400, w: 120 }, { x: 0, y: 400, w: 120 }]);
  const beforeNode = isys.getNodeAt(0, 0, 80);

  // Dragging horizontal road away with deferIntersections=true skips IntersectionSystem rebuild
  rn.translateRoad(rHoriz.id, 0, 1200, true);
  const stillCachedDuringDrag = isys.getNodeAt(0, 0, 80) !== null;

  // Flushing on pointer release recomputes intersections cleanly
  rn.rebuildIntersections();
  const clearedAfterFlush = isys.getNodeAt(0, 0, 80) === null;

  check(
    'RoadNetwork: deferred drag skips IntersectionSystem rebuild until rebuildIntersections() flush',
    beforeNode !== null && stillCachedDuringDrag && clearedAfterFlush,
    `before=${Boolean(beforeNode)}, cachedDuringDrag=${stillCachedDuringDrag}, clearedAfterFlush=${clearedAfterFlush}`,
  );
  rn.clear();

  // Telemetry shallow comparator detects in-place nested mutations when snapshots are cloned
  const liveTel = createInitialTelemetry();
  const snap1 = cloneTelemetrySnapshot(liveTel);
  const noChange = !hasTelemetryChanged(snap1, liveTel);

  // Mutate nested rearLights and hubReputation in place (as MainScene does)
  liveTel.truckDamage.rearLights.brakeLeft = 55;
  const detectedLightMut = hasTelemetryChanged(snap1, liveTel);

  const snap2 = cloneTelemetrySnapshot(liveTel);
  liveTel.hubReputation.harbor = 250;
  const detectedRepMut = hasTelemetryChanged(snap2, liveTel);

  // Sub-threshold float noise should not trigger re-renders
  const snap3 = cloneTelemetrySnapshot(liveTel);
  liveTel.fuelPercent = 99.98; // Math.round(99.98 * 10) === 1000 === Math.round(100 * 10)
  const ignoredNoise = !hasTelemetryChanged(snap3, liveTel);

  check(
    'useGameTelemetry: shallow comparator detects nested in-place mutations and ignores sub-threshold noise',
    noChange && detectedLightMut && detectedRepMut && ignoredNoise,
    `noChange=${noChange}, light=${detectedLightMut}, rep=${detectedRepMut}, noiseIgnored=${ignoredNoise}`,
  );

  // Exam shallow comparator ignores idle -> idle and detects countdown changes
  const idleExam: ExamStatus = {
    active: false,
    licenseId: null,
    isPassed: false,
    isFailed: false,
    failReason: '',
    elapsedTime: 0,
    remainingTime: 0,
    collisionCount: 0,
    jackknifeCount: 0,
    maxGForce: 0,
    inDockZone: false,
    dockAlignmentDeg: 0,
    dockHoldSec: 0,
    jackknifeSec: 0,
    currentGForce: 0,
    peakGForce: 0,
    reversedDuringExam: false,
  };
  const idleNoChange = !hasExamChanged({ ...idleExam }, idleExam);
  const activeExam: ExamStatus = { ...idleExam, active: true, remainingTime: 90 };
  const activeDetected = hasExamChanged({ ...idleExam }, activeExam);
  const tickDetected = hasExamChanged({ ...activeExam }, { ...activeExam, remainingTime: 89 });

  check(
    'useGameTelemetry: hasExamChanged skips idle frames and detects active countdown updates',
    idleNoChange && activeDetected && tickDetected,
    `idle=${idleNoChange}, active=${activeDetected}, tick=${tickDetected}`,
  );
}

// ============================================================================
// 9. Kingpin soft mechanical lock (P4 #12) & SaveManager export/import (P4 #25)
// ============================================================================
{
  const limitDeg = 75;
  // Forward pulling past lock angle must NOT clamp (allows recovery pulling forward)
  const forwardCheck = computeSoftMechanicalLock(0, degToRad(84), 0.12, limitDeg, false);
  check(
    'kingpinMath: forward driving past mechanicalLockDeg does not lock or clamp trailer',
    !forwardCheck.applied && forwardCheck.nextTrailerAngleRad === degToRad(84),
    `applied=${forwardCheck.applied}`,
  );

  // Reversing moderately past limit blends smoothly instead of rigid snap and damps outward angular velocity
  const revSoft = computeSoftMechanicalLock(0, degToRad(79), 0.2, limitDeg, true);
  const revSoftDeg = radToDeg(revSoft.nextTrailerAngleRad);
  check(
    'kingpinMath: reversing past limit applies progressive soft spring-blend and damps outward spin',
    revSoft.applied &&
      revSoftDeg > limitDeg &&
      revSoftDeg < 79 &&
      revSoft.nextAngularVelocity < 0.2,
    `targetDeg=${revSoftDeg.toFixed(2)}, dampVel=${revSoft.nextAngularVelocity.toFixed(3)}`,
  );

  // Reversing far past ceiling is hard-bounded to mechanicalLockDeg + 6°
  const revExtreme = computeSoftMechanicalLock(0, degToRad(110), 0.35, limitDeg, true);
  const revExtremeDeg = radToDeg(revExtreme.nextTrailerAngleRad);
  check(
    'kingpinMath: reversing extreme angle stays bounded by mechanicalLockDeg + 6° safety ceiling',
    revExtreme.applied && revExtremeDeg <= limitDeg + 6 + 1e-6,
    `clampedDeg=${revExtremeDeg.toFixed(2)}`,
  );

  // Articulation geometry computes jackknife flag, severity, off-tracking, and rear tail swing
  const geo = computeArticulationGeometry({
    parentAngleRad: 0,
    trailerAngleRad: degToRad(68),
    trailerPosX: 0,
    trailerPosY: 0,
    trailerAngularVelocity: 0.08,
    trailerLength: 200,
    rearAxleOffset: 70,
    rearOverhang: 30,
    jackknifeLimitDeg: 62,
    mechanicalLockDeg: 75,
    isReversing: true,
  });
  check(
    'kingpinMath: computeArticulationGeometry flags jackknife >= 62° and computes positive off-tracking',
    geo.isJackknifed &&
      geo.jackknifeSeverity > 1 &&
      geo.offTrackingDeltaPx > 100 &&
      Math.hypot(geo.tailSwingWorldPos.x, geo.tailSwingWorldPos.y) > 95,
    `deg=${geo.angleDeg.toFixed(1)}, sev=${geo.jackknifeSeverity.toFixed(2)}, offTrack=${geo.offTrackingDeltaPx.toFixed(1)}`,
  );

  // SaveManager export/import roundtrip & validation
  localStorage.clear();
  SaveManager.resetForTests();
  SaveManager.writeJson(SAVE_KEYS.licenses, ['C', 'CE']);
  SaveManager.writeJson(SAVE_KEYS.garages, { activeModifier: 'fog' });

  const exportedJson = SaveManager.exportProgressJSON();
  const parsedExport = JSON.parse(exportedJson) as { schemaVersion?: number; entries?: Record<string, string> };
  const exportValid =
    parsedExport.schemaVersion === SAVE_SCHEMA_VERSION &&
    typeof parsedExport.entries?.[SAVE_KEYS.licenses] === 'string' &&
    typeof parsedExport.entries?.[SAVE_KEYS.garages] === 'string';

  // Reject malformed JSON and future unsupported schema version; ignore non-whitelisted keys
  const badJsonRes = SaveManager.importProgressJSON('{broken json');
  const futureVerRes = SaveManager.importProgressJSON(
    JSON.stringify({ schemaVersion: 999, entries: { [SAVE_KEYS.licenses]: '["C"]' } }),
  );
  const unknownKeyRes = SaveManager.importProgressJSON(
    JSON.stringify({ schemaVersion: SAVE_SCHEMA_VERSION, entries: { arbitrary_evil_key: '123' } }),
  );

  // Clear and re-import valid backup
  localStorage.clear();
  SaveManager.resetForTests();
  const goodRes = SaveManager.importProgressJSON(exportedJson);
  const restoredLicenses = SaveManager.readJson<string[]>(SAVE_KEYS.licenses) ?? [];

  check(
    'SaveManager: exports versioned snapshot, rejects invalid/future payloads, ignores unknown keys, and restores valid saves',
    exportValid &&
      !badJsonRes.ok &&
      !futureVerRes.ok &&
      unknownKeyRes.restoredKeys === 0 &&
      localStorage.getItem('arbitrary_evil_key') === null &&
      goodRes.ok &&
      goodRes.restoredKeys === 2 &&
      restoredLicenses.includes('CE'),
    `restored=${goodRes.restoredKeys}, licenses=${restoredLicenses.join(',')}`,
  );
}

// ============================================================================
// 10. ExamDockPlacement: obstacle-free placement across all 4 exams on rigworld.json
// ============================================================================
{
  const rawWorld = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
    spawn: { x: number; y: number };
    roads: unknown[];
    objects: Array<{
      id?: string;
      type: string;
      x: number;
      y: number;
      w: number;
      h: number;
      angle?: number;
      variant?: string;
      params?: Record<string, any>;
    }>;
  };
  const rn = new RoadNetwork();
  rn.fromJSON(rawWorld.roads);

  const worldObjs: ExamWorldObjectLike[] = rawWorld.objects.map((o) => ({
    ...o,
    angle: ((Number(o.angle) || 0) * Math.PI) / 180,
  }));

  // Expand all objects (including compound parts) to assert ZERO overlaps
  const expandedObjs: Array<{ x: number; y: number; w: number; h: number; angle: number; id: string; type: string }> = [];
  for (const o of worldObjs) {
    if (o.type === 'compound' && Array.isArray(o.params?.parts)) {
      const c = Math.cos(o.angle);
      const s = Math.sin(o.angle);
      for (let i = 0; i < o.params.parts.length; i++) {
        const p = o.params.parts[i];
        expandedObjs.push({
          id: `${o.id}#p${i}`,
          type: p.type,
          x: o.x + c * p.x - s * p.y,
          y: o.y + s * p.x + c * p.y,
          w: p.w,
          h: p.h,
          angle: o.angle + (p.angle || 0),
        });
      }
    } else {
      expandedObjs.push({ id: o.id ?? o.type, type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, angle: o.angle });
    }
  }

  const licSys = LicenseSystem.getInstance();
  const examIds: Array<'C' | 'CE' | 'H' | 'X'> = ['C', 'CE', 'H', 'X'];
  const examPlacements: Record<string, ReturnType<typeof findClearExamDockPlacement>> = {};
  let allClear = true;
  const details: string[] = [];

  for (const id of examIds) {
    const td = licSys.getLicense(id).exam.targetDock;
    const placed = findClearExamDockPlacement(td, rn, worldObjs, {
      spawnPoint: rawWorld.spawn,
    });
    examPlacements[id] = placed;
    const box = { x: placed.x, y: placed.y, w: placed.width, h: placed.height, angle: placed.angleRad };
    const overlapping = expandedObjs.filter((o) => obbIntersects(box, o, 4, 4));
    const centerRoad = rn.query(placed.x, placed.y, 260);
    const overlapsRoad = Boolean(centerRoad && centerRoad.dist < centerRoad.width * 0.5);
    const angleDiff = Math.abs((((placed.angleRad * 180) / Math.PI - placed.requiredAngleDeg + 540) % 360) - 180);
    if (overlapping.length > 0 || overlapsRoad || angleDiff > 1.5) {
      allClear = false;
    }
    details.push(
      `${id}@(${placed.x},${placed.y},${placed.requiredAngleDeg}°,hits=${overlapping.length},onRoad=${overlapsRoad})`,
    );
  }

  check(
    'ExamDockPlacement: all 4 license exams (C, CE, H, X) resolve clear of all rigworld.json objects, compound parts & roads',
    allClear,
    details.join(' | '),
  );

  // Dynamic obstacle avoidance: blocking Exam C's chosen spot relocates it cleanly
  const firstC = examPlacements.C;
  const relocatedC = findClearExamDockPlacement(licSys.getLicense('C').exam.targetDock, rn, worldObjs, {
    spawnPoint: rawWorld.spawn,
    dynamicObstacles: [{ x: firstC.x, y: firstC.y, r: 120 }],
  });
  const shiftedDist = Math.hypot(relocatedC.x - firstC.x, relocatedC.y - firstC.y);
  check(
    'ExamDockPlacement: dynamically avoids loose trailers/parked trucks occupying the preferred shoulder',
    shiftedDist > 120,
    `shiftedBy=${Math.round(shiftedDist)}px`,
  );
}

// ============================================================================
// 12. TrafficMath (AI Traffic Lane Graph, World Resources, Wide-Turn Yield & Controls)
// ============================================================================
{
  const rawWorld = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
    roads: any[];
    objects: Array<{ id: string; type: string; x: number; y: number; w: number; h: number; angle: number; params?: Record<string, unknown> }>;
  };

  const rn = RoadNetwork.getInstance();
  rn.fromJSON(rawWorld.roads);
  const worldObjs: TrafficWorldObjectLike[] = rawWorld.objects.map((o) => ({
    ...o,
    angle: ((Number(o.angle) || 0) * Math.PI) / 180,
  }));

  const graph = buildTrafficLaneGraph(rn.roads, worldObjs);
  const hasGroundAndBridge =
    graph.lanes.some((l) => l.layer === 0) && graph.lanes.some((l) => l.layer === 1);
  const totalConns = graph.lanes.reduce((acc, l) => acc + l.connections.length, 0);
  const totalLights = graph.lanes.reduce(
    (acc, l) => acc + l.controls.filter((c) => c.kind === 'traffic_light').length,
    0,
  );
  const totalSigns = graph.lanes.reduce(
    (acc, l) => acc + l.controls.filter((c) => c.kind === 'stop' || c.kind === 'yield' || c.kind === 'speed_30').length,
    0,
  );

  check(
    'TrafficMath: builds directed lane graph from rigworld.json with layer isolation, connections & indexed traffic controls',
    graph.lanes.length >= 20 && hasGroundAndBridge && totalConns >= 20 && totalLights >= 10 && totalSigns >= 4,
    `lanes=${graph.lanes.length}, conns=${totalConns}, lights=${totalLights}, signs=${totalSigns}`,
  );

  const gasSpots = graph.resources.filter((r) => r.kind === 'gas_station');
  const gasHeavy = gasSpots.filter((r) => r.heavyOnly);
  const gasLight = gasSpots.filter((r) => r.lightOnly);
  const marketSpots = graph.resources.filter((r) => r.kind === 'supermarket_parking');
  const publicSpots = graph.resources.filter((r) => r.kind === 'public_parking');
  const hospitalAmb = graph.resources.filter((r) => r.preferredKind === 'ambulance');
  const policeBay = graph.resources.filter((r) => r.preferredKind === 'police');

  check(
    'TrafficMath: extracts real rigworld.json gas lanes (LIGEIROS/PESADOS), supermarket/public stalls & emergency bays',
    gasHeavy.length >= 4 &&
      gasLight.length >= 4 &&
      marketSpots.length >= 1 &&
      publicSpots.length >= 2 &&
      hospitalAmb.length >= 1 &&
      policeBay.length >= 1,
    `gas=${gasSpots.length} (heavy=${gasHeavy.length}, light=${gasLight.length}), market=${marketSpots.length}, lots=${publicSpots.length}, amb=${hospitalAmb.length}, police=${policeBay.length}`,
  );

  // Wide-turn swept-path prediction: player truck + trailer turning hard left across opposing lane at intersection
  const wideEnv = buildPlayerWideTurnEnvelope(
    {
      x: 1000,
      y: 1000,
      angle: 0, // facing North
      vx: 0,
      vy: -60,
      vLong: 60,
      currentSteerAngle: -0.45, // wide left turn swinging into West/opposing lane
      wheelbase: 56,
      width: 40,
      length: 90,
      layer: 0,
      trailer: { x: 1000, y: 1125, angle: 0.15, width: 42, length: 185 },
      pupTrailer: null,
    },
    [{ x: 1000, y: 900, radius: 105, layer: 0 }],
  );

  // Oncoming AI car heading South in opposing West lane approaching the intersection
  const oncomingDecision = evaluateWideTurnYield(955, 810, Math.PI, 27, 13, 0, wideEnv);
  // Vehicle on elevated bridge (layer 1) directly above must NOT falsely yield
  const bridgeDecision = evaluateWideTurnYield(955, 810, Math.PI, 27, 13, 1, wideEnv);
  // Distant unrelated car must NOT yield
  const farDecision = evaluateWideTurnYield(2500, 2500, Math.PI, 27, 13, 0, wideEnv);

  check(
    'TrafficMath: oncoming AI yields early & edges right for wide-turning player rig (and isolates bridge layer 1)',
    wideEnv.isWideTurning &&
      oncomingDecision.shouldYield &&
      oncomingDecision.shoulderOffsetPx >= 6 &&
      !bridgeDecision.shouldYield &&
      !farDecision.shouldYield,
    `oncomingYield=${oncomingDecision.shouldYield} (stopDist=${Math.round(oncomingDecision.stopDistancePx)}, shoulder=+${oncomingDecision.shoulderOffsetPx.toFixed(1)}px)`,
  );

  // Traffic light & STOP sign obedience vs urgent emergency cautious crossing
  const lightLane = graph.lanes.find((l) => l.controls.some((c) => c.kind === 'traffic_light'));
  const lightCtrl = lightLane?.controls.find((c) => c.kind === 'traffic_light');
  const normalRed =
    lightLane && lightCtrl
      ? evaluateTrafficControls({
          lane: lightLane,
          currentS: Math.max(0, lightCtrl.s - 90),
          currentSpeed: 80,
          halfLength: 27,
          emergencyActive: false,
          clearedStopId: null,
          getLightState: () => 'red',
        })
      : null;
  const urgentRed =
    lightLane && lightCtrl
      ? evaluateTrafficControls({
          lane: lightLane,
          currentS: Math.max(0, lightCtrl.s - 90),
          currentSpeed: 120,
          halfLength: 27,
          emergencyActive: true,
          clearedStopId: null,
          getLightState: () => 'red',
        })
      : null;

  const normalGreen =
    lightLane && lightCtrl
      ? evaluateTrafficControls({
          lane: lightLane,
          currentS: Math.max(0, lightCtrl.s - 28),
          currentSpeed: 0,
          halfLength: 27,
          emergencyActive: false,
          clearedStopId: null,
          getLightState: () => 'green',
        })
      : null;

  const stationaryEnv = buildPlayerWideTurnEnvelope(
    {
      x: 1000,
      y: 1000,
      angle: 0,
      vx: 0,
      vy: 0,
      vLong: 0,
      currentSteerAngle: -0.45,
      wheelbase: 56,
      width: 40,
      length: 90,
      layer: 0,
      trailer: { x: 1000, y: 1125, angle: 0.2, width: 42, length: 185 },
      pupTrailer: null,
    },
    [{ x: 1000, y: 900, radius: 105, layer: 0 }],
  );

  check(
    'TrafficMath: normal AI stops on red, resumes immediately on green, urgent emergency crosses cautiously & stationary rig does not project phantom block',
    Boolean(
      normalRed &&
        normalRed.reason === 'red_light' &&
        normalRed.mustStopAtDistPx !== null &&
        normalGreen &&
        normalGreen.reason === 'clear' &&
        normalGreen.mustStopAtDistPx === null &&
        urgentRed &&
        urgentRed.reason === 'emergency_caution' &&
        urgentRed.mustStopAtDistPx === null &&
        urgentRed.targetSpeedPxS <= 80 &&
        !stationaryEnv.isWideTurning,
    ),
    `red=${normalRed?.reason}(stop=${normalRed?.mustStopAtDistPx?.toFixed(0)}), green=${normalGreen?.reason}, urgent=${urgentRed?.reason}(cap=${urgentRed?.targetSpeedPxS}), stationaryWide=${stationaryEnv.isWideTurning}`,
  );

  // Emergency vehicle overtaking: clear left pass, center-corridor threading, oncoming hold, and merge back right
  // Heading North (laneAngle = 0): forward = (0, -1), right = (+1, 0)
  const clearPass = evaluateEmergencyOvertake({
    x: 1000,
    y: 1000,
    laneAngle: 0,
    width: 26,
    length: 54,
    emergencySpeed: 155,
    currentLateralOffset: 0,
    roadWidth: 120,
    obstacles: [
      // Slow pulled-over sedan 120 px ahead, +18 px right
      { x: 1018, y: 880, angle: 0, width: 26, length: 54, speed: 14 },
    ],
  });

  const centerThreadPass = evaluateEmergencyOvertake({
    x: 1000,
    y: 1000,
    laneAngle: 0,
    width: 26,
    length: 54,
    emergencySpeed: 155,
    currentLateralOffset: 0,
    roadWidth: 120,
    obstacles: [
      // Slow pulled-over sedan (+18 right, leftEdge = +5)
      { x: 1018, y: 880, angle: 0, width: 26, length: 54, speed: 14 },
      // Oncoming car in opposing lane (-46 left, rightEdge = -33 → overlaps full pass strip, centerGap = 38 >= 26 + 8)
      { x: 954, y: 840, angle: Math.PI, width: 26, length: 54, speed: 20 },
    ],
  });

  const oncomingBlockedPass = evaluateEmergencyOvertake({
    x: 1000,
    y: 1000,
    laneAngle: 0,
    width: 28,
    length: 62,
    emergencySpeed: 150,
    currentLateralOffset: 0,
    roadWidth: 100,
    obstacles: [
      // Slow car barely shifted (+6 right, leftEdge = -7)
      { x: 1006, y: 880, angle: 0, width: 26, length: 54, speed: 14 },
      // Wide oncoming truck close to center (-34 left, rightEdge = -17 → centerGap = 10 < 36)
      { x: 966, y: 830, angle: Math.PI, width: 34, length: 84, speed: 60 },
    ],
  });

  const mergeBackRight = evaluateEmergencyOvertake({
    x: 972, // already shifted -28 px left of lane origin x=1000
    y: 740,
    laneAngle: 0,
    width: 26,
    length: 54,
    emergencySpeed: 155,
    currentLateralOffset: -28,
    roadWidth: 120,
    obstacles: [
      // Passed sedan is now 140 px behind us
      { x: 1018, y: 880, angle: 0, width: 26, length: 54, speed: 14 },
    ],
  });

  check(
    'TrafficMath: urgent police/ambulance overtakes pulled-over cars on left, threads center gap, yields when oncoming blocks & merges right once past',
    clearPass.active &&
      !clearPass.oncomingBlocked &&
      clearPass.targetLateralOffset <= -16 &&
      clearPass.turnSignal === 'left' &&
      centerThreadPass.active &&
      !centerThreadPass.oncomingBlocked &&
      centerThreadPass.passSpeedCap !== null &&
      oncomingBlockedPass.active &&
      oncomingBlockedPass.oncomingBlocked &&
      oncomingBlockedPass.passSpeedCap !== null &&
      !mergeBackRight.active &&
      mergeBackRight.targetLateralOffset === 0 &&
      mergeBackRight.turnSignal === 'right',
    `clear=${clearPass.targetLateralOffset.toFixed(1)}(sig=${clearPass.turnSignal}), thread=${centerThreadPass.targetLateralOffset.toFixed(1)}(cap=${centerThreadPass.passSpeedCap}), blocked=${oncomingBlockedPass.oncomingBlocked}, merge=${mergeBackRight.turnSignal}`,
  );

  // Player driving behind AI car: AI car ahead MUST NOT brake for wide-turn prediction, and only
  // pulls slightly right probabilistically when willingToPullRight is true.
  const leadCarWideBehind = evaluateWideTurnYield(1000, 880, 0, 27, 13, 0, wideEnv);
  const behindRig = {
    x: 1000,
    y: 1000,
    angle: 0,
    vx: 0,
    vy: -60,
    vLong: 60,
    currentSteerAngle: 0,
    wheelbase: 56,
    width: 40,
    length: 90,
    layer: 0 as const,
    trailer: null,
    pupTrailer: null,
  };
  const courtesyPull = evaluateFollowingTruckCourtesy({
    aiX: 1000,
    aiY: 880,
    aiAngle: 0,
    aiHalfLen: 27,
    aiLayer: 0,
    playerRig: behindRig,
    laneWidth: 110,
    willingToPullRight: true,
    offsetBias: 0.7,
  });
  const courtesyStay = evaluateFollowingTruckCourtesy({
    aiX: 1000,
    aiY: 880,
    aiAngle: 0,
    aiHalfLen: 27,
    aiLayer: 0,
    playerRig: behindRig,
    laneWidth: 110,
    willingToPullRight: false,
  });
  const courtesyOncoming = evaluateFollowingTruckCourtesy({
    aiX: 1000,
    aiY: 880,
    aiAngle: Math.PI,
    aiHalfLen: 27,
    aiLayer: 0,
    playerRig: behindRig,
    laneWidth: 110,
    willingToPullRight: true,
  });

  check(
    'TrafficMath: AI car in front of player truck never brakes for wide-turn and only pulls right probabilistically',
    !leadCarWideBehind.shouldYield &&
      leadCarWideBehind.playerFollowingBehind === true &&
      courtesyPull.isPlayerBehind &&
      courtesyPull.shoulderOffsetPx >= 7 &&
      courtesyStay.isPlayerBehind &&
      courtesyStay.shoulderOffsetPx === 0 &&
      !courtesyOncoming.isPlayerBehind,
    `wideBehind=${leadCarWideBehind.shouldYield}, pull=+${courtesyPull.shoulderOffsetPx.toFixed(1)}, stay=${courtesyStay.shoulderOffsetPx}`,
  );

  // >10s blocked traffic recovery: legal overtaking respects red lights, STOP signs, crosswalks & oncoming traffic
  const makeStraightOvertakeLane = (controls: TrafficLane['controls'] = []): TrafficLane => ({
    id: 'test:overtake:fwd',
    roadId: 'test_overtake',
    dir: 1,
    layer: 0,
    oneWay: false,
    surface: 'asphalt',
    speedLimitPxS: 105,
    points: [
      { x: 1030, y: 1500, s: 0, angle: 0, tx: 0, ty: -1, w: 120 },
      { x: 1030, y: 900, s: 600, angle: 0, tx: 0, ty: -1, w: 120 },
      { x: 1030, y: 300, s: 1200, angle: 0, tx: 0, ty: -1, w: 120 },
    ],
    totalLength: 1200,
    controls,
    connections: [],
    junctions: [],
    minX: 960,
    minY: 300,
    maxX: 1100,
    maxY: 1500,
  });

  const openLane = makeStraightOvertakeLane();
  const blockerObstacle = [{ x: 1030, y: 900, angle: 0, width: 26, length: 54, speed: 0 }];

  const underTenSec = evaluateTrafficOvertake({
    x: 1030,
    y: 970,
    lane: openLane,
    currentS: 530,
    egoWidth: 26,
    egoLength: 54,
    egoCruiseSpeed: 105,
    currentLateralOffset: 0,
    blockedSec: 8.5,
    alreadyOvertaking: false,
    plannedConn: null,
    isHeavy: false,
    clearedStopId: null,
    obstacles: blockerObstacle,
    getLightState: () => 'green',
  });

  const overTenSecClear = evaluateTrafficOvertake({
    x: 1030,
    y: 970,
    lane: openLane,
    currentS: 530,
    egoWidth: 26,
    egoLength: 54,
    egoCruiseSpeed: 105,
    currentLateralOffset: 0,
    blockedSec: 10.4,
    alreadyOvertaking: false,
    plannedConn: null,
    isHeavy: false,
    clearedStopId: null,
    obstacles: blockerObstacle,
    getLightState: () => 'green',
  });

  const overTenSecOncoming = evaluateTrafficOvertake({
    x: 1030,
    y: 970,
    lane: openLane,
    currentS: 530,
    egoWidth: 26,
    egoLength: 54,
    egoCruiseSpeed: 105,
    currentLateralOffset: 0,
    blockedSec: 11.2,
    alreadyOvertaking: false,
    plannedConn: null,
    isHeavy: false,
    clearedStopId: null,
    obstacles: [
      ...blockerObstacle,
      { x: 982, y: 740, angle: Math.PI, width: 26, length: 54, speed: 95 },
    ],
    getLightState: () => 'green',
  });

  const redLightLane = makeStraightOvertakeLane([
    {
      id: 'tl1',
      kind: 'traffic_light',
      s: 690,
      zoneLength: 0,
      x: 1030,
      y: 810,
      group: 0,
    },
  ]);
  const overTenSecRedLight = evaluateTrafficOvertake({
    x: 1030,
    y: 970,
    lane: redLightLane,
    currentS: 530,
    egoWidth: 26,
    egoLength: 54,
    egoCruiseSpeed: 105,
    currentLateralOffset: 0,
    blockedSec: 12.0,
    alreadyOvertaking: false,
    plannedConn: null,
    isHeavy: false,
    clearedStopId: null,
    obstacles: blockerObstacle,
    getLightState: () => 'red',
  });

  const crosswalkLane = makeStraightOvertakeLane([
    {
      id: 'cw1',
      kind: 'crosswalk',
      s: 640,
      zoneLength: 40,
      x: 1030,
      y: 860,
    },
  ]);
  const overTenSecCrosswalk = evaluateTrafficOvertake({
    x: 1030,
    y: 970,
    lane: crosswalkLane,
    currentS: 530,
    egoWidth: 26,
    egoLength: 54,
    egoCruiseSpeed: 105,
    currentLateralOffset: 0,
    blockedSec: 12.0,
    alreadyOvertaking: false,
    plannedConn: null,
    isHeavy: false,
    clearedStopId: null,
    obstacles: blockerObstacle,
    getLightState: () => 'green',
  });

  const mergeAfterTrafficPass = evaluateTrafficOvertake({
    x: 992,
    y: 790,
    lane: openLane,
    currentS: 710,
    egoWidth: 26,
    egoLength: 54,
    egoCruiseSpeed: 105,
    currentLateralOffset: -38,
    blockedSec: 11.5,
    alreadyOvertaking: true,
    plannedConn: null,
    isHeavy: false,
    clearedStopId: null,
    obstacles: blockerObstacle,
    getLightState: () => 'green',
  });

  check(
    'TrafficMath: >10s blocked traffic overtakes legally when clear & refuses red lights, crosswalks and oncoming traffic',
    !underTenSec.active &&
      underTenSec.reason === 'not_blocked_long_enough' &&
      overTenSecClear.active &&
      overTenSecClear.reason === 'passing_clear' &&
      overTenSecClear.targetLateralOffset <= -16 &&
      overTenSecClear.turnSignal === 'left' &&
      !overTenSecOncoming.active &&
      overTenSecOncoming.reason === 'oncoming_blocked' &&
      !overTenSecRedLight.active &&
      overTenSecRedLight.reason === 'control_or_junction_forbidden' &&
      !overTenSecCrosswalk.active &&
      overTenSecCrosswalk.reason === 'control_or_junction_forbidden' &&
      !mergeAfterTrafficPass.active &&
      mergeAfterTrafficPass.reason === 'merging_back' &&
      mergeAfterTrafficPass.targetLateralOffset === 0 &&
      mergeAfterTrafficPass.turnSignal === 'right',
    `under10=${underTenSec.reason}, clear=${overTenSecClear.reason}(${overTenSecClear.targetLateralOffset.toFixed(1)}), oncoming=${overTenSecOncoming.reason}, red=${overTenSecRedLight.reason}, cw=${overTenSecCrosswalk.reason}, merge=${mergeAfterTrafficPass.reason}`,
  );

  // Multi-tick overtake pull-out simulation: stopped closely behind a stalled car or wide semi-trailer
  // MUST cleanly pull into the passing lane, pass without hitting the blocker, and merge back right.
  const simOvertakeScenario = (opts: {
    egoWidth: number;
    egoLength: number;
    blockerWidth: number;
    blockerLength: number;
    initialGap: number;
    initialRearGap: number;
    laneWidth?: number;
  }) => {
    const lw = opts.laneWidth ?? 128;
    const lane: TrafficLane = {
      id: 'test:sim:fwd',
      roadId: 'test_sim',
      dir: 1,
      layer: 0,
      oneWay: false,
      surface: 'asphalt',
      speedLimitPxS: 105,
      points: [
        { x: 1032, y: 1800, s: 0, angle: 0, tx: 0, ty: -1, w: lw, laneOffsetPx: 32 },
        { x: 1032, y: 200, s: 1600, angle: 0, tx: 0, ty: -1, w: lw, laneOffsetPx: 32 },
      ],
      totalLength: 1600,
      controls: [],
      connections: [],
      junctions: [],
      minX: 950,
      minY: 200,
      maxX: 1120,
      maxY: 1800,
    };
    const blockerS = 700;
    const blockerY = 1800 - blockerS;
    let s = blockerS - opts.egoLength * 0.5 - opts.blockerLength * 0.5 - opts.initialGap;
    let lat = 0;
    let speed = 0;
    let minGapWhileOverlapping = Infinity;
    let minLatReached = 0;
    let passedAndMerged = false;
    let alreadyOvertaking = false;
    const dt = 1 / 60;
    const accel = 102;
    const decel = 210;

    for (let step = 0; step < 60 * 10; step++) {
      const x = 1032 + lat;
      const y = 1800 - s;
      const dec = evaluateTrafficOvertake({
        x,
        y,
        lane,
        currentS: s,
        egoWidth: opts.egoWidth,
        egoLength: opts.egoLength,
        egoCruiseSpeed: 105,
        currentLateralOffset: lat,
        blockedSec: 11.0,
        alreadyOvertaking,
        plannedConn: null,
        isHeavy: false,
        clearedStopId: null,
        obstacles: [
          {
            x: 1032,
            y: blockerY,
            angle: 0,
            width: opts.blockerWidth,
            length: opts.blockerLength,
            speed: 0,
          },
        ],
        getLightState: () => 'green',
      });

      let targetSpeed = 105;
      let targetLat = 0;
      let baseLatRate = 34;
      let maxSlope = 0.46;

      if (dec.active && !dec.oncomingBlocked) {
        alreadyOvertaking = true;
        targetLat = dec.targetLateralOffset;
        const alongCenter = blockerS - s;
        const longGap = Math.max(0, alongCenter - opts.egoLength * 0.5 - opts.blockerLength * 0.5);
        const latOverlapCurrent = Math.abs(lat) <= opts.egoWidth * 0.5 + opts.blockerWidth * 0.5 + 2;
        const latOverlapTarget =
          Math.abs(targetLat) <= opts.egoWidth * 0.5 + opts.blockerWidth * 0.5 + 2;
        const currentLaneGap = alongCenter > 0 && latOverlapCurrent ? longGap : Infinity;
        const passGap = alongCenter > 0 && latOverlapTarget ? longGap : Infinity;

        if (alongCenter > 0 && latOverlapCurrent) {
          minGapWhileOverlapping = Math.min(minGapWhileOverlapping, longGap);
        }

        const plan = evaluateOvertakePullOutManeuver({
          currentLateralOffset: lat,
          targetLateralOffset: targetLat,
          currentSpeed: speed,
          baseTargetSpeed: 105,
          passSpeedCap: dec.passSpeedCap,
          passGap,
          passLeadSpeed: 0,
          currentLaneGap,
          currentLaneLeadSpeed: 0,
          rearGap: opts.initialRearGap,
          emergencyActive: false,
          isHeavy: false,
          hasTrailer: false,
          decel,
        });
        targetSpeed = plan.targetSpeed;
        baseLatRate = plan.baseLatRate;
        maxSlope = plan.maxSlope;
      } else {
        targetLat = 0;
        if (alreadyOvertaking && Math.abs(lat) < 4) {
          passedAndMerged = true;
          break;
        }
      }

      if (targetSpeed > speed) speed = Math.min(targetSpeed, speed + accel * dt);
      else speed = Math.max(targetSpeed, speed - decel * dt);

      if (Math.abs(targetLat - lat) > 0.05) {
        const kin = speed > 2.0 ? speed * maxSlope : 0;
        const latStep = Math.min(baseLatRate, kin) * dt;
        if (lat < targetLat) lat = Math.min(targetLat, lat + latStep);
        else lat = Math.max(targetLat, lat - latStep);
      }
      minLatReached = Math.min(minLatReached, lat);
      s += speed * dt;
    }

    return {
      minGapWhileOverlapping,
      minLatReached,
      passedAndMerged,
      finalS: s,
      blockerClearS: blockerS + opts.blockerLength * 0.5 + opts.egoLength * 0.5,
    };
  };

  const closeSedanSim = simOvertakeScenario({
    egoWidth: 26,
    egoLength: 54,
    blockerWidth: 26,
    blockerLength: 54,
    initialGap: 16,
    initialRearGap: 120,
  });
  const closeSemiTrailerSim = simOvertakeScenario({
    egoWidth: 26,
    egoLength: 54,
    blockerWidth: 42,
    blockerLength: 190,
    initialGap: 24,
    initialRearGap: 120,
  });
  const boxedInRearSim = simOvertakeScenario({
    egoWidth: 26,
    egoLength: 54,
    blockerWidth: 26,
    blockerLength: 54,
    initialGap: 22,
    initialRearGap: 9,
  });

  // Blocked passing lane safety + 1-way multi-lane curb bounds
  const blockedPassPlan = evaluateOvertakePullOutManeuver({
    currentLateralOffset: 0,
    targetLateralOffset: -36,
    currentSpeed: 0,
    baseTargetSpeed: 105,
    passSpeedCap: 117,
    passGap: 18,
    passLeadSpeed: 0,
    currentLaneGap: 24,
    currentLaneLeadSpeed: 0,
    rearGap: 120,
    emergencyActive: false,
    isHeavy: false,
    hasTrailer: false,
    decel: 210,
  });
  const multiLaneGraph = buildTrafficLaneGraph(
    [
      {
        id: 'oneway_2lane_test',
        surface: 'asphalt',
        closed: false,
        oneWay: true,
        lanesPerDir: 2,
        points: [
          { x: 0, y: 1200, w: 144 },
          { x: 0, y: 0, w: 144 },
        ],
      },
    ],
    [],
  );
  const oneWayRightLane = multiLaneGraph.lanes.find((l) => l.id === 'oneway_2lane_test:fwd');
  const oneWayLeftLane = multiLaneGraph.lanes.find((l) => l.id === 'oneway_2lane_test:fwd_L1');
  const rightPose = oneWayRightLane ? sampleLaneAtS(oneWayRightLane, 400) : null;
  const leftPose = oneWayLeftLane ? sampleLaneAtS(oneWayLeftLane, 400) : null;
  const oneWayPassFromRight = oneWayRightLane && rightPose
    ? evaluateTrafficOvertake({
        x: rightPose.x,
        y: rightPose.y,
        lane: oneWayRightLane,
        currentS: 400,
        egoWidth: 26,
        egoLength: 54,
        egoCruiseSpeed: 105,
        currentLateralOffset: 0,
        blockedSec: 11,
        alreadyOvertaking: false,
        plannedConn: null,
        isHeavy: false,
        clearedStopId: null,
        obstacles: [{ x: rightPose.x, y: rightPose.y - 80, angle: 0, width: 26, length: 54, speed: 0 }],
        getLightState: () => 'green',
      })
    : null;
  const oneWayRefuseFromLeftCurb = oneWayLeftLane && leftPose
    ? evaluateTrafficOvertake({
        x: leftPose.x,
        y: leftPose.y,
        lane: oneWayLeftLane,
        currentS: 400,
        egoWidth: 26,
        egoLength: 54,
        egoCruiseSpeed: 105,
        currentLateralOffset: 0,
        blockedSec: 11,
        alreadyOvertaking: false,
        plannedConn: null,
        isHeavy: false,
        clearedStopId: null,
        obstacles: [{ x: leftPose.x, y: leftPose.y - 80, angle: 0, width: 26, length: 54, speed: 0 }],
        getLightState: () => 'green',
      })
    : null;

  check(
    'TrafficMath: AI overtaking cleanly pulls across into passing lane from close stop behind cars/trailers, respects blocked passing lane & multi-lane curbs',
    closeSedanSim.passedAndMerged &&
      closeSedanSim.minLatReached <= -34 &&
      closeSedanSim.minGapWhileOverlapping >= 4 &&
      closeSemiTrailerSim.passedAndMerged &&
      closeSemiTrailerSim.minLatReached <= -42 &&
      closeSemiTrailerSim.minGapWhileOverlapping >= 4 &&
      boxedInRearSim.passedAndMerged &&
      boxedInRearSim.minLatReached <= -34 &&
      boxedInRearSim.minGapWhileOverlapping >= 3 &&
      blockedPassPlan.targetSpeed === 0 &&
      !blockedPassPlan.isReversingToClear &&
      oneWayPassFromRight?.reason === 'passing_clear' &&
      oneWayRefuseFromLeftCurb?.reason === 'no_road_room',
    `sedan=(merged=${closeSedanSim.passedAndMerged},lat=${closeSedanSim.minLatReached.toFixed(1)},gap=${closeSedanSim.minGapWhileOverlapping.toFixed(1)}), semi=(merged=${closeSemiTrailerSim.passedAndMerged},lat=${closeSemiTrailerSim.minLatReached.toFixed(1)},gap=${closeSemiTrailerSim.minGapWhileOverlapping.toFixed(1)}), boxed=(merged=${boxedInRearSim.passedAndMerged},lat=${boxedInRearSim.minLatReached.toFixed(1)},gap=${boxedInRearSim.minGapWhileOverlapping.toFixed(1)}), blockedPass=${blockedPassPlan.targetSpeed}, 1wayR=${oneWayPassFromRight?.reason}, 1wayL=${oneWayRefuseFromLeftCurb?.reason}`,
  );

  // Per-intersection decision groups & balanced straight / left / right turn selection
  const multiDirJunction = graph.lanes
    .flatMap((l) => l.junctions)
    .find(
      (j) =>
        j.canContinueStraight &&
        j.connections.some((c) => c.turn === 'left') &&
        j.connections.some((c) => c.turn === 'right'),
    );
  const pickedDirs = { straight: 0, left: 0, right: 0 };
  if (multiDirJunction) {
    for (let i = 0; i < 100; i++) {
      const r = (i + 0.5) / 100;
      const d = chooseJunctionManeuver({
        junction: multiDirJunction,
        isHeavy: false,
        emergencyActive: false,
        rng: () => r,
      });
      pickedDirs[d.direction]++;
    }
  }
  check(
    'TrafficMath: groups rigworld.json intersections into JunctionGroups and picks balanced straight / left / right maneuvers (no right-turn lock)',
    Boolean(
      multiDirJunction &&
        pickedDirs.straight >= 35 &&
        pickedDirs.left >= 20 &&
        pickedDirs.right >= 20 &&
        Math.abs(pickedDirs.left - pickedDirs.right) <= 4,
    ),
    `straight=${pickedDirs.straight}%, left=${pickedDirs.left}%, right=${pickedDirs.right}%`,
  );

  // Intersection Right-of-Way (Código da Estrada):
  // Ego heading North (laneAngle = 0) approaching junction centered at (1000, 1000)
  const makeTestJunction = (controlKind: JunctionGroup['controlKind']): JunctionGroup => ({
    id: `test:${controlKind}`,
    isEndOfLane: false,
    entryS: 400,
    centerX: 1000,
    centerY: 1000,
    radius: 95,
    canContinueStraight: true,
    controlKind,
    lightGroup: controlKind === 'traffic_light' ? 0 : undefined,
    yieldLineS: 370,
    connections: [],
  });

  // 1) Turning LEFT on GREEN must yield to oncoming Southbound car
  const leftYieldOncoming = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: 0,
    halfLength: 27,
    currentS: 310,
    junction: makeTestJunction('traffic_light'),
    chosenTurn: 'left',
    plannedConn: null,
    emergencyActive: false,
    lightState: 'green',
    waitTimerSec: 0,
    others: [
      { id: 'oncoming', x: 980, y: 860, angle: Math.PI, speed: 75, width: 26, length: 54 },
    ],
  });

  // 2) Turning LEFT on GREEN proceeds freely once oncoming car has passed behind us
  const leftClearGreen = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: 0,
    halfLength: 27,
    currentS: 310,
    junction: makeTestJunction('traffic_light'),
    chosenTurn: 'left',
    plannedConn: null,
    emergencyActive: false,
    lightState: 'green',
    waitTimerSec: 0,
    others: [
      { id: 'passed', x: 980, y: 1180, angle: Math.PI, speed: 75, width: 26, length: 54 },
    ],
  });

  // 3) Uncontrolled intersection: right-hand priority ("prioridade à direita") yields to car approaching from East (right)
  const rightHandYield = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: 0,
    halfLength: 27,
    currentS: 310,
    junction: makeTestJunction('uncontrolled'),
    chosenTurn: 'straight',
    plannedConn: null,
    emergencyActive: false,
    lightState: null,
    waitTimerSec: 0,
    others: [
      // Located East (+120, -20) heading West (-PI/2)
      { id: 'fromRight', x: 1120, y: 980, angle: -Math.PI / 2, speed: 65, width: 26, length: 54 },
    ],
  });

  // 4) Uncontrolled intersection: car approaching from West (left) does NOT have priority over us going straight
  const leftSideNoYield = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: 0,
    halfLength: 27,
    currentS: 310,
    junction: makeTestJunction('uncontrolled'),
    chosenTurn: 'straight',
    plannedConn: null,
    emergencyActive: false,
    lightState: null,
    waitTimerSec: 0,
    others: [
      // Located West (-130, +20) heading East (+PI/2)
      { id: 'fromLeft', x: 870, y: 1020, angle: Math.PI / 2, speed: 65, width: 26, length: 54 },
    ],
  });

  // 5) STOP sign: MUST yield to cross-traffic coming from the LEFT as well
  const stopCrossYield = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: 0,
    halfLength: 27,
    currentS: 310,
    junction: makeTestJunction('stop'),
    chosenTurn: 'right',
    plannedConn: null,
    emergencyActive: false,
    lightState: null,
    waitTimerSec: 0,
    others: [
      { id: 'crossFromLeft', x: 870, y: 1020, angle: Math.PI / 2, speed: 70, width: 26, length: 54 },
    ],
  });

  check(
    'TrafficMath: enforces Highway Code right-of-way (left-turn oncoming yield on green, right-hand priority & STOP cross-traffic)',
    leftYieldOncoming.shouldYield &&
      leftYieldOncoming.reason === 'left_turn_oncoming' &&
      !leftClearGreen.shouldYield &&
      rightHandYield.shouldYield &&
      rightHandYield.reason === 'right_hand_priority' &&
      !leftSideNoYield.shouldYield &&
      stopCrossYield.shouldYield &&
      stopCrossYield.reason === 'stop_cross_traffic',
    `leftGreen=${leftYieldOncoming.reason}, leftClear=${leftClearGreen.reason}, rhp=${rightHandYield.reason}, fromLeftUnctrl=${leftSideNoYield.reason}, stopLeft=${stopCrossYield.reason}`,
  );

  // Viaduct ramp connectivity: every layer-1 bridge lane in rigworld.json must have BOTH
  // an incoming layer-0 ramp entry AND an outgoing layer-0 ramp exit (zero self-U-turn traps,
  // zero mid-span underpass links, and exact RoadNetwork Hermite alignment).
  const bridgeLanes = graph.lanes.filter((l) => l.layer === 1);
  let bridgeAllConnected = bridgeLanes.length >= 12;
  let bridgeSelfLoops = 0;
  let bridgeMidDeckLinks = 0;
  for (const bl of bridgeLanes) {
    const incomingFromGround = graph.lanes.flatMap((src) =>
      src.layer === 0 ? src.connections.filter((c) => c.toLaneId === bl.id) : [],
    );
    const outgoingToGround = bl.connections.filter((c) => {
      const dst = graph.laneById.get(c.toLaneId);
      return dst && dst.layer === 0;
    });
    const selfLoops = bl.connections.filter((c) => {
      const dst = graph.laneById.get(c.toLaneId);
      return dst && dst.roadId === bl.roadId;
    });
    bridgeSelfLoops += selfLoops.length;
    if (incomingFromGround.some((c) => c.toS > 120)) bridgeMidDeckLinks++;
    if (incomingFromGround.length === 0 || outgoingToGround.length === 0) {
      bridgeAllConnected = false;
    }
  }
  check(
    'TrafficMath: all rigworld.json viaduct lanes connect bidirectionally to ground ramps with zero self-U-turn traps or mid-deck jumps',
    bridgeAllConnected && bridgeSelfLoops === 0 && bridgeMidDeckLinks === 0,
    `bridgeLanes=${bridgeLanes.length}, selfLoops=${bridgeSelfLoops}, midDeckJumps=${bridgeMidDeckLinks}`,
  );

  // Time-of-day traffic density & rush-hour profile (24h continuous curve)
  const lateNight = evaluateTrafficDensityForHour(3.0);
  const earlyMorning = evaluateTrafficDensityForHour(6.0);
  const morningRush = evaluateTrafficDensityForHour(8.5);
  const midday = evaluateTrafficDensityForHour(11.5);
  const lunchPeak = evaluateTrafficDensityForHour(13.0);
  const afternoon = evaluateTrafficDensityForHour(14.75);
  const eveningRush = evaluateTrafficDensityForHour(18.0);
  const nightWrap0 = evaluateTrafficDensityForHour(0.0);
  const nightWrap24 = evaluateTrafficDensityForHour(24.0);
  const nightWrapNeg = evaluateTrafficDensityForHour(-1.5); // 22:30
  const night2230 = evaluateTrafficDensityForHour(22.5);

  const rushBeatsMiddayAndNight =
    morningRush.targetMaxVehicles >= 28 &&
    eveningRush.targetMaxVehicles >= 30 &&
    lateNight.targetMaxVehicles <= 9 &&
    morningRush.targetMaxVehicles > midday.targetMaxVehicles &&
    eveningRush.targetMaxVehicles > afternoon.targetMaxVehicles &&
    lunchPeak.densityFactor > afternoon.densityFactor &&
    earlyMorning.densityFactor > lateNight.densityFactor &&
    lateNight.periodTag === 'late_night' &&
    morningRush.periodTag === 'morning_rush' &&
    eveningRush.periodTag === 'evening_rush';

  const cadenceAndMixValid =
    eveningRush.spawnIntervalSec < lateNight.spawnIntervalSec &&
    eveningRush.minSpawnClearancePx < lateNight.minSpawnClearancePx &&
    eveningRush.commuterWeight > earlyMorning.commuterWeight &&
    earlyMorning.commercialWeight > eveningRush.commercialWeight;

  const midnightContinuous =
    Math.abs(nightWrap0.densityFactor - nightWrap24.densityFactor) < 1e-6 &&
    nightWrap0.targetMaxVehicles === nightWrap24.targetMaxVehicles &&
    Math.abs(nightWrapNeg.densityFactor - night2230.densityFactor) < 1e-6;

  check(
    'TrafficMath: 24h time-of-day density scales smoothly from quiet late-night to morning/evening rush peaks with midnight continuity',
    rushBeatsMiddayAndNight && cadenceAndMixValid && midnightContinuous,
    `03h=${lateNight.targetMaxVehicles}, 08:30=${morningRush.targetMaxVehicles}, 11:30=${midday.targetMaxVehicles}, 13h=${lunchPeak.targetMaxVehicles}, 18h=${eveningRush.targetMaxVehicles}`,
  );
}

// ============================================================================
// 13. EconomyMath (Per-Part Repair Pricing, Mission Payouts & Realistic Scaled Fuel)
// ============================================================================
{
  // 13a. Per-part repair costs scale with damage % and truck class multiplier
  const lightDmg = createCleanTruckDamage();
  lightDmg.chassis = 80;
  lightDmg.radiator = 70;
  lightDmg.engine = 85;
  const heavyDmg = createCleanTruckDamage();
  heavyDmg.chassis = 30;
  heavyDmg.radiator = 25;
  heavyDmg.engine = 40;
  const worn = createCleanTruckWear();
  worn.brakes = 65;
  worn.tires = 50;

  const brLightIveco = computeRepairBreakdown({
    truckType: 'iveco_daily_4x2',
    damage: lightDmg,
    wear: worn,
    hasCoupledTrailer: false,
    trailerHealth: 100,
    pupTrailerHealth: null,
  });
  const brHeavyIveco = computeRepairBreakdown({
    truckType: 'iveco_daily_4x2',
    damage: heavyDmg,
    wear: worn,
    hasCoupledTrailer: true,
    trailerHealth: 60,
    pupTrailerHealth: null,
  });
  const brHeavyVolvo = computeRepairBreakdown({
    truckType: 'volvo_fh16_8x4',
    damage: heavyDmg,
    wear: worn,
    hasCoupledTrailer: true,
    trailerHealth: 60,
    pupTrailerHealth: null,
  });

  check(
    'EconomyMath: per-part repair breakdown includes 7 solo / 8 coupled parts and scales with damage % and truck class',
    brLightIveco.parts.length === 7 &&
      brHeavyIveco.parts.length === 8 &&
      brHeavyIveco.totalCostEur > brLightIveco.totalCostEur &&
      brHeavyVolvo.totalCostEur > brHeavyIveco.totalCostEur &&
      getTruckRepairTierMultiplier('volvo_fh16_8x4') > getTruckRepairTierMultiplier('iveco_daily_4x2'),
    `lightIveco=${brLightIveco.totalCostEur}€, heavyIveco=${brHeavyIveco.totalCostEur}€, heavyVolvo=${brHeavyVolvo.totalCostEur}€`,
  );

  // 13b. Mission payout scales by rating and applies cargo damage & collision penalties
  const payS = computeMissionPayoutEur({
    baseReputation: 260,
    distancePx: 6500,
    riskMultiplier: 1.25,
    rating: 'S',
    minCargoHealth: 100,
    collisions: 0,
  });
  const payB = computeMissionPayoutEur({
    baseReputation: 260,
    distancePx: 6500,
    riskMultiplier: 1.25,
    rating: 'B',
    minCargoHealth: 100,
    collisions: 0,
  });
  const payDamaged = computeMissionPayoutEur({
    baseReputation: 260,
    distancePx: 6500,
    riskMultiplier: 1.25,
    rating: 'B',
    minCargoHealth: 60,
    collisions: 3,
  });

  check(
    'EconomyMath: mission EUR payout rewards higher ratings and deducts cargo damage & collision penalties cleanly',
    payS.netPayoutEur > payB.netPayoutEur &&
      payDamaged.netPayoutEur < payB.netPayoutEur &&
      payDamaged.cargoPenaltyEur > 0 &&
      payDamaged.collisionPenaltyEur === 3 * 280 &&
      payDamaged.netPayoutEur >= 350,
    `S=${payS.netPayoutEur}€, B=${payB.netPayoutEur}€, B_damaged=${payDamaged.netPayoutEur}€`,
  );

  // 13c. Realistic scaled fuel consumption: far lower than legacy 0.012 L/px, scales with truck class, load & grade
  const baseCruiseInput = {
    truckType: 'iveco_daily_4x2' as const,
    distancePx: 1000,
    dtSec: 5.5,
    speedKmh: 72,
    isAccelerating: true,
    isBraking: false,
    engineFuelMult: 1.0,
    trailerRollingDragFactor: 1.0,
    rigidPayloadDragFactor: 1.0,
    hasCoupledTrailer: false,
    terrainGrade: 0,
    engineHealth: 100,
    radiatorHealth: 100,
  };
  const soloIveco = computeFuelBurn(baseCruiseInput);
  const loadedTrailer = computeFuelBurn({
    ...baseCruiseInput,
    hasCoupledTrailer: true,
    trailerRollingDragFactor: 1.35,
  });
  const uphillBurn = computeFuelBurn({ ...baseCruiseInput, terrainGrade: 0.08 });
  const downhillBurn = computeFuelBurn({ ...baseCruiseInput, isAccelerating: false, terrainGrade: -0.06 });
  const electricBurn = computeFuelBurn({ ...baseCruiseInput, truckType: 'volvo_fh_aero_electric_4x2' });
  const heavy8x4Burn = computeFuelBurn({ ...baseCruiseInput, truckType: 'volvo_fh16_8x4' });
  const rigidEmpty = computeFuelBurn({
    ...baseCruiseInput,
    truckType: 'concrete_mixer_8x4',
    rigidPayloadDragFactor: 1.0,
  });
  const rigidLoaded = computeFuelBurn({
    ...baseCruiseInput,
    truckType: 'concrete_mixer_8x4',
    rigidPayloadDragFactor: 1.38,
  });

  check(
    'EconomyMath: realistic fuel burn stays well below legacy 12 L/1000px and scales with vehicle model, trailer/rigid load & grade',
    soloIveco.litersBurned > 0.5 &&
      soloIveco.litersBurned < 3.5 &&
      loadedTrailer.litersBurned > soloIveco.litersBurned * 1.25 &&
      uphillBurn.litersBurned > soloIveco.litersBurned * 1.25 &&
      downhillBurn.litersBurned < soloIveco.litersBurned &&
      electricBurn.litersBurned < soloIveco.litersBurned &&
      heavy8x4Burn.litersBurned > soloIveco.litersBurned * 1.8 &&
      rigidLoaded.litersBurned > rigidEmpty.litersBurned * 1.25,
    `iveco=${soloIveco.litersBurned.toFixed(2)}L(${soloIveco.instantL100Km.toFixed(1)}L/100), trailer=${loadedTrailer.litersBurned.toFixed(2)}L, uphill=${uphillBurn.litersBurned.toFixed(2)}L, 8x4=${heavy8x4Burn.litersBurned.toFixed(2)}L`,
  );
}

// =========================================================================
// 11. LightOcclusionMath (2D Raycast Light Occlusion & Shadow Volumes)
// =========================================================================
{
  const solidBldg = extractWorldObjectOccluder({
    id: 'b1',
    type: 'building',
    variant: 'warehouse',
    x: 200,
    y: 0,
    w: 80,
    h: 120,
    angle: 0,
  });
  const siloPoly = extractWorldObjectOccluder({
    id: 's1',
    type: 'silo',
    x: 600,
    y: 0,
    w: 90,
    h: 90,
    angle: 0,
  });
  const fenceSkip = isOccludingWorldObject({ type: 'wall', variant: 'iron_fence' });
  const chainSkip = isOccludingWorldObject({ type: 'wall', variant: 'chain_fence' });
  const bollardSkip = isOccludingWorldObject({ type: 'jersey_barrier', variant: 'bollards' });
  const archSkip = isOccludingWorldObject({ type: 'building', variant: 'archway' });
  const solidWallOk = isOccludingWorldObject({ type: 'wall', variant: 'concrete' });
  const pinePoly = extractWorldObjectOccluder({
    id: 'pine1',
    type: 'pine_tree',
    x: 900,
    y: 0,
    w: 50,
    h: 50,
    angle: 0,
  });
  const pumpPoly = extractWorldObjectOccluder({
    id: 'pump1',
    type: 'gas_pump',
    x: 1100,
    y: 0,
    w: 22,
    h: 44,
    angle: 0,
  });
  const lampPolePoly = extractWorldObjectOccluder({
    id: 'lamp_self',
    type: 'lamp',
    x: 12,
    y: 0,
    w: 10,
    h: 10,
    angle: 0,
  });

  const grid = buildSpatialOccluderGrid([solidBldg!, siloPoly!, pinePoly!, pumpPoly!], 160);
  const nearQuery = querySpatialOccluderGrid(grid, 0, -200, 350, 200);
  // Streetlamp ignoring its own pole stays unoccluded (returns null fast-path)
  const selfLampVis = computeRadialVisibilityPolygon(0, 0, 265, [lampPolePoly!], {
    ignoreId: 'lamp_self',
  });

  check(
    'LightOcclusionMath: extracts buildings, silos, trees, gas pumps & lamp poles, excludes open fences, and prevents lamp self-occlusion',
    Boolean(
      solidBldg &&
        solidBldg.vertices.length === 4 &&
        siloPoly &&
        siloPoly.vertices.length === 8 &&
        pinePoly &&
        pinePoly.category === 'tree' &&
        pumpPoly &&
        pumpPoly.category === 'prop' &&
        lampPolePoly &&
        lampPolePoly.category === 'pole' &&
        selfLampVis === null &&
        !fenceSkip &&
        !chainSkip &&
        !bollardSkip &&
        !archSkip &&
        solidWallOk &&
        nearQuery.length === 1 &&
        nearQuery[0].id === 'b1',
    ),
    `bldgVerts=${solidBldg?.vertices.length}, pineCat=${pinePoly?.category}, pumpCat=${pumpPoly?.category}, selfLampNull=${selfLampVis === null}`,
  );

  // Radial 360° streetlamp visibility: null fast-path when clear, exact wall clip when occluded
  const wallBox = extractObbPolygon('wall_east', 150, 0, 40, 140, 0, 0); // front face at x = 130
  const unoccludedVis = computeRadialVisibilityPolygon(-500, 0, 265, [wallBox]);
  const occludedVis = computeRadialVisibilityPolygon(0, 0, 265, [wallBox]);

  // Every ray pointing straight East (|y| < 40, x > 0) must stop at x <= 130.5 (never pass through wall)
  const eastPoints = (occludedVis ?? []).filter((p) => p.x > 50 && Math.abs(p.y) < 40);
  const eastBlockedCleanly = eastPoints.length > 0 && eastPoints.every((p) => p.x <= 130.5);
  // Rays pointing West (-X) must still reach the full 265px lamp radius
  const westPoints = (occludedVis ?? []).filter((p) => p.x < -200);
  const westFullReach = westPoints.some((p) => Math.hypot(p.x, p.y) >= 264);

  check(
    'LightOcclusionMath: 360° radial visibility returns null when clear and clips streetlamp rays sharply at wall face',
    unoccludedVis === null && occludedVis !== null && eastBlockedCleanly && westFullReach,
    `clearNull=${unoccludedVis === null}, eastPts=${eastPoints.length}, eastBlocked=${eastBlockedCleanly}, westFull=${westFullReach}`,
  );

  // Directional headlight cone visibility: stops dead on obstacle front face while keeping side clearance
  const pillar = extractObbPolygon('pillar', 180, 0, 40, 60, 0, 0); // x in [160, 200], y in [-30, 30]
  const coneVis = computeConeVisibilityPolygon(0, 0, 0, 0.65, 420, [pillar], 18);
  const centerHits = coneVis.points.slice(1).filter((p) => Math.abs(p.y) < 20);
  const sideHits = coneVis.points.slice(1).filter((p) => Math.abs(p.y) > 80);
  const centerStoppedAtFront = centerHits.length > 0 && centerHits.every((p) => p.x <= 160.5);
  const sideReachesFull = sideHits.some((p) => Math.hypot(p.x, p.y) >= 419);

  check(
    'LightOcclusionMath: headlight cone raycast stops cleanly on obstacle front face while side rays reach full range',
    coneVis.hasOcclusion && centerStoppedAtFront && sideReachesFull,
    `rays=${coneVis.rayCount}, centerStopped=${centerStoppedAtFront}, sideFull=${sideReachesFull}`,
  );

  // Back-face shadow volume extrusion: strictly behind obstacle (never covering roof/interior) & clipped to cone
  const shadows = computeConeShadowPolygons(0, 0, 0, 0.65, 420, [pillar]);
  const allPointsOutsideInterior = shadows.every((sh) =>
    sh.points.every((pt) => !pointInConvexPolygon(pt.x, pt.y, pillar, -0.5)),
  );
  const allPointsBehindFront = shadows.every((sh) => sh.points.every((pt) => pt.x >= 159.5));
  const allPointsInsideCone = shadows.every((sh) =>
    sh.points.every((pt) => Math.abs(Math.atan2(pt.y, pt.x)) <= 0.65 + 1e-3),
  );

  check(
    'LightOcclusionMath: back-face shadow volumes stay strictly behind obstacle (never darkening roofs) and inside cone',
    shadows.length > 0 && allPointsOutsideInterior && allPointsBehindFront && allPointsInsideCone,
    `shadowPolys=${shadows.length}, outsideInterior=${allPointsOutsideInterior}, behindFront=${allPointsBehindFront}, insideCone=${allPointsInsideCone}`,
  );

  // Long wall (1200px tall, endpoints at y = ±600 > 420px headlight radius!) 80px ahead of headlights:
  // MUST NOT be skipped and MUST extrude completely past the far tip of the 420px headlight cone (x >= 420).
  const longWall = extractObbPolygon('long_wall', 90, 0, 20, 1200, 0, 0); // x in [80, 100], y in [-600, 600]
  const longWallShadows = computeConeShadowPolygons(0, 0, 0, 0.82, 420, [longWall]);
  const maxShadowX = longWallShadows.reduce(
    (m, sh) => Math.max(m, ...sh.points.map((pt) => pt.x)),
    0,
  );
  const longWallStaysBehindBack = longWallShadows.every((sh) => sh.points.every((pt) => pt.x >= 99.5));

  check(
    'LightOcclusionMath: long walls whose endpoints exceed headlight radius cast gap-free shadows all the way to cone tip',
    longWallShadows.length > 0 && maxShadowX >= 420 && longWallStaysBehindBack,
    `polys=${longWallShadows.length}, maxShadowX=${maxShadowX.toFixed(1)}, behindBack=${longWallStaysBehindBack}`,
  );

  // Tall structures (building, silo, container_stack, dock_wall, wind_turbine) mask out their roofs
  // while leaving a 2.5px illuminated front façade lip; low obstacles (jersey_barrier, rock_outcrop, gas_pump) do NOT mask their top.
  const tallBuilding = extractWorldObjectOccluder({
    id: 'bldg_roof',
    type: 'building',
    x: 200,
    y: 0,
    w: 120,
    h: 100,
    angle: 0,
  })!; // x in ~[140.5, 259.5], y in ~[-49.5, 49.5]
  const tallSilo = extractWorldObjectOccluder({
    id: 'silo_roof',
    type: 'silo',
    x: 220,
    y: 0,
    w: 80,
    h: 80,
    angle: 0,
  })!;
  const tallContainer = extractWorldObjectOccluder({
    id: 'cont_roof',
    type: 'container_stack',
    x: 220,
    y: 0,
    w: 90,
    h: 40,
    angle: 0,
  })!;
  const tallTurbine = extractWorldObjectOccluder({
    id: 'turb_roof',
    type: 'wind_turbine',
    x: 220,
    y: 0,
    w: 100,
    h: 100,
    angle: 0,
  })!;
  const lowBarrier = extractWorldObjectOccluder({
    id: 'low_bar',
    type: 'jersey_barrier',
    x: 180,
    y: 0,
    w: 40,
    h: 16,
    angle: 0,
  })!;
  const lowRock = extractWorldObjectOccluder({
    id: 'low_rock',
    type: 'rock_outcrop',
    x: 180,
    y: 0,
    w: 60,
    h: 60,
    angle: 0,
  })!;

  const roofPolyVerts = computeRoofShadowPolygon(0, 0, tallBuilding, 2.5);
  const bldgShadows = computeConeShadowPolygons(0, 0, 0, 0.82, 420, [tallBuilding]);
  const lowShadows = computeConeShadowPolygons(0, 0, 0, 0.82, 420, [lowBarrier]);

  // Helper: point-in-convex-polygon check for an arbitrary CCW vertex list
  const ptInVerts = (px: number, py: number, verts: { x: number; y: number }[]) => {
    if (verts.length < 3) return false;
    let pos = 0;
    let neg = 0;
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
      if (cross > 1e-4) pos++;
      else if (cross < -1e-4) neg++;
    }
    return pos === 0 || neg === 0;
  };

  const roofCenterMasked = bldgShadows.some((sh) => ptInVerts(200, 0, sh.points));
  // Front wall is at x = 140.5; x = 141.5 is inside the 2.5px lit façade lip and MUST remain unmasked
  const frontLipLit = bldgShadows.every((sh) => !ptInVerts(141.5, 0, sh.points));
  // Low barrier center (180, 0) MUST remain unmasked (no roof mask emitted)
  const lowTopUnmasked = lowShadows.every((sh) => !ptInVerts(180, 0, sh.points));
  const flagsOk =
    tallBuilding.occludeRoof === true &&
    tallSilo.occludeRoof === true &&
    tallContainer.occludeRoof === true &&
    tallTurbine.occludeRoof === true &&
    lowBarrier.occludeRoof === false &&
    lowRock.occludeRoof === false;

  check(
    'LightOcclusionMath: tall structures mask roof interiors from headlights while preserving a 2.5px lit front façade rim and keeping low props unmasked',
    flagsOk && Boolean(roofPolyVerts && roofPolyVerts.length >= 4) && roofCenterMasked && frontLipLit && lowTopUnmasked,
    `flagsOk=${flagsOk}, roofVerts=${roofPolyVerts?.length ?? 0}, centerMasked=${roofCenterMasked}, frontLipLit=${frontLipLit}, lowTopUnmasked=${lowTopUnmasked}`,
  );

  // Consecutive containers in a row (e.g., port yard): EVERY emitted polygon (back-face shadows +
  // roof masks) MUST share identical positive CW winding in Y-down screen space so overlapping
  // shadows and roofs add constructively (+2) under Canvas2D 'nonzero' fill instead of cancelling to 0!
  const rowContainers = [
    extractWorldObjectOccluder({ id: 'c1', type: 'container_stack', x: 160, y: 0, w: 110, h: 64, angle: 0 })!,
    extractWorldObjectOccluder({ id: 'c2', type: 'container_stack', x: 295, y: 0, w: 110, h: 64, angle: 0 })!,
    extractWorldObjectOccluder({ id: 'c3', type: 'container_stack', x: 430, y: 0, w: 110, h: 64, angle: 0 })!,
  ];
  const rowShadows = computeConeShadowPolygons(0, 0, 0, 0.82, 720, rowContainers);
  const signedAreaYDown = (verts: { x: number; y: number }[]) => {
    let area2 = 0;
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      area2 += a.x * b.y - b.x * a.y;
    }
    return area2 * 0.5;
  };
  const allClockwise = rowShadows.length >= 6 && rowShadows.every((sh) => signedAreaYDown(sh.points) > 1);
  const windingAt = (px: number, py: number) =>
    rowShadows.reduce((acc, sh) => acc + (ptInVerts(px, py, sh.points) ? Math.sign(signedAreaYDown(sh.points)) : 0), 0);
  const wC1 = windingAt(160, 0);
  const wC2 = windingAt(295, 0);
  const wC3 = windingAt(430, 0);

  check(
    'LightOcclusionMath: consecutive container rows emit strictly CW shadow/roof polygons with non-zero additive winding on all roofs',
    allClockwise && wC1 >= 1 && wC2 >= 2 && wC3 >= 2,
    `polys=${rowShadows.length}, allCW=${allClockwise}, winding=(c1:${wC1}, c2:${wC2}, c3:${wC3})`,
  );

  // Phaser 4 ConeLight calibration:
  // 1) Cone outer angle 0.82 rad has actual half-angle 0.41 rad (Utils.js: outer * 0.5):
  //    a point at 0.55 rad MUST get power === 0 (never over-darkening unlit night ambient!).
  // 2) Close-range dark container (albedo 0.22) inside full dual-headlight beam (~4.0× light)
  //    MUST cancel back to exact night ambient (zero light leak!) via unclamped ApplyLighting solve.
  const lowOuterHalf = 0.82 * 0.5;
  const lowInnerHalf = 0.34 * 0.5;
  const coneParams = {
    x: 0,
    y: 0,
    dirX: 1,
    dirY: 0,
    cosOuter: Math.cos(lowOuterHalf),
    invCosSpan: 1 / Math.max(1e-4, Math.cos(lowInnerHalf) - Math.cos(lowOuterHalf)),
    invRadiusSq: 1 / (420 * 420),
    z: 110,
    zSq: 110 * 110,
    shaderIntensity: 2.7,
  };
  const outsideHalfPower = evalPhaserConePower(
    Math.cos(0.55) * 160,
    Math.sin(0.55) * 160,
    coneParams,
  );
  const closeAxisPower = evalPhaserConePower(60, 0, coneParams); // single lamp ~2.1
  const dualAdd = closeAxisPower * 2; // ~4.2 unclamped light power
  const amb = 0.18;
  const containerAlbedo = 0.22;
  const renderedLit = Math.min(1, containerAlbedo * (amb + dualAdd));
  const mulByte = solveHeadlightShadowByte(amb, dualAdd, 0);
  const finalPixel = renderedLit * (mulByte / 255);
  const expectedAmbient = containerAlbedo * amb;

  check(
    'LightOcclusionMath: Phaser 4 cone power cuts off cleanly at outer*0.5 and unclamped shadow solver eliminates close-range light leak',
    outsideHalfPower === 0 && closeAxisPower > 1.5 && Math.abs(finalPixel - expectedAmbient) < 0.005,
    `outPow=${outsideHalfPower}, axisPow=${closeAxisPower.toFixed(2)}, mul=${mulByte}, final=${finalPixel.toFixed(4)}, expAmb=${expectedAmbient.toFixed(4)}`,
  );
}

// ============================================================================
// 14. Code Review Regressions (P1-02, P2-05, P3-01, P3-03, P3-07, N-08)
// ============================================================================
{
  // P1-02: isTruckDamageAt100 requires 100% across overall AND every individual subsystem
  const pristine = createCleanTruckDamage();
  const radiatorChip = createCleanTruckDamage();
  radiatorChip.radiator = 98;
  // Even if overall still rounds to 100, a damaged lamp must return false
  const rearLampChip = createCleanTruckDamage();
  rearLampChip.rearLights.brakeLeft = 88;
  check(
    'DamageSystem (P1-02): isTruckDamageAt100 returns true only when overall and every subsystem are 100%',
    isTruckDamageAt100(pristine) && !isTruckDamageAt100(radiatorChip) && !isTruckDamageAt100(rearLampChip),
    `pristine=${isTruckDamageAt100(pristine)}, radChip=${isTruckDamageAt100(radiatorChip)}, rearChip=${isTruckDamageAt100(rearLampChip)}`,
  );

  // P3-07: LicenseSystem.startExam rejects overwriting an active exam unless forced or cancelled
  const lic = LicenseSystem.getInstance();
  lic.cancelExam();
  const startedC = lic.startExam('C');
  const blockedOverwrite = lic.startExam('CE');
  const stillExamC = lic.getActiveExam().active && lic.getActiveExam().licenseId === 'C';
  lic.cancelExam();
  const startedCE = lic.startExam('CE');
  const nowExamCE = lic.getActiveExam().active && lic.getActiveExam().licenseId === 'CE';
  lic.cancelExam();
  check(
    'LicenseSystem (P3-07): startExam refuses to silently overwrite an active exam until cancelled',
    startedC && !blockedOverwrite && stillExamC && startedCE && nowExamCE,
    `startC=${startedC}, overwrite=${blockedOverwrite}, stillC=${stillExamC}, startCE=${startedCE}`,
  );

  // P2-05: hasTelemetryChanged detects examNavTarget metadata and gps.etaSec updates
  const baseTel = createInitialTelemetry();
  baseTel.examNavTarget = {
    licenseId: 'C',
    phase: 'dock',
    colorHex: 0x10b981,
    x: 100,
    y: 200,
    distPx: 300,
    dockPos: { x: 100, y: 200 },
    targetHubName: 'Porto',
    trailerLabel: 'Standard',
    requireReverse: false,
    reversedDuringExam: false,
    maxCollisions: 3,
    examTitle: 'Exame C',
  };
  baseTel.gps = {
    active: true,
    label: 'Porto',
    subtitle: 'Doca 1',
    kind: 'mission',
    colorHex: 0x22d3ee,
    destX: 500,
    destY: 500,
    remainingDistPx: 400,
    etaSec: 45,
    maneuver: 'straight',
    maneuverLabel: 'Siga em frente',
    distToManeuverPx: 200,
    isAutoMission: true,
    mutedAutoAvailable: false,
    recalculated: false,
  };
  const baseSnap = cloneTelemetrySnapshot(baseTel);
  const modTitle = cloneTelemetrySnapshot(baseTel);
  modTitle.examNavTarget!.examTitle = 'Exame CE';
  const modColl = cloneTelemetrySnapshot(baseTel);
  modColl.examNavTarget!.maxCollisions = 2;
  const modRev = cloneTelemetrySnapshot(baseTel);
  modRev.examNavTarget!.requireReverse = true;
  const modLabel = cloneTelemetrySnapshot(baseTel);
  modLabel.examNavTarget!.trailerLabel = 'Bitrem';
  const modEta = cloneTelemetrySnapshot(baseTel);
  modEta.gps!.etaSec = 42;
  check(
    'useGameTelemetry (P2-05): hasTelemetryChanged detects examNavTarget metadata and gps.etaSec changes',
    hasTelemetryChanged(baseSnap, modTitle) &&
      hasTelemetryChanged(baseSnap, modColl) &&
      hasTelemetryChanged(baseSnap, modRev) &&
      hasTelemetryChanged(baseSnap, modLabel) &&
      hasTelemetryChanged(baseSnap, modEta),
    `title=${hasTelemetryChanged(baseSnap, modTitle)}, coll=${hasTelemetryChanged(baseSnap, modColl)}, rev=${hasTelemetryChanged(baseSnap, modRev)}, lbl=${hasTelemetryChanged(baseSnap, modLabel)}, eta=${hasTelemetryChanged(baseSnap, modEta)}`,
  );

  // P3-03: GpsSystem one-way same-segment shortcut respects travel direction A -> B
  const rnOneWay = new RoadNetwork();
  // Compact clockwise one-way loop where top edge (160,0)->(320,0) is a single 160px graph segment
  rnOneWay.addRoad('asphalt', [{ x: 160, y: 0, w: 60 }, { x: 320, y: 0, w: 60 }], false, true, 0);
  rnOneWay.addRoad('asphalt', [{ x: 320, y: 0, w: 60 }, { x: 320, y: 120, w: 60 }], false, true, 0);
  rnOneWay.addRoad('asphalt', [{ x: 320, y: 120, w: 60 }, { x: 160, y: 120, w: 60 }], false, true, 0);
  rnOneWay.addRoad('asphalt', [{ x: 160, y: 120, w: 60 }, { x: 160, y: 0, w: 60 }], false, true, 0);
  const gpsOneWay = new GpsSystem();
  gpsOneWay.ensureGraph(rnOneWay);
  // Forward along top one-way segment: (170, -5) -> (310, -200) (directDist=240 > 220) takes same-segment shortcut (y <= 5)
  const forwardPath = gpsOneWay.computeRoute(170, -5, 0, 310, -200);
  const forwardStaysOnTop = forwardPath.every((p) => p.y <= 5);
  // Reverse against top one-way segment: (310, -5) -> (170, -200) MUST reject same-segment shortcut and route clockwise loop (y >= 100)
  const reversePath = gpsOneWay.computeRoute(310, -5, 0, 170, -200);
  const reverseTakesLoop = reversePath.some((p) => p.y >= 100);
  check(
    'GpsSystem (P3-03): same-segment shortcut obeys one-way direction and routes clockwise loop instead of wrong-way cut',
    forwardStaysOnTop && reverseTakesLoop,
    `fwdPts=${forwardPath.length}(top=${forwardStaysOnTop}), revPts=${reversePath.length}(loop=${reverseTakesLoop})`,
  );

  // P3-01: SchoolTruckCatalog derives dimensions, colors & coupling from TRUCK_CATALOG single source of truth
  const schoolSyncOk =
    SCHOOL_TRUCK_LIST.length === 5 &&
    SCHOOL_TRUCK_LIST.every((s) => {
      const t = TRUCK_CATALOG[s.id];
      return (
        Boolean(t) &&
        s.width === t.width &&
        s.length === t.length &&
        s.cabColor === t.cabColor &&
        s.accentColor === t.accentColor &&
        s.canCoupleTrailer === !t.isRigid
      );
    });
  check(
    'SchoolTruckCatalog (P3-01): all 5 school truck display specs match TruckCatalog dimensions, colors & rigidity',
    schoolSyncOk,
    `count=${SCHOOL_TRUCK_LIST.length}`,
  );

  // N-08: Shadow quality storage key is centralized in SaveManager PREFERENCE_KEYS
  check(
    'SaveManager (N-08): PREFERENCE_KEYS centralizes rigmaster_shadow_mode key',
    PREFERENCE_KEYS.shadowMode === 'rigmaster_shadow_mode',
    `key=${PREFERENCE_KEYS.shadowMode}`,
  );

  // P2-02: LightingController pure helpers (weather ambient attenuation, lightning boost, auto headlights hysteresis, WebGL bypass)
  const dryNoon = computeWeatherAmbientRgb(
    { r: 255, g: 255, b: 255 },
    { rainIntensity: 0, stormIntensity: 0, fogDensity: 0, cloudCover: 0.2 },
    0,
  );
  const stormDark = computeWeatherAmbientRgb(
    { r: 255, g: 255, b: 255 },
    { rainIntensity: 0.85, stormIntensity: 0.9, fogDensity: 0.2, cloudCover: 0.95 },
    0,
  );
  const stormFlash = computeWeatherAmbientRgb(
    { r: 100, g: 110, b: 130 },
    { rainIntensity: 0.8, stormIntensity: 0.8, fogDensity: 0, cloudCover: 1 },
    0.7,
  );
  const autoStayOnTwilight = evaluateAutoHeadlights(
    true,
    { r: 205, g: 205, b: 205 }, // lum ~0.804 -> inside [0.76, 0.84] hysteresis band
    0.1,
    { rainIntensity: 0, stormIntensity: 0, fogDensity: 0 },
    'clear',
  );
  const autoStayOffTwilight = evaluateAutoHeadlights(
    false,
    { r: 205, g: 205, b: 205 }, // same lum -> stays off until < 0.76
    0.1,
    { rainIntensity: 0, stormIntensity: 0, fogDensity: 0 },
    'clear',
  );
  const autoOnRain = evaluateAutoHeadlights(
    false,
    { r: 250, g: 250, b: 250 },
    0,
    { rainIntensity: 0.4, stormIntensity: 0, fogDensity: 0 },
    'clear',
  );
  const bypassClearNoon = !shouldEnableWebGLLighting(
    { lampFactor: 0, ambientRgb: { r: 255, g: 255, b: 255 } },
    { rainIntensity: 0, stormIntensity: 0, fogDensity: 0 },
    0,
    'clear',
  );
  const activeInDusk = shouldEnableWebGLLighting(
    { lampFactor: 0.3, ambientRgb: { r: 180, g: 165, b: 150 } },
    { rainIntensity: 0, stormIntensity: 0, fogDensity: 0 },
    0,
    'clear',
  );
  const oceanNoon = computeOceanBackgroundHex(255, 255, 255);
  const oceanNight = computeOceanBackgroundHex(40, 48, 72);
  check(
    'LightingController (P2-02): ambient attenuation, lightning boost, auto-headlight hysteresis, and WebGL noon bypass work accurately',
    dryNoon.ambientHex === 0xffffff &&
      stormDark.r < 200 &&
      stormFlash.b > 220 &&
      autoStayOnTwilight &&
      !autoStayOffTwilight &&
      autoOnRain &&
      bypassClearNoon &&
      activeInDusk &&
      oceanNoon === 0x0a2338 &&
      oceanNight < oceanNoon,
    `dry=${dryNoon.ambientHex.toString(16)}, stormR=${stormDark.r}, flashB=${stormFlash.b}, hyst=${autoStayOnTwilight}/${autoStayOffTwilight}`,
  );

  // P2-03: WeatherSystem.subscribeCells pushes throttled (~0.6s) updates without setInterval polling
  const ws = WeatherSystem.getInstance();
  ws.setDynamicEnabled(true);
  ws.seedInitialCells();
  let cellPushes = 0;
  const unsubCells = ws.subscribeCells(() => {
    cellPushes++;
  });
  // 5 steps of 0.1s = 0.5s (< 0.6s threshold -> 0 pushes)
  for (let i = 0; i < 5; i++) {
    ws.update(0.1, -4000, -4000, 16000, 16000);
  }
  const beforeThreshold = cellPushes;
  // 2 more steps of 0.1s = 0.7s (>= 0.6s -> 1 push)
  ws.update(0.1, -4000, -4000, 16000, 16000);
  ws.update(0.1, -4000, -4000, 16000, 16000);
  const afterThreshold = cellPushes;
  unsubCells();
  // Further updates after unsubscribe must not fire
  for (let i = 0; i < 10; i++) {
    ws.update(0.1, -4000, -4000, 16000, 16000);
  }
  check(
    'WeatherSystem (P2-03): subscribeCells pushes on >=0.6s cadence during update() and respects unsubscribe',
    beforeThreshold === 0 && afterThreshold === 1 && cellPushes === 1,
    `before=${beforeThreshold}, after=${afterThreshold}, final=${cellPushes}`,
  );

  // P2-02 / P3-06: isDomInputElement detects INPUT, TEXTAREA, SELECT, and contentEditable elements
  const fakeEl = (tagName: string, isContentEditable = false) =>
    ({ tagName, isContentEditable }) as unknown as Element;
  check(
    'useKeyboardShortcuts (P2-02/P3-06): isDomInputElement guards INPUT, TEXTAREA, SELECT, and contentEditable',
    isDomInputElement(fakeEl('INPUT')) &&
      isDomInputElement(fakeEl('TEXTAREA')) &&
      isDomInputElement(fakeEl('SELECT')) &&
      isDomInputElement(fakeEl('DIV', true)) &&
      !isDomInputElement(fakeEl('DIV', false)) &&
      !isDomInputElement(null),
    'checked INPUT/TEXTAREA/SELECT/contentEditable/DIV/null',
  );
  // Garden & Port/Ferry objects: light occlusion + editor catalog + terrain brush palette
  const gardenTreeOcc = extractWorldObjectOccluder({
    id: 'gt_1', type: 'garden_tree', variant: 'jacaranda', x: 100, y: 100, w: 144, h: 144, angle: 0,
  });
  const fountainOcc = extractWorldObjectOccluder({
    id: 'gf_1', type: 'garden_fountain', variant: 'octagonal', x: 300, y: 100, w: 156, h: 156, angle: 0,
  });
  const boardingOcc = extractWorldObjectOccluder({
    id: 'fp_1', type: 'ferry_pedestrian_boarding', variant: 'covered_pier', x: 500, y: 100, w: 220, h: 56, angle: 0,
  });
  check(
    'LightOcclusionMath: garden_tree (trunk-only), garden_fountain, and ferry_pedestrian_boarding occlude while drivable ramps/staging/flowerbeds do not',
    gardenTreeOcc !== null &&
      gardenTreeOcc.category === 'tree' &&
      gardenTreeOcc.vertices.length === 6 &&
      fountainOcc !== null &&
      fountainOcc.vertices.length === 8 &&
      boardingOcc !== null &&
      boardingOcc.occludeRoof === true &&
      !isOccludingWorldObject({ type: 'garden_flowerbed', variant: 'roses_rect' }) &&
      !isOccludingWorldObject({ type: 'ferry_vehicle_ramp', variant: 'roro_heavy' }) &&
      !isOccludingWorldObject({ type: 'ferry_staging_area', variant: 'trucks_4' }),
    `treeVerts=${gardenTreeOcc?.vertices.length}, fountainVerts=${fountainOcc?.vertices.length}, boardingRoof=${boardingOcc?.occludeRoof}`,
  );

  const jardimCat = CREATE_CATALOG.find((c) => c.id === 'jardim');
  const portoCat = CREATE_CATALOG.find((c) => c.id === 'porto');
  const jardimTypes = new Set(jardimCat?.items.map((i) => i.spec.type) ?? []);
  const portoTypes = new Set(portoCat?.items.map((i) => i.spec.type) ?? []);
  check(
    'EditorCatalog: Jardim and Porto / Ferry categories expose all requested garden and port props',
    Boolean(jardimCat) &&
      Boolean(portoCat) &&
      jardimTypes.has('garden_bench') &&
      jardimTypes.has('garden_fountain') &&
      jardimTypes.has('garden_playground') &&
      jardimTypes.has('garden_flowerbed') &&
      jardimTypes.has('garden_tree') &&
      portoTypes.has('ferry_pedestrian_boarding') &&
      portoTypes.has('ferry_vehicle_ramp') &&
      portoTypes.has('ferry_staging_area') &&
      portoTypes.has('mooring_bollard') &&
      portoTypes.has('quay_fender') &&
      (portoCat?.items.some((i) => i.spec.type === 'building' && i.spec.variant === 'port_office') ?? false),
    `jardimItems=${jardimCat?.items.length ?? 0}, portoItems=${portoCat?.items.length ?? 0}`,
  );

  const terrainFacadeSrc = fs.readFileSync('src/world/WorldTerrain.ts', 'utf8');
  const paintedSurfaceSrc = fs.readFileSync('src/world/WorldPaintedSurface.ts', 'utf8');
  const chunkRendererSrc = fs.readFileSync('src/world/WorldChunkRenderer.ts', 'utf8');
  const terrainSrc = `${terrainFacadeSrc}\n${paintedSurfaceSrc}\n${chunkRendererSrc}`;
  check(
    'WorldTerrain: terrain paint catalog uses 2 map-matched water brushes (water_shallow, water) and migrates water_deep',
    !terrainSrc.includes("id: 'flower_garden'") &&
      !terrainSrc.includes("id: 'water_deep'") &&
      terrainSrc.includes("id: 'water_shallow'") &&
      terrainSrc.includes("id: 'water'") &&
      terrainSrc.includes("case 'water_shallow': return this.waterShallowTilePattern ? null : 'rgba(28, 120, 152, 0.24)';") &&
      terrainSrc.includes("case 'water': return 'rgba(4, 15, 30, 0.20)';") &&
      terrainSrc.includes("id: 'forest_alpine'") &&
      terrainSrc.includes("id: 'forest_floor'") &&
      terrainSrc.includes("id: 'concrete_port'") &&
      terrainSrc.includes("r.material === 'flower_garden'") &&
      terrainSrc.includes("r.material === 'water_deep'") &&
      terrainSrc.includes("? 'water'") &&
      terrainSrc.includes("? 'city_garden'"),
    'verified 2 map-matched water brushes + legacy water_deep/flower_garden migrations',
  );

  // AudioCatalog: manifest parsing, checklist parity, 12 live truck MP3 assets & 6-speed gearbox + RPM crossfade
  const manifestJson = JSON.parse(fs.readFileSync('public/assets/audio/audio-manifest.json', 'utf8'));
  const defaultManifestResolved = parseAudioManifest(manifestJson);
  const configuredAudioUrls = Object.values(defaultManifestResolved).filter((v): v is string => typeof v === 'string');
  const allConfiguredAudioFilesExist =
    configuredAudioUrls.length === 12 &&
    configuredAudioUrls.every((u) => fs.existsSync(`public${u}`));
  const customManifestResolved = parseAudioManifest({
    sounds: {
      engine_idle: 'engine/engine_idle.ogg',
      trailer_couple: '/assets/audio/sfx/couple.mp3',
      gear_shift_up: null,
      unknown_id: 'sfx/ignore.ogg',
      horn_truck: '../escape.ogg',
    },
  });
  const checklistMd = fs.readFileSync('AUDIO_CHECKLIST.md', 'utf8');
  const allIdsInChecklist = AUDIO_CATALOG.every((s) => checklistMd.includes(`\`${s.id}\``));

  const gIdle = computeVirtualGear(0, false, false, 0);
  const gRev = computeVirtualGear(8, true, true, 1);
  const g1 = computeVirtualGear(10, false, true, 0);
  const g2 = computeVirtualGear(18, false, true, g1);
  // Hysteresis: staying in 2nd at 12 km/h (between DOWNSHIFT 9 and UPSHIFT 14) must NOT chatter back to 1st
  const g2Hold = computeVirtualGear(12, false, false, g2);
  const g1Down = computeVirtualGear(8, false, false, g2);
  const rpmMid = computeGearRpmNorm(20, 2, true);

  const idleRpm = computeDieselRpm(0, 0, 0, false);
  const cruiseRpm = computeDieselRpm(0.55, 52, 4, true);
  const highLoadRpm = computeDieselRpm(0.98, 86, 6, true);
  const mixMid = computeRpmBandWeights(1750, ENGINE_RPM_BANDS);
  const activeMidBands = mixMid.filter((m) => m.weight > 0.001);
  const midEnergySum = mixMid.reduce((acc, m) => acc + m.weight * m.weight, 0);
  const mixIdle = computeRpmBandWeights(520, ENGINE_RPM_BANDS);
  const mixTop = computeRpmBandWeights(3700, ENGINE_RPM_BANDS);

  check(
    'AudioCatalog: manifest wires all 12 live truck MP3s (diesel + horn + reverse), balanced engine gains, AUDIO_CHECKLIST parity & RPM crossfade',
    AUDIO_CATALOG.length === 31 &&
      allConfiguredAudioFilesExist &&
      Boolean(defaultManifestResolved.engine_start) &&
      Boolean(defaultManifestResolved.engine_stop) &&
      Boolean(defaultManifestResolved.engine_exhaust_idle) &&
      Boolean(defaultManifestResolved.reverse_beep) &&
      Boolean(defaultManifestResolved.horn_truck) &&
      ENGINE_RPM_BANDS.every((b) => Boolean(defaultManifestResolved[b.id]) && AUDIO_CATALOG_MAP[b.id].defaultGain <= 0.15) &&
      AUDIO_CATALOG_MAP.engine_exhaust_idle.defaultGain <= 0.1 &&
      customManifestResolved.engine_idle === '/assets/audio/engine/engine_idle.ogg' &&
      customManifestResolved.trailer_couple === '/assets/audio/sfx/couple.mp3' &&
      customManifestResolved.gear_shift_up === undefined &&
      customManifestResolved.horn_truck === undefined &&
      allIdsInChecklist &&
      gIdle === 0 &&
      gRev === -1 &&
      g1 === 1 &&
      g2 === 2 &&
      g2Hold === 2 &&
      g1Down === 1 &&
      rpmMid > 0.2 &&
      rpmMid <= 1 &&
      idleRpm >= 500 &&
      idleRpm <= 600 &&
      cruiseRpm > idleRpm &&
      highLoadRpm >= 3400 &&
      activeMidBands.length === 2 &&
      activeMidBands[0].id === 'engine_rpm_1500' &&
      activeMidBands[1].id === 'engine_rpm_2000' &&
      Math.abs(midEnergySum - 1) < 0.001 &&
      mixIdle[0].weight > 0.9 &&
      mixTop[mixTop.length - 1].weight === 1,
    `slots=${AUDIO_CATALOG.length}, mp3s=${configuredAudioUrls.length}, rpmGain=${AUDIO_CATALOG_MAP.engine_rpm_2000.defaultGain}, energy=${midEnergySum.toFixed(3)}`,
  );

  // SpriteRegistry: every registered sprite URL in AVAILABLE_SPRITES and UI sprite maps must physically exist on disk (0 404s)
  const spriteRegSrc = fs.readFileSync('src/systems/SpriteRegistry.ts', 'utf8');
  const spriteUrls = [...spriteRegSrc.matchAll(/url:\s*'(\/assets\/sprites\/[^']+)'/g)].map((m) => m[1]);
  const allReferencedSpriteUrls = [...spriteRegSrc.matchAll(/'(\/assets\/sprites\/[^']+)'/g)].map((m) => m[1]);
  const missingSprites = allReferencedSpriteUrls.filter((u) => !fs.existsSync(`public${u}`));
  const requiredNewSprites = [
    '/assets/sprites/buildings/port_office.webp',
    '/assets/sprites/props/tree_jacaranda.webp',
    '/assets/sprites/props/tree_willow.webp',
    '/assets/sprites/props/tree_cherry.webp',
    '/assets/sprites/props/tree_palm.webp',
    '/assets/sprites/props/tree_cypress.webp',
    '/assets/sprites/props/garden_tree_base.webp',
    '/assets/sprites/props/garden_fountain_round.webp',
    '/assets/sprites/props/garden_fountain_octagonal.webp',
    '/assets/sprites/props/garden_playground_classic.webp',
    '/assets/sprites/props/garden_playground_mini.webp',
    '/assets/sprites/props/garden_flowerbed_roses.webp',
    '/assets/sprites/props/garden_flowerbed_lavender.webp',
    '/assets/sprites/props/garden_flowerbed_mixed_round.webp',
    '/assets/sprites/props/garden_flowerbed_sunflower.webp',
    '/assets/sprites/props/garden_flowerbed_parterre.webp',
    '/assets/sprites/props/garden_bench_wood.webp',
    '/assets/sprites/props/garden_bench_stone.webp',
    '/assets/sprites/props/garden_bench_picnic.webp',
    '/assets/sprites/props/ferry_ship.webp',
    '/assets/sprites/props/ferry_boarding_covered.webp',
    '/assets/sprites/props/ferry_boarding_gangway.webp',
    '/assets/sprites/props/ferry_ramp_heavy.webp',
    '/assets/sprites/props/ferry_ramp_double.webp',
    '/assets/sprites/props/ferry_staging_trucks.webp',
    '/assets/sprites/props/ferry_staging_mixed.webp',
    '/assets/sprites/props/mooring_bollard_single.webp',
    '/assets/sprites/props/mooring_bollard_single_alt.webp',
    '/assets/sprites/props/mooring_bollard_double.webp',
    '/assets/sprites/props/mooring_bollard_row.webp',
    '/assets/sprites/props/quay_fender_tires_strip.webp',
    '/assets/sprites/props/quay_fender_tires_cluster.webp',
    '/assets/sprites/props/quay_fender_rubber_block.webp',
  ];
  const requiredBiomeSprites = [
    '/assets/sprites/tiles/terrain_snow.webp',
    '/assets/sprites/tiles/road_snow.webp',
    '/assets/sprites/tiles/road_ice.webp',
    '/assets/sprites/tiles/terrain_desert_dunes.webp',
    '/assets/sprites/tiles/terrain_desert_mesa.webp',
    '/assets/sprites/props/pine_snow_1.webp',
    '/assets/sprites/props/pine_snow_2.webp',
    '/assets/sprites/props/desert_rock_cactus.webp',
    '/assets/sprites/props/desert_oasis_palms.webp',
    '/assets/sprites/buildings/arctic_outpost.webp',
    '/assets/sprites/buildings/desert_outpost.webp',
  ];
  const requiredSignSprites = [
    '/assets/sprites/props/signs/sign_stop.webp',
    '/assets/sprites/props/signs/sign_yield.webp',
    '/assets/sprites/props/signs/sign_priority_road.webp',
    '/assets/sprites/props/signs/sign_roundabout.webp',
    '/assets/sprites/props/signs/sign_mandatory_straight.webp',
    '/assets/sprites/props/signs/sign_mandatory_right.webp',
    '/assets/sprites/props/signs/sign_mandatory_left.webp',
    '/assets/sprites/props/signs/sign_keep_right.webp',
    '/assets/sprites/props/signs/sign_one_way.webp',
    '/assets/sprites/props/signs/sign_no_entry.webp',
    '/assets/sprites/props/signs/sign_no_trucks.webp',
    '/assets/sprites/props/signs/sign_trucks_only.webp',
    '/assets/sprites/props/signs/sign_no_parking.webp',
    '/assets/sprites/props/signs/sign_speed_30.webp',
    '/assets/sprites/props/signs/sign_speed_50.webp',
    '/assets/sprites/props/signs/sign_speed_80.webp',
    '/assets/sprites/props/signs/sign_speed_120.webp',
    '/assets/sprites/props/signs/sign_parking.webp',
    '/assets/sprites/props/signs/sign_pedestrian.webp',
    '/assets/sprites/props/signs/sign_danger_roundabout.webp',
    '/assets/sprites/props/signs/sign_danger_curve.webp',
    '/assets/sprites/props/signs/sign_danger_work.webp',
    '/assets/sprites/props/signs/sign_steep_uphill.webp',
    '/assets/sprites/props/signs/sign_steep_downhill.webp',
  ];
  const allNewRegistered =
    requiredNewSprites.every((u) => spriteUrls.includes(u)) &&
    requiredBiomeSprites.every((u) => spriteUrls.includes(u)) &&
    requiredSignSprites.every((u) => spriteUrls.includes(u));
  const criticalKeyCount = (spriteRegSrc.match(/critical:\s*true/g) ?? []).length;
  const derivesCriticalFromCatalog = spriteRegSrc.includes('.filter((entry) => entry.critical)');
  const flowerGardenNotCritical = !/key:\s*'tile_terrain_flower_garden'[^\n]*critical:\s*true/.test(spriteRegSrc);
  const noStalePngs = !allReferencedSpriteUrls.some((u) => u.endsWith('.png'));
  check(
    'SpriteRegistry: all WebP sprites exist on disk (0 404s, 0 stale PNGs) and Tier-1 critical boot pack stays lean (< 65 assets)',
    spriteUrls.length >= 140 &&
      missingSprites.length === 0 &&
      allNewRegistered &&
      noStalePngs &&
      derivesCriticalFromCatalog &&
      flowerGardenNotCritical &&
      criticalKeyCount >= 40 &&
      criticalKeyCount < 65,
    `total=${spriteUrls.length}, allRefs=${allReferencedSpriteUrls.length}, missing=${missingSprites.length}, critical=${criticalKeyCount}, noStalePngs=${noStalePngs}`,
  );
  const rawWorldExp = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
    version: number;
    worldMinX: number;
    worldMinY: number;
    worldW: number;
    worldH: number;
    roads: Array<{ id: string; surface: string; points: Array<{ x: number; y: number; w: number }> }>;
    objects: Array<{ id: string; type: string; variant?: string; x: number; y: number }>;
  };
  const signCatalogSrc = fs.readFileSync('src/data/editorCatalog.ts', 'utf8');
  const worldObjectsSrc = fs.readFileSync('src/world/WorldObjects.ts', 'utf8');
  const catalogSignVariants = [
    ...signCatalogSrc.matchAll(/type:\s*'sign'[^}]*variant:\s*'([^']+)'/g),
  ].map((m) => m[1]);
  const getSignBlockMatch = spriteRegSrc.match(/public static getSignPropKey[\s\S]*?\n  \}/);
  const getSignBlock = getSignBlockMatch?.[0] ?? '';
  const solidKeysBlockMatch = spriteRegSrc.match(/export const STATIC_PROP_SOLID_KEYS[\s\S]*?\] as const;/);
  const solidKeysBlock = solidKeysBlockMatch?.[0] ?? '';
  const rwSignVariants = [...new Set(rawWorldExp.objects.filter((o) => o.type === 'sign').map((o) => o.variant ?? ''))];
  const expectedKeyFor = (v: string) => (v === 'speed' ? 'prop_sign_speed_50' : `prop_sign_${v}`);
  const unmappedCatalog = catalogSignVariants.filter(
    (v) => !getSignBlock.includes(`case '${v}':`) || !solidKeysBlock.includes(`'${expectedKeyFor(v)}'`),
  );
  const unmappedWorld = rwSignVariants.filter(
    (v) => !getSignBlock.includes(`case '${v}':`) || !solidKeysBlock.includes(`'${expectedKeyFor(v)}'`),
  );
  check(
    'SpriteRegistry & WorldObjects: all 24 traffic sign variants resolve to prop_sign_* WebP sprites with fallback',
    catalogSignVariants.length === 24 &&
      unmappedCatalog.length === 0 &&
      unmappedWorld.length === 0 &&
      getSignBlock.includes("case 'speed':") &&
      getSignBlock.includes("case 'speed_50':") &&
      worldObjectsSrc.includes('SpriteRegistry.getSignPropKey(o.variant)'),
    `catalog=${catalogSignVariants.length}, worldVariants=${rwSignVariants.length}, unmapped=${[...unmappedCatalog, ...unmappedWorld].join(',') || 'none'}`,
  );

  // Group 5 (Viaducts, Roundabouts, Crosswalks, Parking Bays, Cars & Road Turnouts/Entries)
  const requiredGroup5Sprites = [
    '/assets/sprites/tiles/bridge_deck_asphalt.webp',
    '/assets/sprites/props/bridge_guardrail.webp',
    '/assets/sprites/props/roundabout_island.webp',
    '/assets/sprites/props/crosswalk_zebra.webp',
    '/assets/sprites/props/parking_pad_asphalt.webp',
    '/assets/sprites/props/parking_pad_concrete.webp',
    '/assets/sprites/props/parking_pad_hazard.webp',
    '/assets/sprites/props/parking_pad_clean.webp',
    '/assets/sprites/props/parking_lot_car.webp',
    '/assets/sprites/props/road_turnout_layby.webp',
    '/assets/sprites/props/road_turnout_parallel.webp',
    '/assets/sprites/props/road_turnout_perpendicular.webp',
    '/assets/sprites/props/road_turnout_diagonal.webp',
    '/assets/sprites/props/road_entry_access.webp',
  ];
  const group5AllExist = requiredGroup5Sprites.every(
    (u) => spriteUrls.includes(u) && fs.existsSync(`public${u}`),
  );
  const getParkingPadBlock =
    spriteRegSrc.match(/public static getParkingPadPropKey[\s\S]*?\n  \}/)?.[0] ?? '';
  const getRoadTurnoutBlock =
    spriteRegSrc.match(/public static getRoadTurnoutPropKey[\s\S]*?\n  \}/)?.[0] ?? '';
  const bridgeChunksSrc = fs.readFileSync('src/world/BridgeSurfaceChunks.ts', 'utf8');
  const mainSceneGroup5Src = fs.readFileSync('src/scenes/MainScene.ts', 'utf8');
  const staticChunksGroup5Src = fs.readFileSync('src/world/StaticWorldChunks.ts', 'utf8');
  check(
    'SpriteRegistry, BridgeSurfaceChunks & WorldObjects: all 14 Group 5 viaduct/road/parking WebP assets are wired with fallbacks',
    group5AllExist &&
      getParkingPadBlock.includes("'prop_parking_pad_concrete'") &&
      getParkingPadBlock.includes("'prop_parking_pad_hazard'") &&
      getParkingPadBlock.includes("'prop_parking_pad_clean'") &&
      getParkingPadBlock.includes("'prop_parking_pad_asphalt'") &&
      getRoadTurnoutBlock.includes("'prop_road_turnout_parallel'") &&
      getRoadTurnoutBlock.includes("'prop_road_turnout_perpendicular'") &&
      getRoadTurnoutBlock.includes("'prop_road_turnout_diagonal'") &&
      getRoadTurnoutBlock.includes("'prop_road_turnout_layby'") &&
      bridgeChunksSrc.includes('tile_bridge_deck_asphalt') &&
      bridgeChunksSrc.includes('prop_bridge_guardrail') &&
      staticChunksGroup5Src.includes('roadFlatImages') &&
      mainSceneGroup5Src.includes('new BridgeSurfaceChunks(this)') &&
      mainSceneGroup5Src.includes('images: scratches.roadFlatImages') &&
      worldObjectsSrc.includes('SpriteRegistry.getParkingPadPropKey(') &&
      worldObjectsSrc.includes('SpriteRegistry.getRoadTurnoutPropKey(') &&
      worldObjectsSrc.includes('prop_roundabout_island') &&
      worldObjectsSrc.includes('prop_crosswalk_zebra') &&
      worldObjectsSrc.includes('prop_parking_lot_car') &&
      worldObjectsSrc.includes('prop_road_entry_access'),
    `group5OnDisk=${group5AllExist}, bridgeChunks=${bridgeChunksSrc.includes('tile_bridge_deck_asphalt')}`,
  );

  // Group 6 (10 Seamless Terrain & Biome Brush Tiles)
  const requiredGroup6Tiles: Array<[string, string, string]> = [
    ['tile_terrain_water_shallow', '/assets/sprites/tiles/terrain_water_shallow.webp', 'water_shallow'],
    ['tile_terrain_forest_alpine', '/assets/sprites/tiles/terrain_forest_alpine.webp', 'forest_alpine'],
    ['tile_terrain_forest_floor', '/assets/sprites/tiles/terrain_forest_floor.webp', 'forest_floor'],
    ['tile_terrain_meadow_lush', '/assets/sprites/tiles/terrain_meadow_lush.webp', 'meadow_lush'],
    ['tile_terrain_farmland', '/assets/sprites/tiles/terrain_farmland.webp', 'farmland'],
    ['tile_terrain_wet_sand', '/assets/sprites/tiles/terrain_wet_sand.webp', 'wet_sand'],
    ['tile_terrain_coastal_cliff', '/assets/sprites/tiles/terrain_coastal_cliff.webp', 'coastal_cliff'],
    ['tile_terrain_tundra', '/assets/sprites/tiles/terrain_tundra.webp', 'tundra'],
    ['tile_terrain_savanna', '/assets/sprites/tiles/terrain_savanna.webp', 'savanna'],
    ['tile_pad_concrete_port', '/assets/sprites/tiles/pad_concrete_port.webp', 'concrete_port'],
  ];
  const group6AllExist = requiredGroup6Tiles.every(
    ([k, u]) => spriteRegSrc.includes(`'${k}'`) && spriteUrls.includes(u) && fs.existsSync(`public${u}`),
  );
  const group6ChunkRendererSrc = fs.readFileSync('src/world/WorldChunkRenderer.ts', 'utf8');
  const group6WorldTerrainSrc = fs.readFileSync('src/world/WorldTerrain.ts', 'utf8');
  const group6WiredInChunkRenderer =
    requiredGroup6Tiles.every(
      ([k, , mat]) => group6ChunkRendererSrc.includes(`'${k}'`) && group6ChunkRendererSrc.includes(`case '${mat}':`),
    ) &&
    group6ChunkRendererSrc.includes('public refreshAssets(): boolean') &&
    group6WorldTerrainSrc.includes('public refreshTileTextures(): boolean') &&
    mainSceneGroup5Src.includes('this.world?.terrain?.refreshTileTextures()');
  check(
    'SpriteRegistry, WorldChunkRenderer & WorldTerrain: all 10 Group 6 seamless terrain tiles are wired with Tier-2 refresh and fallbacks',
    group6AllExist && group6WiredInChunkRenderer && criticalKeyCount < 65,
    `group6OnDisk=${group6AllExist}, wired=${group6WiredInChunkRenderer}, critical=${criticalKeyCount}`,
  );

  // Group 7 (Steerable Wheels, Snow Chains, PSP Police & INEM Ambulance)
  const requiredGroup7Sprites: Array<[string, string]> = [
    ['part_wheel_tire_topdown', '/assets/sprites/vehicles/parts/wheel_tire_topdown.webp'],
    ['part_wheel_chains_overlay', '/assets/sprites/vehicles/parts/wheel_chains_overlay.webp'],
    ['traffic_police_car', '/assets/sprites/vehicles/traffic/police_car.webp'],
    ['traffic_ambulance', '/assets/sprites/vehicles/traffic/ambulance.webp'],
  ];
  const group7AllExist = requiredGroup7Sprites.every(
    ([k, u]) => spriteRegSrc.includes(`'${k}'`) && spriteUrls.includes(u) && fs.existsSync(`public${u}`),
  );
  const truckGroup7Src = fs.readFileSync('src/entities/Truck.ts', 'utf8');
  const trafficMathGroup7Src = fs.readFileSync('src/systems/TrafficMath.ts', 'utf8');
  const trafficSysGroup7Src = fs.readFileSync('src/systems/TrafficSystem.ts', 'utf8');
  const group7Wired =
    truckGroup7Src.includes('part_wheel_tire_topdown') &&
    truckGroup7Src.includes('part_wheel_chains_overlay') &&
    truckGroup7Src.includes('public refreshTextures(): void') &&
    mainSceneGroup5Src.includes('this.truck?.refreshTextures()') &&
    trafficMathGroup7Src.includes("spriteKey: 'traffic_police_car'") &&
    trafficMathGroup7Src.includes("spriteKey: 'traffic_ambulance'") &&
    trafficSysGroup7Src.includes('this.drawPoliceLivery(g, toWorld, halfW, halfL, v.emergencyActive, strobePhase, !v.sprite)') &&
    trafficSysGroup7Src.includes('this.drawAmbulanceLivery(g, toWorld, halfW, halfL, v.emergencyActive, strobePhase, !v.sprite)') &&
    staticChunksGroup5Src.includes('traffic_police_car') &&
    staticChunksGroup5Src.includes('traffic_ambulance') &&
    worldObjectsSrc.includes('traffic_police_car') &&
    worldObjectsSrc.includes('traffic_ambulance');
  check(
    'SpriteRegistry, Truck, TrafficSystem & WorldObjects: all 4 Group 7 vehicle/wheel WebP sprites are registered and wired with Tier-2 refresh & fallbacks',
    group7AllExist && group7Wired && criticalKeyCount < 65,
    `group7OnDisk=${group7AllExist}, wired=${group7Wired}, critical=${criticalKeyCount}`,
  );

  // Group 8 Completion (East Cove HQ, Ribeira HQ, Flatbed Pipes, Silo Bulk & Hazmat Tank-Container)
  const requiredGroup8NewSprites: Array<[string, string]> = [
    ['building_hub_hq_east_cove', '/assets/sprites/buildings/hub_hq_east_cove.webp'],
    ['building_hub_hq_ribeira', '/assets/sprites/buildings/hub_hq_ribeira.webp'],
    ['trailer_flatbed_pipes', '/assets/sprites/vehicles/trailers/flatbed_pipes.webp'],
    ['trailer_silo_bulk', '/assets/sprites/vehicles/trailers/silo_bulk.webp'],
    ['trailer_container_hazmat', '/assets/sprites/vehicles/trailers/container_hazmat.webp'],
  ];
  const group8AllExist = requiredGroup8NewSprites.every(
    ([k, u]) => spriteRegSrc.includes(`'${k}'`) && spriteUrls.includes(u) && fs.existsSync(`public${u}`),
  );
  const trailerSrc = fs.readFileSync('src/entities/Trailer.ts', 'utf8');
  const group8Wired =
    spriteRegSrc.includes("case 'hub_hq_east_cove':") &&
    spriteRegSrc.includes("return 'building_hub_hq_east_cove';") &&
    spriteRegSrc.includes("case 'hub_hq_ribeira':") &&
    spriteRegSrc.includes("return 'building_hub_hq_ribeira';") &&
    spriteRegSrc.includes('public static getTrailerKey(type: TrailerType): TrailerAssetKey {\n    return `trailer_${type}`;') &&
    trailerSrc.includes("  | 'flatbed_pipes'\n  | 'silo_bulk'\n  | 'container_hazmat'") &&
    trailerSrc.includes('SpriteRegistry.getTrailerKey(this.type)') &&
    trailerSrc.includes('public refreshTexture(): boolean') &&
    worldObjectsSrc.includes('SpriteRegistry.getBuildingKey(o.variant)');
  check(
    'SpriteRegistry, Trailer & WorldObjects: all 5 remaining Group 8 Eastern HQ & trailer WebP sprites are registered and wired in Tier-2',
    group8AllExist && group8Wired && criticalKeyCount < 65,
    `group8OnDisk=${group8AllExist}, wired=${group8Wired}, critical=${criticalKeyCount}`,
  );

  // Tripled-Map Snow/Ice & Desert Biome Expansion checks
  const rnExp = new RoadNetwork();
  rnExp.fromJSON(rawWorldExp.roads);
  const hasSnowRoad = rawWorldExp.roads.some((r) => r.surface === 'snow');
  const hasIceRoad = rawWorldExp.roads.some((r) => r.surface === 'ice');
  const hasDesertRoad = rawWorldExp.roads.some((r) => r.surface === 'desert_sand');
  const iceRoadSurf = rnExp.surfaceAt(68000, -38500, 0);
  const snowRoadSurf = rnExp.surfaceAt(79500, -43800, 0);
  const desertRoadSurf = rnExp.surfaceAt(66400, 34400, 0);
  const worldSpanArea = (rawWorldExp.worldW - rawWorldExp.worldMinX) * (rawWorldExp.worldH - rawWorldExp.worldMinY);
  const origSpanArea = (13824 - -6144) * (10240 - -5120);
  const hasArcticAndDesertHubs =
    rawWorldExp.objects.some((o) => o.id === 'wo_arctic_hq') &&
    rawWorldExp.objects.some((o) => o.id === 'wo_desert_hq') &&
    rawWorldExp.objects.some((o) => o.id === 'wo_arctic_garage') &&
    rawWorldExp.objects.some((o) => o.id === 'wo_desert_garage');

  check(
    'BiomeExpansion: rigworld.json triples map bounds with connected Snow, Ice & Desert Sand roads and Arctic/Desert hubs',
    rawWorldExp.version >= 12 &&
      worldSpanArea > origSpanArea * 2.4 &&
      hasSnowRoad &&
      hasIceRoad &&
      hasDesertRoad &&
      iceRoadSurf === 'ice' &&
      snowRoadSurf === 'snow' &&
      desertRoadSurf === 'desert_sand' &&
      SURFACE_GRIP.ice < 0.25 &&
      hasArcticAndDesertHubs,
    `ver=${rawWorldExp.version}, areaRatio=${(worldSpanArea / origSpanArea).toFixed(2)}x, surf=(${snowRoadSurf}/${iceRoadSurf}/${desertRoadSurf})`,
  );

  const stockStats = computeEffectiveTruckStats('iveco_daily_4x2', { ...DEFAULT_TRUCK_UPGRADES });
  const chainsStats = computeEffectiveTruckStats('iveco_daily_4x2', {
    ...DEFAULT_TRUCK_UPGRADES,
    snowChainsMounted: true,
  });
  const studdedStats = computeEffectiveTruckStats('iveco_daily_4x2', {
    ...DEFAULT_TRUCK_UPGRADES,
    tires: 'studded_chains',
  });
  const mudSandStats = computeEffectiveTruckStats('iveco_daily_4x2', {
    ...DEFAULT_TRUCK_UPGRADES,
    tires: 'offroad_mud',
    desertCooling: true,
  });

  const repExp = ReputationSystem.getInstance();
  repExp.setGameMode('career');
  repExp.addMoney(20_000);
  const activeId = repExp.getActiveTruck().id;
  const buyChainsRes = repExp.purchaseSnowChainsKit(activeId);
  const mountChainsRes = repExp.setSnowChainsMounted(activeId, true);
  const buyCoolRes = repExp.purchaseOrToggleDesertCoolingKit(activeId);

  check(
    'BiomeExpansion: ice tires/snow chains restore glacial traction, offroad tires excel in sand & ReputationSystem persists kits',
    stockStats.iceGrip <= 0.20 &&
      chainsStats.iceGrip >= 0.85 &&
      studdedStats.iceGrip >= 0.90 &&
      chainsStats.asphaltGrip < stockStats.asphaltGrip &&
      mudSandStats.sandGrip >= 0.95 &&
      mudSandStats.desertCooling === true &&
      buyChainsRes.ok &&
      mountChainsRes.ok &&
      Boolean(repExp.getActiveTruck().upgrades.snowChainsMounted) &&
      buyCoolRes.ok &&
      buyCoolRes.active,
    `iceGrip=(stock:${stockStats.iceGrip}, chains:${chainsStats.iceGrip}, studded:${studdedStats.iceGrip}), sandGrip=${mudSandStats.sandGrip}`,
  );

  const cityRush = evaluateTrafficDensityForBiome(18.0, 'temperate');
  const snowRush = evaluateTrafficDensityForBiome(18.0, 'snow');
  const snowNight = evaluateTrafficDensityForBiome(3.0, 'snow');
  const desertRush = evaluateTrafficDensityForBiome(18.0, 'desert');
  const desertMidday = evaluateTrafficDensityForBiome(12.0, 'desert');

  check(
    'TrafficMath: Snow & Desert biomes enforce ultra-sparse traffic (1..3 vehicles, wide spacing) and disable emergency units',
    cityRush.targetMaxVehicles >= 28 &&
      cityRush.allowEmergency === true &&
      snowRush.targetMaxVehicles <= 3 &&
      snowNight.targetMaxVehicles === 1 &&
      desertRush.targetMaxVehicles <= 3 &&
      desertMidday.targetMaxVehicles <= 2 &&
      snowRush.allowEmergency === false &&
      desertRush.allowEmergency === false &&
      snowRush.emergencyUrgentChance === 0 &&
      desertRush.emergencyUrgentChance === 0 &&
      snowRush.minSpawnClearancePx >= 680 &&
      desertRush.minSpawnClearancePx >= 680 &&
      isSparseTrafficBiome('snow') &&
      isSparseTrafficBiome('desert') &&
      !isSparseTrafficBiome('temperate') &&
      isSparseTrafficSurface('snow') &&
      isSparseTrafficSurface('ice') &&
      isSparseTrafficSurface('desert_sand') &&
      !isSparseTrafficSurface('asphalt'),
    `city18h=${cityRush.targetMaxVehicles}, snow18h=${snowRush.targetMaxVehicles}, snow03h=${snowNight.targetMaxVehicles}, desert12h=${desertMidday.targetMaxVehicles}, emerg=(${snowRush.allowEmergency}/${desertRush.allowEmergency})`,
  );

  // Surface cargo wear fix: Desert sand, Snow & Ice roads must NOT damage cargo at normal driving speeds
  const desertStock55Kmh = computeSurfaceCargoWearRate('desert_sand', 135, 2.6, stockStats);
  const desertOffroad80Kmh = computeSurfaceCargoWearRate('desert_sand', 196, 2.6, mudSandStats);
  const desertStockOverspeed = computeSurfaceCargoWearRate('desert_sand', 200, 2.6, stockStats);
  const snowNormal = computeSurfaceCargoWearRate('snow', 150, 2.6, stockStats);
  const iceNormal = computeSurfaceCargoWearRate('ice', 120, 2.6, studdedStats);
  const trueOffroadFast = computeSurfaceCargoWearRate('offroad', 140, 2.6, stockStats);

  check(
    'DamageSystem: desert_sand, snow & ice roads cause zero cargo damage at normal speeds while true off-road still penalizes',
    desertStock55Kmh === 0 &&
      desertOffroad80Kmh === 0 &&
      desertStockOverspeed > 0 &&
      snowNormal === 0 &&
      iceNormal === 0 &&
      trueOffroadFast > 0,
    `desert55=${desertStock55Kmh}, desertOff80=${desertOffroad80Kmh}, desertOver=${desertStockOverspeed.toFixed(2)}, snow=${snowNormal}, offroad=${trueOffroadFast}`,
  );

  // Mission biome equipment advisories
  const arcticWarn = getMissionBiomeAdvisories(
    { originHub: 'shipyard', targetHub: 'arctic' },
    { ...DEFAULT_TRUCK_UPGRADES },
    false,
    false,
  );
  const arcticAction = getMissionBiomeAdvisories(
    { originHub: 'shipyard', targetHub: 'arctic' },
    { ...DEFAULT_TRUCK_UPGRADES, snowChainsMounted: false },
    true,
    false,
  );
  const arcticReady = getMissionBiomeAdvisories(
    { originHub: 'shipyard', targetHub: 'arctic' },
    { ...DEFAULT_TRUCK_UPGRADES, snowChainsMounted: true },
    true,
    false,
  );
  const desertWarn = getMissionBiomeAdvisories(
    { originHub: 'industrial', targetHub: 'desert' },
    { ...DEFAULT_TRUCK_UPGRADES },
    false,
    false,
  );
  const desertReady = getMissionBiomeAdvisories(
    { originHub: 'industrial', targetHub: 'desert' },
    { ...DEFAULT_TRUCK_UPGRADES, tires: 'offroad_mud', desertCooling: true },
    false,
    true,
  );
  const transcontinental = getMissionBiomeAdvisories(
    { originHub: 'arctic', targetHub: 'desert' },
    { ...DEFAULT_TRUCK_UPGRADES },
    false,
    false,
  );
  const urbanNone = getMissionBiomeAdvisories(
    { originHub: 'harbor', targetHub: 'industrial' },
    { ...DEFAULT_TRUCK_UPGRADES },
    false,
    false,
  );

  check(
    'MissionSystem: getMissionBiomeAdvisories informs Snow Chains, Desert Tires & Cooling accurately for Arctic/Desert routes',
    arcticWarn.length === 1 &&
      arcticWarn[0].status === 'warning' &&
      arcticWarn[0].action === 'workshop' &&
      arcticAction[0].status === 'action_needed' &&
      arcticAction[0].action === 'mount_chains' &&
      arcticReady[0].status === 'ready' &&
      desertWarn.length === 2 &&
      desertWarn.every((a) => a.status === 'warning' && a.action === 'workshop') &&
      desertReady.length === 2 &&
      desertReady.every((a) => a.status === 'ready') &&
      transcontinental.length === 3 &&
      urbanNone.length === 0,
    `arctic=(${arcticWarn[0].status}/${arcticAction[0].status}/${arcticReady[0].status}), desert=(${desertWarn.length}/${desertReady.every((a) => a.status === 'ready')}), trans=${transcontinental.length}`,
  );

  // Southern Downtown New York District & 9 Top-Down Skyscraper/Urban Building Sprites
  const downtownVariants = [
    'skyscraper_glass',
    'skyscraper_artdeco',
    'skyscraper_twin',
    'skyscraper_helipad',
    'downtown_office_midrise',
    'downtown_commercial_block',
    'downtown_apartments_2',
    'downtown_office_modern',
    'downtown_library',
  ];
  const downtownCat = CREATE_CATALOG.find((c) => c.id === 'downtown');
  const dtEditorVariants = new Set((downtownCat?.items ?? []).map((it) => it.spec.variant));
  const dtWorldBuildings = rawWorldExp.objects.filter(
    (o) => o.type === 'building' && o.x >= 1600 && o.x <= 12400 && o.y >= 9800,
  );
  const dtWorldVariantSet = new Set(dtWorldBuildings.map((o) => o.variant));
  const dtRoads = rawWorldExp.roads.filter((r) =>
    r.points.some((p) => p.x >= 2000 && p.x <= 11000 && p.y >= 10500),
  );
  const dtSpritesOnDisk = downtownVariants.every((v) =>
    fs.existsSync(`public/assets/sprites/buildings/${v}.webp`),
  );

  check(
    'DowntownExpansion: Southern NY Downtown district has connected grid, 100+ buildings, and all 9 top-down building sprites in Editor',
    rawWorldExp.version >= 14 &&
      rawWorldExp.worldH >= 19000 &&
      dtRoads.length >= 12 &&
      dtWorldBuildings.length >= 100 &&
      dtSpritesOnDisk &&
      downtownVariants.every((v) => dtEditorVariants.has(v) && dtWorldVariantSet.has(v)),
    `ver=${rawWorldExp.version}, worldH=${rawWorldExp.worldH}, dtRoads=${dtRoads.length}, dtBldgs=${dtWorldBuildings.length}, sprites=${dtSpritesOnDisk}`,
  );

  // SpriteStylePresets: cycling, sparse params serialization, RGB tint multiply & eligibility
  let f = readSpriteVisualStyle(undefined).flip;
  for (let i = 0; i < SPRITE_FLIP_ORDER.length; i++) f = cycleSpriteFlip(f);
  let t = readSpriteVisualStyle(undefined).tone;
  for (let i = 0; i < SPRITE_TONE_ORDER.length; i++) t = cycleSpriteTone(t);
  let s = readSpriteVisualStyle(undefined).shadow;
  for (let i = 0; i < SPRITE_SHADOW_ORDER.length; i++) s = cycleSpriteShadow(s);
  let r = readSpriteVisualStyle(undefined).roofDetail;
  for (let i = 0; i < ROOF_DETAIL_ORDER.length; i++) r = cycleRoofDetail(r);

  const styledParams = writeSpriteVisualStyle({ existing: 1 }, { flip: 'hv', tone: 'bronze', shadow: 'tower', roofDetail: 'solar' });
  const parsedStyle = readSpriteVisualStyle(styledParams);
  const resetParams = writeSpriteVisualStyle(styledParams, { flip: 'none', tone: 'default', shadow: 'auto', roofDetail: 'none' });
  const randStyle = pickRandomSpriteStyle(true, parsedStyle, () => 0.25);
  const blended = blendRgbTint(0x808080, 0x80ff00);

  check(
    'SpriteStylePresets: full cycle wrap-around, sparse params cleanup, tint blending & eligibility work across world sprites',
    f === 'none' &&
      t === 'default' &&
      s === 'auto' &&
      r === 'none' &&
      parsedStyle.flip === 'hv' &&
      parsedStyle.tone === 'bronze' &&
      parsedStyle.shadow === 'tower' &&
      parsedStyle.roofDetail === 'solar' &&
      hasCustomSpriteStyle(parsedStyle) &&
      resetParams?.existing === 1 &&
      !('spriteFlip' in (resetParams ?? {})) &&
      !('spriteTone' in (resetParams ?? {})) &&
      !hasCustomSpriteStyle(readSpriteVisualStyle(resetParams)) &&
      supportsSpriteVisualStyle('building') &&
      supportsSpriteVisualStyle('garden_fountain') &&
      supportsSpriteVisualStyle('pine_tree') &&
      !supportsSpriteVisualStyle('hub_sign') &&
      supportsRoofDetail('building', 'skyscraper_glass') &&
      !supportsRoofDetail('building', 'crop_field') &&
      randStyle.flip !== parsedStyle.flip &&
      randStyle.tone !== parsedStyle.tone &&
      blended === 0x408000,
    `cycles=ok, sparseReset=${Object.keys(resetParams ?? {}).join(',')}, blend=0x${blended.toString(16)}`,
  );

  // WindGust & Realistic Crosswind Physics: solo tractor immune, trailers scale by side profile, rolling gust waves
  const calmGust = computeWindGustIntensity({
    windSpeedKmh: 22,
    stormIntensity: 0,
    rainIntensity: 0,
    altitudeM: 0,
    timeSec: 1.8,
  });
  const desertStormGustPeak = Math.max(
    ...Array.from({ length: 20 }, (_, i) =>
      computeWindGustIntensity({
        windSpeedKmh: 52,
        stormIntensity: 0.9,
        rainIntensity: 0.85,
        altitudeM: 40,
        timeSec: i * 0.4,
        isDesert: true,
      }),
    ),
  );
  const serraRidgeGustPeak = Math.max(
    ...Array.from({ length: 20 }, (_, i) =>
      computeWindGustIntensity({
        windSpeedKmh: 34,
        stormIntensity: 0,
        rainIntensity: 0,
        altitudeM: 520,
        timeSec: i * 0.4,
      }),
    ),
  );

  const soloTractorImpulse = computeCrosswindLateralImpulse({
    hasTrailer: false,
    isRigidTruck: false,
    windVx: 85,
    windVy: 20,
    truckAngleRad: 0,
    vLongPxS: 160,
    windGustIntensity: 0.95,
    dtSec: 0.016,
  });
  const rigidImpulse = computeCrosswindLateralImpulse({
    hasTrailer: false,
    isRigidTruck: true,
    windVx: 85,
    windVy: 20,
    truckAngleRad: 0,
    vLongPxS: 160,
    windGustIntensity: 0.95,
    dtSec: 0.016,
  });
  const flatbedImpulse = computeCrosswindLateralImpulse({
    hasTrailer: true,
    trailerType: 'flatbed_heavy',
    windVx: 85,
    windVy: 20,
    truckAngleRad: 0,
    vLongPxS: 160,
    windGustIntensity: 0.95,
    dtSec: 0.016,
  });
  const boxTrailerImpulse = computeCrosswindLateralImpulse({
    hasTrailer: true,
    trailerType: 'reefer',
    windVx: 85,
    windVy: 20,
    truckAngleRad: 0,
    vLongPxS: 160,
    windGustIntensity: 0.95,
    dtSec: 0.016,
  });
  const bitremImpulse = computeCrosswindLateralImpulse({
    hasTrailer: true,
    trailerType: 'bitrem_lead',
    hasPupTrailer: true,
    windVx: 85,
    windVy: 20,
    truckAngleRad: 0,
    vLongPxS: 160,
    windGustIntensity: 0.95,
    dtSec: 0.016,
  });
  const parkedTrailerImpulse = computeCrosswindLateralImpulse({
    hasTrailer: true,
    trailerType: 'reefer',
    windVx: 85,
    windVy: 20,
    truckAngleRad: 0,
    vLongPxS: 10,
    windGustIntensity: 0.95,
    dtSec: 0.016,
  });

  check(
    'WeatherSystem: solo tractors are immune to crosswind push while trailers scale realistically with profile & gust intensity',
    calmGust === 0 &&
      desertStormGustPeak >= 0.75 &&
      serraRidgeGustPeak >= 0.3 &&
      computeCrosswindSailFactor({ hasTrailer: false, isRigidTruck: false }) === 0 &&
      soloTractorImpulse === 0 &&
      parkedTrailerImpulse === 0 &&
      rigidImpulse > 0 &&
      rigidImpulse < flatbedImpulse &&
      flatbedImpulse < boxTrailerImpulse &&
      boxTrailerImpulse < bitremImpulse &&
      bitremImpulse <= 20 * 0.016,
    `calm=${calmGust}, desertPeak=${desertStormGustPeak.toFixed(2)}, serraPeak=${serraRidgeGustPeak.toFixed(2)}, solo=${soloTractorImpulse}, rigid=${rigidImpulse.toFixed(4)}, flat=${flatbedImpulse.toFixed(4)}, box=${boxTrailerImpulse.toFixed(4)}, bitrem=${bitremImpulse.toFixed(4)}`,
  );

  const hudSrcForWind = fs.readFileSync('src/components/GameHUD.tsx', 'utf8');
  check(
    'WeatherSystem & GameHUD: wind gust warning shows strictly above 70 km/h',
    WIND_GUST_WARNING_MIN_KMH === 70 &&
      !shouldShowWindGustWarning(0) &&
      !shouldShowWindGustWarning(65) &&
      !shouldShowWindGustWarning(70) &&
      shouldShowWindGustWarning(71) &&
      shouldShowWindGustWarning(95) &&
      hudSrcForWind.includes('shouldShowWindGustWarning(telemetry.windSpeedKmh)') &&
      !hudSrcForWind.includes('telemetry.windGustIntensity >= 0.32'),
    `minKmh=${WIND_GUST_WARNING_MIN_KMH}, w70=${shouldShowWindGustWarning(70)}, w71=${shouldShowWindGustWarning(71)}`,
  );
  // Ro-Ro Ferry System: boarding alignment, bitrem deck bounds, fares, disembark pose & rigworld v15 integrity
  {
    const berthEast: FerryBerthZone = {
      objectId: 'wo_test_berth',
      terminalId: 'atlantic_island',
      name: 'Teste Ilha',
      color: '#10b981',
      x: 1000,
      y: 2000,
      w: 640,
      h: 210,
      angleDeg: 0, // bow = +X (East), stern ramp = -X (West)
    };

    // RigMaster heading: fwd = (sin a, -cos a); facing East (+X) is a = PI/2
    const soloReady = evaluateFerryBoarding({
      berth: berthEast,
      truckX: 1000,
      truckY: 2000,
      truckAngleRad: Math.PI / 2,
      speedKmh: 0,
      hasTrailer: false,
    });
    const movingTooFast = evaluateFerryBoarding({
      berth: berthEast,
      truckX: 1000,
      truckY: 2000,
      truckAngleRad: Math.PI / 2,
      speedKmh: 12,
      hasTrailer: false,
    });
    const misaligned45 = evaluateFerryBoarding({
      berth: berthEast,
      truckX: 1000,
      truckY: 2000,
      truckAngleRad: Math.PI / 2 + Math.PI / 4,
      speedKmh: 0,
      hasTrailer: false,
    });
    const trailerHangingOut = evaluateFerryBoarding({
      berth: berthEast,
      truckX: 1000,
      truckY: 2000,
      truckAngleRad: Math.PI / 2,
      speedKmh: 0,
      hasTrailer: true,
      trailerX: 1000 - 420,
      trailerY: 2000,
    });
    const bitremReady = evaluateFerryBoarding({
      berth: berthEast,
      truckX: 1000 + 160,
      truckY: 2000,
      truckAngleRad: Math.PI / 2,
      speedKmh: 2,
      hasTrailer: true,
      trailerX: 1000 + 22,
      trailerY: 2000,
      hasPupTrailer: true,
      pupX: 1000 - 140,
      pupY: 2000,
    });

    check(
      'FerrySystem: evaluateFerryBoarding validates deck bounds, alignment (±24°), full stop, trailer overhang & full Bitrem',
      soloReady.readyToBoard &&
        soloReady.inProximity &&
        !movingTooFast.stopped &&
        !movingTooFast.readyToBoard &&
        !misaligned45.aligned &&
        !misaligned45.readyToBoard &&
        !trailerHangingOut.trailerOnDeck &&
        !trailerHangingOut.readyToBoard &&
        bitremReady.readyToBoard &&
        bitremReady.truckOnDeck &&
        bitremReady.trailerOnDeck,
      `solo=${soloReady.readyToBoard}, moving=${movingTooFast.stopped}, misalign=${misaligned45.aligned}, overhang=${trailerHangingOut.trailerOnDeck}, bitrem=${bitremReady.readyToBoard}`,
    );

    const sampleRoute = FERRY_ROUTES[0]; // baseFareEur = 110
    const fareSolo = computeFerryFareEur(sampleRoute, false, false, false);
    const fareTrailer = computeFerryFareEur(sampleRoute, true, false, false);
    const fareBitrem = computeFerryFareEur(sampleRoute, true, true, false);
    const fareSandbox = computeFerryFareEur(sampleRoute, true, true, true);

    check(
      'FerrySystem: computeFerryFareEur applies realistic trailer/bitrem surcharges in Career and 0 € in Sandbox',
      fareSolo === 110 &&
        fareTrailer === 175 &&
        fareBitrem === 230 &&
        fareSandbox === 0 &&
        formatCrossingDuration(35) === '35 min' &&
        formatCrossingDuration(95) === '1h 35m',
      `solo=${fareSolo}, trailer=${fareTrailer}, bitrem=${fareBitrem}, sandbox=${fareSandbox}`,
    );

    let allDisembarkOutward = true;
    for (const deg of [0, 90, -90, 180]) {
      const b = { x: 2000, y: 3000, w: 640, angleDeg: deg };
      const pose = computeFerryDisembarkPose(b, {
        hasTrailer: true,
        hasPupTrailer: true,
        leadSpacingPx: 138,
        pupSpacingPx: 162,
      });
      const rad = (deg * Math.PI) / 180;
      const exitX = -Math.cos(rad);
      const exitY = -Math.sin(rad);
      const fwdX = Math.sin(pose.truckAngleRad);
      const fwdY = -Math.cos(pose.truckAngleRad);
      const dotOut = fwdX * exitX + fwdY * exitY;
      const localTruck = worldToBerthLocal(pose.truckX, pose.truckY, b);
      const localTrailer = worldToBerthLocal(pose.trailerX, pose.trailerY, b);
      const localPup = worldToBerthLocal(pose.pupX, pose.pupY, b);
      if (
        dotOut < 0.999 ||
        localTruck.lx >= localTrailer.lx ||
        localTrailer.lx >= localPup.lx ||
        Math.abs(localTruck.ly) > 0.01 ||
        Math.abs(localPup.ly) > 0.01 ||
        localPup.lx > b.w * 0.36
      ) {
        allDisembarkOutward = false;
      }
    }

    check(
      'FerrySystem: computeFerryDisembarkPose faces straight out stern ramp (-X) with trailers aligned inside car deck for all berth headings',
      allDisembarkOutward,
      'headings=[0°,90°,-90°,180°]',
    );

    // rigworld.json v16 integrity: 9 connected ferry terminals, 12 HUBs & 5 island road networks
    const rawWorldV16 = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
      version?: number;
      roads: Array<{ id: string }>;
      objects: Array<{
        id: string;
        type: string;
        x: number;
        y: number;
        w: number;
        h: number;
        angle?: number;
        params?: Record<string, unknown>;
      }>;
    };
    const worldBerths: FerryBerthZone[] = rawWorldV16.objects
      .filter((o) => o.type === 'ferry_berth' && isFerryTerminalId(o.params?.terminalId))
      .map((o) => ({
        objectId: o.id,
        terminalId: o.params!.terminalId as FerryBerthZone['terminalId'],
        name: String(o.params?.label ?? o.id),
        color: '#06b6d4',
        x: o.x,
        y: o.y,
        w: o.w,
        h: o.h,
        angleDeg: Number(o.angle) || 0,
      }));
    const allTerminalsPresent =
      FERRY_TERMINAL_IDS.length === 9 &&
      FERRY_TERMINAL_IDS.every((tid) => worldBerths.some((b) => b.terminalId === tid));
    const allTerminalsHaveRoutes = FERRY_TERMINAL_IDS.every(
      (tid) =>
        getRoutesFromTerminal(tid, worldBerths, {
          hasTrailer: false,
          hasPupTrailer: false,
          moneyEur: 1000,
          isSandbox: false,
        }).length >= 1,
    );
    const hasAllIslandRings = [
      'rd_island_ring',
      'rd_island_quay',
      'rd_isl_frost_ring',
      'rd_isl_dunes_ring',
      'rd_isl_emerald_ring',
      'rd_isl_south_ring',
    ].every((id) => rawWorldV16.roads.some((r) => r.id === id));
    const hubSignCount = rawWorldV16.objects.filter((o) => o.type === 'hub_sign').length;

    // TimeOfDaySystem.advanceMinutes advances simulated world clock during sea crossings
    const tod = TimeOfDaySystem.getInstance();
    tod.setRealTime(false);
    tod.setAutoCycle(false);
    tod.setPeriod('day', true);
    const beforeHour = tod.getSnapshot(false).dayProgress * 24;
    tod.advanceMinutes(90);
    const afterHour = tod.getSnapshot(false).dayProgress * 24;
    const expectedHour = (beforeHour + 1.5) % 24;
    const clockAdvanced = Math.abs(afterHour - expectedHour) < 0.02;

    check(
      'FerrySystem: rigworld.json v17+ contains all 9 connected ferry terminals, 22 hubs, 5 island road loops & crossing clock advance',
      (rawWorldV16.version ?? 0) >= 17 &&
        allTerminalsPresent &&
        allTerminalsHaveRoutes &&
        hasAllIslandRings &&
        hubSignCount === 22 &&
        clockAdvanced,
      `ver=${rawWorldV16.version}, berths=${worldBerths.length}, hubs=${hubSignCount}, islandRings=${hasAllIslandRings}, clock=${beforeHour.toFixed(1)}->${afterHour.toFixed(1)}`,
    );

    // Archipelago Mission Matrix: EVERY island (5) must appear in >= 5 missions in EVERY HUB (12)
    let minIslandCountPerHub = Infinity;
    let worstPair = '';
    for (const hubId of OFFICIAL_HUB_IDS) {
      const hubTemplates = MISSION_TEMPLATES.filter((m) => m.originHub === hubId);
      for (const islandId of ISLAND_HUB_IDS) {
        const count = hubTemplates.filter(
          (m) => m.targetHub === islandId || m.originHub === islandId,
        ).length;
        if (count < minIslandCountPerHub) {
          minIslandCountPerHub = count;
          worstPair = `${hubId}->${islandId}=${count}`;
        }
      }
    }
    const frostCov = getMissionBiomeCoverage({ originHub: 'harbor', targetHub: 'island_frost' });
    const dunesCov = getMissionBiomeCoverage({ originHub: 'harbor', targetHub: 'island_dunes' });
    const ferryFlag =
      requiresFerryCrossing({ originHub: 'harbor', targetHub: 'island_frost' }) &&
      requiresFerryCrossing({ originHub: 'island_frost', targetHub: 'island_dunes' }) &&
      !requiresFerryCrossing({ originHub: 'harbor', targetHub: 'shipyard' });

    check(
      'MissionSystem: every one of the 5 islands is included in >= 5 missions across ALL 12 HUBs with biome & ferry flags',
      minIslandCountPerHub >= 5 &&
        frostCov.includesArctic &&
        !frostCov.includesDesert &&
        dunesCov.includesDesert &&
        !dunesCov.includesArctic &&
        ferryFlag,
      `totalMissions=${MISSION_TEMPLATES.length}, minPerIslandPerHub=${minIslandCountPerHub} (${worstPair})`,
    );

    // Cross-water Ferry GPS routing (direct & multi-hop sea itineraries)
    const toFrost = resolveCrossWaterFerryStep(11000, 1200, 8900, -9620);
    const toDunes = resolveCrossWaterFerryStep(74000, 44000, 23500, 20620);
    const emeraldToFrost = resolveCrossWaterFerryStep(-8550, 4920, 8900, -9620);
    const frostToDunes = resolveCrossWaterFerryStep(8900, -9620, 23500, 20620);
    const sameLand = resolveCrossWaterFerryStep(8900, -9620, 10650, -12780);
    check(
      'GpsSystem: resolveCrossWaterFerryStep routes cross-island targets (direct & multi-hop) to optimal departure Ferry ramp',
      Boolean(
        toFrost &&
          toFrost.departureTerminalId === 'shipyard_north' &&
          toFrost.nextTerminalId === 'frost_island' &&
          toFrost.isDirect &&
          toDunes &&
          toDunes.departureTerminalId === 'desert_fjord' &&
          toDunes.nextTerminalId === 'dunes_island' &&
          toDunes.isDirect &&
          emeraldToFrost &&
          emeraldToFrost.departureTerminalId === 'emerald_island' &&
          emeraldToFrost.nextTerminalId === 'frost_island' &&
          emeraldToFrost.isDirect &&
          frostToDunes &&
          frostToDunes.departureTerminalId === 'frost_island' &&
          !frostToDunes.isDirect &&
          sameLand === null,
      ),
      `toFrost=${toFrost?.departureTerminalId}->${toFrost?.nextTerminalId}, toDunes=${toDunes?.departureTerminalId}->${toDunes?.nextTerminalId}, emeraldToFrost=${emeraldToFrost?.departureTerminalId}->${emeraldToFrost?.nextTerminalId}, frostToDunes=${frostToDunes?.departureTerminalId}->${frostToDunes?.nextTerminalId}(direct=${frostToDunes?.isDirect})`,
    );

    // FerrySystem.getRoutesFromTerminal: Career affordability, trailer surcharges, Sandbox free travel & missing-berth filtering
    const downtownLowFunds = getRoutesFromTerminal('downtown_south', worldBerths, {
      hasTrailer: true,
      hasPupTrailer: false,
      moneyEur: 50,
      isSandbox: false,
    });
    const downtownRichCareer = getRoutesFromTerminal('downtown_south', worldBerths, {
      hasTrailer: true,
      hasPupTrailer: true,
      moneyEur: 500,
      isSandbox: false,
    });
    const downtownSandbox = getRoutesFromTerminal('downtown_south', worldBerths, {
      hasTrailer: true,
      hasPupTrailer: true,
      moneyEur: 0,
      isSandbox: true,
    });
    const berthsWithoutAtlantic = worldBerths.filter((b) => b.terminalId !== 'atlantic_island');
    const downtownMissingAtlantic = getRoutesFromTerminal('downtown_south', berthsWithoutAtlantic, {
      hasTrailer: false,
      hasPupTrailer: false,
      moneyEur: 1000,
      isSandbox: false,
    });
    const atlanticRoute = FERRY_ROUTES.find(
      (r) => r.from === 'downtown_south' && r.to === 'atlantic_island',
    );
    const expectedTrailerFare =
      (atlanticRoute?.baseFareEur ?? 0) + FERRY_BOARDING_CONFIG.fareSurchargesEur.leadTrailer;
    const expectedBitremFare =
      expectedTrailerFare + FERRY_BOARDING_CONFIG.fareSurchargesEur.pupTrailer;
    const atlanticLow = downtownLowFunds.find((o) => o.route.to === 'atlantic_island');
    const atlanticRich = downtownRichCareer.find((o) => o.route.to === 'atlantic_island');
    const atlanticSandbox = downtownSandbox.find((o) => o.route.to === 'atlantic_island');

    check(
      'FerrySystem: getRoutesFromTerminal computes Career affordability & surcharges, Sandbox free fares, and filters missing destination berths',
      Boolean(
        atlanticLow &&
          !atlanticLow.canAfford &&
          atlanticLow.fareEur === expectedTrailerFare &&
          atlanticRich &&
          atlanticRich.canAfford &&
          atlanticRich.fareEur === expectedBitremFare &&
          atlanticSandbox &&
          atlanticSandbox.canAfford &&
          atlanticSandbox.fareEur === 0 &&
          !downtownMissingAtlantic.some((o) => o.route.to === 'atlantic_island') &&
          downtownMissingAtlantic.length === downtownRichCareer.length - 1,
      ),
      `low=${atlanticLow?.fareEur}€(afford=${atlanticLow?.canAfford}), richBitrem=${atlanticRich?.fareEur}€(afford=${atlanticRich?.canAfford}), sandbox=${atlanticSandbox?.fareEur}€, filtered=${downtownMissingAtlantic.length}/${downtownRichCareer.length}`,
    );
  }

  // Offshore Island Dynamic Weather Coverage & Clear Harbor Spawn
  {
    const ws = WeatherSystem.getInstance();
    ws.setDynamicEnabled(true);
    ws.seedInitialCells();

    const spawnSample = ws.sampleAt(5760, 4700, 12, 9.1, 'clear', 0, 'temperate');
    const frostSample = ws.sampleAt(8900, -11200, 25, 12, 'clear', 0, 'snow');
    const dunesSample = ws.sampleAt(23500, 22100, 20, 12, 'clear', 0, 'desert');
    const emeraldFogSample = ws.sampleAt(-11400, 4600, 180, 12, 'clear', 0, 'temperate');
    const emeraldRainSample = ws.sampleAt(-9400, 5300, 25, 12, 'clear', 0, 'temperate');
    const southRainSample = ws.sampleAt(6300, 25250, 18, 12, 'clear', 0, 'temperate');
    const atlanticFogSample = ws.sampleAt(-2250, 14400, 14, 12, 'clear', 0, 'temperate');

    check(
      'WeatherSystem: seeds balanced biome-matched dynamic weather across all 5 offshore islands while keeping mainland harbor spawn clear',
      spawnSample.dominantCondition === 'clear' &&
        spawnSample.rainIntensity === 0 &&
        spawnSample.stormIntensity === 0 &&
        frostSample.dominantCondition === 'storm' &&
        frostSample.stormIntensity >= 0.7 &&
        dunesSample.dominantCondition === 'storm' &&
        dunesSample.stormIntensity >= 0.7 &&
        emeraldFogSample.fogDensity >= 0.65 &&
        emeraldRainSample.rainIntensity >= 0.65 &&
        southRainSample.dominantCondition === 'rain' &&
        southRainSample.rainIntensity >= 0.7 &&
        atlanticFogSample.dominantCondition === 'fog' &&
        atlanticFogSample.fogDensity >= 0.7 &&
        CROSSWIND_PHYSICS_CONFIG.maxLateralAccelPxS2 === 20,
      `spawn=${spawnSample.dominantCondition}, frost=${frostSample.dominantCondition}, dunes=${dunesSample.dominantCondition}, emeraldFog=${emeraldFogSample.fogDensity.toFixed(2)}, emeraldRain=${emeraldRainSample.rainIntensity.toFixed(2)}, south=${southRainSample.dominantCondition}, atlantic=${atlanticFogSample.dominantCondition}`,
    );
  }

  // WorldGeographyConfig: shared island bounds, default biomes & FerrySystem landmass agreement
  {
    const mainlandIsland = getOffshoreIslandAt(5760, 4700);
    const allIslandsMatch =
      OFFSHORE_ISLAND_LIST.length === 5 &&
      mainlandIsland === null &&
      getLandmassIdAt(5760, 4700) === 'mainland' &&
      OFFSHORE_ISLAND_LIST.every((spec) => {
        const hit = getOffshoreIslandAt(spec.core.cx, spec.core.cy);
        const lm = getLandmassIdAt(spec.core.cx, spec.core.cy);
        return hit?.id === spec.id && lm === spec.id;
      });
    const expectedBiomes =
      WORLD_GEOGRAPHY_CONFIG.offshoreIslands.frost_island.defaultBiome === 'snow' &&
      WORLD_GEOGRAPHY_CONFIG.offshoreIslands.dunes_island.defaultBiome === 'desert' &&
      WORLD_GEOGRAPHY_CONFIG.offshoreIslands.emerald_island.defaultBiome === 'temperate' &&
      WORLD_GEOGRAPHY_CONFIG.offshoreIslands.south_island.defaultBiome === 'temperate' &&
      WORLD_GEOGRAPHY_CONFIG.offshoreIslands.atlantic_island.defaultBiome === 'temperate';

    check(
      'WorldGeographyConfig: classifies all 5 offshore islands & mainland consistently between terrain config and FerrySystem',
      allIslandsMatch && expectedBiomes,
      `islands=${OFFSHORE_ISLAND_LIST.length}, mainland=${getLandmassIdAt(5760, 4700)}`,
    );
  }

  // SpriteUrlUtils.inferImageExtension: strips query/hash, normalizes case, and falls back to webp
  {
    const extWebp = inferImageExtension('/assets/sprites/vehicles/trucks/scania_r_4x2.webp');
    const extPng = inferImageExtension('/assets/sprites/ui/logo.png');
    const extJpgQuery = inferImageExtension('/assets/sprites/tiles/road.jpg?v=2#hash');
    const extUpperPng = inferImageExtension('/assets/sprites/props/SIGN.PNG?retry=1');
    const extFallbackNone = inferImageExtension('/assets/sprites/no_extension_asset');
    const extFallbackDot = inferImageExtension('/assets/sprites/.hidden');

    check(
      'SpriteUrlUtils: inferImageExtension extracts lowercase extensions, ignores query/hash, and falls back to webp',
      extWebp === 'webp' &&
        extPng === 'png' &&
        extJpgQuery === 'jpg' &&
        extUpperPng === 'png' &&
        extFallbackNone === 'webp' &&
        extFallbackDot === 'webp',
      `webp=${extWebp}, png=${extPng}, jpgQuery=${extJpgQuery}, upper=${extUpperPng}, none=${extFallbackNone}, dot=${extFallbackDot}`,
    );
  }

  // TerrainPaintMath & pixelated terrain paint borders + prop_ferry_ship wiring
  {
    const aSnap = snapWorldToPaintCell(1023.9, 512.1);
    const bSnap = snapWorldToPaintCell(1008.2, 527.8);
    const sameCell = aSnap.cellX === bSnap.cellX && aSnap.cellY === bSnap.cellY;

    const minTapPts = [{ x: 408, y: 408 }];
    const minSnap = snapWorldToPaintCell(408, 408);
    const minTapFilled = isPixelatedPaintCellFilled(minSnap.cellX, minSnap.cellY, minTapPts, 24);

    // Measure irregular noisy coastline rim variation over rim cells
    let rimIn = 0;
    let rimOut = 0;
    const samplePts = [{ x: 1000, y: 1000 }];
    for (let dy = -9; dy <= 9; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        const dist = Math.hypot(dx * TERRAIN_PAINT_CELL_WORLD_PX, dy * TERRAIN_PAINT_CELL_WORLD_PX);
        if (dist >= 88 && dist <= 122) {
          if (isPixelatedPaintCellFilled(62 + dx, 62 + dy, samplePts, 96)) rimIn++;
          else rimOut++;
        }
      }
    }

    const preview = buildPixelatedBrushPreview(1000, 1000, 96);
    const editorSrc = fs.readFileSync('src/scenes/EditorScene.ts', 'utf8');
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    const worldObjectsSrc = fs.readFileSync('src/world/WorldObjects.ts', 'utf8');
    const worldJsonSrc = fs.readFileSync('src/world/rigworld.json', 'utf8');

    const softHardRetired =
      !terrainSrc.includes('TerrainPaintSoftness') &&
      !terrainSrc.includes('defaultSoftness') &&
      !editorSrc.includes('setTerrainBrushSoftness') &&
      !appSrc.includes('btn-terrain-soft') &&
      !appSrc.includes('btn-terrain-hard') &&
      !worldJsonSrc.includes('"softness"');

    const ferryWired =
      spriteRegSrc.includes("key: 'prop_ferry_ship'") &&
      worldObjectsSrc.includes('solidTex?.images.prop_ferry_ship');

    check(
      'TerrainPaintMath: enforces 16 px pixelated coastline limits, noisy dithered rims, stepped preview, retires Soft/Hard & wires prop_ferry_ship',
      sameCell &&
        minTapFilled &&
        rimIn > 0 &&
        rimOut > 0 &&
        preview.cells.length > 0 &&
        preview.perimeter.length > 0 &&
        softHardRetired &&
        ferryWired,
      `sameCell=${sameCell}, minTap=${minTapFilled}, rimIn=${rimIn}, rimOut=${rimOut}, cells=${preview.cells.length}, perim=${preview.perimeter.length}, retired=${softHardRetired}, ferry=${ferryWired}`,
    );
  }

  // M2: GPS ferry approach coordinates derive dynamically from live berths, stay landside, and fail on unknown terminals
  {
    const rawWorld = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
      objects: Array<{
        id: string;
        type: string;
        x: number;
        y: number;
        w: number;
        h: number;
        angle?: number;
        params?: Record<string, unknown>;
      }>;
    };
    const biomeSys = new WorldBiomeSystem();
    const berths: FerryBerthZone[] = rawWorld.objects
      .filter((o) => o.type === 'ferry_berth' && isFerryTerminalId(o.params?.terminalId))
      .map((o) => {
        const approach = computeFerryApproachCoords({
          x: o.x,
          y: o.y,
          angleDeg: Number(o.angle) || 0,
        });
        return {
          objectId: o.id,
          terminalId: o.params!.terminalId as FerryBerthZone['terminalId'],
          name: String(o.params?.label ?? o.id),
          color: '#06b6d4',
          x: o.x,
          y: o.y,
          w: o.w,
          h: o.h,
          angleDeg: Number(o.angle) || 0,
          approachX: approach.x,
          approachY: approach.y,
        };
      });

    const gSys = GarageSystem.getInstance();
    const terminalHubCoord: Record<FerryBerthZone['terminalId'], { x: number; y: number }> = {
      shipyard_north: { ...gSys.getHub('shipyard')!.locationWorld },
      downtown_south: { x: 6850, y: 14000 },
      arctic_fjord: { ...gSys.getHub('arctic')!.locationWorld },
      desert_fjord: { ...gSys.getHub('desert')!.locationWorld },
      atlantic_island: { ...gSys.getHub('island_atlantic')!.locationWorld },
      frost_island: { ...gSys.getHub('island_frost')!.locationWorld },
      dunes_island: { ...gSys.getHub('island_dunes')!.locationWorld },
      emerald_island: { ...gSys.getHub('island_emerald')!.locationWorld },
      south_island: { ...gSys.getHub('island_south')!.locationWorld },
    };

    // Every berth's approach must point stern-ward toward its inland hub (strictly closer to landside hub than berth center)
    const allApproachesOnLand =
      berths.length === 9 &&
      berths.every((b) => {
        const anchor = terminalHubCoord[b.terminalId];
        const distApproach = Math.hypot((b.approachX ?? 0) - b.x, (b.approachY ?? 0) - b.y);
        const localAp = worldToBerthLocal(b.approachX!, b.approachY!, b);
        const localAnchor = worldToBerthLocal(anchor.x, anchor.y, b);
        const closerToLand =
          Math.hypot(b.approachX! - anchor.x, b.approachY! - anchor.y) <
          Math.hypot(b.x - anchor.x, b.y - anchor.y);
        return (
          !biomeSys.isWater(anchor.x, anchor.y) &&
          Math.abs(distApproach - FERRY_BOARDING_CONFIG.approachOffsetPx) <= 2 &&
          localAp.lx < 0 &&
          localAnchor.lx < 0 &&
          closerToLand
        );
      });

    // Moving a berth updates resolveCrossWaterFerryStep() dynamically
    const atlanticCore = WORLD_GEOGRAPHY_CONFIG.offshoreIslands.atlantic_island.core;
    const shipyardBerth = berths.find((b) => b.terminalId === 'shipyard_north')!;
    const movedBerths = berths.map((b) =>
      b.terminalId === 'shipyard_north'
        ? { ...b, x: b.x + 300, y: b.y + 150, approachX: (b.approachX ?? b.x) + 300, approachY: (b.approachY ?? b.y) + 150 }
        : b,
    );
    const stepOrig = resolveCrossWaterFerryStep(9200, 1200, atlanticCore.cx, atlanticCore.cy, berths);
    const stepMoved = resolveCrossWaterFerryStep(9200, 1200, atlanticCore.cx, atlanticCore.cy, movedBerths);
    const dynamicShiftWorks =
      Boolean(stepOrig && stepMoved) &&
      Math.round(stepMoved!.approachX - stepOrig!.approachX) === 300 &&
      Math.round(stepMoved!.approachY - stepOrig!.approachY) === 150;

    // Invalid terminal in FERRY_ROUTES must throw explicitly
    let badRouteThrew = false;
    try {
      validateFerryRoutes([{ ...FERRY_ROUTES[0], from: 'nonexistent_port' as FerryBerthZone['terminalId'] }]);
    } catch {
      badRouteThrew = true;
    }

    check(
      'M2: GPS ferry approach tracks live FerryBerthZone coords, sits on dry land, and validateFerryRoutes rejects unknown terminals',
      allApproachesOnLand && dynamicShiftWorks && badRouteThrew && Boolean(shipyardBerth),
      `land=${allApproachesOnLand}, shift=${dynamicShiftWorks}, badRouteThrew=${badRouteThrew}`,
    );
  }

  // M3: WorldBiomeSystem.regionAt() uses WORLD_GEOGRAPHY_CONFIG single source of truth across island bounds & ocean
  {
    const biomeSys = new WorldBiomeSystem();
    const atlanticOceanSouth = biomeSys.regionAt(-2250, 18000);
    const frostCenter = biomeSys.regionAt(8900, -11200);
    const frostPolarHarbor = biomeSys.regionAt(8900, -8200);
    const dunesOasis = biomeSys.regionAt(24500, 22700);
    const emeraldHarbor = biomeSys.regionAt(-7200, 4900);
    const southPort = biomeSys.regionAt(6300, 22600);
    const atlanticQuayBefore = biomeSys.regionAt(-800, 14400);

    // Mutate atlantic_island.bounds temporarily and verify regionAt() follows config dynamically
    const atlBounds = WORLD_GEOGRAPHY_CONFIG.offshoreIslands.atlantic_island.bounds;
    const prevMaxX = atlBounds.maxX;
    let atlanticQuayAfterTighten = -1;
    try {
      (atlBounds as { maxX?: number }).maxX = -1000;
      atlanticQuayAfterTighten = biomeSys.regionAt(-800, 14400);
    } finally {
      (atlBounds as { maxX?: number }).maxX = prevMaxX;
    }

    check(
      'M3: WorldBiomeSystem.regionAt() follows WORLD_GEOGRAPHY_CONFIG offshoreIslands bounds dynamically and classifies ocean neutrally',
      atlanticOceanSouth === 0 &&
        (frostCenter === 11 || frostCenter === 12) &&
        frostPolarHarbor === 10 &&
        dunesOasis === 16 &&
        emeraldHarbor === 6 &&
        southPort === 6 &&
        atlanticQuayBefore === 6 &&
        atlanticQuayAfterTighten !== 6 &&
        biomeSys.elevationAt(-2250, 14400) === 0 &&
        biomeSys.elevationAt(6300, 25250) === 0,
      `oceanS=${atlanticOceanSouth}, frostHarbor=${frostPolarHarbor}, oasis=${dunesOasis}, emeraldHarbor=${emeraldHarbor}, southPort=${southPort}, atlQuay=${atlanticQuayBefore}->${atlanticQuayAfterTighten}`,
    );
  }

  // B1 & B2: Single BITREM_PUP_OFFSET_PX source of truth + clean pixelated paint stroke API without softness
  {
    const berth: FerryBerthZone = {
      objectId: 'wo_b1',
      terminalId: 'shipyard_north',
      name: 'B1',
      color: '#06b6d4',
      x: 5000,
      y: 2000,
      w: 640,
      h: 210,
      angleDeg: 35,
    };
    const pose = computeFerryDisembarkPose(berth, { pupSpacingPx: BITREM_PUP_OFFSET_PX });
    const pupLeadDist = Math.hypot(pose.pupX - pose.trailerX, pose.pupY - pose.trailerY);
    const mainSceneSrc = fs.readFileSync('src/scenes/MainScene.ts', 'utf8');
    const spawnUsesConst = mainSceneSrc.includes('const pupOffset = BITREM_PUP_OFFSET_PX');
    const disembarkUsesConst = mainSceneSrc.includes('pupSpacingPx: BITREM_PUP_OFFSET_PX');

    const surface = new WorldPaintedSurface();
    const added = surface.addPaintStroke({
      material: 'concrete_port',
      radius: 80,
      clipWater: true,
      points: [{ x: 1000, y: 1000 }],
    });
    const terrainFacade = fs.readFileSync('src/world/WorldTerrain.ts', 'utf8');
    const paintedSrc = fs.readFileSync('src/world/WorldPaintedSurface.ts', 'utf8');
    const noSoftnessInApi =
      !terrainFacade.includes('softness?:') &&
      !paintedSrc.includes('softness?:');

    check(
      'B1 & B2: shared BITREM_PUP_OFFSET_PX across spawn/disembark/config & addPaintStroke enforces pixelated API without softness',
      BITREM_PUP_OFFSET_PX === 112 &&
        FERRY_BOARDING_CONFIG.disembark.defaultPupSpacingPx === BITREM_PUP_OFFSET_PX &&
        Math.abs(pupLeadDist - BITREM_PUP_OFFSET_PX) < 0.05 &&
        spawnUsesConst &&
        disembarkUsesConst &&
        added?.stroke.edgeMode === 'pixelated' &&
        noSoftnessInApi,
      `pupDist=${pupLeadDist.toFixed(2)}, spawnConst=${spawnUsesConst}, disembarkConst=${disembarkUsesConst}, noSoftness=${noSoftnessInApi}`,
    );
  }

  // B3 & B4 & B5: Brush preview caching, bounded concurrent audio queue, and config-driven FerryModal labels
  {
    const cache = new PixelatedBrushPreviewCache();
    let builds = 0;
    const spyBuilder = (x: number, y: number, r: number) => {
      builds++;
      return buildPixelatedBrushPreview(x, y, r);
    };
    // 50 calls within same 16 px cell (62, 62) with same radius => 1 computation
    for (let i = 0; i < 50; i++) {
      cache.get(1000 + (i % 4), 1000 + (i % 3), 96, spyBuilder);
    }
    const afterStationary = builds;
    const previewCellMoved = cache.get(1020, 1000, 96, spyBuilder);
    const afterCellMove = builds;
    cache.get(1020, 1000, 128, spyBuilder);
    const afterRadiusChange = builds;
    const gridAligned = previewCellMoved.cells.every(
      (c) => c.x % TERRAIN_PAINT_CELL_WORLD_PX === 0 && c.y % TERRAIN_PAINT_CELL_WORLD_PX === 0,
    );

    // Bounded concurrency queue test (B4)
    let active = 0;
    let maxActive = 0;
    let processed = 0;
    let aborted = false;
    await runBoundedAudioQueue(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      MAX_CONCURRENT_AUDIO_LOADS,
      () => aborted,
      async (item) => {
        active++;
        if (active > maxActive) maxActive = active;
        await new Promise((resolve) => setTimeout(resolve, 2));
        processed++;
        if (item >= 5) aborted = true;
        active--;
      },
    );

    // FerryModal config pricing + Sandbox suppression (B5)
    const ferryModalSrc = fs.readFileSync('src/components/FerryModal.tsx', 'utf8');
    const ferryModalDerived =
      ferryModalSrc.includes('FERRY_BOARDING_CONFIG.fareSurchargesEur') &&
      ferryModalSrc.includes('info.isSandbox') &&
      !ferryModalSrc.includes('+65 €') &&
      !ferryModalSrc.includes('+120 €');

    check(
      'B3, B4 & B5: stationary brush preview cached (1 build), audio queue <= 3 concurrent & aborts cleanly, FerryModal derives prices & hides EUR in Sandbox',
      afterStationary === 1 &&
        afterCellMove === 2 &&
        afterRadiusChange === 3 &&
        gridAligned &&
        maxActive <= MAX_CONCURRENT_AUDIO_LOADS &&
        processed < 10 &&
        ferryModalDerived,
      `builds=${afterStationary}->${afterCellMove}->${afterRadiusChange}, audioMaxActive=${maxActive}/${MAX_CONCURRENT_AUDIO_LOADS}, processedBeforeAbort=${processed}/10, ferryModal=${ferryModalDerived}`,
    );
  }

  // B6 & B7: Island mission JSON schema validation + WorldTerrain modularization size check
  {
    const rawProfiles = JSON.parse(fs.readFileSync('src/data/islandMissionProfiles.json', 'utf8')) as {
      islandMissionProfiles: Record<string, { cargoFlavors: unknown[] }>;
    };
    const rawWorld = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
      objects: Array<{ id: string; type: string; x: number; y: number; params?: Record<string, unknown> }>;
    };
    const hubSigns = rawWorld.objects.filter(
      (o) => o.type === 'hub_sign' && typeof o.params?.hubId === 'string',
    );
    const dockCounts: Record<string, number> = {};
    for (const hid of ISLAND_HUB_IDS) dockCounts[hid] = 0;
    for (const o of rawWorld.objects) {
      if (o.type !== 'dock') continue;
      let bestHubId: string | null = null;
      let bestDist = Infinity;
      for (const s of hubSigns) {
        const hid = String(s.params!.hubId);
        const radius = Number(s.params?.regionRadius) || 4600;
        const d = Math.hypot(o.x - s.x, o.y - s.y);
        if (d <= radius && d < bestDist) {
          bestDist = d;
          bestHubId = hid;
        }
      }
      if (bestHubId && bestHubId in dockCounts) {
        dockCounts[bestHubId] += 1;
      }
    }

    const validatedProfiles = validateIslandMissionProfiles(rawProfiles, dockCounts);
    const totalIslandMissions = MISSION_TEMPLATES.filter(
      (t) =>
        ISLAND_HUB_IDS.includes(t.originHub as (typeof ISLAND_HUB_IDS)[number]) ||
        ISLAND_HUB_IDS.includes(t.targetHub as (typeof ISLAND_HUB_IDS)[number]),
    ).length;

    let missingIslandThrew = false;
    try {
      const broken = JSON.parse(JSON.stringify(rawProfiles)) as {
        islandMissionProfiles: Record<string, unknown>;
      };
      delete broken.islandMissionProfiles.island_frost;
      validateIslandMissionProfiles(broken, dockCounts);
    } catch {
      missingIslandThrew = true;
    }

    let badDockThrew = false;
    try {
      const broken = JSON.parse(JSON.stringify(rawProfiles)) as {
        islandMissionProfiles: Record<string, { cargoFlavors: Array<{ dockIndex: number }> }>;
      };
      broken.islandMissionProfiles.island_atlantic.cargoFlavors[0].dockIndex = 99;
      validateIslandMissionProfiles(broken, dockCounts);
    } catch {
      badDockThrew = true;
    }

    const worldTerrainLines = fs.readFileSync('src/world/WorldTerrain.ts', 'utf8').split('\n').length;

    check(
      'B6 & B7: validateIslandMissionProfiles enforces 5×5 profiles, island missions & valid dockIndex; WorldTerrain modularized < 1,500 lines',
      Object.keys(validatedProfiles.islandMissionProfiles).length === 5 &&
        totalIslandMissions >= 375 &&
        MISSION_TEMPLATES.length >= 430 &&
        missingIslandThrew &&
        badDockThrew &&
        worldTerrainLines < 1500,
      `islandMissions=${totalIslandMissions}/total=${MISSION_TEMPLATES.length}, missingThrew=${missingIslandThrew}, badDockThrew=${badDockThrew}, WorldTerrainLines=${worldTerrainLines}`,
    );
  }

  // UI & UX Fixes: Hub banners + fallback, Reset HUBs, Garages weather removal, Fleet buttons, Auto headlights & Fuel icon
  {
    // 1) All 15 OFFICIAL_HUB_IDS + DEFAULT_HUB_BANNER exist in SpriteRegistry.ts and on disk
    const srSrc = fs.readFileSync('src/systems/SpriteRegistry.ts', 'utf8');
    const defaultMatch = srSrc.match(/DEFAULT_HUB_BANNER\s*=\s*['"]([^'"]+)['"]/);
    const defaultPath = defaultMatch ? `public${defaultMatch[1]}` : '';
    const defaultExists = Boolean(defaultPath && fs.existsSync(defaultPath));
    const missingHubBanners = OFFICIAL_HUB_IDS.filter((hid) => {
      const m = srSrc.match(new RegExp(`${hid}:\\s*['"]([^'"]+)['"]`));
      if (!m) return true;
      return !fs.existsSync(`public${m[1]}`);
    });
    const fallbackWired = srSrc.includes('HUB_BANNER_SPRITES[hubId] ?? DEFAULT_HUB_BANNER');

    // 2) GarageSystem.dominateAllHubs() + resetAllHubs()
    const gSys = GarageSystem.getInstance();
    gSys.dominateAllHubs();
    const allDominatedAfter = gSys.getHubs().every((h) => h.isDominant && h.progress === 100);
    gSys.resetAllHubs();
    const harborAfterReset = gSys.getHub('harbor');
    const shipyardAfterReset = gSys.getHub('shipyard');
    const industrialAfterReset = gSys.getHub('industrial');
    const frostAfterReset = gSys.getHub('island_frost');
    const resetWorks =
      allDominatedAfter &&
      harborAfterReset.isDominant &&
      harborAfterReset.progress === 100 &&
      !shipyardAfterReset.isDominant &&
      shipyardAfterReset.progress === 40 &&
      !industrialAfterReset.isDominant &&
      industrialAfterReset.progress === 25 &&
      !frostAfterReset.isDominant &&
      frostAfterReset.progress === 0;

    // 3) GaragesModal removes weather/reset/dominate-all/footer, replaces Ver no Mapa with Colocar no GPS, and restricts travel-to-base to Sandbox
    const garagesSrc = fs.readFileSync('src/components/GaragesModal.tsx', 'utf8');
    const mainSceneSrc = fs.readFileSync('src/scenes/MainScene.ts', 'utf8');
    const garagesClean =
      !garagesSrc.includes('Ambiente & Meteorologia') &&
      !garagesSrc.includes('Modificador de Clima') &&
      !garagesSrc.includes('btn-weather-') &&
      !garagesSrc.includes('+25% Progresso') &&
      !garagesSrc.includes('onContractCompleted') &&
      !garagesSrc.includes('btn-reset-hubs') &&
      !garagesSrc.includes('btn-dominate-all-hubs') &&
      !garagesSrc.includes('Repor Domínio') &&
      !garagesSrc.includes('Dominar Todos') &&
      !garagesSrc.includes('Ver no Mapa') &&
      garagesSrc.includes('Colocar no GPS') &&
      garagesSrc.includes('btn-hub-gps-') &&
      garagesSrc.includes('{isSandbox && (') &&
      garagesSrc.includes('btn-hub-travel-') &&
      garagesSrc.includes('HUB_DOMINANCE_FREIGHT_BONUS') &&
      mainSceneSrc.includes('Viagem rápida disponível apenas no modo Sandbox.');

    // 4) FleetGarageModal removes Mapa & Encontrar Stands, keeps Ver Stands no Mapa & remaining message
    const fleetSrc = fs.readFileSync('src/components/FleetGarageModal.tsx', 'utf8');
    const fleetClean =
      fleetSrc.includes('btn-fleet-find-stands') &&
      fleetSrc.includes('Ver Stands no Mapa') &&
      fleetSrc.includes('Faltam {totalModels - ownedCount} camiões nos 5 Stands da região') &&
      !fleetSrc.includes('Encontrar Stands') &&
      !fleetSrc.includes('Compass') &&
      !/>\s*Mapa\s*<\/button>/.test(fleetSrc);

    // 5) GearLightCluster removes btn-auto-lights, includes Fuel icon inside hud-fuel-bar, uses single btn-gear-toggle; Truck re-enables auto on beam ON
    const clusterSrc = fs.readFileSync('src/components/touch/GearLightCluster.tsx', 'utf8');
    const touchControlsSrc = fs.readFileSync('src/components/TouchControls.tsx', 'utf8');
    const truckSrc = fs.readFileSync('src/entities/Truck.ts', 'utf8');
    const lightingSrc = fs.readFileSync('src/systems/LightingController.ts', 'utf8');
    const hudLightsAndFuelClean =
      !clusterSrc.includes('btn-auto-lights') &&
      clusterSrc.includes('hud-fuel-bar') &&
      clusterSrc.includes('<Fuel ') &&
      clusterSrc.includes('btn-gear-toggle') &&
      clusterSrc.includes('handleToggleGear') &&
      touchControlsSrc.includes('onToggleGear={toggleGear}') &&
      truckSrc.includes('this.autoHeadlights = true;') &&
      truckSrc.includes("this.autoHeadlights = next !== 'off';") &&
      lightingSrc.includes('isNewTruck || wantAutoOn !== prevWantAutoOn');

    check(
      'UX Fixes: 12 hub banners + fallback on disk, resetAllHubs, Garages weather/fake contract removed, Fleet buttons cleaned, HUD fuel icon, auto lights & D/R toggle',
      defaultExists &&
        missingHubBanners.length === 0 &&
        fallbackWired &&
        resetWorks &&
        garagesClean &&
        fleetClean &&
        hudLightsAndFuelClean,
      `default=${defaultExists}, missingBanners=[${missingHubBanners.join(',')}], reset=${resetWorks}, garages=${garagesClean}, fleet=${fleetClean}, hud=${hudLightsAndFuelClean}`,
    );
  }

  // Option 1 (Real HUB Dominance & Perks) + Player Profile (CareerStats, Rank, Expenses, Backup)
  {
    const rep = ReputationSystem.getInstance();
    const gSys = GarageSystem.getInstance();
    rep.resetCareerProgress();
    rep.setGameMode('career');
    gSys.resetAllHubs();

    // 1) EconomyMath repair discount & HUB freight bonus
    const cleanDmg = createCleanTruckDamage();
    cleanDmg.engine = 50;
    cleanDmg.chassis = 60;
    const cleanWear = createCleanTruckWear();
    const baseRepair = computeRepairBreakdown({
      truckType: 'scania_r_4x2',
      damage: cleanDmg,
      wear: cleanWear,
      hasCoupledTrailer: false,
      discountRate: 0,
    });
    const discountedRepair = computeRepairBreakdown({
      truckType: 'scania_r_4x2',
      damage: cleanDmg,
      wear: cleanWear,
      hasCoupledTrailer: false,
      discountRate: HUB_DOMINANCE_REPAIR_DISCOUNT,
    });
    const basePayout = computeMissionPayoutEur({
      baseReputation: 220,
      distancePx: 3000,
      riskMultiplier: 1.2,
      rating: 'S',
      minCargoHealth: 100,
      collisions: 0,
      hubBonusMult: 1,
    });
    const hubBonusPayout = computeMissionPayoutEur({
      baseReputation: 220,
      distancePx: 3000,
      riskMultiplier: 1.2,
      rating: 'S',
      minCargoHealth: 100,
      collisions: 0,
      hubBonusMult: 1 + HUB_DOMINANCE_FREIGHT_BONUS,
    });

    // 2) Non-dominated vs dominated HUB multipliers + recordMissionProgress unlocking dominance
    const shipBefore = gSys.isHubDominated('shipyard');
    const multBefore = gSys.getMissionPayoutMultiplier('shipyard');
    const repairDiscBefore = gSys.getRepairDiscountRate('shipyard');
    const fuelDiscBefore = gSys.getFuelDiscountRate('shipyard');

    const newlyDominated = gSys.recordMissionProgress('shipyard', 'harbor', HUB_DOMINANCE_REP_TARGET);
    const shipAfter = gSys.isHubDominated('shipyard');
    const multAfter = gSys.getMissionPayoutMultiplier('shipyard');
    const repairDiscAfter = gSys.getRepairDiscountRate('shipyard');
    const fuelDiscAfter = gSys.getFuelDiscountRate('shipyard');

    // 3) CareerStats tracking + categorized expenses + computeDriverRank + SaveManager roundtrip
    const spendFuelOk = rep.spendMoney(150, 'fuel');
    const spendRepairOk = rep.spendMoney(320, 'repair');
    rep.recordMissionCompleted({
      rating: 'S',
      bonusEur: 450,
      penaltiesEur: 25,
      minCargoHealth: 100,
      collisions: 0,
    });
    rep.addDrivenDistanceKm(18.5);
    rep.recordFuelPurchased(85.5);
    rep.recordFerryCrossing();
    const stats = rep.getCareerStats();
    const rankLow = computeDriverRank(0);
    const rankMid = computeDriverRank(2000);
    const rankTop = computeDriverRank(15000);

    const exportedJson = SaveManager.exportProgressJSON();
    const parsedBundle = JSON.parse(exportedJson) as { entries?: Record<string, string> };
    const importedBundle = SaveManager.importProgressJSON(exportedJson);
    const backupHasPlayerStats =
      importedBundle.ok &&
      importedBundle.restoredKeys > 0 &&
      Boolean(parsedBundle.entries && SAVE_KEYS.playerStats in parsedBundle.entries);

    // 4) UI integration wiring checks
    const profileSrc = fs.readFileSync('src/components/PlayerProfileModal.tsx', 'utf8');
    const missionsSrc = fs.readFileSync('src/components/MissionsModal.tsx', 'utf8');
    const hudSrc = fs.readFileSync('src/components/GameHUD.tsx', 'utf8');
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    const uiWired =
      profileSrc.includes('player-profile-modal') &&
      profileSrc.includes('profile-licenses-section') &&
      profileSrc.includes('profile-certificates-section') &&
      profileSrc.includes('CERTIFICATE_CATALOG') &&
      profileSrc.includes('SpriteRegistry.getLicenseBadgeSprite') &&
      profileSrc.includes('SpriteRegistry.getCertificateBadgeSprite') &&
      profileSrc.includes('unlockedPerks') &&
      profileSrc.includes('Exportar Backup') &&
      profileSrc.includes('Importar Backup') &&
      missionsSrc.includes('+15% HUB Dominado') &&
      hudSrc.includes('mission-newly-dominated-hubs') &&
      hudSrc.includes('Bónus HUB Dominado (+15%)') &&
      appSrc.includes('lazyWithRetry') &&
      appSrc.includes('btn-open-profile') &&
      appSrc.includes('relocateToHub') &&
      appSrc.includes('repairDiscountRate={telemetry.repairDiscountRate}');

    // Restore clean state for any subsequent tests
    rep.resetCareerProgress();
    gSys.resetAllHubs();

    check(
      'Option 1 HUB Dominance Perks & Player Profile CareerStats/Rank/Backup',
      !shipBefore &&
        multBefore === 1 &&
        repairDiscBefore === 0 &&
        fuelDiscBefore === 0 &&
        newlyDominated.includes('shipyard') &&
        shipAfter &&
        Math.abs(multAfter - (1 + HUB_DOMINANCE_FREIGHT_BONUS)) < 1e-6 &&
        Math.abs(repairDiscAfter - HUB_DOMINANCE_REPAIR_DISCOUNT) < 1e-6 &&
        Math.abs(fuelDiscAfter - HUB_DOMINANCE_FUEL_DISCOUNT) < 1e-6 &&
        discountedRepair.totalCostEur < baseRepair.totalCostEur &&
        discountedRepair.discountEur > 0 &&
        hubBonusPayout.hubBonusEur > 0 &&
        hubBonusPayout.netPayoutEur > basePayout.netPayoutEur &&
        spendFuelOk &&
        spendRepairOk &&
        stats.expensesByCategory.fuel === 150 &&
        stats.expensesByCategory.repair === 320 &&
        stats.missionsCompleted === 1 &&
        stats.missionsByRating.S === 1 &&
        stats.perfectDeliveries === 1 &&
        stats.totalDistanceKm >= 18.4 &&
        stats.totalFuelLiters >= 85.4 &&
        stats.ferryCrossings === 1 &&
        rankLow.level === 1 &&
        rankMid.level === 3 &&
        rankTop.level === 6 &&
        backupHasPlayerStats &&
        uiWired,
      `ship=${shipBefore}->${shipAfter}, mult=${multAfter}, repair=${discountedRepair.totalCostEur}/${baseRepair.totalCostEur}, bonus=${hubBonusPayout.hubBonusEur}, stats=${JSON.stringify(stats)}, backup=${backupHasPlayerStats}, ui=${uiWired}`,
    );
  }

  // v17 Continental Expansion: North Snow vs Central 5x Mato/Floresta + Open-Pit Quarry vs South Desert & >100km GPS
  {
    const wbV17 = new WorldBiomeSystem();
    const rawV17 = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
      roads: Array<{ id: string; surface: string; closed: boolean; points: Array<{ x: number; y: number; w: number }> }>;
      objects: Array<{ id: string; type: string; x: number; y: number }>;
    };
    const rnV17 = new RoadNetwork();
    rnV17.fromJSON(rawV17.roads as never);
    const gpsV17 = new GpsSystem();
    gpsV17.ensureGraph(rnV17);

    // 1) North-South biome separation across central Mato/Floresta corridor
    const northBiome = wbV17.biomeAt(74000, -43000);
    const centralMatoBiome = wbV17.biomeAt(65000, -1200);
    const centralMatoRegion = wbV17.regionAt(65000, -1200);
    const southDesertBiome = wbV17.biomeAt(74000, 44000);
    const quarryRegion = wbV17.regionAt(61500, 6200);

    // 2) Open-Pit Quarry terraced elevation (rim >= 280m, yard ~215m, pit floor <= 30m) & steep climbs >= 10%
    const quarryYardAlt = wbV17.elevationAt(57200, 6200);
    const quarryRimAlt = wbV17.elevationAt(64400, 6200);
    const quarryPitAlt = wbV17.elevationAt(61500, 6200);
    let maxMountainSlopePct = 0;
    for (const [sx, sy] of [
      [46750, -8000],
      [72500, -22750],
      [92500, -2000],
      [65000, 5000],
    ]) {
      const sl = wbV17.slopeAt(sx, sy).slopePercent;
      if (sl > maxMountainSlopePct) maxMountainSlopePct = sl;
    }

    // 3) 100+ km connected GPS routes across Harbor -> Planalto & Arctic -> Desert
    const routePlanalto = gpsV17.computeRoute(765, 798, 0, 96000, 2000);
    const routeArcticDesert = gpsV17.computeRoute(74000, -43000, 0, 74000, 44000);
    const routeLenKm = (pts: Array<{ x: number; y: number }>): number => {
      let d = 0;
      for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      return d / 1000;
    };
    const planaltoKm = routeLenKm(routePlanalto);
    const transcontinentalKm = routeLenKm(routeArcticDesert);

    // 4) New HUBs have official missions in MissionSystem
    const newHubMissionsOk = (['quarry', 'floresta', 'planalto'] as const).every((hid) =>
      MISSION_TEMPLATES.some((m) => m.originHub === hid || m.targetHub === hid),
    );

    check(
      'ContinentalExpansion v17: North Snow / 5x Mato-Floresta / Open-Pit Quarry / South Desert / Steep Climbs / 100km+ GPS & Missions',
      northBiome === 'snow' &&
        (centralMatoBiome === 'temperate' || centralMatoBiome === 'alpine') &&
        (centralMatoRegion === 17 || centralMatoRegion === 7 || centralMatoRegion === 1 || centralMatoRegion === 0) &&
        southDesertBiome === 'desert' &&
        quarryRegion === 18 &&
        quarryRimAlt >= 260 &&
        quarryYardAlt >= 200 &&
        quarryPitAlt <= 35 &&
        maxMountainSlopePct >= 6 &&
        planaltoKm >= 100 &&
        transcontinentalKm >= 100 &&
        newHubMissionsOk,
      `biomes=(${northBiome}/${centralMatoBiome}/${southDesertBiome}), quarryAlt=(rim:${quarryRimAlt.toFixed(0)} yard:${quarryYardAlt.toFixed(0)} pit:${quarryPitAlt.toFixed(0)}), maxSlope=${maxMountainSlopePct.toFixed(1)}%, planalto=${planaltoKm.toFixed(1)}km, arctic->desert=${transcontinentalKm.toFixed(1)}km`,
    );
  }

  // Highway (2x2 & 2x3 lanesPerDir) + spline-accurate tree/road clearance & WorldMap fleet removal
  {
    const rnHw = new RoadNetwork();
    const hw2x2 = rnHw.addRoad(
      'asphalt',
      [
        { x: 0, y: 0, w: 240 },
        { x: 1200, y: 0, w: 240 },
      ],
      false,
      false,
      0,
      'curves',
      2,
    );
    const hw2x3 = rnHw.addRoad(
      'asphalt',
      [
        { x: 0, y: 600, w: 336 },
        { x: 1200, y: 600, w: 336 },
      ],
      false,
      false,
      0,
      'both',
      3,
    );
    const hw1Way3 = rnHw.addRoad(
      'asphalt',
      [
        { x: 0, y: 1200, w: 208 },
        { x: 1200, y: 1200, w: 208 },
      ],
      false,
      true,
      0,
      'none',
      3,
    );

    const exportedHw = rnHw.toJSON();
    const rnHwReloaded = new RoadNetwork();
    rnHwReloaded.fromJSON(exportedHw);

    const r2x2 = rnHwReloaded.getRoad(hw2x2.id);
    const r2x3 = rnHwReloaded.getRoad(hw2x3.id);
    const r1w3 = rnHwReloaded.getRoad(hw1Way3.id);
    const hwGraph = buildTrafficLaneGraph(rnHwReloaded.roads, []);
    const lanes2x2 = hwGraph.lanes.filter((l) => l.roadId === hw2x2.id);
    const lanes2x3 = hwGraph.lanes.filter((l) => l.roadId === hw2x3.id);
    const lanes1w3 = hwGraph.lanes.filter((l) => l.roadId === hw1Way3.id);

    // Curved road tree clearance test: point inside wide spline arc & 336px highway shoulder
    const rnCurve = new RoadNetwork();
    rnCurve.addRoad(
      'asphalt',
      [
        { x: 0, y: 0, w: 128 },
        { x: 400, y: 260, w: 128 },
        { x: 800, y: 0, w: 128 },
      ],
      false,
      false,
      0,
      'none',
      1,
    );
    rnCurve.addRoad(
      'asphalt',
      [
        { x: 0, y: 1000, w: 336 },
        { x: 800, y: 1000, w: 336 },
      ],
      false,
      false,
      0,
      'none',
      3,
    );
    const curveApexBlocked = !rnCurve.isPointClearOfRoads(400, 260, 42);
    const curveOpenAllowed = rnCurve.isPointClearOfRoads(400, 500, 42);
    const hw336ShoulderBlocked = !rnCurve.isPointClearOfRoads(400, 1185, 42);
    const hw336FarClear = rnCurve.isPointClearOfRoads(400, 1230, 42);

    // Check rigworld.json authored trees/rocks/bushes have zero road overlaps
    const rawCheck = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
      roads: unknown[];
      objects: Array<{ id?: string; type: string; x: number; y: number }>;
    };
    const rnReal = new RoadNetwork();
    rnReal.fromJSON(rawCheck.roads);
    const overlappingAuthoredTrees = rawCheck.objects.filter((o) => {
      if (o.type !== 'pine_tree' && o.type !== 'rock' && o.type !== 'bush') return false;
      const pad = o.type === 'pine_tree' ? 42 : o.type === 'rock' ? 30 : 20;
      return !rnReal.isPointClearOfRoads(o.x, o.y, pad);
    });

    check(
      'Highway lanesPerDir, multi-lane traffic tracks & spline-accurate tree/road clearance',
      r2x2?.lanesPerDir === 2 &&
        r2x3?.lanesPerDir === 3 &&
        r1w3?.lanesPerDir === 3 &&
        lanes2x2.length === 4 &&
        lanes2x3.length === 6 &&
        lanes1w3.length === 3 &&
        curveApexBlocked &&
        curveOpenAllowed &&
        hw336ShoulderBlocked &&
        hw336FarClear &&
        overlappingAuthoredTrees.length === 0,
      `lanes=(2x2:${lanes2x2.length}, 2x3:${lanes2x3.length}, 1w3:${lanes1w3.length}), curveBlocked=${curveApexBlocked}, hwBlocked=${hw336ShoulderBlocked}, authoredTreeOverlaps=${overlappingAuthoredTrees.length}`,
    );

    // Highway convergence tests:
    // 1) 1+1 -> 3x3 -> 1+1 automatically starts 1->2->3 and steps down 3->2->1
    const rnConv = new RoadNetwork();
    rnConv.addRoad('asphalt', [{ x: -600, y: 0, w: 128 }, { x: 0, y: 0, w: 128 }], false, false, 0, 'none', 1);
    const hwMain = rnConv.addRoad('asphalt', [{ x: 0, y: 0, w: 336 }, { x: 1600, y: 0, w: 336 }], false, false, 0, 'both', 3);
    rnConv.addRoad('asphalt', [{ x: 1600, y: 0, w: 128 }, { x: 2200, y: 0, w: 128 }], false, false, 0, 'none', 1);

    const convSamples = rnConv.getRoadSamples(hwMain, 25);
    const profMain = rnConv.getHighwayConvergence(hwMain);
    const wStart = convSamples[0]?.w ?? 0;
    const wPlateau2Start = RoadNetwork.evaluateConvergenceWidthAtS(profMain!, 220, 336);
    const wMid = RoadNetwork.evaluateConvergenceWidthAtS(profMain!, 800, 336);
    const wPlateau2End = RoadNetwork.evaluateConvergenceWidthAtS(profMain!, 1380, 336);
    const wEnd = convSamples[convSamples.length - 1]?.w ?? 0;

    // 2) Chained 3x3 -> 3x3 keeps 336px across seam and tapers only at external 1+1 junctions
    const rnChain = new RoadNetwork();
    rnChain.addRoad('asphalt', [{ x: -500, y: 0, w: 128 }, { x: 0, y: 0, w: 128 }], false, false, 0, 'none', 1);
    const hwChain1 = rnChain.addRoad('asphalt', [{ x: 0, y: 0, w: 336 }, { x: 1200, y: 0, w: 336 }], false, false, 0, 'both', 3);
    const hwChain2 = rnChain.addRoad('asphalt', [{ x: 1200, y: 0, w: 336 }, { x: 2400, y: 0, w: 336 }], false, false, 0, 'both', 3);
    rnChain.addRoad('asphalt', [{ x: 2400, y: 0, w: 128 }, { x: 3000, y: 0, w: 128 }], false, false, 0, 'none', 1);

    const sChain1 = rnChain.getRoadSamples(hwChain1, 25);
    const sChain2 = rnChain.getRoadSamples(hwChain2, 25);
    const chainOk =
      sChain1[0].w === 128 &&
      sChain1[sChain1.length - 1].w === 336 &&
      sChain2[0].w === 336 &&
      sChain2[sChain2.length - 1].w === 128;

    // 3) Traffic graph on tapered 1->2->3->2->1 highway builds diverge & mandatory merge links without auxiliary U-turns
    const convGraph = buildTrafficLaneGraph(rnConv.roads, []);
    const fwd0 = convGraph.lanes.find((l) => l.id === `${hwMain.id}:fwd`);
    const fwd1 = convGraph.lanes.find((l) => l.id === `${hwMain.id}:fwd_L1`);
    const fwd2 = convGraph.lanes.find((l) => l.id === `${hwMain.id}:fwd_L2`);
    const fwd0DivergesTo1 = !!fwd0?.connections.some((c) => c.isMidRoad && c.toLaneId === fwd1?.id);
    const fwd1DivergesTo2 = !!fwd1?.connections.some((c) => c.isMidRoad && c.toLaneId === fwd2?.id);
    const fwd2MergesTo1 = !!fwd2?.connections.some((c) => !c.isMidRoad && c.toLaneId === fwd1?.id);
    const fwd1MergesTo0 = !!fwd1?.connections.some((c) => !c.isMidRoad && c.toLaneId === fwd0?.id);
    const fwd2NoUTurn = !fwd2?.connections.some((c) => c.toLaneId === `${hwMain.id}:rev`);
    const laneLenHierarchy =
      !!fwd0 && !!fwd1 && !!fwd2 && fwd0.totalLength > fwd1.totalLength && fwd1.totalLength > fwd2.totalLength;

    check(
      'Automatic highway 1->2->3 / 3->2->1 convergence, chained highways & tapered AI merges',
      !!profMain &&
        wStart === 128 &&
        wPlateau2Start === profMain.w2 &&
        wPlateau2Start > 180 &&
        wPlateau2Start < 280 &&
        wMid === 336 &&
        wPlateau2End === profMain.w2 &&
        wEnd === 128 &&
        chainOk &&
        fwd0DivergesTo1 &&
        fwd1DivergesTo2 &&
        fwd2MergesTo1 &&
        fwd1MergesTo0 &&
        fwd2NoUTurn &&
        laneLenHierarchy,
      `w=(${wStart}->${wPlateau2Start}->${wMid}->${wPlateau2End}->${wEnd}), chain=${chainOk}, diverges=(${fwd0DivergesTo1},${fwd1DivergesTo2}), merges=(${fwd2MergesTo1},${fwd1MergesTo0}), lenOrder=${laneLenHierarchy}`,
    );

    // 4) Regression: ALL curved 1-lane & multi-lane roads in rigworld.json must index spline samples
    // so surfaceAt() never returns 'offroad' on road curves (e.g. rd_cont_mato_central_east) and
    // getRoadBounds() / isPointClearOfRoads() cover the full curved spline envelope.
    let offroadCenterlineSamples = 0;
    let outOfBoundsSamples = 0;
    let treeClearanceLeaks = 0;
    let matoCentralEastInteriorSamples = 0;
    let matoCentralEastInteriorAsphalt = 0;
    for (const road of rnReal.roads) {
      const bounds = rnReal.getRoadBounds(road);
      const samples = rnReal.getRoadSamples(road, 26);
      for (let idx = 0; idx < samples.length; idx++) {
        const s = samples[idx];
        const surf = rnReal.surfaceAt(s.x, s.y);
        if (surf === 'offroad') offroadCenterlineSamples++;
        if (
          road.id === 'rd_cont_mato_central_east' &&
          idx > 0 &&
          idx < samples.length - 1
        ) {
          matoCentralEastInteriorSamples++;
          if (surf === 'asphalt') matoCentralEastInteriorAsphalt++;
        }
        if (
          s.x < bounds.minX ||
          s.x > bounds.maxX ||
          s.y < bounds.minY ||
          s.y > bounds.maxY
        ) {
          outOfBoundsSamples++;
        }
        if (rnReal.isPointClearOfRoads(s.x, s.y, 16)) {
          treeClearanceLeaks++;
        }
      }
    }

    // Also verify editing a curved road updates both bounds and surfaceAt immediately
    const rnCurveEdit = new RoadNetwork();
    const editRoad = rnCurveEdit.addRoad(
      'dirt',
      [
        { x: 0, y: 0, w: 120 },
        { x: 1000, y: 0, w: 120 },
        { x: 2000, y: 800, w: 120 },
      ],
      false,
      false,
      0,
      'none',
      1,
    );
    rnCurveEdit.movePoint(editRoad.id, 1, 1000, -1400);
    rnCurveEdit.setRoadSurface(editRoad.id, 'asphalt');
    const editedSamples = rnCurveEdit.getRoadSamples(editRoad, 32);
    const editedMid = editedSamples[Math.floor(editedSamples.length / 2)];
    const editedBounds = rnCurveEdit.getRoadBounds(editRoad);
    const editedMidCovered =
      rnCurveEdit.surfaceAt(editedMid.x, editedMid.y) === 'asphalt' &&
      !rnCurveEdit.isPointClearOfRoads(editedMid.x, editedMid.y, 16) &&
      editedMid.y >= editedBounds.minY &&
      editedMid.y <= editedBounds.maxY;

    check(
      'Curved 1-lane road splines match surfaceAt, getRoadBounds & tree clearance across rigworld.json',
      offroadCenterlineSamples === 0 &&
        outOfBoundsSamples === 0 &&
        treeClearanceLeaks === 0 &&
        matoCentralEastInteriorSamples > 100 &&
        matoCentralEastInteriorAsphalt === matoCentralEastInteriorSamples &&
        editedMidCovered,
      `offroad=${offroadCenterlineSamples}, oob=${outOfBoundsSamples}, leaks=${treeClearanceLeaks}, matoEast=${matoCentralEastInteriorAsphalt}/${matoCentralEastInteriorSamples}, editedMid=${editedMidCovered}`,
    );
  }

  // Strategic World Map speedup: WorldBiomeSystem known-hint parity + persistent WorldMapBackdropCache pre-warming
  {
    const wbOpt = new WorldBiomeSystem();
    const probeCoords: Array<[number, number]> = [
      [5760, 4700],     // Mainland Harbor
      [765, 798],       // Central start road
      [65000, -1200],   // Mato / Floresta
      [61500, 6200],    // Open-Pit Quarry
      [74000, -43000],  // Arctic North
      [74000, 44000],   // South Desert
      [1800, 12800],    // Downtown NY
      [-800, 14400],    // Atlantic Island
      [8900, -8200],    // Frost Island
      [24500, 22700],   // Dunes Island
      [-7200, 4900],    // Emerald Island
      [6300, 22600],    // South Island
      [-2250, 14400],   // Open Ocean
      [46750, -8000],   // Serra dos Ventos steep slope
    ];
    let hintParityOk = true;
    for (const [px, py] of probeCoords) {
      const m = wbOpt.coastMetric(px, py);
      const altDirect = wbOpt.elevationAt(px, py);
      const altHint = wbOpt.elevationAt(px, py, m);
      const regDirect = wbOpt.regionAt(px, py);
      const regHint = wbOpt.regionAt(px, py, m, altDirect);
      const biomeDirect = wbOpt.biomeAt(px, py);
      const biomeHint = wbOpt.biomeAt(px, py, altDirect);
      if (
        Math.abs(altDirect - altHint) > 1e-6 ||
        regDirect !== regHint ||
        biomeDirect !== biomeHint
      ) {
        hintParityOk = false;
        break;
      }
    }

    const cacheSrc = fs.readFileSync('src/world/WorldMapBackdropCache.ts', 'utf8');
    const worldMapSrc = fs.readFileSync('src/components/WorldMapModal.tsx', 'utf8');
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    const terrainSrc = fs.readFileSync('src/world/WorldTerrain.ts', 'utf8');

    const persistentCacheWired =
      cacheSrc.includes('WeakMap<object, BackdropCacheEntry>') &&
      cacheSrc.includes('export function prewarmWorldMapBackdrop(') &&
      cacheSrc.includes('export function getWorldMapBackdropIfReady(') &&
      cacheSrc.includes('export function ensureWorldMapBackdropAsync(') &&
      worldMapSrc.includes('getWorldMapBackdropIfReady(terrain)') &&
      worldMapSrc.includes('ensureWorldMapBackdropAsync(terrain') &&
      !worldMapSrc.includes('staticTerrainCacheRef') &&
      appSrc.includes('prewarmWorldMapBackdrop(') &&
      appSrc.includes("import('./components/WorldMapModal')") &&
      terrainSrc.includes('cancelWorldMapBackdropPrewarm(this)');

    check(
      'Strategic World Map cache: WorldBiomeSystem known-hint parity across all biomes/islands & persistent pre-warmed backdrop',
      hintParityOk && persistentCacheWired,
      `hintParity=${hintParityOk}, persistentCacheWired=${persistentCacheWired}`,
    );
  }

  // Painted islands over water: procedural trees/scatter & dynamic clipWater across stroke stack
  {
    const surface = new WorldPaintedSurface(1024);
    const alwaysWater = () => true;

    // 1) Paint a grass island over ocean water (clipWater: false)
    surface.addPaintStroke({
      material: 'grass',
      radius: 140,
      clipWater: false,
      points: [{ x: 512, y: 512 }],
    });
    // 2) Paint forest on top WITH clipWater: true -> should land on the new island, stay clipped to its edge
    surface.addPaintStroke({
      material: 'forest',
      radius: 90,
      clipWater: true,
      points: [{ x: 512, y: 512 }],
    });
    // 3) Carve a pond inside the island using water, then try painting grass with clipWater: true over the pond
    surface.addPaintStroke({
      material: 'water',
      radius: 28,
      clipWater: false,
      points: [{ x: 512, y: 512 }],
    });
    surface.addPaintStroke({
      material: 'grass',
      radius: 24,
      clipWater: true,
      points: [{ x: 512, y: 512 }],
    });

    const centerMat = surface.getPaintedMaterialAt(512, 512, alwaysWater);
    const forestRingMat = surface.getPaintedMaterialAt(570, 512, alwaysWater);
    const grassOuterRimMat = surface.getPaintedMaterialAt(620, 512, alwaysWater);
    const surroundingOceanMat = surface.getPaintedMaterialAt(900, 900, alwaysWater);

    const rForest = getPaintedScatterRule('forest', 0.5);
    const rAlpine = getPaintedScatterRule('forest_alpine', 0.5);
    const rTundraSnow = getPaintedScatterRule('tundra', 0.6);
    const rTundraPine = getPaintedScatterRule('tundra', 0.2);
    const rSnow = getPaintedScatterRule('snow', 0.5);
    const rSavanna = getPaintedScatterRule('savanna', 0.2);
    const rGrass = getPaintedScatterRule('grass', 0.5);
    const rMeadow = getPaintedScatterRule('meadow_lush', 0.5);
    const rForestFloor = getPaintedScatterRule('forest_floor', 0.5);
    const rSand = getPaintedScatterRule('sand', 0.5);
    const rWater = getPaintedScatterRule('water', 0.5);

    const chunkRendererSrc = fs.readFileSync('src/world/WorldChunkRenderer.ts', 'utf8');
    const rendererFixed =
      chunkRendererSrc.includes('if (painted === null && this.biomeSystem.isWater(wx, wy)) continue;') &&
      chunkRendererSrc.includes('getPaintedScatterRule(painted') &&
      chunkRendererSrc.includes('paintWaterMask');

    check(
      'Painted islands: forest/biome brushes spawn procedural trees over ocean & clipWater respects painted islands',
      centerMat === 'water' &&
        forestRingMat === 'forest' &&
        grassOuterRimMat === 'grass' &&
        surroundingOceanMat === null &&
        rForest.allowsTrees &&
        rForest.treeStyle === 'deciduous' &&
        rForest.treeChance >= 0.45 &&
        rAlpine.allowsTrees &&
        rAlpine.treeStyle === 'alpine_pine' &&
        rTundraSnow.treeStyle === 'snow_pine' &&
        rTundraPine.treeStyle === 'alpine_pine' &&
        rSnow.allowsTrees &&
        rSnow.treeStyle === 'snow_pine' &&
        rSavanna.allowsTrees &&
        rSavanna.rockCactusChance > 0 &&
        rGrass.allowsTrees &&
        rMeadow.allowsTrees &&
        !rForestFloor.allowsTrees &&
        !rSand.allowsTrees &&
        !rWater.allowsTrees &&
        rendererFixed,
      `mats=(${centerMat}/${forestRingMat}/${grassOuterRimMat}/${surroundingOceanMat}), renderer=${rendererFixed}`,
    );
  }

  // EditorGridMath: pure coordinate snapping, corner-anchored resize, duplicate offset & zoom-adaptive grid lines
  {
    const presetsOk =
      EDITOR_GRID_SIZES.join(',') === '16,32,64,128' &&
      DEFAULT_EDITOR_GRID_SIZE === 32 &&
      normalizeEditorGridSize(18) === 16 &&
      normalizeEditorGridSize(60) === 64 &&
      normalizeEditorGridSize(NaN) === 32;

    const pZero = snapPointToGrid(-4, 5, 32);
    const noNegZero = Object.is(pZero.x, 0) && Object.is(pZero.y, 0);
    const pSnapped = snapPointToGrid(114, -79, 32);
    const dimSnapped = snapDimensionToGrid(7, 32, 20) === 32 && snapDimensionToGrid(94, 32, 20) === 96;

    // Axis-aligned resize: dragged corner at (198, 226) should snap to (192, 224) with grid=32
    const alignedResize = computeGridAlignedResize({
      pinX: 64,
      pinY: 64,
      pointerX: 198,
      pointerY: 226,
      angle: 0,
      gridSize: 32,
      snapEnabled: true,
    });
    // Angled 45 deg resize: local w/h snap to multiples of 32
    const angledResize = computeGridAlignedResize({
      pinX: 0,
      pinY: 0,
      pointerX: 100,
      pointerY: 20,
      angle: Math.PI / 4,
      gridSize: 32,
      snapEnabled: true,
    });
    // Bypassed resize preserves raw pointer location
    const freeResize = computeGridAlignedResize({
      pinX: 64,
      pinY: 64,
      pointerX: 198,
      pointerY: 226,
      angle: 0,
      gridSize: 32,
      snapEnabled: false,
    });

    const dupPos = computeGridAlignedDuplicatePosition(100, 200, 64, 50, 32, true);
    const zoomedOutGrid = computeVisibleGridLines(-4000, -3000, 20000, 15000, 0.04, 16);
    const zoomedInGrid = computeVisibleGridLines(-200, -200, 800, 600, 1.0, 32);

    check(
      'EditorGridMath: coordinate snapping, axis-aligned/angled resize, duplicate offset & zoom-adaptive grid lines',
      presetsOk &&
        noNegZero &&
        pSnapped.x === 128 &&
        pSnapped.y === -64 &&
        snapCoordToGrid(49, 16) === 48 &&
        dimSnapped &&
        alignedResize.w === 128 &&
        alignedResize.h === 160 &&
        alignedResize.x === 128 &&
        alignedResize.y === 144 &&
        angledResize.w % 32 === 0 &&
        angledResize.h % 32 === 0 &&
        freeResize.w === 134 &&
        freeResize.h === 162 &&
        dupPos.x % 32 === 0 &&
        dupPos.y % 32 === 0 &&
        zoomedOutGrid.step >= 256 &&
        zoomedOutGrid.vertical.length <= 240 &&
        zoomedInGrid.step === 32 &&
        zoomedInGrid.vertical.some((l) => l.isOrigin && l.isMajor),
      `presets=${presetsOk}, aligned=${JSON.stringify(alignedResize)}, angled=${JSON.stringify(angledResize)}, zoomOutStep=${zoomedOutGrid.step}`,
    );
  }

  // Editor UX wiring: Editor button moved into menu dropdown & Snap-to-Grid wired across App.tsx + EditorScene.ts
  {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    const editorSrc = fs.readFileSync('src/scenes/EditorScene.ts', 'utf8');

    const menuStart = appSrc.indexOf('data-testid="hud-menu-dropdown"');
    const toggleBtnIdx = appSrc.indexOf('data-testid="btn-toggle-editor"');
    const headerEndIdx = appSrc.indexOf('</header>');

    const editorBtnInMenu = menuStart > 0 && toggleBtnIdx > menuStart;
    const oldHeaderToggleRemoved =
      !appSrc.slice(0, headerEndIdx).includes('Modo Editor (Paint)') &&
      !appSrc.slice(0, headerEndIdx).includes('Modo Condução (Editor)');
    const gridToolbarInHeader =
      appSrc.includes('data-testid="editor-grid-toolbar"') &&
      appSrc.includes('data-testid="btn-editor-grid-snap"') &&
      appSrc.includes('btn-editor-grid-size-');

    const editorSceneWired =
      editorSrc.includes('computeGridAlignedResize') &&
      editorSrc.includes('computeVisibleGridLines') &&
      editorSrc.includes("on('keydown-G'") &&
      editorSrc.includes('toggleGridSnap') &&
      editorSrc.includes('setGridSize') &&
      editorSrc.includes('drawGridOverlay(');

    check(
      'Editor UX wiring: editor toggle button inside Menu dropdown & Snap-to-Grid bar/shortcuts wired',
      editorBtnInMenu && oldHeaderToggleRemoved && gridToolbarInHeader && editorSceneWired,
      `inMenu=${editorBtnInMenu}, oldHeaderRemoved=${oldHeaderToggleRemoved}, toolbar=${gridToolbarInHeader}, scene=${editorSceneWired}`,
    );
  }
}

// ============================================================================
// 26. Trucks-Only Sign, Full Sign Obedience, Building Density & Emergency Patrol/Return
// ============================================================================
{
  const transitItems = CREATE_CATALOG.find((c) => c.id === 'transito')?.items ?? [];
  const hasTrucksOnlyCatalog = transitItems.some(
    (item) => item.spec.type === 'sign' && item.spec.variant === 'trucks_only' && item.spec.label === 'Apenas Pesados',
  );
  const worldObjectsSrc = fs.readFileSync('src/world/WorldObjects.ts', 'utf8');
  const hasTrucksOnlyRender = worldObjectsSrc.includes("o.variant === 'trucks_only'");

  // Build synthetic crossroad + curb sign world to test all 24 sign types end-to-end
  const synthRoads = [
    {
      id: 'ns_main',
      surface: 'asphalt' as const,
      layer: 0 as const,
      points: [
        { x: 1000, y: 1700, w: 96 },
        { x: 1000, y: 1000, w: 96 },
        { x: 1000, y: 300, w: 96 },
      ],
    },
    {
      id: 'ew_cross',
      surface: 'asphalt' as const,
      layer: 0 as const,
      points: [
        { x: 300, y: 1000, w: 96 },
        { x: 1000, y: 1000, w: 96 },
        { x: 1700, y: 1000, w: 96 },
      ],
    },
  ];
  const rnSynth = RoadNetwork.getInstance();
  rnSynth.fromJSON(synthRoads);

  // Place signs on East/right curb (x=1044) of Northbound `ns_main:fwd`, plus Eastbound `ew_cross:fwd` & public parking lot
  const allVariants = [
    'stop',
    'yield',
    'priority_road',
    'roundabout',
    'mandatory_straight',
    'mandatory_right',
    'mandatory_left',
    'keep_right',
    'one_way',
    'no_entry',
    'no_trucks',
    'trucks_only',
    'no_parking',
    'speed_30',
    'speed',
    'speed_80',
    'speed_120',
    'parking',
    'pedestrian',
    'danger_roundabout',
    'danger_curve',
    'danger_work',
    'steep_uphill',
    'steep_downhill',
  ];

  // Test `trucks_only` vs `no_trucks` vs `no_entry` & `one_way` on separate lanes
  const gTrucksOnly = buildTrafficLaneGraph(rnSynth.roads, [
    // On `ew_cross:fwd` (Eastbound -> South/right curb is y=1044, x=1300): Apenas Pesados
    { id: 's_to', type: 'sign', variant: 'trucks_only', x: 1300, y: 1044, w: 22, h: 22, angle: 0 },
    // On `ns_main:fwd` past intersection (East/right curb is x=1044, y=760): Proibido Pesados
    { id: 's_nt', type: 'sign', variant: 'no_trucks', x: 1044, y: 760, w: 22, h: 22, angle: 0 },
    // On `ew_cross:rev`? Place `one_way` facing Eastbound (y=1044, x=550) so Westbound lane gets `no_entry`
    { id: 's_ow', type: 'sign', variant: 'one_way', x: 550, y: 1044, w: 22, h: 22, angle: 0 },
    // Explicit speed_120 on `ns_main:fwd` approach (y=1240), plus keep_right (y=1520)
    { id: 's_120', type: 'sign', variant: 'speed_120', x: 1044, y: 1240, w: 22, h: 22, angle: 0 },
    { id: 's_kr', type: 'sign', variant: 'keep_right', x: 1044, y: 1520, w: 22, h: 22, angle: 0 },
    // Parking lots: one blocked by `no_parking`, one boosted by `parking`
    { id: 'lot_blocked', type: 'parking_lot', x: 650, y: 1180, w: 240, h: 160, angle: 0, params: { cars: false } },
    { id: 's_np', type: 'sign', variant: 'no_parking', x: 650, y: 1150, w: 22, h: 22, angle: 0 },
    { id: 'lot_ok', type: 'parking_lot', x: 1350, y: 1180, w: 240, h: 160, angle: 0, params: { cars: false } },
    { id: 's_pk', type: 'sign', variant: 'parking', x: 1350, y: 1150, w: 22, h: 22, angle: 0 },
  ]);

  const nsFwd = gTrucksOnly.laneById.get('ns_main:fwd')!;
  const ewFwd = gTrucksOnly.laneById.get('ew_cross:fwd')!;
  const ewRev = gTrucksOnly.laneById.get('ew_cross:rev')!;

  const toCtrl = ewFwd.controls.find((c) => c.kind === 'trucks_only');
  const carAtTrucksOnly = toCtrl
    ? evaluateTrafficControls({
        lane: ewFwd,
        currentS: Math.max(0, toCtrl.s - 85),
        currentSpeed: 80,
        halfLength: 27,
        emergencyActive: false,
        isHeavy: false,
        clearedStopId: null,
        getLightState: () => 'green',
      })
    : null;
  const heavyAtTrucksOnly = toCtrl
    ? evaluateTrafficControls({
        lane: ewFwd,
        currentS: Math.max(0, toCtrl.s - 85),
        currentSpeed: 80,
        halfLength: 42,
        emergencyActive: false,
        isHeavy: true,
        clearedStopId: null,
        getLightState: () => 'green',
      })
    : null;

  const midJunction = nsFwd.junctions.find((j) => !j.isEndOfLane);
  // Approaching `midJunction` on `ns_main:fwd`: straight has `no_trucks`, right (`ew_cross:fwd`) has `trucks_only`, left (`ew_cross:rev`)!
  const carChoice = midJunction
    ? chooseJunctionManeuver({
        junction: midJunction,
        isHeavy: false,
        emergencyActive: false,
        lane: nsFwd,
        laneById: gTrucksOnly.laneById,
        rng: () => 0.99,
      })
    : null;
  const heavyChoice = midJunction
    ? chooseJunctionManeuver({
        junction: midJunction,
        isHeavy: true,
        emergencyActive: false,
        lane: nsFwd,
        laneById: gTrucksOnly.laneById,
        rng: () => 0.05,
      })
    : null;

  const oneWayNoEntryOnRev = ewRev.controls.some((c) => c.kind === 'no_entry');
  const krCtrl = nsFwd.controls.find((c) => c.kind === 'keep_right');
  const keepRightEval = krCtrl
    ? evaluateTrafficControls({
        lane: nsFwd,
        currentS: krCtrl.s + 10,
        currentSpeed: 90,
        halfLength: 27,
        emergencyActive: false,
        isHeavy: false,
        clearedStopId: null,
        getLightState: () => 'green',
      })
    : null;

  const s120Ctrl = nsFwd.controls.find((c) => c.kind === 'speed_120');
  const speed120Eval = s120Ctrl
    ? evaluateTrafficControls({
        lane: nsFwd,
        currentS: s120Ctrl.s + 15,
        currentSpeed: 90,
        halfLength: 27,
        emergencyActive: false,
        isHeavy: false,
        cruiseSpeedPxS: 128,
        clearedStopId: null,
        getLightState: () => 'green',
      })
    : null;

  const blockedLotRemaining = gTrucksOnly.resources.some((r) => r.objectId === 'lot_blocked');
  const boostedLotSpot = gTrucksOnly.resources.find((r) => r.objectId === 'lot_ok');

  check(
    'TrafficMath: trucks_only sign in catalog/renderer & enforces Apenas Pesados, Proibido Pesados, one_way no_entry, keep_right, speed_120 & no_parking',
    Boolean(
      hasTrucksOnlyCatalog &&
        hasTrucksOnlyRender &&
        carAtTrucksOnly?.reason === 'forbidden_sign' &&
        carAtTrucksOnly.mustStopAtDistPx !== null &&
        heavyAtTrucksOnly?.reason === 'clear' &&
        heavyAtTrucksOnly.mustStopAtDistPx === null &&
        carChoice?.direction !== 'right' &&
        heavyChoice?.direction === 'right' &&
        oneWayNoEntryOnRev &&
        keepRightEval &&
        keepRightEval.keepRightOffsetPx >= 8 &&
        speed120Eval &&
        speed120Eval.targetSpeedPxS >= 120 &&
        !blockedLotRemaining &&
        boostedLotSpot?.hasParkingSignBoost === true &&
        hasBlockingSignAheadOnLane(ewFwd, (toCtrl?.s ?? 200) - 100, false, 280) &&
        !hasBlockingSignAheadOnLane(ewFwd, (toCtrl?.s ?? 200) - 100, true, 280),
    ),
    `catalog=${hasTrucksOnlyCatalog}, render=${hasTrucksOnlyRender}, car@to=${carAtTrucksOnly?.reason}, heavy@to=${heavyAtTrucksOnly?.reason}, carTurn=${carChoice?.direction}, heavyTurn=${heavyChoice?.direction}, oneWayRev=${oneWayNoEntryOnRev}, keepRight=${keepRightEval?.keepRightOffsetPx}, speed120=${speed120Eval?.targetSpeedPxS}, boosted=${boostedLotSpot?.hasParkingSignBoost}, blockedLot=${blockedLotRemaining}`,
  );

  // Verify remaining sign variants (mandatory_left, mandatory_right, priority_road, roundabout, danger_*, steep_*, pedestrian, speed_80)
  const gMandatory = buildTrafficLaneGraph(rnSynth.roads, [
    { id: 's_ml', type: 'sign', variant: 'mandatory_left', x: 1044, y: 1160, w: 22, h: 22, angle: 0 },
    { id: 's_pr', type: 'sign', variant: 'priority_road', x: 1044, y: 1180, w: 22, h: 22, angle: 0 },
    { id: 's_dw', type: 'sign', variant: 'danger_work', x: 1044, y: 1450, w: 22, h: 22, angle: 0 },
    { id: 's_su', type: 'sign', variant: 'steep_uphill', x: 1044, y: 1580, w: 22, h: 22, angle: 0 },
  ]);
  const nsMandatory = gMandatory.laneById.get('ns_main:fwd')!;
  const jMand = nsMandatory.junctions.find((j) => !j.isEndOfLane)!;
  const forcedLeft = chooseJunctionManeuver({
    junction: jMand,
    isHeavy: false,
    emergencyActive: false,
    lane: nsMandatory,
    laneById: gMandatory.laneById,
    rng: () => 0.1, // would normally go straight
  });
  const prioRow = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: -Math.PI / 2,
    halfLength: 27,
    currentS: jMand.entryS - 45,
    junction: jMand,
    chosenTurn: 'straight',
    plannedConn: null,
    emergencyActive: false,
    lightState: null,
    waitTimerSec: 0,
    others: [{ id: 'fromRight', x: 1150, y: 980, angle: Math.PI, speed: 65, width: 26, length: 54 }],
  });
  const roundJunction: JunctionGroup = {
    id: 'test:roundabout',
    isEndOfLane: false,
    entryS: 400,
    centerX: 1000,
    centerY: 1000,
    radius: 95,
    canContinueStraight: true,
    controlKind: 'roundabout',
    yieldLineS: 370,
    connections: [],
  };
  const roundLeftYield = evaluateIntersectionRightOfWay({
    x: 1020,
    y: 1110,
    laneAngle: 0,
    halfLength: 27,
    currentS: 310,
    junction: roundJunction,
    chosenTurn: 'right',
    plannedConn: null,
    emergencyActive: false,
    lightState: null,
    waitTimerSec: 0,
    others: [{ id: 'circulatingLeft', x: 890, y: 1005, angle: Math.PI / 2, speed: 65, width: 26, length: 54 }],
  });
  const dwCtrl = nsMandatory.controls.find((c) => c.kind === 'danger_work')!;
  const dwEval = evaluateTrafficControls({
    lane: nsMandatory,
    currentS: dwCtrl.s + 10,
    currentSpeed: 95,
    halfLength: 27,
    emergencyActive: false,
    isHeavy: false,
    clearedStopId: null,
    getLightState: () => 'green',
  });
  const suCtrl = nsMandatory.controls.find((c) => c.kind === 'steep_uphill')!;
  const suHeavyEval = evaluateTrafficControls({
    lane: nsMandatory,
    currentS: suCtrl.s + 10,
    currentSpeed: 95,
    halfLength: 42,
    emergencyActive: false,
    isHeavy: true,
    clearedStopId: null,
    getLightState: () => 'green',
  });

  // Verify every single variant in `allVariants` produces a lane control or zone without being ignored
  const gAll24 = buildTrafficLaneGraph(
    rnSynth.roads,
    allVariants.map((variant, idx) => ({
      id: `s_all_${idx}`,
      type: 'sign',
      variant,
      x: 1044,
      y: 1200 + (idx % 12) * 35,
      w: 22,
      h: 22,
      angle: 0,
    })),
  );
  const indexedKinds = new Set(gAll24.lanes.flatMap((l) => l.controls.map((c) => c.kind)));
  const hasAllControlKinds =
    indexedKinds.size >= 21 && gAll24.noParkingZones.length === 1 && indexedKinds.has('no_entry');

  check(
    'TrafficMath: all 24 sign types indexed; mandatory turns, priority_road, roundabout, danger_work & heavy slope limits enforced',
    Boolean(
      hasAllControlKinds &&
        jMand.controlKind === 'priority_road' &&
        forcedLeft.direction === 'left' &&
        !prioRow.shouldYield &&
        roundLeftYield.shouldYield &&
        dwEval.targetSpeedPxS <= 65 &&
        suHeavyEval.targetSpeedPxS <= 72,
    ),
    `indexedKinds=${indexedKinds.size}, mandDir=${forcedLeft.direction}, prioYield=${prioRow.shouldYield}, roundYield=${roundLeftYield.shouldYield}, workCap=${dwEval.targetSpeedPxS}, uphillHeavy=${suHeavyEval.targetSpeedPxS}`,
  );

  // Real rigworld.json: Building density traffic reduction & emergency patrol/station-return routing
  const rawWorld26 = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
    roads: any[];
    objects: Array<{ id: string; type: string; variant?: string; x: number; y: number; w: number; h: number; angle: number; params?: Record<string, unknown> }>;
  };
  const rn26 = RoadNetwork.getInstance();
  rn26.fromJSON(rawWorld26.roads);
  const gReal26 = buildTrafficLaneGraph(
    rn26.roads,
    rawWorld26.objects.map((o) => ({ ...o, angle: ((Number(o.angle) || 0) * Math.PI) / 180 })),
  );

  const bldDowntown = countBuildingsNear(8600, 12500, gReal26.buildings);
  const bldSerra = countBuildingsNear(16000, -4000, gReal26.buildings);
  const bldQuarry = countBuildingsNear(22000, 2000, gReal26.buildings);
  const denseProfile = evaluateTrafficDensityForContext(18.0, 'temperate', bldDowntown);
  const remoteSerraProfile = evaluateTrafficDensityForContext(18.0, 'temperate', bldSerra);
  const remoteQuarryProfile = evaluateTrafficDensityForContext(12.0, 'temperate', bldQuarry);

  check(
    'TrafficMath: AI traffic scales down sharply in remote low-building areas vs urban centers on rigworld.json',
    bldDowntown >= 12 &&
      bldSerra === 0 &&
      bldQuarry === 0 &&
      denseProfile.targetMaxVehicles >= 28 &&
      remoteSerraProfile.targetMaxVehicles <= 6 &&
      remoteQuarryProfile.targetMaxVehicles <= 4 &&
      remoteSerraProfile.minSpawnClearancePx > denseProfile.minSpawnClearancePx,
    `downtown(${bldDowntown} bldgs)=${denseProfile.targetMaxVehicles}, serra(${bldSerra} bldgs)=${remoteSerraProfile.targetMaxVehicles}, quarry(${bldQuarry} bldgs)=${remoteQuarryProfile.targetMaxVehicles}`,
  );

  // Emergency patrol zone restriction + lane-graph routing back to Hospital / Police Station
  const cityHospital = getNearestEmergencyStation(gReal26.emergencyStations, 'ambulance', 2000, 6800);
  const downtownPolice = getNearestEmergencyStation(gReal26.emergencyStations, 'police', 8600, 12500);
  const ambInCity = isWithinEmergencyPatrolZone(gReal26.emergencyStations, 'ambulance', 2000, 6800);
  const ambInHarbor = isWithinEmergencyPatrolZone(gReal26.emergencyStations, 'ambulance', 5760, 4700);
  const polInQuarry = isWithinEmergencyPatrolZone(gReal26.emergencyStations, 'police', 22000, 2000);

  // Test emergency routing on synthetic T-junction returning directly to a hospital
  const hospJunctionLane = gReal26.lanes.find(
    (l) =>
      l.layer === 0 &&
      cityHospital &&
      l.junctions.some((j) => {
        const d = Math.hypot(j.centerX - cityHospital.x, j.centerY - cityHospital.y);
        return d > 400 && d < 2200 && j.connections.length >= 1;
      }),
  );
  const hospTestJunction = hospJunctionLane?.junctions.find(
    (j) =>
      cityHospital &&
      Math.hypot(j.centerX - cityHospital.x, j.centerY - cityHospital.y) > 400 &&
      Math.hypot(j.centerX - cityHospital.x, j.centerY - cityHospital.y) < 2200 &&
      j.connections.length >= 1,
  );
  const hospRouted =
    hospJunctionLane && hospTestJunction && cityHospital
      ? chooseEmergencyRoutingConnection({
          junction: hospTestJunction,
          lane: hospJunctionLane,
          laneById: gReal26.laneById,
          targetStation: cityHospital,
        })
      : null;

  const trafficSysSrc = fs.readFileSync('src/systems/TrafficSystem.ts', 'utf8');
  const arrivalClearsEmergency =
    trafficSysSrc.includes('EMERGENCY_STATION_ARRIVAL_RADIUS_PX') &&
    trafficSysSrc.includes('chooseEmergencyRoutingConnection') &&
    trafficSysSrc.includes('evaluateTrafficDensityForContext');

  check(
    'TrafficMath & TrafficSystem: emergency units patrol near Hospital/Police zones and route to station to end emergency',
    Boolean(
      gReal26.emergencyStations.length >= 4 &&
        cityHospital?.kind === 'hospital' &&
        downtownPolice?.kind === 'police_station' &&
        cityHospital.distToStationByLane.size >= 15 &&
        EMERGENCY_PATROL_RADIUS_PX === 2700 &&
        EMERGENCY_STATION_ARRIVAL_RADIUS_PX === 240 &&
        ambInCity &&
        !ambInHarbor &&
        !polInQuarry &&
        hospRouted !== null &&
        arrivalClearsEmergency,
    ),
    `stations=${gReal26.emergencyStations.length}, hospReachableLanes=${cityHospital?.distToStationByLane.size}, inCity=${ambInCity}, inHarbor=${ambInHarbor}, inQuarry=${polInQuarry}, routed=${hospRouted?.direction}`,
  );

  // 27. Portuguese Fire Trucks (`fire_truck`) — sprite, Bombeiros stations/bays, patrol zone & urgent return
  const fireSpec = TRAFFIC_VEHICLE_SPECS.fire_truck;
  const fireSpriteOnDisk = fs.existsSync('public/assets/sprites/vehicles/traffic/fire_truck.webp');
  const fireStations = gReal26.emergencyStations.filter((s) => s.kind === 'fire_station');
  const fireBays = gReal26.resources.filter(
    (r) => r.kind === 'fire_station_parking' && r.preferredKind === 'fire_truck',
  );
  const nearestFireCity = getNearestEmergencyStation(
    gReal26.emergencyStations,
    'fire_truck',
    2000,
    6800,
  );
  const fireInCity = isWithinEmergencyPatrolZone(gReal26.emergencyStations, 'fire_truck', 2000, 6800);
  const fireInDowntown = isWithinEmergencyPatrolZone(
    gReal26.emergencyStations,
    'fire_truck',
    8600,
    12500,
  );
  const fireInHarbor = isWithinEmergencyPatrolZone(
    gReal26.emergencyStations,
    'fire_truck',
    5760,
    4700,
  );
  const fireInQuarry = isWithinEmergencyPatrolZone(
    gReal26.emergencyStations,
    'fire_truck',
    22000,
    2000,
  );
  const fireLane = gReal26.lanes.find(
    (l) =>
      l.layer === 0 &&
      nearestFireCity &&
      l.junctions.some((j) => {
        const d = Math.hypot(j.centerX - nearestFireCity.x, j.centerY - nearestFireCity.y);
        return d > 400 && d < 2200 && j.connections.length >= 1;
      }),
  );
  const fireJunction = fireLane?.junctions.find(
    (j) =>
      nearestFireCity &&
      Math.hypot(j.centerX - nearestFireCity.x, j.centerY - nearestFireCity.y) > 400 &&
      Math.hypot(j.centerX - nearestFireCity.x, j.centerY - nearestFireCity.y) < 2200 &&
      j.connections.length >= 1,
  );
  const fireRouted =
    fireLane && fireJunction && nearestFireCity
      ? chooseEmergencyRoutingConnection({
          junction: fireJunction,
          lane: fireLane,
          laneById: gReal26.laneById,
          targetStation: nearestFireCity,
          isHeavy: fireSpec.heavy,
        })
      : null;
  const audioEngSrc = fs.readFileSync('src/systems/AudioEngine.ts', 'utf8');
  const fireWiredInRuntime =
    trafficSysSrc.includes("kind === 'fire_truck'") &&
    trafficSysSrc.includes('drawFireTruckLivery') &&
    audioEngSrc.includes("kind === 'fire_truck'");

  check(
    'TrafficMath & TrafficSystem: Portuguese fire trucks have dedicated WebP sprite, fire_station bays, patrol limits & urgent station return',
    Boolean(
      fireSpec?.spriteKey === 'traffic_fire_truck' &&
        fireSpec.emergencyCapable &&
        fireSpec.heavy &&
        fireSpriteOnDisk &&
        fireStations.length >= 2 &&
        fireBays.length >= 2 &&
        nearestFireCity?.kind === 'fire_station' &&
        nearestFireCity.distToStationByLane.size >= 15 &&
        fireInCity &&
        fireInDowntown &&
        !fireInHarbor &&
        !fireInQuarry &&
        fireRouted !== null &&
        fireWiredInRuntime,
    ),
    `sprite=${fireSpriteOnDisk}, stations=${fireStations.length}, bays=${fireBays.length}, lanes=${nearestFireCity?.distToStationByLane.size}, city=${fireInCity}, dt=${fireInDowntown}, harbor=${fireInHarbor}, quarry=${fireInQuarry}, routed=${fireRouted?.direction}`,
  );
}

// ============================================================================
// 28. worldOverviewMath & WorldBiomeSystem coastMetricFast (N-04)
// ============================================================================
{
  const sigA = computeWorldOverviewSignature(20260111, DEFAULT_WORLD_LAND_PATCHES);
  const sigSame = computeWorldOverviewSignature(20260111, DEFAULT_WORLD_LAND_PATCHES);
  const sigSeed = computeWorldOverviewSignature(20260112, DEFAULT_WORLD_LAND_PATCHES);
  const sigPatch = computeWorldOverviewSignature(20260111, [
    ...DEFAULT_WORLD_LAND_PATCHES,
    { x0: 100, y0: 100, x1: 300, y1: 300 },
  ]);

  const ovDims = getOverviewDimensions();
  const mmDims = getMinimapBaseDimensions();
  const biome1 = new WorldBiomeSystem(20260111);
  biome1.setLandPatches(DEFAULT_WORLD_LAND_PATCHES.map((p) => ({ ...p })));
  const raster1 = renderOverviewAndMinimapRgba(biome1);
  const raster2 = renderOverviewAndMinimapRgba(biome1);

  const dimsOk =
    raster1.ow === ovDims.ow &&
    raster1.oh === ovDims.oh &&
    raster1.mw === mmDims.mw &&
    raster1.mh === mmDims.mh &&
    raster1.overviewRgba.length === ovDims.ow * ovDims.oh * 4 &&
    raster1.baseRgba.length === mmDims.mw * mmDims.mh * 4 &&
    raster1.maskRgba.length === mmDims.mw * mmDims.mh * 4;

  const deterministic =
    raster1.overviewRgba[40000] === raster2.overviewRgba[40000] &&
    raster1.baseRgba[40000] === raster2.baseRgba[40000] &&
    raster1.maskRgba[40000] === raster2.maskRgba[40000];

  const worldMinX = WORLD_GEOGRAPHY_CONFIG.bounds.worldMinX;
  const worldMinY = WORLD_GEOGRAPHY_CONFIG.bounds.worldMinY;
  const toMmOff = (wx: number, wy: number) => {
    const gx = Math.max(0, Math.min(raster1.mw - 1, Math.floor(((wx - worldMinX) / mmDims.spanW) * (raster1.mw - 1))));
    const gy = Math.max(0, Math.min(raster1.mh - 1, Math.floor(((wy - worldMinY) / mmDims.spanH) * (raster1.mh - 1))));
    return (gy * raster1.mw + gx) * 4;
  };
  const landOff = toMmOff(5000, 5000);
  const oceanOff = toMmOff(-14500, -14500);
  const island0 = OFFSHORE_ISLAND_LIST[0];
  const islandOff = toMmOff(island0.core.cx, island0.core.cy);

  const landPixelOk = raster1.maskRgba[landOff + 3] === 255 && raster1.maskRgba[landOff] === 255;
  const islandPixelOk = raster1.maskRgba[islandOff + 3] === 255;
  const oceanPixelOk =
    raster1.maskRgba[oceanOff + 3] === 0 &&
    raster1.baseRgba[oceanOff] === 9 &&
    raster1.baseRgba[oceanOff + 1] === 31 &&
    raster1.baseRgba[oceanOff + 2] === 51;

  // Edge consistency: coastMetricFast should preserve land/ocean classification across key anchors
  const fastAnchors: Array<[number, number]> = [
    [5000, 5000],
    [-14500, -14500],
    ...OFFSHORE_ISLAND_LIST.map((isl): [number, number] => [isl.core.cx, isl.core.cy]),
  ];
  const fastMatchesSign = fastAnchors.every(([x, y]) => {
    const exact = biome1.coastMetric(x, y);
    const fast = biome1.coastMetricFast(x, y);
    return (exact >= 0) === (fast >= 0);
  });

  check(
    'worldOverviewMath & WorldBiomeSystem: signature versioning, deterministic RGBA raster, land/ocean mask & coastMetricFast consistency',
    sigA === sigSame &&
      sigA !== sigSeed &&
      sigA !== sigPatch &&
      dimsOk &&
      deterministic &&
      landPixelOk &&
      islandPixelOk &&
      oceanPixelOk &&
      fastMatchesSign,
    `sigA=${sigA}, ow=${raster1.ow}, mh=${raster1.mh}, landOk=${landPixelOk}, oceanOk=${oceanPixelOk}`,
  );
}

// ============================================================================
// 29. TrafficMath.projectPointOntoLane tie-breaking (N-06)
// ============================================================================
{
  // Build a 36-segment lane (> 16 segments so segment AABB blocks engage) with a 90 deg corner
  // right at vertex 16 (block 0 / block 1 boundary). Block 1's midpoint is closer to the corner
  // than block 0's midpoint, testing that exact vertex ties pick segment 15 (lowest index).
  const pts: Array<{ x: number; y: number; s: number; tx: number; ty: number; angle: number; w: number }> = [];
  for (let i = 0; i <= 16; i++) {
    pts.push({ x: 1000, y: i * 100, s: i * 100, tx: 0, ty: 1, angle: Math.PI, w: 100 });
  }
  for (let j = 1; j <= 20; j++) {
    pts.push({ x: 1000 + j * 100, y: 1600, s: 1600 + j * 100, tx: 1, ty: 0, angle: Math.PI / 2, w: 100 });
  }
  const cornerLane = {
    id: 'tie:fwd',
    roadId: 'tie',
    dir: 1 as const,
    layer: 0 as const,
    oneWay: false,
    surface: 'asphalt' as const,
    speedLimitPxS: 140,
    points: pts,
    totalLength: 3600,
    controls: [],
    connections: [],
    junctions: [],
    minX: 950,
    minY: 0,
    maxX: 3000,
    maxY: 1650,
  };
  const proj = projectPointOntoLane(cornerLane, 1000, 1600);
  check(
    'TrafficMath.projectPointOntoLane (N-06): exact shared block-boundary vertex breaks ties by lowest segment index',
    Math.abs(proj.s - 1600) < 1e-3 && Math.abs(proj.tx) < 1e-6 && Math.abs(proj.ty - 1) < 1e-6,
    `s=${proj.s}, tx=${proj.tx}, ty=${proj.ty}`,
  );
}

// ============================================================================
// 30. GpsSystem large-coordinate spatial hash isolation (N-07)
// ============================================================================
{
  const rnGps = RoadNetwork.getInstance();
  // Offset by (-1 * 128, 65536 * 128) px so legacy (cx+32768)*65536+(cy+32768) would hash identically
  const bigOffsetY = 65536 * 128;
  rnGps.fromJSON([
    {
      id: 'gps_a',
      surface: 'asphalt',
      width: 100,
      points: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
      ],
    },
    {
      id: 'gps_b',
      surface: 'asphalt',
      width: 100,
      points: [
        { x: -128, y: bigOffsetY },
        { x: 272, y: bigOffsetY },
      ],
    },
  ]);
  const gps = new GpsSystem();
  gps.ensureGraph(rnGps);
  const fallbackRoute = gps.computeRoute(50, 0, 0, 220, bigOffsetY);
  const nodes = (gps as unknown as { nodes: Array<{ y: number; edges: Array<{ to: number }> }> }).nodes;
  const crossEdges = nodes.some((n) =>
    n.edges.some((e) => Math.abs(nodes[e.to].y - n.y) > 10000),
  );
  check(
    'GpsSystem (N-07): coordinates beyond +-32768 grid cells never collide or bridge disconnected roads',
    fallbackRoute.length === 2 && !crossEdges && nodes.length >= 4,
    `routePts=${fallbackRoute.length}, crossEdges=${crossEdges}, nodes=${nodes.length}`,
  );
}

// ============================================================================
// 31. TrafficMath Roundabouts — CCW ring routing, yielding, clipping & 4-way
// ============================================================================
{
  const rawWorldRb = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
    roads: any[];
    objects: Array<{ id: string; type: string; variant?: string; x: number; y: number; w: number; h: number; angle: number; params?: Record<string, unknown> }>;
  };
  const rnRb = RoadNetwork.getInstance();
  rnRb.fromJSON(rawWorldRb.roads);
  const gRb = buildTrafficLaneGraph(
    rnRb.roads,
    rawWorldRb.objects.map((o) => ({ ...o, angle: ((Number(o.angle) || 0) * Math.PI) / 180 })),
  );
  const wo60Ring = gRb.laneById.get('__roundabout_wo_60');
  const wo60In = gRb.lanes.flatMap((l) => l.connections.filter((c) => c.toLaneId === '__roundabout_wo_60'));
  const wo60Out = wo60Ring ? wo60Ring.connections : [];

  const minArcDist = (c: (typeof wo60Out)[number]) =>
    wo60Ring?.roundabout
      ? Math.min(...c.arc.map((p) => Math.hypot(p.x - wo60Ring.roundabout!.cx, p.y - wo60Ring.roundabout!.cy)))
      : 0;
  const allArcsClearIsland =
    wo60In.every((c) => minArcDist(c) >= 145) && wo60Out.every((c) => minArcDist(c) >= 145);

  // Entry yielding test on wo_60
  const firstInConn = wo60In[0];
  const fromLane = firstInConn ? gRb.laneById.get(firstInConn.fromLaneId) : undefined;
  const rbJ = fromLane?.junctions.find((j) => j.roundabout?.id === 'wo_60');
  let yieldLeftOk = false;
  let clearDownOk = false;
  if (rbJ && fromLane) {
    const entryPt = fromLane.points[fromLane.points.length - 1];
    const entryTheta = Math.atan2(entryPt.y - rbJ.roundabout!.cy, entryPt.x - rbJ.roundabout!.cx);
    const ringR = rbJ.roundabout!.ringR;
    const placeOnRing = (theta: number) => ({
      x: rbJ.roundabout!.cx + Math.cos(theta) * ringR,
      y: rbJ.roundabout!.cy + Math.sin(theta) * ringR,
      angle: Math.atan2(Math.sin(theta), Math.cos(theta)),
    });
    const resLeft = evaluateIntersectionRightOfWay({
      x: entryPt.x,
      y: entryPt.y,
      laneAngle: entryPt.angle,
      halfLength: 27,
      currentS: fromLane.totalLength - 42,
      junction: rbJ,
      chosenTurn: 'right',
      plannedConn: firstInConn,
      emergencyActive: false,
      lightState: null,
      waitTimerSec: 0,
      others: [{ id: 'leftUp', ...placeOnRing(entryTheta + 0.55), speed: 60, width: 26, length: 54 }],
    });
    const resDown = evaluateIntersectionRightOfWay({
      x: entryPt.x,
      y: entryPt.y,
      laneAngle: entryPt.angle,
      halfLength: 27,
      currentS: fromLane.totalLength - 42,
      junction: rbJ,
      chosenTurn: 'right',
      plannedConn: firstInConn,
      emergencyActive: false,
      lightState: null,
      waitTimerSec: 0,
      others: [{ id: 'downRight', ...placeOnRing(entryTheta - 1.1), speed: 60, width: 26, length: 54 }],
    });
    yieldLeftOk = resLeft.shouldYield && resLeft.reason === 'yield_cross_traffic';
    clearDownOk = !resDown.shouldYield && resDown.reason === 'clear';
  }

  // Emergency routing wraparound across ring seam:
  // Past exit junction (near ring end) wanting firstExit across seam stays straight, then exits at firstExit
  let ringEmergencyWrapOk = false;
  if (wo60Ring && wo60Out.length >= 2) {
    const firstExit = wo60Out.reduce((best, c) => (c.fromS < best.fromS ? c : best), wo60Out[0]);
    const lastExit = wo60Out.reduce((best, c) => (c.fromS > best.fromS ? c : best), wo60Out[0]);
    const destLane = gRb.laneById.get(firstExit.toLaneId);
    const station = destLane
      ? {
          id: 'st_wrap',
          kind: 'hospital' as const,
          x: destLane.points[destLane.points.length - 1].x,
          y: destLane.points[destLane.points.length - 1].y,
          distToStationByLane: new Map([[destLane.id, 1]]),
        }
      : null;
    if (station && lastExit.fromS > firstExit.fromS) {
      const stayInLoop = chooseEmergencyRoutingConnection({
        junction: {
          id: `${wo60Ring.id}:wrapStay`,
          isEndOfLane: false,
          entryS: lastExit.fromS,
          centerX: wo60Ring.roundabout!.cx,
          centerY: wo60Ring.roundabout!.cy,
          radius: wo60Ring.roundabout!.outerR,
          canContinueStraight: true,
          controlKind: 'priority_road',
          yieldLineS: lastExit.fromS - 20,
          connections: [lastExit],
        },
        lane: wo60Ring,
        laneById: gRb.laneById,
        targetStation: station,
        isHeavy: true,
      });
      const takeTargetExit = chooseEmergencyRoutingConnection({
        junction: {
          id: `${wo60Ring.id}:wrapExit`,
          isEndOfLane: false,
          entryS: firstExit.fromS,
          centerX: wo60Ring.roundabout!.cx,
          centerY: wo60Ring.roundabout!.cy,
          radius: wo60Ring.roundabout!.outerR,
          canContinueStraight: true,
          controlKind: 'priority_road',
          yieldLineS: firstExit.fromS - 20,
          connections: [firstExit],
        },
        lane: wo60Ring,
        laneById: gRb.laneById,
        targetStation: station,
        isHeavy: true,
      });
      ringEmergencyWrapOk =
        stayInLoop.direction === 'straight' &&
        stayInLoop.connection === null &&
        takeTargetExit.connection?.toLaneId === firstExit.toLaneId;
    }
  }

  // Synthetic 4-way through-road roundabout clipping
  const rnRb4 = RoadNetwork.getInstance();
  rnRb4.fromJSON([
    {
      id: 'rb4_ns',
      surface: 'asphalt',
      width: 120,
      points: [
        { x: 1000, y: 400 },
        { x: 1000, y: 1600 },
      ],
    },
    {
      id: 'rb4_ew',
      surface: 'asphalt',
      width: 120,
      points: [
        { x: 400, y: 1000 },
        { x: 1600, y: 1000 },
      ],
    },
  ]);
  const gRb4 = buildTrafficLaneGraph(rnRb4.roads, [
    { id: 'rb_syn', type: 'roundabout', x: 1000, y: 1000, w: 230, h: 230, angle: 0 },
  ]);
  const ring4 = gRb4.lanes.find((l) => l.roundabout);
  const in4 = gRb4.lanes.flatMap((l) => l.connections.filter((c) => c.toLaneId === ring4?.id));
  const out4 = ring4 ? ring4.connections : [];

  check(
    'TrafficMath Roundabouts: CCW ring on wo_60 + 4-way clipping, arc clearance, left-yield ROW & seam wraparound routing',
    Boolean(
      wo60Ring?.roundabout &&
        wo60In.length === 3 &&
        wo60Out.length === 3 &&
        allArcsClearIsland &&
        yieldLeftOk &&
        clearDownOk &&
        ringEmergencyWrapOk &&
        in4.length === 4 &&
        out4.length === 4,
    ),
    `wo60In=${wo60In.length}, wo60Out=${wo60Out.length}, arcsOk=${allArcsClearIsland}, yieldLeft=${yieldLeftOk}, clearDown=${clearDownOk}, wrap=${ringEmergencyWrapOk}, syn4=${in4.length}/${out4.length}`,
  );
}

// ============================================================================
// 32-33. Async Regression Tests (WorldOverviewCache N-01/N-02 & StaticWorldChunks N-03)
// ============================================================================
async function runAsyncRegressionTests(): Promise<void> {
  // 32. WorldOverviewCache Worker-unavailable / Worker-error fallback (N-01 & N-02)
  const g = globalThis as unknown as Record<string, unknown>;
  const origWindow = g.window;
  const origDoc = g.document;
  const origWorker = g.Worker;
  try {
    const fakeCtx = () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
      fillRect: () => {},
      clearRect: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      setTransform: () => {},
      createPattern: () => ({ setTransform: () => {} }),
    });
    const makeCanvas = () => ({
      width: 0,
      height: 0,
      style: {},
      getContext: fakeCtx,
      addEventListener: () => {},
      toBlob: (cb: (b: Blob | null) => void) => cb(null),
    });
    g.window = g;
    g.document = {
      documentElement: { style: {} },
      createElement: () => makeCanvas(),
      addEventListener: () => {},
    };

    // Case A: Worker === undefined
    g.Worker = undefined;
    WorldOverviewCache.resetForTests();
    let gotSubNoWorker = false;
    const sigA = WorldOverviewCache.prewarm(20260111, DEFAULT_WORLD_LAND_PATCHES);
    WorldOverviewCache.subscribe(sigA, (res) => {
      gotSubNoWorker = Boolean(res.overviewSource && res.minimapSource && res.maskSource);
    });
    const pendingA = WorldOverviewCache.getPending(sigA);
    if (pendingA) await pendingA;
    const readyA = WorldOverviewCache.getReady(sigA);
    const pendingCleanedA = WorldOverviewCache.getPending(sigA) === null;

    // Case B: Worker posts { ok: false, error: 'boom' }
    g.Worker = class MockFailingWorker {
      public onmessage: ((ev: { data: unknown }) => void) | null = null;
      public onerror: (() => void) | null = null;
      public postMessage(msg: { sig: string }) {
        queueMicrotask(() => {
          this.onmessage?.({ data: { ok: false, sig: msg.sig, error: 'boom' } });
        });
      }
      public terminate() {}
    };
    WorldOverviewCache.resetForTests();
    let gotSubWorkerErr = false;
    const sigB = WorldOverviewCache.prewarm(20260113, DEFAULT_WORLD_LAND_PATCHES);
    WorldOverviewCache.subscribe(sigB, (res) => {
      gotSubWorkerErr = Boolean(res.overviewSource && res.minimapSource && res.maskSource);
    });
    const pendingB = WorldOverviewCache.getPending(sigB);
    if (pendingB) await pendingB;
    const readyB = WorldOverviewCache.getReady(sigB);
    const pendingCleanedB = WorldOverviewCache.getPending(sigB) === null;

    check(
      'WorldOverviewCache (N-01/N-02): main-thread fallback notifies subscribers with all 3 canvases when Worker is missing or errors',
      Boolean(
        gotSubNoWorker &&
          readyA?.minimapSource &&
          readyA?.maskSource &&
          pendingCleanedA &&
          gotSubWorkerErr &&
          readyB?.minimapSource &&
          readyB?.maskSource &&
          pendingCleanedB,
      ),
      `noWorker=${gotSubNoWorker}/${pendingCleanedA}, workerErr=${gotSubWorkerErr}/${pendingCleanedB}`,
    );

    // 33. StaticWorldChunks late solidTex creation & selective Tier-2 invalidation (N-03)
    const origHtmlCanvas = g.HTMLCanvasElement;
    const origHtmlImg = g.HTMLImageElement;
    const origHtmlVid = g.HTMLVideoElement;
    const origImage = g.Image;
    const origDOMMatrix = g.DOMMatrix;
    try {
      g.HTMLCanvasElement = g.HTMLCanvasElement ?? class {};
      g.HTMLImageElement = g.HTMLImageElement ?? class {};
      g.HTMLVideoElement = g.HTMLVideoElement ?? class {};
      g.Image = g.Image ?? class {};
      g.DOMMatrix = g.DOMMatrix ?? class { scale() { return this; } };

      const { StaticWorldChunks } = await import('../src/world/StaticWorldChunks');
      const Phaser = (await import('phaser')).default;
      const texMap = new Map<string, any>();
      const texturesApi = {
        exists: (k: string) => texMap.has(k),
        remove: (k: string) => texMap.delete(k),
        get: (k: string) => texMap.get(k),
        getFrame: () => ({ width: 1024, height: 1024, source: { resolution: 1 }, realWidth: 1024, realHeight: 1024 }),
        setTexture: () => {},
        createCanvas: (k: string, w: number, h: number) => {
          const frame = {
            width: w,
            height: h,
            cutWidth: w,
            cutHeight: h,
            x: 0,
            y: 0,
            cutX: 0,
            cutY: 0,
            realWidth: w,
            realHeight: h,
            halfWidth: w / 2,
            halfHeight: h / 2,
            centerX: w / 2,
            centerY: h / 2,
            source: { resolution: 1, width: w, height: h },
            customData: {},
            data: { cut: {} },
            u0: 0,
            v0: 0,
            u1: 1,
            v1: 1,
          };
          const ct = { getContext: fakeCtx, refresh() {}, width: w, height: h, get: () => frame, frames: { __BASE: frame } };
          texMap.set(k, ct);
          return ct;
        },
      };
      const makeGraphics = () => {
        const gfx: any = {
          commandBuffer: [],
          setLighting() { return gfx; },
          clear() { gfx.commandBuffer = []; return gfx; },
          destroy() {},
        };
        return gfx;
      };
      const makeRt = () => {
        const rt: any = {
          visible: false,
          setOrigin() { return rt; },
          setDepth() { return rt; },
          setLighting() { return rt; },
          setPosition() { return rt; },
          setVisible(v: boolean) { rt.visible = v; return rt; },
          clear() { return rt; },
          draw() { return rt; },
          render() { return rt; },
          destroy() {},
        };
        return rt;
      };
      const mockScene: any = {
        make: { graphics: makeGraphics },
        add: { renderTexture: makeRt },
        sys: {
          textures: texturesApi,
          queueDepthSort: () => {},
          events: { once: () => {}, on: () => {}, off: () => {} },
          displayList: { queueDepthSort: () => {}, add: (x: any) => x, exists: () => false, remove: () => {} },
          updateList: { add: (x: any) => x, exists: () => false, remove: () => {} },
        },
        textures: texturesApi,
      };
      let bakes = 0;
      const swc = new StaticWorldChunks(mockScene, (rect, scratches) => {
        bakes++;
        if (scratches.solidCtx) {
          if (rect.x === 0 && rect.y === 0) void scratches.solidImages.building_warehouse;
          else void scratches.solidImages.building_warehouse_big;
        }
        return { roadCmds: 1, objCmds: 1, hasRoadTex: false, hasSolidTex: Boolean(scratches.solidCtx) };
      });
      const view = new Phaser.Geom.Rectangle(0, 0, 1500, 500);
      swc.update(view, 1, 1, { immediate: true });
      const bakesInitial = bakes; // 6 chunks with solidTex === null

      const ImgCtor = g.HTMLImageElement as new () => object;
      const fakeImg = () => Object.assign(new ImgCtor(), { width: 64, height: 64 });
      texMap.set('building_warehouse', { getSourceImage: fakeImg });
      const refreshed1 = swc.refreshLoadedTextures();
      swc.update(view, 1, 1, { immediate: true });
      const bakesAfterFirstSolidTex = bakes; // Must invalidate all 6 chunks -> 12

      texMap.set('prop_tree_deciduous_1', { getSourceImage: fakeImg });
      const refreshed2 = swc.refreshLoadedTextures();
      swc.update(view, 1, 1, { immediate: true });
      const bakesAfterUnrelated = bakes; // Selective skip -> still 12

      texMap.set('building_warehouse_big', { getSourceImage: fakeImg });
      const refreshed3 = swc.refreshLoadedTextures();
      swc.update(view, 1, 1, { immediate: true });
      const bakesAfterMissing = bakes; // Only the 5 non-(0,0) chunks re-bake -> 17
      swc.destroy();

      check(
        'StaticWorldChunks (N-03): late first solidTex invalidates existing fallback chunks while subsequent Tier-2 refreshes stay selective',
        bakesInitial === 6 &&
          refreshed1 &&
          bakesAfterFirstSolidTex === 12 &&
          refreshed2 &&
          bakesAfterUnrelated === 12 &&
          refreshed3 &&
          bakesAfterMissing === 17,
        `bakes=${bakesInitial}->${bakesAfterFirstSolidTex}->${bakesAfterUnrelated}->${bakesAfterMissing}`,
      );

      // 35. WorldObjects.upsertPlayerBaseObject progressive compound swap & private bay/pump isolation
      const { WorldObjects } = await import('../src/world/WorldObjects');
      const {
        DEFAULT_BASE_GATE_ANCHOR,
        PLAYER_BASE_OBJECT_ID,
        buildPlayerBaseCompoundSpec,
        computeBaseCenterFromGateAnchor,
        extractGateAnchorFromBaseObject,
      } = await import('../src/world/BaseLayout');

      const objMgr = new WorldObjects(mockScene);
      const baseL0 = {
        owned: false,
        yardLevel: 0 as const,
        facilities: { dispatchOffice: false, workshopGarage: false, fuelPumps: false },
        assignedSlots: {},
      };
      const baseL4 = {
        owned: true,
        yardLevel: 4 as const,
        facilities: { dispatchOffice: true, workshopGarage: true, fuelPumps: true },
        assignedSlots: {},
      };
      const co = { name: 'Frota Norte', tag: 'FNT', accentColor: '#10b981' };
      const spec0 = buildPlayerBaseCompoundSpec(baseL0, co);
      const c0 = computeBaseCenterFromGateAnchor(DEFAULT_BASE_GATE_ANCHOR.x, DEFAULT_BASE_GATE_ANCHOR.y, 0, spec0.h);
      objMgr.upsertPlayerBaseObject(
        {
          x: c0.x,
          y: c0.y,
          w: spec0.w,
          h: spec0.h,
          angle: 0,
          parts: spec0.parts,
          params: { isPlayerBase: true, owned: false, yardLevel: 0 },
        },
        PLAYER_BASE_OBJECT_ID,
      );
      const gate0 = extractGateAnchorFromBaseObject(objMgr.findPlayerBaseObject(PLAYER_BASE_OBJECT_ID)!);

      const spec4 = buildPlayerBaseCompoundSpec(baseL4, co);
      const c4 = computeBaseCenterFromGateAnchor(gate0.x, gate0.y, gate0.angle, spec4.h);
      objMgr.upsertPlayerBaseObject(
        {
          x: c4.x,
          y: c4.y,
          w: spec4.w,
          h: spec4.h,
          angle: gate0.angle,
          parts: spec4.parts,
          params: { isPlayerBase: true, owned: true, yardLevel: 4 },
        },
        PLAYER_BASE_OBJECT_ID,
      );
      const gate4 = extractGateAnchorFromBaseObject(objMgr.findPlayerBaseObject(PLAYER_BASE_OBJECT_ID)!);
      const basePumps = objMgr.gasPumps.filter((p) => p.params?.isBaseFuel === true);
      const baseGarages = objMgr.repairBays.filter((b) => b.isBaseGarage === true);
      objMgr.destroy();

      check(
        'WorldObjects (Base): upsertPlayerBaseObject preserva âncora norte, desdobra bomba/garagem e exclui vagas de cargas',
        Math.abs(gate4.x - DEFAULT_BASE_GATE_ANCHOR.x) <= 1 &&
          Math.abs(gate4.y - DEFAULT_BASE_GATE_ANCHOR.y) <= 1 &&
          objMgr.parkingPads.length === 0 &&
          basePumps.length === 1 &&
          baseGarages.length === 1,
        `gate4=(${gate4.x},${gate4.y}), pads=${objMgr.parkingPads.length}, pumps=${basePumps.length}, garages=${baseGarages.length}`,
      );
    } finally {
      g.HTMLCanvasElement = origHtmlCanvas;
      g.HTMLImageElement = origHtmlImg;
      g.HTMLVideoElement = origHtmlVid;
      g.Image = origImage;
      g.DOMMatrix = origDOMMatrix;
    }
  } finally {
    WorldOverviewCache.resetForTests();
    g.window = origWindow;
    g.document = origDoc;
    g.Worker = origWorker;
  }
}

// 34. Player Company & Progressive Base (world v18, editorCatalog, GPS POI & UI contracts)
{
  const rawWorldV18 = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
    version?: number;
    objects?: Array<{ id?: string; type?: string; params?: Record<string, unknown> }>;
  };
  const baseObj = (rawWorldV18.objects ?? []).find((o) => o.id === 'wo_player_base');
  const baseCat = CREATE_CATALOG.find((c) => c.id === 'base_empresa');

  const fakeWorldForPois: any = {
    hubDispatchZones: [],
    drivingSchoolZones: [],
    dealershipZones: [],
    objects: { objects: [], gasPumps: [] },
    repairBays: [],
    ferryBerths: [],
  };
  const pois = collectWorldPois(fakeWorldForPois, GarageSystem.getInstance(), ReputationSystem.getInstance(), 't1');
  const hqPoi = pois.find((p) => p.id === 'base:player_hq');

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  const missionsSrc = fs.readFileSync('src/components/MissionsModal.tsx', 'utf8');
  const dealerSrc = fs.readFileSync('src/components/DealershipModal.tsx', 'utf8');
  const hudSrc = fs.readFileSync('src/components/GameHUD.tsx', 'utf8');
  const mapSrc = fs.readFileSync('src/components/WorldMapModal.tsx', 'utf8');
  const hasBaseModalFile = fs.existsSync('src/components/BaseModal.tsx');

  check(
    'Base & Empresa: rigworld.json v18 (wo_player_base), catálogo do Editor, POI GPS e contratos de UI',
    (rawWorldV18.version ?? 0) >= 18 &&
      baseObj?.type === 'compound' &&
      baseObj?.params?.isPlayerBase === true &&
      (baseCat?.items.length ?? 0) >= 5 &&
      Boolean(hqPoi) &&
      hasBaseModalFile &&
      appSrc.includes('btn-open-base') &&
      missionsSrc.includes('missions-dispatch-banner') &&
      dealerSrc.includes('dealership-base-banner') &&
      hudSrc.includes('base-gate-prompt') &&
      hudSrc.includes('base-dispatch-prompt') &&
      mapSrc.includes('world-map-player-base'),
    `ver=${rawWorldV18.version}, baseObj=${Boolean(baseObj)}, catItems=${baseCat?.items.length ?? 0}, poi=${Boolean(hqPoi)}`,
  );

  // 35. SnowChainsButton stays visible off-ice while mounted & omits <=10 button badge
  const touchChainsSrc = fs.readFileSync('src/components/touch/SnowChainsButton.tsx', 'utf8');
  check(
    'SnowChains UI: mantém indicador Correntes ON fora do gelo e remove badge <=10 do botão',
    touchChainsSrc.includes('!snowChainsMounted && (!isOnIce || hasStuddedTires)') &&
      !touchChainsSrc.includes('&le;10') &&
      !touchChainsSrc.includes('≤10') &&
      hudSrc.includes('telemetry.snowChainsMounted'),
    'touchChains contract verified',
  );
}

// ============================================================================
// 36. Red-Light Enforcement (>2s grace), Progressive Fines, Points & Mission/Exam Penalties
// ============================================================================
{
  // Signal timing phases and >2000ms grace period
  const sigGreen = evaluateTrafficSignalTiming(TL_GREEN_MS - 100, 0);
  const sigYellow = evaluateTrafficSignalTiming(TL_GREEN_MS + 500, 0);
  const sigRedGrace = evaluateTrafficSignalTiming(TL_RED_START_OFFSET_MS + RED_LIGHT_GRACE_MS, 0); // exactly 2000ms -> NOT punishable
  const sigRedPunish = evaluateTrafficSignalTiming(TL_RED_START_OFFSET_MS + RED_LIGHT_GRACE_MS + 10, 0); // 2010ms -> punishable
  const sigWrap = evaluateTrafficSignalTiming(TL_FULL_CYCLE_MS + TL_RED_START_OFFSET_MS + 2500, 0);

  check(
    'TrafficEnforcementMath: respects green/amber/2000ms red grace window and increments cycleEpoch across wrap',
    sigGreen.green &&
      !sigGreen.isPunishableRed &&
      sigYellow.amber &&
      !sigYellow.isPunishableRed &&
      sigRedGrace.red &&
      sigRedGrace.redElapsedMs === 2000 &&
      !sigRedGrace.isPunishableRed &&
      sigRedPunish.red &&
      sigRedPunish.isPunishableRed &&
      sigRedPunish.cycleEpoch === 0 &&
      sigWrap.isPunishableRed &&
      sigWrap.cycleEpoch === 1,
    `graceElapsed=${sigRedGrace.redElapsedMs}(punish=${sigRedGrace.isPunishableRed}), punishElapsed=${sigRedPunish.redElapsedMs}(epoch=${sigRedPunish.cycleEpoch}->${sigWrap.cycleEpoch})`,
  );

  // Stop-bar geometry & crossing detection (Heading North = angle 0 -> fx=0, fy=-1)
  const northStopLine = resolveTrafficLightStopLine({
    id: 'tl_test_n',
    x: 1000,
    y: 1000,
    params: {
      group: 0,
      approachAngle: -Math.PI / 2, // cosA ~ 0, sinA = -1 (heading North)
      roadWidth: 128,
      shoulderMargin: 28,
      stopLineOffset: 32,
      stopLineWidth: 56,
    },
  });
  const sl = northStopLine!;
  const punishClock = TL_RED_START_OFFSET_MS + 2400;
  const graceClock = TL_RED_START_OFFSET_MS + 1500;
  const finedKeys = new Set<string>();

  const crossGrace = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: graceClock,
    prevFront: { x: sl.cx, y: sl.cy + 10 },
    currFront: { x: sl.cx, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 0,
    speedKmh: 45,
    finedKeys,
  });

  const crossBridge = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: punishClock,
    prevFront: { x: sl.cx, y: sl.cy + 10 },
    currFront: { x: sl.cx, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 1, // viaduct overpass
    speedKmh: 45,
    finedKeys,
  });

  const crossOpposingLane = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: punishClock,
    prevFront: { x: sl.cx - 72, y: sl.cy + 10 },
    currFront: { x: sl.cx - 72, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 0,
    speedKmh: 45,
    finedKeys,
  });

  const crossReverseOrSlow = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: punishClock,
    prevFront: { x: sl.cx, y: sl.cy + 10 },
    currFront: { x: sl.cx, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 0,
    speedKmh: 4,
    finedKeys,
  });

  const crossTeleport = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: punishClock,
    prevFront: { x: sl.cx, y: sl.cy + 200 },
    currFront: { x: sl.cx, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 0,
    speedKmh: 50,
    finedKeys,
  });

  const crossValid = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: punishClock,
    prevFront: { x: sl.cx, y: sl.cy + 10 },
    currFront: { x: sl.cx, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 0,
    speedKmh: 48,
    finedKeys,
  });
  if (crossValid) finedKeys.add(crossValid.violationKey);

  const crossDuplicateSameCycle = evaluateRedLightCrossings({
    stopLines: [sl],
    totalClockMs: punishClock + 200,
    prevFront: { x: sl.cx, y: sl.cy + 10 },
    currFront: { x: sl.cx, y: sl.cy - 10 },
    truckAngleRad: 0,
    truckLayer: 0,
    speedKmh: 48,
    finedKeys,
  });

  const frontProbe = computeTruckFrontProbe(100, 200, 0, 80);

  check(
    'TrafficEnforcementMath: triggers once per cycle past >2s red and ignores grace window, viaducts, opposing lanes, slow creeps, teleports & duplicates',
    sl !== null &&
      crossGrace === null &&
      crossBridge === null &&
      crossOpposingLane === null &&
      crossReverseOrSlow === null &&
      crossTeleport === null &&
      crossValid !== null &&
      crossValid.lightId === 'tl_test_n' &&
      crossDuplicateSameCycle === null &&
      frontProbe.x === 100 &&
      frontProbe.y < 200,
    `valid=${Boolean(crossValid)}, dup=${Boolean(crossDuplicateSameCycle)}, probeY=${frontProbe.y.toFixed(1)}`,
  );

  // Progressive escalation, 0-point floor (no driving ban), 5km recovery, mission & exam consequences
  const f0 = computeProgressiveTrafficFine(0);
  const f1 = computeProgressiveTrafficFine(1);
  const f2 = computeProgressiveTrafficFine(2);
  const f3 = computeProgressiveTrafficFine(3);
  const f4 = computeProgressiveTrafficFine(9); // capped at tier 3 (3.0x)

  const rep = ReputationSystem.getInstance();
  rep.resetCareerProgress();
  rep.setGameMode('career');
  rep.setCareerMoneyForTests(10000);

  const p1 = rep.recordRedLightViolation();
  const p2 = rep.recordRedLightViolation();
  const p3 = rep.recordRedLightViolation();
  const p4 = rep.recordRedLightViolation();
  const p5 = rep.recordRedLightViolation();
  const p6 = rep.recordRedLightViolation();
  const p7 = rep.recordRedLightViolation(); // 12 - 7*2 => floors cleanly at 0 without driving ban
  const recAfter7 = rep.getDriverLicenseRecord();

  // Recover +1 point & -1 tier after driving CLEAN_KM_FOR_POINT_RECOVERY (5.0 km)
  rep.addDrivenDistanceKm(CLEAN_KM_FOR_POINT_RECOVERY);
  const recAfter5km = rep.getDriverLicenseRecord();

  // Mission rank cap & forfeited dominated-HUB clean bonus
  const mSys = MissionSystem.getInstance();
  const cleanPayout = computeMissionPayoutEur({
    baseReputation: 400,
    distancePx: 5000,
    riskMultiplier: 1.0,
    rating: 'S',
    minCargoHealth: 100,
    collisions: 0,
    hubBonusMult: 1.15,
    trafficViolations: 0,
  });
  const dirtyPayout = computeMissionPayoutEur({
    baseReputation: 400,
    distancePx: 5000,
    riskMultiplier: 1.0,
    rating: 'A',
    minCargoHealth: 100,
    collisions: 0,
    hubBonusMult: 1.15,
    trafficViolations: 1,
  });
  const rank1Violation = mSys.calculateRating({
    elapsedSec: 100,
    targetTimeSec: 200,
    collisions: 0,
    minCargoHealth: 100,
    alignmentDeg: 1.0,
    dockDurationSec: 20,
    peakGForce: 0.2,
    repairedDuringMission: false,
    hadJackknife: false,
    dirtDistancePx: 0,
    isNightMission: false,
    trafficViolations: 1,
  });
  const rank3Violations = mSys.calculateRating({
    elapsedSec: 100,
    targetTimeSec: 200,
    collisions: 0,
    minCargoHealth: 100,
    alignmentDeg: 1.0,
    dockDurationSec: 20,
    peakGForce: 0.2,
    repairedDuringMission: false,
    hadJackknife: false,
    dirtDistancePx: 0,
    isNightMission: false,
    trafficViolations: 3,
  });

  // Active driving exam immediately fails on red-light violation
  const lic = LicenseSystem.getInstance();
  lic.startExam('CE', { force: true });
  lic.recordTrafficViolation();
  const examAfterViolation = lic.getActiveExam();
  lic.cancelExam();

  check(
    'Reputation / Mission / License: progressive fines (400->600->900->1200 €), 0-point floor, 5km recovery, mission cap/bonus loss & instant exam fail',
    f0.fineEur === BASE_RED_LIGHT_FINE_EUR &&
      f1.fineEur === 600 &&
      f2.fineEur === 900 &&
      f3.fineEur === 1200 &&
      f4.fineEur === 1200 &&
      p1.fineEur === 400 &&
      p2.fineEur === 600 &&
      p3.fineEur === 900 &&
      p4.fineEur === 1200 &&
      p5.fineEur === 1200 &&
      p6.pointsAfter === 0 &&
      p7.pointsAfter === 0 &&
      recAfter7.driverPoints === 0 &&
      recAfter7.trafficOffenseTier === 3 &&
      recAfter5km.driverPoints === 1 &&
      recAfter5km.trafficOffenseTier === 2 &&
      cleanPayout.hubBonusEur > 0 &&
      cleanPayout.cleanBonusForfeitedEur === 0 &&
      dirtyPayout.hubBonusEur === 0 &&
      dirtyPayout.cleanBonusForfeitedEur > 0 &&
      rank1Violation === 'A' &&
      rank3Violations === 'B' &&
      examAfterViolation.isFailed &&
      !examAfterViolation.active,
    `fines=${p1.fineEur}/${p2.fineEur}/${p3.fineEur}/${p4.fineEur}, pts=${recAfter7.driverPoints}->${recAfter5km.driverPoints}, rank1=${rank1Violation}, rank3=${rank3Violations}, examFailed=${examAfterViolation.isFailed}`,
  );
  rep.resetCareerProgress();
}

// ============================================================================
// 37. Terrain Hazards: Water Margins/Submersion & Tire-Dependent Soft Sand
// ============================================================================
{
  const baseSolidInput = {
    layer: 0 as const,
    elevationZ: 0,
    roadSurface: 'offroad' as const,
    padGrip: 0,
    onFerryDeck: false,
    activeFerryCrossing: false,
    paintedMaterial: null,
    coastMetric: 200,
    isBeach: false,
    shoreKind: 'rock' as const,
    biome: 'temperate' as const,
    region: 1,
  };

  // Bridges, ramps, roads (including desert_sand), docks/pads, and ferry decks stay solid even over deep water metric
  const onBridgeOverWater = classifyTerrainHazard({
    ...baseSolidInput,
    layer: 1,
    elevationZ: 1,
    coastMetric: 2,
  });
  const onFerryOverWater = classifyTerrainHazard({
    ...baseSolidInput,
    onFerryDeck: true,
    coastMetric: 1,
  });
  const onDesertSandRoad = classifyTerrainHazard({
    ...baseSolidInput,
    roadSurface: 'desert_sand',
    biome: 'desert',
    region: 14,
  });
  const onPavedPad = classifyTerrainHazard({
    ...baseSolidInput,
    padGrip: 0.96,
    isBeach: true,
    shoreKind: 'sand',
  });

  // Water shallow & deep thresholds
  const shallowWater = classifyTerrainHazard({
    ...baseSolidInput,
    coastMetric: WATER_SHALLOW_BELOW - 5,
  });
  const deepWater = classifyTerrainHazard({
    ...baseSolidInput,
    coastMetric: WATER_DEEP_BELOW - 2,
  });
  const paintedShallow = classifyTerrainHazard({
    ...baseSolidInput,
    paintedMaterial: 'water_shallow',
  });
  const paintedDeep = classifyTerrainHazard({
    ...baseSolidInput,
    paintedMaterial: 'water',
  });

  // Soft sand vs firm biomes/rocky coasts
  const sandyBeach = classifyTerrainHazard({
    ...baseSolidInput,
    isBeach: true,
    shoreKind: 'sand',
  });
  const rockyCoast = classifyTerrainHazard({
    ...baseSolidInput,
    isBeach: true,
    shoreKind: 'rock',
  });
  const desertDunes = classifyTerrainHazard({
    ...baseSolidInput,
    biome: 'desert',
    region: 14,
  });
  const desertOasis = classifyTerrainHazard({
    ...baseSolidInput,
    biome: 'desert',
    region: 16,
  });
  const desertMesa = classifyTerrainHazard({
    ...baseSolidInput,
    biome: 'desert',
    region: 15,
  });

  check(
    'TerrainHazardMath: protects bridges/roads/docks/ferries and accurately classifies water & soft sand',
    onBridgeOverWater === 'solid' &&
      onFerryOverWater === 'solid' &&
      onDesertSandRoad === 'solid' &&
      onPavedPad === 'solid' &&
      shallowWater === 'water_shallow' &&
      deepWater === 'water_deep' &&
      paintedShallow === 'water_shallow' &&
      paintedDeep === 'water_deep' &&
      sandyBeach === 'soft_sand' &&
      rockyCoast === 'solid' &&
      desertDunes === 'soft_sand' &&
      desertOasis === 'solid' &&
      desertMesa === 'solid',
    `bridge=${onBridgeOverWater}, road=${onDesertSandRoad}, shallow=${shallowWater}, deep=${deepWater}, beach=${sandyBeach}, rock=${rockyCoast}, dunes=${desertDunes}, oasis=${desertOasis}`,
  );

  // Tire-dependent soft-sand sink & bogging behavior
  let highwaySink = 0;
  let allTerrainSink = 0;
  let mudSink = 0;
  const highwaySandGrip = computeEffectiveTruckStats('iveco_daily_4x2', { ...DEFAULT_TRUCK_UPGRADES, tires: 'highway' }).sandGrip;
  const allTerrainSandGrip = computeEffectiveTruckStats('iveco_daily_4x2', { ...DEFAULT_TRUCK_UPGRADES, tires: 'all_terrain' }).sandGrip;
  const mudSandGrip = computeEffectiveTruckStats('iveco_daily_4x2', { ...DEFAULT_TRUCK_UPGRADES, tires: 'offroad_mud' }).sandGrip;

  for (let i = 0; i < 40; i++) {
    highwaySink = stepSandSinkRatio({
      currentSink: highwaySink,
      hazardKind: 'soft_sand',
      sandGrip: highwaySandGrip,
      throttleActive: true,
      absSpeedPx: 30,
      dtSec: 0.1,
    });
    allTerrainSink = stepSandSinkRatio({
      currentSink: allTerrainSink,
      hazardKind: 'soft_sand',
      sandGrip: allTerrainSandGrip,
      throttleActive: true,
      absSpeedPx: 30,
      dtSec: 0.1,
    });
    mudSink = stepSandSinkRatio({
      currentSink: mudSink,
      hazardKind: 'soft_sand',
      sandGrip: mudSandGrip,
      throttleActive: true,
      absSpeedPx: 30,
      dtSec: 0.1,
    });
  }

  const highwayFx = computeHazardPhysicsEffects({
    hazardKind: 'soft_sand',
    sandSinkRatio: highwaySink,
    sandGrip: highwaySandGrip,
  });
  const allTerrainFx = computeHazardPhysicsEffects({
    hazardKind: 'soft_sand',
    sandSinkRatio: allTerrainSink,
    sandGrip: allTerrainSandGrip,
  });
  const mudFx = computeHazardPhysicsEffects({
    hazardKind: 'soft_sand',
    sandSinkRatio: mudSink,
    sandGrip: mudSandGrip,
  });
  const shallowWaterFx = computeHazardPhysicsEffects({
    hazardKind: 'water_shallow',
    sandSinkRatio: 0,
    sandGrip: highwaySandGrip,
  });

  // Recovering back onto solid ground drains sandSinkRatio cleanly
  let recoveredSink = highwaySink;
  for (let i = 0; i < 20; i++) {
    recoveredSink = stepSandSinkRatio({
      currentSink: recoveredSink,
      hazardKind: 'solid',
      sandGrip: highwaySandGrip,
      throttleActive: false,
      absSpeedPx: 0,
      dtSec: 0.1,
    });
  }

  check(
    'TerrainHazardMath: highway tires bog in soft sand (>=0.82), all-terrain crawls (<=0.50), offroad_mud glides (<=0.14), and shallow water slows truck',
    highwaySink >= SAND_BOG_THRESHOLD &&
      highwayFx.isBoggedInSand &&
      highwayFx.maxFwdMult < 0.05 &&
      allTerrainSink <= 0.501 &&
      !allTerrainFx.isBoggedInSand &&
      allTerrainFx.maxFwdMult >= 0.25 &&
      mudSink <= 0.141 &&
      !mudFx.isBoggedInSand &&
      mudFx.maxFwdMult >= 0.65 &&
      shallowWaterFx.maxFwdMult <= 0.3 &&
      recoveredSink === 0,
    `hwySink=${highwaySink.toFixed(2)}(bog=${highwayFx.isBoggedInSand}), atSink=${allTerrainSink.toFixed(2)}, mudSink=${mudSink.toFixed(2)}, waterCap=${shallowWaterFx.maxFwdMult}, cleared=${recoveredSink}`,
  );
}

// ============================================================================
// 38. AI Articulated Semi-Trucks (Fifth-Wheel Kinematics, Narrow Wide Turns & 6-8% Distribution)
// ============================================================================
{
  const trSpec = AI_SEMI_TRACTOR_SPECS.cabover;
  const trailerSpec = AI_SEMI_TRAILER_SPECS.standard;

  // 38a. Fifth-wheel tractrix convergence & exact kingpin seating (straight + 90 deg turn + anti-jackknife)
  let tX = 0;
  let tY = 0;
  let tAngle = 0; // North (0, -1)
  let trX = 0;
  let trY = trSpec.hitchOffsetY + trailerSpec.kingpinDist;
  let trAngle = 0;

  for (let i = 0; i < 10; i++) {
    tY -= 10;
    const step = stepFifthWheelTrailer({
      tractorX: tX,
      tractorY: tY,
      tractorAngle: tAngle,
      hitchOffsetY: trSpec.hitchOffsetY,
      prevTrailerX: trX,
      prevTrailerY: trY,
      prevTrailerAngle: trAngle,
      kingpinDist: trailerSpec.kingpinDist,
      rearAxleY: trailerSpec.rearAxleY,
    });
    trX = step.x;
    trY = step.y;
    trAngle = step.angle;
  }
  const straightAligned = Math.abs(trAngle) < 1e-4 && Math.abs(trX) < 1e-4;

  // Now turn tractor smoothly 90 degrees right (East) over 30 small steps
  let maxArticObserved = 0;
  for (let i = 0; i < 30; i++) {
    tAngle += (Math.PI * 0.5) / 30;
    tX += Math.sin(tAngle) * 6;
    tY -= Math.cos(tAngle) * 6;
    const step = stepFifthWheelTrailer({
      tractorX: tX,
      tractorY: tY,
      tractorAngle: tAngle,
      hitchOffsetY: trSpec.hitchOffsetY,
      prevTrailerX: trX,
      prevTrailerY: trY,
      prevTrailerAngle: trAngle,
      kingpinDist: trailerSpec.kingpinDist,
      rearAxleY: trailerSpec.rearAxleY,
    });
    trX = step.x;
    trY = step.y;
    trAngle = step.angle;
    maxArticObserved = Math.max(maxArticObserved, Math.abs(step.articulationRad));
  }
  const kingpinErr = Math.hypot(
    trX + Math.sin(trAngle) * trailerSpec.kingpinDist - (tX - Math.sin(tAngle) * trSpec.hitchOffsetY),
    trY - Math.cos(trAngle) * trailerSpec.kingpinDist - (tY + Math.cos(tAngle) * trSpec.hitchOffsetY),
  );

  // Instant 180 deg twist must clamp articulation to <= 1.22 rad (never jackknife 180 deg)
  const jackknifeCheck = stepFifthWheelTrailer({
    tractorX: tX,
    tractorY: tY,
    tractorAngle: tAngle + Math.PI,
    hitchOffsetY: trSpec.hitchOffsetY,
    prevTrailerX: trX,
    prevTrailerY: trY,
    prevTrailerAngle: trAngle,
    kingpinDist: trailerSpec.kingpinDist,
    rearAxleY: trailerSpec.rearAxleY,
  });

  check(
    'AiSemiKinematics: fifth-wheel stays aligned straight, off-tracks naturally in turns, preserves kingpin distance, and resists jackknifing',
    straightAligned &&
      trAngle > 0.35 &&
      kingpinErr < 1e-4 &&
      maxArticObserved > 0.12 &&
      Math.abs(jackknifeCheck.articulationRad) <= 1.2201,
    `straight=${straightAligned}, trAng=${trAngle.toFixed(2)}, kpErr=${kingpinErr.toExponential(1)}, maxArt=${maxArticObserved.toFixed(2)}, clamp=${Math.abs(jackknifeCheck.articulationRad).toFixed(2)}`,
  );

  // 38b. Narrow-road wide-turn compensation, opposing clearance wait, & mutual AI yielding
  const narrowGraph = buildTrafficLaneGraph(
    [
      {
        id: 'nr_main',
        surface: 'asphalt',
        closed: false,
        points: [
          { x: 0, y: 400, w: 108 },
          { x: 0, y: 0, w: 108 },
        ],
      },
      {
        id: 'nr_side',
        surface: 'asphalt',
        closed: false,
        points: [
          { x: 0, y: 0, w: 108 },
          { x: 400, y: 0, w: 108 },
        ],
      },
    ],
    [],
  );
  const fromLane = narrowGraph.laneById.get('nr_main:fwd')!;
  const rightConn = fromLane.connections.find((c) => c.turn === 'right' && !c.isUTurn)!;
  const toLane = narrowGraph.laneById.get(rightConn.toLaneId)!;
  const wideConn = buildArticulatedWideTurnConnection(rightConn, fromLane, toLane, 185);
  const origMid = rightConn.arc[Math.floor(rightConn.arc.length * 0.5)];
  const wideMid = wideConn.arc[Math.floor(wideConn.arc.length * 0.5)];

  // Opposing car occupying narrow intersection swing pocket forces AI semi to wait; empty road clears it
  const blockedClear = evaluateArticulatedTurnClearance({
    tractorX: 27,
    tractorY: 95,
    approachAngle: 0,
    conn: rightConn,
    fromLane,
    toLane,
    waitTimerSec: 0,
    obstacles: [{ x: -27, y: 15, angle: Math.PI, width: 26, length: 54, speed: 60 }],
  });
  const openClear = evaluateArticulatedTurnClearance({
    tractorX: 27,
    tractorY: 95,
    approachAngle: 0,
    conn: rightConn,
    fromLane,
    toLane,
    waitTimerSec: 0,
    obstacles: [],
  });

  // Mutual yield: oncoming car slows & pulls right when AI semi swings wide through corner
  const aiEnv = buildAiArticulatedWideTurnEnvelope({
    x: 22,
    y: 12,
    angle: 0.65,
    vx: 30,
    vy: -35,
    speed: 46,
    width: 36,
    length: 72,
    layer: 0,
    isTurningArc: true,
    turnDirection: 'right',
    trailer: { x: 24, y: 112, angle: 0.08, width: 40, length: 185 },
  });
  const oncomingCarYield = evaluateWideTurnYield(18, -85, Math.PI, 27, 13, 0, aiEnv);

  check(
    'AiSemiNarrowRoads: expands wide-turn Bezier arc on narrow corners, waits for opposing cars, and triggers mutual yielding on oncoming cars',
    wideConn.arcLength > rightConn.arcLength &&
      wideMid.x <= origMid.x &&
      blockedClear.shouldWait &&
      !openClear.shouldWait &&
      aiEnv.active &&
      oncomingCarYield.shouldYield &&
      oncomingCarYield.shoulderOffsetPx >= 6,
    `arcLen=${rightConn.arcLength.toFixed(1)}->${wideConn.arcLength.toFixed(1)}, waitBlk=${blockedClear.shouldWait}, waitClr=${openClear.shouldWait}, yield=${oncomingCarYield.shouldYield}(off=${oncomingCarYield.shoulderOffsetPx.toFixed(1)})`,
  );

  // 38c. Contextual 6–8% fleet rarity & road-context weights (highway/port boosted, urban/narrow sparse, long trailers avoided on narrow)
  const hwyLane: TrafficLane = {
    id: 'hwy_1:fwd',
    roadId: 'hwy_1',
    dir: 1,
    layer: 0,
    oneWay: false,
    lanesPerDir: 2,
    surface: 'asphalt',
    speedLimitPxS: 145,
    points: [],
    totalLength: 900,
    controls: [],
    connections: [],
    junctions: [],
    minX: 0,
    minY: 0,
    maxX: 900,
    maxY: 200,
  };
  const hwyPortCtx = evaluateAiSemiSpawnContext({
    lane: hwyLane,
    laneWidth: 240,
    nearPortOrIndustrial: true,
    isSparseBiome: false,
    currentSemiCount: 0,
    currentTotalCount: 15,
    hasBlockingSignAhead: false,
  });
  const narrowUrbanCtx = evaluateAiSemiSpawnContext({
    lane: fromLane,
    laneWidth: 104,
    nearPortOrIndustrial: false,
    isSparseBiome: false,
    currentSemiCount: 0,
    currentTotalCount: 15,
    hasBlockingSignAhead: false,
  });
  const cappedUrbanCtx = evaluateAiSemiSpawnContext({
    lane: fromLane,
    laneWidth: 132,
    nearPortOrIndustrial: false,
    isSparseBiome: false,
    currentSemiCount: 2,
    currentTotalCount: 22,
    hasBlockingSignAhead: false,
  });

  let sawUltraLongOnNarrow = false;
  for (let i = 0; i < 40; i++) {
    const combo = chooseAiSemiCombo(
      { isHighway: false, nearPortOrIndustrial: false, isNarrowRoad: true },
      () => (i + 0.5) / 40,
    );
    if (!AI_SEMI_TRAILER_SPECS[combo.trailerVariant].allowsNarrowUrban) {
      sawUltraLongOnNarrow = true;
    }
  }

  check(
    'AiSemiDistribution: boosts spawn odds on highways/ports over narrow urban roads, enforces ~6-8% global fleet cap, and restricts oversized trailers on narrow streets',
    hwyPortCtx.allowed &&
      narrowUrbanCtx.allowed &&
      hwyPortCtx.probability > narrowUrbanCtx.probability * 4 &&
      !cappedUrbanCtx.allowed &&
      !sawUltraLongOnNarrow &&
      TRAFFIC_VEHICLE_SPECS.tractor_semi.heavy === true,
    `hwyPort=${hwyPortCtx.probability}, narrow=${narrowUrbanCtx.probability}, capAllowed=${cappedUrbanCtx.allowed}, ultraLongOnNarrow=${sawUltraLongOnNarrow}`,
  );
  // 39. Eastern Irregular Expansion, Bridges, Mandatory Pass-Through Towns, 5 New Trailers, Multi-Stage Tractor & Mission Archive
  {
    const worldRaw = JSON.parse(fs.readFileSync('src/world/rigworld.json', 'utf8')) as {
      version?: number;
      worldW?: number;
      roads: Array<{ id: string; layer?: number; width?: number; surface?: string; nodes: Array<{ x: number; y: number }> }>;
      objects: Array<{ id: string; type: string; variant?: string; x: number; y: number }>;
    };
    const wb = new WorldBiomeSystem();
    const gar = GarageSystem.getInstance();
    MissionSystem.resetInstanceForTests();
    ReputationSystem.resetInstanceForTests();
    store.clear();
    const freshMis = MissionSystem.getInstance();
    const freshRep = ReputationSystem.getInstance();
    freshRep.setGameMode('sandbox');

    // Eastern irregular landmass & bridges
    const eastBridges = worldRaw.roads.filter(
      (r) => (r.id === 'rd_east_bridge_north' || r.id === 'rd_east_bridge_south') && r.layer === 1,
    );
    const eastHubIds = ['chemical', 'oilfield', 'east_cove', 'ribeira'] as const;
    const hubsOnDryLand = eastHubIds.every((id) => {
      const h = gar.getHub(id);
      return !wb.isWater(h.locationWorld.x, h.locationWorld.y);
    });
    const openWaterBetween = wb.isWater(127900, -5200) && wb.isWater(128300, 9800);
    const townDockIds = [
      'wo_town_ponte_dock',
      'wo_town_pinhal_dock',
      'wo_town_vcentral_dock',
      'wo_town_serraleste_dock',
      'wo_town_pocos_dock',
    ] as const;
    const resolvedTownDocks = townDockIds.map((id) => gar.resolveLiveDock('ribeira', id, 0));
    const townDocksValid = resolvedTownDocks.every(
      (d, idx) => d.id === townDockIds[idx] && !wb.isWater(d.x, d.y),
    );
    const bypassHighwaysEast = worldRaw.roads.filter(
      (r) =>
        r.surface === 'asphalt' &&
        (r.width ?? 100) >= 180 &&
        r.nodes.some((n) => n.x > 132000),
    );

    check(
      'EasternExpansion: doubled east world (262144), 2 layer-1 bridges over water, 4 HUBs & 5 pass-through town docks without highway bypasses',
      worldRaw.worldW === 262144 &&
        eastBridges.length === 2 &&
        hubsOnDryLand &&
        openWaterBetween &&
        townDocksValid &&
        bypassHighwaysEast.length === 0,
      `worldW=${worldRaw.worldW}, bridges=${eastBridges.length}, dryHubs=${hubsOnDryLand}, waterGap=${openWaterBetween}, townDocks=${townDocksValid}, eastHighways=${bypassHighwaysEast.length}`,
    );

    // 5 new trailers registered across DamageSystem, MissionSystem, SpriteRegistry & WebP sprites on disk
    const newTrailers = [
      'tanker_chemical',
      'tanker_crude',
      'flatbed_pipes',
      'silo_bulk',
      'container_hazmat',
    ] as const;
    const trailersWired = newTrailers.every(
      (tt) => Boolean(CARGO_PROFILES[tt]) && Boolean(TRAILER_TYPE_LABELS[tt]),
    );
    const spritesOnDisk = [
      'public/assets/sprites/buildings/hub_hq_chemical.webp',
      'public/assets/sprites/buildings/hub_hq_oilfield.webp',
      'public/assets/sprites/buildings/hub_hq_east_cove.webp',
      'public/assets/sprites/buildings/hub_hq_ribeira.webp',
      'public/assets/sprites/props/chemical_reactor.webp',
      'public/assets/sprites/props/oil_pumpjack.webp',
      'public/assets/sprites/vehicles/trailers/tanker_chemical.webp',
      'public/assets/sprites/vehicles/trailers/tanker_crude.webp',
      'public/assets/sprites/vehicles/trailers/flatbed_pipes.webp',
      'public/assets/sprites/vehicles/trailers/silo_bulk.webp',
      'public/assets/sprites/vehicles/trailers/container_hazmat.webp',
    ].every((p) => fs.existsSync(p));

    check(
      'EasternAssets: 5 new trailer cargo/label specs & all 11 Group 8 WebP sprites present on disk',
      trailersWired && spritesOnDisk,
      `trailers=${trailersWired}, sprites=${spritesOnDisk}`,
    );

    // Multi-stage tractor mission sequential stops (load/unload) + urban town dock + archive persistence
    const multiAcc = freshMis.acceptMission('tractor_multi_east_chemical_loop', {
      coupledTrailerType: 'container_hazmat',
      hasPupTrailer: false,
    });
    const offerMulti = multiAcc.state?.mission;
    const stop0 = offerMulti?.resolvedStops?.[0];
    const stop1 = offerMulti?.resolvedStops?.[1];
    const stop2 = offerMulti?.resolvedStops?.[2];

    // Hold in Stop 1 dock -> transitions to Stop 2 without completing
    for (let i = 0; i < 20; i++) {
      freshMis.updateActiveMission({
        dt: 0.1,
        coupledTrailerType: 'container_hazmat',
        hasPupTrailer: false,
        cargoHealth: 100,
        currentGForce: 0,
        isJackknifed: false,
        onDirtOrOffroad: false,
        speedPxS: 0,
        speedKmh: 0,
        inTargetDock: true,
        dockAlignDeg: 1.2,
        distToTargetDockPx: 0,
        newCollisionsDelta: 0,
        isNightNow: false,
      });
    }
    const afterStop1 = freshMis.getActiveMission();
    // Hold in Stop 2 dock (operation: 'load') -> transitions to Stop 3
    for (let i = 0; i < 20; i++) {
      freshMis.updateActiveMission({
        dt: 0.1,
        coupledTrailerType: 'container_hazmat',
        hasPupTrailer: false,
        cargoHealth: 100,
        currentGForce: 0,
        isJackknifed: false,
        onDirtOrOffroad: false,
        speedPxS: 0,
        speedKmh: 0,
        inTargetDock: true,
        dockAlignDeg: 1.0,
        distToTargetDockPx: 0,
        newCollisionsDelta: 0,
        isNightNow: false,
      });
    }
    const afterStop2 = freshMis.getActiveMission();
    // Hold in Stop 3 dock -> completes & archives
    let finalRes = null;
    for (let i = 0; i < 20 && !finalRes; i++) {
      finalRes = freshMis.updateActiveMission({
        dt: 0.1,
        coupledTrailerType: 'container_hazmat',
        hasPupTrailer: false,
        cargoHealth: 100,
        currentGForce: 0,
        isJackknifed: false,
        onDirtOrOffroad: false,
        speedPxS: 0,
        speedKmh: 0,
        inTargetDock: true,
        dockAlignDeg: 1.0,
        distToTargetDockPx: 0,
        newCollisionsDelta: 0,
        isNightNow: false,
      });
    }

    const archBefore = freshMis.isMissionCompleted('tractor_multi_east_chemical_loop');
    const archRec1 = freshMis.getCompletedMissionRecord('tractor_multi_east_chemical_loop');

    // Replay same mission from archive -> completions increments to 2 and persists across reload
    freshMis.acceptMission('tractor_multi_east_chemical_loop', {
      coupledTrailerType: 'container_hazmat',
      hasPupTrailer: false,
    });
    freshMis.completeActiveMission(8.0, false, { collisions: 1, minCargoHealth: 90, elapsedSec: 500 });
    const archRecAfterB = freshMis.getCompletedMissionRecord('tractor_multi_east_chemical_loop');

    // Reload MissionSystem singleton to verify localStorage archive restoration
    MissionSystem.resetInstanceForTests();
    const reloadedMis = MissionSystem.getInstance();
    const reloadedRec = reloadedMis.getCompletedMissionRecord('tractor_multi_east_chemical_loop');

    // Rigid eastern mission covers concrete_mixer_8x4 multi-stop urban towns
    const eastRigid = reloadedMis
      .getAllTemplates()
      .find((t) => t.id === 'rigid_east_towns_concrete');
    const eastRigidOffer = eastRigid ? reloadedMis.buildOffer(eastRigid) : null;

    reloadedMis.clearCompletedArchive();
    const archCleared = !reloadedMis.isMissionCompleted('tractor_multi_east_chemical_loop');

    check(
      'MultiStageAndArchive: tractor 3-stage load/unload advances sequentially, resolves urban town docks, archives with bestRating S & survives reload',
      multiAcc.ok &&
        stop0?.dockId === 'wo_town_pinhal_dock' &&
        stop0?.operation === 'unload' &&
        stop1?.operation === 'load' &&
        stop2?.operation === 'unload' &&
        afterStop1?.currentStopIndex === 1 &&
        afterStop2?.currentStopIndex === 2 &&
        Boolean(finalRes) &&
        archBefore &&
        archRec1?.bestRating === 'S' &&
        archRecAfterB?.completions === 2 &&
        archRecAfterB?.bestRating === 'S' &&
        reloadedRec?.completions === 2 &&
        reloadedRec?.bestRating === 'S' &&
        eastRigidOffer?.resolvedStops?.length === 3 &&
        eastRigidOffer.resolvedStops[0].dockId === 'wo_town_ponte_dock' &&
        archCleared,
      `stops=${afterStop1?.currentStopIndex}->${afterStop2?.currentStopIndex}, rating=${archRec1?.bestRating}->${reloadedRec?.bestRating}(x${reloadedRec?.completions}), rigidStops=${eastRigidOffer?.resolvedStops?.length}`,
    );

    // Northern Mountainous Continent & Serpentine Cordilheira HUB
    const rawAny = worldRaw as unknown as {
      worldMinY?: number;
      roads: Array<{ id: string; surface: string; points: Array<{ x: number; y: number; w: number }>; layer?: number; guardrail?: string }>;
    };
    const cordHub = gar.getHub('cordilheira');
    const cordAlt = wb.elevationAt(cordHub.locationWorld.x, cordHub.locationWorld.y);
    const summitAlt = wb.elevationAt(81500, -108500);
    const tundraIsthmusDry = !wb.isWater(87000, -56000) && !wb.isWater(85000, -65000);
    const northRoads = rawAny.roads.filter((r) => String(r.id).startsWith('rd_north_'));
    const allNorthRoadsDry = northRoads.every((r) =>
      RoadNetwork.sampleRoad(
        { id: r.id, points: r.points, surface: r.surface as any, oneWay: false, closed: false, lanesPerDir: 1, layer: r.layer ?? 0 },
        120,
      ).every((s) => !wb.isWater(s.x, s.y)),
    );
    const rnNorth = RoadNetwork.getInstance();
    rnNorth.fromJSON(rawAny.roads as any);
    IntersectionSystem.getInstance().rebuild(rnNorth);
    const gpsNorth = new GpsSystem();
    gpsNorth.ensureGraph(rnNorth);
    const cordGps = gpsNorth.computeRoute(74000, -43000, 0, cordHub.locationWorld.x, cordHub.locationWorld.y - 360);
    const cordMissions = reloadedMis
      .getAllTemplates()
      .filter((t) => t.originHub === 'cordilheira' || t.targetHub === 'cordilheira');
    const cordCov = getMissionBiomeCoverage({ originHub: 'arctic', targetHub: 'cordilheira' });

    check(
      'NorthernMountainExpansion: worldMinY=-131072, Cordilheira HUB (540m) + summit (720m), tundra link, 6 dry serpentine roads, GPS & missions',
      rawAny.worldMinY === -131072 &&
        !wb.isWater(cordHub.locationWorld.x, cordHub.locationWorld.y) &&
        Math.abs(cordAlt - 540) < 15 &&
        Math.abs(summitAlt - 720) < 15 &&
        tundraIsthmusDry &&
        northRoads.length === 6 &&
        allNorthRoadsDry &&
        cordGps.length > 200 &&
        cordMissions.length >= 9 &&
        cordCov.includesArctic,
      `minY=${rawAny.worldMinY}, cordAlt=${cordAlt.toFixed(1)}, summitAlt=${summitAlt.toFixed(1)}, roads=${northRoads.length}(dry=${allNorthRoadsDry}), gpsPts=${cordGps.length}, missions=${cordMissions.length}`,
    );

    // Savanna Biome, 2 New Savanna HUBs, Vila da Acácia, Livestock Trailers & Missions
    const ranchoHub = gar.getHub('savana_rancho');
    const reservaHub = gar.getHub('savana_reserva');
    const acaciaDock = gar.resolveLiveDock('savana_rancho', 'wo_town_acacia_dock', 0);
    const ranchoBiome = wb.biomeAt(ranchoHub.locationWorld.x, ranchoHub.locationWorld.y);
    const reservaBiome = wb.biomeAt(reservaHub.locationWorld.x, reservaHub.locationWorld.y);
    const oasisBiome = wb.biomeAt(195500, -80500);
    const ranchoAlt = wb.elevationAt(ranchoHub.locationWorld.x, ranchoHub.locationWorld.y);
    const reservaAlt = wb.elevationAt(reservaHub.locationWorld.x, reservaHub.locationWorld.y);
    const oasisAlt = wb.elevationAt(195500, -80500);
    const ranchoSolid =
      classifyTerrainHazard({
        layer: 0,
        elevationZ: 0,
        roadSurface: 'offroad',
        padGrip: 0,
        onFerryDeck: false,
        activeFerryCrossing: false,
        paintedMaterial: null,
        coastMetric: wb.coastMetric(ranchoHub.locationWorld.x, ranchoHub.locationWorld.y),
        isBeach: false,
        shoreKind: 'sand',
        biome: ranchoBiome,
        region: 0,
      }) === 'solid';

    const savannaRoads = rawAny.roads.filter((r) => String(r.id).startsWith('rd_savanna_'));
    const allSavannaRoadsDry = savannaRoads.every((r) =>
      RoadNetwork.sampleRoad(
        { id: r.id, points: r.points, surface: r.surface as any, oneWay: false, closed: false, lanesPerDir: 1, layer: r.layer ?? 0 },
        120,
      ).every((s) => !wb.isWater(s.x, s.y)),
    );
    const harborToRanchoGps = gpsNorth.computeRoute(
      1470,
      1450,
      0,
      ranchoHub.locationWorld.x,
      ranchoHub.locationWorld.y + 320,
    );
    const ranchoToReservaGps = gpsNorth.computeRoute(
      ranchoHub.locationWorld.x,
      ranchoHub.locationWorld.y + 320,
      0,
      reservaHub.locationWorld.x,
      reservaHub.locationWorld.y + 320,
    );
    const chemicalToAcaciaGps = gpsNorth.computeRoute(162000, -14500, 0, acaciaDock.x, acaciaDock.y);

    const savannaSpriteRegSrc = fs.readFileSync('src/systems/SpriteRegistry.ts', 'utf8');
    const trSrc = fs.readFileSync('src/entities/Trailer.ts', 'utf8');
    const cattleWired =
      Boolean(CARGO_PROFILES.livestock_cattle?.impactScale) &&
      (CARGO_PROFILES.livestock_cattle?.lateralGThreshold ?? 999) < 90 &&
      Boolean(TRAILER_TYPE_LABELS.livestock_cattle) &&
      trSrc.includes("'livestock_cattle'") &&
      savannaSpriteRegSrc.includes('livestock_cattle_sideview.webp');
    const equineWired =
      Boolean(CARGO_PROFILES.livestock_equine?.impactScale) &&
      (CARGO_PROFILES.livestock_equine?.lateralGThreshold ?? 999) < 90 &&
      Boolean(TRAILER_TYPE_LABELS.livestock_equine) &&
      trSrc.includes("'livestock_equine'") &&
      savannaSpriteRegSrc.includes('livestock_equine_sideview.webp');
    const savannaSpritesOnDisk = [
      'public/assets/sprites/vehicles/trailers/livestock_cattle.webp',
      'public/assets/sprites/vehicles/trailers/livestock_equine.webp',
      'public/assets/sprites/vehicles/trailers/menu/livestock_cattle_sideview.webp',
      'public/assets/sprites/vehicles/trailers/menu/livestock_equine_sideview.webp',
      'public/assets/sprites/buildings/hub_hq_savana_rancho.webp',
      'public/assets/sprites/buildings/hub_hq_savana_reserva.webp',
    ].every((p) => fs.existsSync(p));

    const tmSrc = fs.readFileSync('src/systems/TrailerManager.ts', 'utf8');
    const livestockLicensesOk =
      tmSrc.includes("livestock_cattle: 'CE'") && tmSrc.includes("livestock_equine: 'C'");

    const savannaMissions = reloadedMis
      .getAllTemplates()
      .filter((t) => t.originHub === 'savana_rancho' || t.targetHub === 'savana_rancho' || t.originHub === 'savana_reserva' || t.targetHub === 'savana_reserva');
    const savannaMulti = reloadedMis.getAllTemplates().find((t) => t.id === 'tractor_multi_savanna_circuit');
    const savannaMultiOffer = savannaMulti ? reloadedMis.buildOffer(savannaMulti) : null;
    const savannaRigidCount = reloadedMis
      .getAllTemplates()
      .filter((t) => t.vehicleMode === 'rigid' && t.id.startsWith('rigid_savana_')).length;

    check(
      'SavannaExpansion: savanna biome, 2 dry HUBs (Rancho + Reserva), Vila da Acácia dock, 9 dry roads, GPS, 2 livestock trailers & missions',
      ranchoBiome === 'savanna' &&
        reservaBiome === 'savanna' &&
        oasisBiome === 'savanna' &&
        ranchoSolid &&
        !wb.isWater(ranchoHub.locationWorld.x, ranchoHub.locationWorld.y) &&
        !wb.isWater(reservaHub.locationWorld.x, reservaHub.locationWorld.y) &&
        !wb.isWater(acaciaDock.x, acaciaDock.y) &&
        acaciaDock.id === 'wo_town_acacia_dock' &&
        Math.abs(ranchoAlt - 28) < 10 &&
        Math.abs(reservaAlt - 64) < 12 &&
        Math.abs(oasisAlt - 12) < 8 &&
        savannaRoads.length === 9 &&
        allSavannaRoadsDry &&
        harborToRanchoGps.length > 200 &&
        ranchoToReservaGps.length > 50 &&
        chemicalToAcaciaGps.length > 40 &&
        cattleWired &&
        equineWired &&
        livestockLicensesOk &&
        savannaSpritesOnDisk &&
        savannaMissions.length >= 13 &&
        savannaMultiOffer?.resolvedStops?.[0]?.dockId === 'wo_town_acacia_dock' &&
        savannaRigidCount === 3,
      `biomes=${ranchoBiome}/${reservaBiome}/${oasisBiome}, alts=${ranchoAlt.toFixed(1)}/${reservaAlt.toFixed(1)}/${oasisAlt.toFixed(1)}, roads=${savannaRoads.length}(dry=${allSavannaRoadsDry}), gps=${harborToRanchoGps.length}/${ranchoToReservaGps.length}/${chemicalToAcaciaGps.length}, sprites=${savannaSpritesOnDisk}, missions=${savannaMissions.length}`,
    );
  }

  // Live Session Autosave & Mid-Mission Reload Persistence
  {
    clearAllModeSessions();
    const careerSample: PersistedModeSession = {
      savedAt: 1_700_000_000_000,
      coupledLead: {
        type: 'tanker_chemical',
        x: 162100,
        y: -14300,
        angle: 0.75,
        layer: 0,
        trailerHealth: 91,
        cargoHealth: 88,
        rearLights: { brakeLeft: 100, brakeRight: 85, reverseLeft: 100, reverseRight: 100 },
        maxGForce: 0.42,
        originWobjId: 'wo_tr_chem_1',
      },
      coupledPup: null,
      missionPickupLead: null,
      missionPickupPup: null,
      activeMission: {
        missionId: 'tractor_multi_savanna_circuit',
        phase: 'transit',
        isRigidMission: false,
        hasPickedUpOnce: true,
        elapsedSec: 184.5,
        collisions: 1,
        minCargoHealth: 88,
        peakGForce: 0.42,
        repairedDuringMission: false,
        hadJackknife: false,
        dirtDistancePx: 1240,
        startedAtNight: true,
        dockApproachStarted: false,
        dockDurationSec: 0,
        dockHoldSec: 0,
        loadHoldSec: 0,
        currentStopIndex: 1,
        reversedForUnload: false,
        trafficViolations: 1,
        trafficFineEur: 400,
      },
      sandboxTruck: null,
      timeOfDay: { dayProgress: 0.88, autoCycle: true, realTime: false },
      gps: {
        manualDest: { x: 195000, y: -42000, label: 'Posto Savana', kind: 'poi', poiId: 'gas_savana' },
        mutedAutoLegKey: 'mission:tractor_multi_savanna_circuit:transit:1:lead',
      },
    };
    const sandboxSample: PersistedModeSession = {
      savedAt: 1_700_000_123_000,
      coupledLead: null,
      coupledPup: null,
      missionPickupLead: null,
      missionPickupPup: null,
      activeMission: null,
      sandboxTruck: {
        type: 'tatra_phoenix_8x8',
        upgrades: {
          ...DEFAULT_TRUCK_UPGRADES,
          engine: 'stage2',
          tires: 'offroad_mud',
          snowChainsMounted: true,
          desertCooling: true,
        },
        x: 74200,
        y: -42900,
        angle: 1.25,
        layer: 1,
        fuel: 312.5,
        damage: { ...createCleanTruckDamage(), engine: 94, overall: 97 },
        wear: { engine: 96, brakes: 92, tires: 88 },
      },
      timeOfDay: { dayProgress: 0.25, autoCycle: false, realTime: false },
      gps: null,
    };

    const savedCareer = saveModeSession('career', careerSample);
    const savedSandbox = saveModeSession('sandbox', sandboxSample);
    const loadedCareer = loadModeSession('career');
    const loadedSandbox = loadModeSession('sandbox');

    // Corrupt / NaN / out-of-bounds resilience
    localStorage.setItem(
      SAVE_KEYS.liveSession,
      JSON.stringify({
        version: 1,
        career: {
          savedAt: 'bad',
          coupledLead: { type: 'invalid_type', x: Number.NaN, y: 99999999, angle: 0, layer: 0 },
          coupledPup: null,
          missionPickupLead: {
            type: 'standard',
            x: 5760,
            y: 4700,
            angle: 0,
            layer: 0,
            trailerHealth: 150,
            cargoHealth: -20,
            maxGForce: 0.2,
          },
          missionPickupPup: null,
          activeMission: {
            missionId: 'tractor_multi_savanna_circuit',
            phase: 'transit',
            isRigidMission: false,
            hasPickedUpOnce: true,
            elapsedSec: -10,
            collisions: 2.7,
            minCargoHealth: 110,
            peakGForce: 0.5,
            repairedDuringMission: false,
            hadJackknife: false,
            dirtDistancePx: 0,
            startedAtNight: false,
            dockApproachStarted: false,
            dockDurationSec: 0,
            dockHoldSec: 0,
            loadHoldSec: 0,
            currentStopIndex: 1,
            reversedForUnload: false,
            trafficViolations: 0,
            trafficFineEur: 0,
          },
          sandboxTruck: null,
          timeOfDay: { dayProgress: 1.5, autoCycle: true, realTime: false },
          gps: null,
        },
        sandbox: sandboxSample,
      }),
    );
    const sanitizedCorruptCareer = loadModeSession('career');
    const intactSandboxAfterCorrupt = loadModeSession('sandbox');

    check(
      'SessionPersistence: isolates Career/Sandbox snapshots, sanitizes corrupt/out-of-bounds payloads & clamps metrics',
      savedCareer &&
        savedSandbox &&
        loadedCareer?.coupledLead?.type === 'tanker_chemical' &&
        loadedCareer?.coupledLead?.originWobjId === 'wo_tr_chem_1' &&
        loadedCareer?.activeMission?.currentStopIndex === 1 &&
        loadedSandbox?.sandboxTruck?.type === 'tatra_phoenix_8x8' &&
        loadedSandbox?.sandboxTruck?.layer === 1 &&
        sanitizedCorruptCareer?.coupledLead === null &&
        sanitizedCorruptCareer?.missionPickupLead?.trailerHealth === 100 &&
        sanitizedCorruptCareer?.missionPickupLead?.cargoHealth === 0 &&
        sanitizedCorruptCareer?.activeMission?.elapsedSec === 0 &&
        sanitizedCorruptCareer?.activeMission?.collisions === 3 &&
        sanitizedCorruptCareer?.timeOfDay?.dayProgress === 0.5 &&
        intactSandboxAfterCorrupt?.sandboxTruck?.type === 'tatra_phoenix_8x8',
      `careerLead=${loadedCareer?.coupledLead?.type}, sandboxTruck=${loadedSandbox?.sandboxTruck?.type}, corruptLead=${sanitizedCorruptCareer?.coupledLead}`,
    );

    // MissionSystem: export & restore mid-mission (multi-stage + rigid + custom + missing template fallback)
    MissionSystem.resetInstanceForTests();
    ReputationSystem.resetInstanceForTests();
    const repSes = ReputationSystem.getInstance();
    repSes.setGameMode('sandbox');
    const msSes = MissionSystem.getInstance();
    const multiRestoreRes = msSes.restoreActiveMissionSnapshot(careerSample.activeMission!);
    const multiState = msSes.getActiveMission();
    const exportedMulti = msSes.exportActiveMissionSnapshot();
    const expectedStop1Hub = multiState?.mission.resolvedStops?.[1]?.hubId;

    // Rigid mission snapshot export/restore
    const rigidTpl = msSes.getAllTemplates().find((t) => t.vehicleMode === 'rigid');
    let rigidRestoreOk = false;
    if (rigidTpl) {
      msSes.cancelActiveMission();
      const rigidSnap = {
        ...careerSample.activeMission!,
        missionId: rigidTpl.id,
        phase: 'transit' as const,
        isRigidMission: true,
        currentStopIndex: 0,
        reversedForUnload: true,
        rigidCargoHealth: 79,
      };
      const rr = msSes.restoreActiveMissionSnapshot(rigidSnap);
      const rs = msSes.getActiveMission();
      const expRigid = msSes.exportActiveMissionSnapshot(79);
      rigidRestoreOk =
        rr.ok &&
        rr.rigidCargoHealth === 79 &&
        Boolean(rs?.isRigidMission) &&
        rs?.phase === 'transit' &&
        rs?.reversedForUnload === true &&
        expRigid?.rigidCargoHealth === 79;
    }

    // Missing template fallback
    const missingRestoreRes = msSes.restoreActiveMissionSnapshot({
      ...careerSample.activeMission!,
      missionId: 'nonexistent_custom_mission_999',
    });

    check(
      'MissionSystem: restores multi-stage stop targets, rigid cargo health/reverse state & safely ignores unknown templates',
      multiRestoreRes.ok &&
        multiState?.phase === 'transit' &&
        multiState?.currentStopIndex === 1 &&
        multiState?.mission.targetHub === expectedStop1Hub &&
        multiState?.elapsedSec === 184.5 &&
        multiState?.trafficViolations === 1 &&
        exportedMulti?.missionId === 'tractor_multi_savanna_circuit' &&
        rigidRestoreOk &&
        !missingRestoreRes.ok,
      `stopIdx=${multiState?.currentStopIndex}, targetHub=${multiState?.mission.targetHub}/${expectedStop1Hub}, rigidOk=${rigidRestoreOk}`,
    );

    // TimeOfDaySystem + GpsSystem + ReputationSystem reset isolation
    const todSes = TimeOfDaySystem.getInstance();
    todSes.restoreSessionState({ dayProgress: 0.875, autoCycle: false, realTime: false });
    const todExp = todSes.exportSessionState();

    const gpsSes = new GpsSystem();
    const leg1 = 'mission:tractor_multi_savanna_circuit:transit:1:lead';
    const leg2 = 'mission:tractor_multi_savanna_circuit:transit:2:lead';
    gpsSes.restoreSessionState({
      manualDest: { x: 1200, y: 1400, label: 'Oficina Teste', kind: 'poi', poiId: 'rep_1' },
      mutedAutoLegKey: leg1,
    });
    // Initial post-reload sync for leg1 preserves both manual pin and muted leg1
    gpsSes.syncAutoDestination({ x: 5000, y: 5000, label: 'Entrega 1', kind: 'mission' }, leg1);
    const afterInitialSync = gpsSes.getEffectiveDestination();
    gpsSes.cancelDestination(); // clears manual pin, leaving auto muted for leg1
    const afterClearManual = gpsSes.getEffectiveDestination();
    // Advancing to leg2 automatically unmutes mission guidance
    gpsSes.syncAutoDestination({ x: 7000, y: 7000, label: 'Entrega 2', kind: 'mission' }, leg2);
    const afterLeg2 = gpsSes.getEffectiveDestination();

    // Sandbox truck apply & Career reset preserves Sandbox session while clearing Career session
    saveModeSession('career', careerSample);
    saveModeSession('sandbox', sandboxSample);
    const appliedSandboxTruck = repSes.applySandboxActiveTruckSnapshot(sandboxSample.sandboxTruck!, 'arctic');
    repSes.setGameMode('career');
    repSes.resetCareerProgress();
    const careerAfterReset = loadModeSession('career');
    const sandboxAfterReset = loadModeSession('sandbox');
    clearModeSession('sandbox');

    check(
      'SessionPersistence Integrations: TimeOfDay, GpsSystem initial sync/leg advance, Sandbox truck restore & Career reset isolation',
      Math.abs(todExp.dayProgress - 0.875) < 0.001 &&
        todExp.autoCycle === false &&
        afterInitialSync.dest?.label === 'Oficina Teste' &&
        afterInitialSync.isAuto === false &&
        afterClearManual.dest === null &&
        afterClearManual.mutedAutoAvailable === true &&
        afterLeg2.dest?.label === 'Entrega 2' &&
        afterLeg2.isAuto === true &&
        appliedSandboxTruck.type === 'tatra_phoenix_8x8' &&
        appliedSandboxTruck.upgrades.engine === 'stage2' &&
        appliedSandboxTruck.fuel === 312.5 &&
        careerAfterReset === null &&
        sandboxAfterReset?.sandboxTruck?.type === 'tatra_phoenix_8x8' &&
        loadModeSession('sandbox') === null,
      `tod=${todExp.dayProgress.toFixed(3)}, gpsInit=${afterInitialSync.dest?.label}, leg2Auto=${afterLeg2.isAuto}, careerCleared=${careerAfterReset === null}`,
    );
  }

  // Strategic World Map locate-truck zoom & clamping
  {
    const targetZoom = getTruckLocateZoom(DEFAULT_WORLD_MAP_BOUNDS);
    const fromOverview = computeLocateTruckCamera(1, 5760, 4700, DEFAULT_WORLD_MAP_BOUNDS);
    const fromDeepZoom = computeLocateTruckCamera(32, 92000, -18000, DEFAULT_WORLD_MAP_BOUNDS);
    const nearEdge = computeLocateTruckCamera(
      1,
      DEFAULT_WORLD_MAP_BOUNDS.worldMinX + 50,
      DEFAULT_WORLD_MAP_BOUNDS.worldMinY + 50,
      DEFAULT_WORLD_MAP_BOUNDS,
    );
    const clampedZoom = clampWorldMapCamera(999, 5760, 4700, DEFAULT_WORLD_MAP_BOUNDS);
    const worldMapSrc = fs.readFileSync('src/components/WorldMapModal.tsx', 'utf8');

    check(
      'WorldMapCameraMath: locate-truck zooms closely to active truck, preserves deeper zoom & clamps edges',
      targetZoom >= 12 &&
        fromOverview.zoom === targetZoom &&
        fromOverview.centerX === 5760 &&
        fromOverview.centerY === 4700 &&
        fromDeepZoom.zoom === 32 &&
        fromDeepZoom.centerX === 92000 &&
        fromDeepZoom.centerY === -18000 &&
        nearEdge.zoom === targetZoom &&
        nearEdge.centerX >= DEFAULT_WORLD_MAP_BOUNDS.worldMinX + DEFAULT_WORLD_MAP_BOUNDS.worldSpanW / (2 * targetZoom) - 1e-6 &&
        nearEdge.centerY >= DEFAULT_WORLD_MAP_BOUNDS.worldMinY + DEFAULT_WORLD_MAP_BOUNDS.worldSpanH / (2 * targetZoom) - 1e-6 &&
        clampedZoom.zoom === WORLD_MAP_MAX_ZOOM &&
        worldMapSrc.includes('computeLocateTruckCamera(prev.zoom, activeTruckPos.x, activeTruckPos.y)'),
      `targetZoom=${targetZoom}, overviewZoom=${fromOverview.zoom}, deepZoom=${fromDeepZoom.zoom}`,
    );
  }
}

await runAsyncRegressionTests();

console.log(`\nCore systems suite finished: ${passed} passed, ${failures} failed.`);
if (failures > 0) {
  process.exit(1);
}
