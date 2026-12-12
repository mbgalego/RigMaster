import Phaser from 'phaser';
import { Truck, HeadlightMode, type RigidWorkMode } from '../entities/Truck';
import { Trailer, TrailerType, isBitremLeadType } from '../entities/Trailer';
import { Kingpin, ArticulationTelemetry } from '../physics/Kingpin';
import { World } from '../world/World';
import { WorldTerrain, type WorldBiome } from '../world/WorldTerrain';
import { WorldOverviewCache } from '../world/WorldOverviewCache';
import { DEFAULT_WORLD_LAND_PATCHES } from '../world/worldOverviewMath';
import { WorldObjects, RepairBay } from '../world/WorldObjects';
import { StaticWorldChunks, type StaticChunkStats, type RoadSurfacePatterns } from '../world/StaticWorldChunks';
import { BridgeSurfaceChunks } from '../world/BridgeSurfaceChunks';
import { WorldLightPools, type HubGlowSpot, type LightPoolStats } from '../world/WorldLightPools';
import {
  LightOcclusionSystem,
  type LightOcclusionStats,
} from '../world/LightOcclusionSystem';
import type { ShadowQualityMode } from '../systems/LightOcclusionMath';
import { SpriteRegistry } from '../systems/SpriteRegistry';
import { LicenseSystem, LicenseExam, LicenseId, type ExamStatus } from '../systems/LicenseSystem';
import { LightingController } from '../systems/LightingController';
import { cloneTelemetrySnapshot, hasTelemetryChanged } from '../hooks/useGameTelemetry';
import { GarageSystem, HubDockSpec, HubId, WeatherModifier } from '../systems/GarageSystem';
import { TimeOfDaySystem, TimePeriod, TimeOfDaySnapshot } from '../systems/TimeOfDaySystem';
import {
  WeatherSystem,
  computeCrosswindLateralImpulse,
  type LocalWeatherSample,
  type WeatherCondition,
} from '../systems/WeatherSystem';
import { TrailerManager, TRAILER_TYPE_TO_LICENSE, CouplingCandidate } from '../systems/TrailerManager';
import { RoadNetwork, RoadData, RoadSample, RoadSurface, BridgeRoadCache } from '../systems/RoadNetwork';
import { IntersectionSystem } from '../systems/IntersectionSystem';
import {
  ReputationSystem,
  createCleanTruckWear,
  type GameMode,
  type TruckWearState,
} from '../systems/ReputationSystem';
import { BaseSystem } from '../systems/BaseSystem';
import {
  BASE_YARD_TIERS,
  type BaseFacilityId,
  type BaseYardLevel,
  type CompanyProfileState,
} from '../systems/BaseCatalog';
import { extractGateAnchorFromBaseObject, isPointInsideWorldZone } from '../world/BaseLayout';
import {
  MissionSystem,
  TRAILER_TYPE_LABELS,
  type ActiveMissionState,
  type MissionCompletionResult,
  type MissionNavTarget,
  type MissionOffer,
} from '../systems/MissionSystem';
import {
  DEFAULT_TRUCK_UPGRADES,
  SPEED_PX_PER_KMH,
  TRUCK_CATALOG,
  type BrakesUpgradeId,
  type DealershipId,
  type EngineUpgradeId,
  type SuspensionUpgradeId,
  type TiresUpgradeId,
  type TruckType,
  type TruckUpgrades,
  type UpgradeSlot,
} from '../systems/TruckCatalog';
import { ParkedTruckManager } from '../systems/ParkedTruckManager';
import { AudioEngine } from '../systems/AudioEngine';
import type { EngineIgnitionState } from '../systems/AudioCatalog';
import { WeatherRenderer } from '../systems/WeatherRenderer';
import { ExamController, type ExamNavTarget } from '../systems/ExamController';
import { TrafficSystem, type MinimapTrafficDot } from '../systems/TrafficSystem';
import {
  BITREM_PUP_OFFSET_PX,
  FERRY_TERMINAL_CATALOG,
  computeFerryDisembarkPose,
  evaluateFerryBoarding,
  formatCrossingDuration,
  getRoutesFromTerminal,
  type FerryBerthZone,
  type FerryRouteOption,
  type FerryTerminalId,
} from '../systems/FerrySystem';
import {
  GpsSystem,
  collectWorldPois,
  type GpsHudState,
  type GpsPoiItem,
  type GpsRouteSnapshot,
} from '../systems/GpsSystem';
import {
  loadModeSession,
  saveModeSession,
  type PersistedModeSession,
  type PersistedTrailerPose,
} from '../systems/SessionPersistence';
import { BootProgress, getAssetCategoryMessage } from '../systems/BootProgress';
import { COLLISION_CAT, COLLISION_MASK } from '../physics/CollisionLayers';
import {
  TruckDamageState,
  CARGO_PROFILES,
  ImpactEvent,
  accelPxS2ToG,
  computeSurfaceCargoWearRate,
  createCleanTruckDamage,
} from '../systems/DamageSystem';
import {
  STARTING_CAREER_MONEY_EUR,
  computeRepairBreakdown,
  formatEur,
  getFuelUnitLabel,
  getFuelUnitPrice,
  type RepairPartId,
} from '../systems/EconomyMath';
import {
  MAX_DRIVER_POINTS,
  computeProgressiveTrafficFine,
  computeTruckFrontProbe,
  evaluateRedLightCrossings,
  type RedLightViolationEvent,
} from '../systems/TrafficEnforcementMath';
import {
  SAND_TOW_FEE_EUR,
  WATER_SUBMERGE_TOW_SEC,
  WATER_TOW_FEE_EUR,
  classifyTerrainHazard,
  type WaterState,
} from '../world/TerrainHazardMath';

export type VehicleConfigType =
  | 'solo'
  | 'standard'
  | 'reefer'
  | 'container'
  | 'tanker_milk'
  | 'long_cargo'
  | 'flatbed_heavy'
  | 'flatbed_pipes'
  | 'timber'
  | 'tanker_fuel'
  | 'tanker_chemical'
  | 'tanker_crude'
  | 'silo_bulk'
  | 'container_hazmat'
  | 'bitrem'
  | 'bitrem_tanker'
  | 'fragile_glass'
  | 'tanker_hazmat'
  | 'livestock_cattle'
  | 'livestock_equine';

export class MainScene extends Phaser.Scene {
  public truck!: Truck;
  public trailer: Trailer | null = null;
  public pupTrailer: Trailer | null = null; // For Bitrem B-Double second trailer
  public kingpin: Kingpin | null = null;
  public pupKingpin: Kingpin | null = null;

  
  public licenseSystem!: LicenseSystem;
  public garageSystem!: GarageSystem;
  public timeOfDaySystem!: TimeOfDaySystem;
  public weatherSystem!: WeatherSystem;
  public reputationSystem!: ReputationSystem;
  public baseSystem!: BaseSystem;
  public missionSystem!: MissionSystem;
  public parkedTruckManager!: ParkedTruckManager;

  // WebGL Lights controller (Phaser 4 LightsPlugin: 2 headlights + brake + reverse = 4 dynamic vehicle lights;
  // world streetlamps / canopies / traffic lights / hub neons use seamless batched WorldLightPools)
  private lightingController: LightingController | null = null;
  private worldLightPools: WorldLightPools | null = null;
  private lightOcclusionSystem: LightOcclusionSystem | null = null;
  public trafficSystem: TrafficSystem | null = null;

  // The single procedural island world (no tiles)
  public world!: World;
  private staticWorldChunks: StaticWorldChunks | null = null;
  private bridgeSurfaceChunks: BridgeSurfaceChunks | null = null;
  private flatsGraphics: Phaser.GameObjects.Graphics | null = null;
  private roadFlatsGraphics: Phaser.GameObjects.Graphics | null = null;
  private solidsGraphics: Phaser.GameObjects.Graphics | null = null;
  private lightsGraphics: Phaser.GameObjects.Graphics | null = null;
  private overheadGraphics: Phaser.GameObjects.Graphics | null = null;
  private overheadLightsGraphics: Phaser.GameObjects.Graphics | null = null;
  // Cached redraw thresholds for lightweight overhead & traffic-light layers
  private lastObjRender = { x: NaN, y: NaN, zoom: NaN, version: -1 };
  private lastTrafficRender = { x: NaN, y: NaN, zoom: NaN, version: -1, phase: '' };
  private lastLampBulbRender = { x: NaN, y: NaN, zoom: NaN, version: -1 };

  // Vector road network (Phase 1: spline roads baked into chunks + Layer 1 bridges/viaducts)
  public roadNetwork!: RoadNetwork;
  private roadGraphics: Phaser.GameObjects.Graphics | null = null;
  private rampBaseGraphics: Phaser.GameObjects.Graphics | null = null;
  private bridgeShadowGraphics: Phaser.GameObjects.Graphics | null = null;
  private bridgeRoadGraphics: Phaser.GameObjects.Graphics | null = null;
  private bridgeBarrierBodies: MatterJS.BodyType[] = [];
  private bridgeBarrierVersion: number = -1;
  private bridgeRenderVersion: number = -1;
  private lastBridgeShadowOnly: boolean = false;
  private lastBridgeRender = { x: NaN, y: NaN, halfW: 0, halfH: 0 };
  private lastHubSignStateKey: string = '';
  private lastHubSignPulseAt: number = -1000;
  private bridgeUnderpassAlpha: number = 1;
  private pumpGraphics: Phaser.GameObjects.Graphics | null = null;
  private roadRenderVersion: number = -1;
  private roadCamX: number = Number.NaN;
  private roadCamY: number = Number.NaN;
  private roadCamZoom: number = Number.NaN;

  public isEditorMode: boolean = false;
  public debugMatter: boolean = false;
  public currentVehicleConfig: VehicleConfigType = 'solo';
  private preEditorZoom: number = 1.0;
  /** Refuelling in progress (set by tryRefuel, cleared after a toast delay). */
  private isRefuelling: boolean = false;
  /** Garage repair in progress (set by tryRepair). */
  private isRepairing: boolean = false;

  // Trailer coupling (free-drive fifth wheel): transient action notice (toast)
  private couplingNotice: string | null = null;
  private couplingNoticeUntil: number = 0;
  private couplingNoticeSeq: number = 0;
  private couplingNoticeKind: 'info' | 'blocked' | 'success' = 'info';
  private couplingNoticeDurationMs: number = 3500;

  // Auto-coupling: debounces the "failed attempt" toast to one per zone entry
  private autoCoupleErrorKey: string | null = null;
  /** Re-lock guard after decouple: trailer body id + armed flag (see decoupleLockoutArmed). */
  private decoupleLockout: { id: number; armed: boolean } | null = null;
  private decoupleLockoutUntil: number = 0;
  private pinchStartDist: number = 0;

  // Gas pump & Garage repair bay interaction
  /** Nearest gas pump within highlight range (set each frame in update). */
  private nearbyPump: { x: number; y: number; isBaseFuel?: boolean } | null = null;
  /** The pump currently being refuelled (visual feedback). */
  private refuellingPump: { x: number; y: number } | null = null;
  /** Nearest garage repair bay within range. */
  private nearbyRepairBay: { x: number; y: number; garageId: string; isBaseGarage?: boolean } | null = null;
  /** The repair bay currently servicing the vehicle. */
  private repairingBay: { x: number; y: number } | null = null;
  /** Nearest driving school reception zone within interaction range. */
  private nearbyDrivingSchool: { x: number; y: number; dist: number; buildingId: string } | null = null;
  /** Nearest HUB mission dispatch HQ reception zone within interaction range. */
  private nearbyHubDispatch: {
    hubId: HubId;
    hubName: string;
    hubColor: string;
    x: number;
    y: number;
    dist: number;
    buildingId: string;
  } | null = null;
  /** Nearest Truck Dealership ("Stand") reception zone within interaction range. */
  private nearbyDealership: {
    dealershipId: DealershipId;
    name: string;
    subtitle: string;
    accentColor: string;
    x: number;
    y: number;
    dist: number;
    buildingId: string;
  } | null = null;
  /** Player Base entrance gate zone within interaction range. */
  private nearbyBaseGate: {
    owned: boolean;
    yardLevel: BaseYardLevel;
    slotCapacity: number;
    x: number;
    y: number;
    dist: number;
  } | null = null;
  /** Player Base Dispatch Office reception zone within interaction range. */
  private nearbyBaseDispatch: {
    x: number;
    y: number;
    dist: number;
    companyName: string;
    companyTag: string;
    accentColor: string;
  } | null = null;
  /** Nearest Ro-Ro Ferry berth when the truck is approaching or parked on the car deck. */
  private nearbyFerry: {
    terminalId: FerryTerminalId;
    terminalName: string;
    shortName: string;
    color: string;
    x: number;
    y: number;
    dist: number;
    truckOnDeck: boolean;
    trailerOnDeck: boolean;
    aligned: boolean;
    stopped: boolean;
    readyToBoard: boolean;
    hint: string;
  } | null = null;
  /** Active maritime crossing sequence (smooth fade + progress bar + destination disembarkation). */
  private activeFerryCrossing: {
    routeId: string;
    fromId: FerryTerminalId;
    fromName: string;
    toId: FerryTerminalId;
    toName: string;
    toBiomeLabel: string;
    distanceNm: number;
    crossingMinutes: number;
    fareEur: number;
    destBerth: FerryBerthZone;
    elapsedMs: number;
    durationMs: number;
    progress: number;
    teleported: boolean;
  } | null = null;
  /** Highlight pulse phase for the nearby pump/repair bay (0..1). */
  private static readonly REPAIR_BAY_RADIUS = 160;
  private static readonly REPAIR_MAX_SPEED_KMH = 5;
  private static readonly TRUCK_SWAP_RADIUS = 160;
  /** OBB/SAT-verified, bitrem-safe pickup bays per hub for guaranteed mission trailer spawning. */
  private static readonly HUB_MISSION_PICKUP_BAYS: Partial<
    Record<HubId, Array<{ x: number; y: number; angle: number }>>
  > = {
    harbor: [
      { x: 2560, y: 2050, angle: Math.PI },
      { x: 1790, y: 2050, angle: Math.PI },
      { x: 2720, y: 2050, angle: Math.PI },
    ],
    shipyard: [
      { x: 10720, y: 1650, angle: Math.PI },
      { x: 11640, y: 1650, angle: Math.PI },
      { x: 10540, y: 1650, angle: Math.PI },
    ],
    industrial: [
      { x: 12490, y: 7680, angle: Math.PI },
      { x: 11370, y: 9400, angle: Math.PI },
    ],
    historic: [
      { x: 1810, y: 8300, angle: Math.PI },
      { x: 1970, y: 8300, angle: Math.PI },
      { x: 1340, y: 8300, angle: Math.PI },
    ],
    serra: [
      { x: -2680, y: -110, angle: 0 },
      { x: -2500, y: -110, angle: 0 },
      { x: -2320, y: -110, angle: 0 },
    ],
    quarry: [
      { x: 56820, y: 6550, angle: Math.PI },
      { x: 57000, y: 6550, angle: Math.PI },
      { x: 57180, y: 6550, angle: Math.PI },
    ],
    floresta: [
      { x: 47620, y: -13150, angle: Math.PI },
      { x: 47800, y: -13150, angle: Math.PI },
      { x: 47980, y: -13150, angle: Math.PI },
    ],
    planalto: [
      { x: 95620, y: 2350, angle: Math.PI },
      { x: 95800, y: 2350, angle: Math.PI },
      { x: 95980, y: 2350, angle: Math.PI },
    ],
    arctic: [
      { x: 73620, y: -42650, angle: Math.PI },
      { x: 73800, y: -42650, angle: Math.PI },
      { x: 73980, y: -42650, angle: Math.PI },
    ],
    desert: [
      { x: 73620, y: 44350, angle: Math.PI },
      { x: 73800, y: 44350, angle: Math.PI },
      { x: 73980, y: 44350, angle: Math.PI },
    ],
  };
  private pumpPulsePhase: number = 0;
  /** Nearest unlocked parked fleet truck within physical swap range. */
  private nearbySwapTruck: { id: string; type: TruckType; name: string; dist: number } | null = null;
  private missionMarkerGraphics: Phaser.GameObjects.Graphics | null = null;
  private missionCollisionTracker: number = 0;
  /** Dedicated pickup trailer(s) linked/spawned for the active mission so the amber beacon always sits on a live trailer. */
  private missionPickupLead: Trailer | null = null;
  private missionPickupPup: Trailer | null = null;
  private missionSpawnedTrailers: Trailer[] = [];
  /** Trailers auto-decoupled inside delivery docks on mission completion (capped & cleared if a later mission needs that dock). */
  private static readonly MAX_DELIVERED_MISSION_TRAILERS = 8;
  private deliveredMissionTrailers: Trailer[] = [];
  private unsubReputation: (() => void) | null = null;
  private lastFleetAutosaveAt: number = 0;
  private isRestoringSession: boolean = false;
  private pageHideFlushHandler: (() => void) | null = null;
  private visibilityFlushHandler: (() => void) | null = null;
  private freezeFlushHandler: (() => void) | null = null;
  private beforeUnloadFlushHandler: (() => void) | null = null;

  // Damage, G-Force & Impact FX
  private impactGraphics: Phaser.GameObjects.Graphics | null = null;
  private windTurbineGraphics: Phaser.GameObjects.Graphics | null = null;
  private impactGraphicsDirty: boolean = false;
  private pumpGraphicsDirty: boolean = false;
  private impactSparks: Array<{ x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: number; size: number }> = [];
  private lastEngineSmokeAt: number = 0;
  private jackknifeWearTimer: number = 0;
  private currentGForce: number = 0;
  private peakGForce: number = 0;

  // Environmental layers (drifting ground cloud shadows, volumetric fog wisps, radial-cutout fog, slanted rain streaks, lightning)
  private weatherRenderer: WeatherRenderer | null = null;
  private localWeather: LocalWeatherSample = WeatherSystem.getInstance().getLatestSample();
  private lastAppliedSurfaceGrip: number = 1.0;

  // Exam target dock handling (marker + guaranteed physical dock at the exam's coordinates)
  private examController: ExamController | null = null;
  // Cumulative collision counters (truck + lead trailer + pup trailer) at exam start:
  // updateExam counts only collisions occurring DURING the exam.
  private examCollisionBaseline: number = 0;

  // Dynamic HUB neon sign overlays + labels (driven by editable `hub_sign` world objects)
  private hubSignsGraphics: Phaser.GameObjects.Graphics | null = null;
  private hubSignTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private drivingSchoolTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private hubDispatchTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private dealershipTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private baseBannerTexts: Map<string, Phaser.GameObjects.Text> = new Map();

  // Minimap (rendered in dedicated MinimapScene with locked zoom = 1)
  private minimapVisible: boolean = true;

  // Smooth velocity-driven driving camera look-ahead (world px ahead of truck)
  private camLookAheadX: number = 0;
  private camLookAheadY: number = 0;

  // Procedural Web Audio synthesis & diesel ignition control
  private audio: AudioEngine = new AudioEngine();
  private engineStartTimer: Phaser.Time.TimerEvent | null = null;
  private lastEngineOffNoticeAt: number = -5000;
  private prevTruckOutOfFuel: boolean = false;

  // Traffic enforcement & terrain hazard tracking
  private prevTruckFrontPos: { x: number; y: number } | null = null;
  private finedSignalKeys: Set<string> = new Set();
  private trafficFineSeq: number = 0;
  private lastTrafficFineEvent: {
    seq: number;
    fineEur: number;
    pointsAfter: number;
    pointsLost: number;
    offenseTierAfter: number;
    multiplier: number;
    isSandbox: boolean;
    atMs: number;
  } | null = null;
  private waterSubmergeTimerSec: number = 0;
  private prevWaterState: WaterState = 'none';
  private lastSandParticleAt: number = 0;
  private lastWaterParticleAt: number = 0;

  // Push-based HUD subscriptions (replaces React setInterval polling — P2-03)
  private telemetryListeners = new Set<(snap: MainScene['telemetry']) => void>();
  private editorModeListeners = new Set<(isEditor: boolean) => void>();
  private zoomListeners = new Set<(zoom: number) => void>();
  private lastTelemetryPushMs: number = -1000;
  private lastPushedTelemetrySnap: MainScene['telemetry'] | null = null;
  private lastPushedZoom: number = Number.NaN;

  // Road-graph GPS navigation & turn-by-turn router
  public gpsSystem: GpsSystem = new GpsSystem();
  private lastGpsUpdateAt: number = -1000;

  // Latest Telemetry Cache for React / HUD
  public telemetry: {
    speedKmh: number;
    steeringDeg: number;
    articulationDeg: number;
    isJackknifed: boolean;
    isMechanicalLocked: boolean;
    jackknifeSeverity: number;
    tailSwingPx: number;
    offTrackingPx: number;
    isReversing: boolean;
    collisions: number;
    fragileHealth: number;
    truckHealth: number;
    truckDamage: TruckDamageState;
    trailerHealth: number;
    pupTrailerHealth: number | null;
    hasCoupledTrailer: boolean;
    cargoHealth: number;
    currentGForce: number;
    peakGForce: number;
    weather: WeatherModifier;
    weatherDynamic: boolean;
    weatherCondition: WeatherCondition;
    rainIntensity: number;
    stormIntensity: number;
    fogDensity: number;
    cloudCover: number;
    roadWetness: number;
    windSpeedKmh: number;
    windGustIntensity: number;
    windDirDeg: number;
    headlightMode: HeadlightMode;
    autoHeadlights: boolean;
    timePeriod: TimePeriod;
    timeClock: string;
    autoTimeCycle: boolean;
    timeRealTime: boolean;
    activeLicenseExam: ExamStatus | null;
    money: number;
    fuelLevel: number;
    fuelCapacity: number;
    fuelPercent: number;
    fuelBurnL100Km: number;
    fuelUnit: 'L' | 'kWh';
    isOutOfFuel: boolean;
    engineState: EngineIgnitionState;
    engineOffThrottlePulse: boolean;
    isRefuelling: boolean;
    isRepairing: boolean;
    fuelPrice: number;
    nearbyPump: { x: number; y: number; isBaseFuel?: boolean } | null;
    nearbyRepairBay: { x: number; y: number; isBaseGarage?: boolean } | null;
    nearbyDrivingSchool: { x: number; y: number; dist: number } | null;
    drivingSchoolPos: { x: number; y: number; dist: number } | null;
    nearbyHubDispatch: {
      hubId: HubId;
      hubName: string;
      hubColor: string;
      x: number;
      y: number;
      dist: number;
    } | null;
    nearbyDealership: {
      dealershipId: DealershipId;
      name: string;
      subtitle: string;
      accentColor: string;
      x: number;
      y: number;
      dist: number;
    } | null;
    nearbyBaseGate: {
      owned: boolean;
      yardLevel: BaseYardLevel;
      slotCapacity: number;
      x: number;
      y: number;
      dist: number;
    } | null;
    nearbyBaseDispatch: {
      x: number;
      y: number;
      dist: number;
      companyName: string;
      companyTag: string;
      accentColor: string;
    } | null;
    nearbyFerry: {
      terminalId: FerryTerminalId;
      terminalName: string;
      shortName: string;
      color: string;
      x: number;
      y: number;
      dist: number;
      truckOnDeck: boolean;
      trailerOnDeck: boolean;
      aligned: boolean;
      stopped: boolean;
      readyToBoard: boolean;
      hint: string;
    } | null;
    activeFerryCrossing: {
      routeId: string;
      fromName: string;
      toName: string;
      toBiomeLabel: string;
      distanceNm: number;
      crossingMinutes: number;
      fareEur: number;
      progress: number;
    } | null;
    gameMode: GameMode;
    isAtBase: boolean;
    companyName: string;
    companyTag: string;
    companyAccentColor: string;
    baseOwned: boolean;
    baseYardLevel: BaseYardLevel;
    baseSlotsUsed: number;
    baseSlotCapacity: number;
    baseHasDispatch: boolean;
    baseHasGarage: boolean;
    baseHasFuel: boolean;
    activeTruckId: string;
    activeTruckType: TruckType;
    activeTruckName: string;
    isRigidTruck: boolean;
    rigidPtoActive: boolean;
    rigidWorkMode: RigidWorkMode;
    rigidPayloadRatio: number;
    activeTruckUpgrades: TruckUpgrades;
    truckWear: TruckWearState;
    brakeHeat: number;
    engineTempC: number;
    engineHeat: number;
    currentBiome: WorldBiome;
    currentRoadSurface: RoadSurface | 'offroad';
    isOnIce: boolean;
    iceSlipWarning: boolean;
    snowChainsOwned: boolean;
    snowChainsMounted: boolean;
    desertCoolingOwned: boolean;
    desertCoolingActive: boolean;
    altitudeM: number;
    gradePercent: number;
    driverPoints: number;
    maxDriverPoints: number;
    trafficOffenseTier: number;
    lastTrafficFine: {
      seq: number;
      fineEur: number;
      pointsAfter: number;
      pointsLost: number;
      offenseTierAfter: number;
      multiplier: number;
      isSandbox: boolean;
      atMs: number;
    } | null;
    waterState: WaterState;
    sandSinkRatio: number;
    isBoggedInSand: boolean;
    nearbySwapTruck: { id: string; type: TruckType; name: string; dist: number } | null;
    repairDiscountRate: number;
    fuelDiscountRate: number;
    currentHubId: HubId;
    hubReputation: Record<HubId, number>;
    activeMission: ActiveMissionState | null;
    missionNavTarget: MissionNavTarget | null;
    examNavTarget: ExamNavTarget | null;
    gps: GpsHudState | null;
    lastMissionCompletion: MissionCompletionResult | null;
    coupling: {
      decoupleReady: boolean;      // coupled && stopped — the red decouple button is live
      coupledName: string | null;  // cargo of the trailer currently coupled
      blocked: string | null;      // sitting in a locked trailer's kingpin zone (amber icon)
      notice: string | null;       // transient toast from coupling actions
      noticeKind: 'info' | 'blocked' | 'success'; // toast styling
      noticeSeq: number;           // increments on every notice (toast trigger)
      noticeDurationMs: number;    // toast display duration in ms
    };
  } = {
    speedKmh: 0,
    steeringDeg: 0,
    articulationDeg: 0,
    isJackknifed: false,
    isMechanicalLocked: false,
    jackknifeSeverity: 0,
    tailSwingPx: 0,
    offTrackingPx: 0,
    isReversing: false,
    collisions: 0,
    fragileHealth: 100,
    truckHealth: 100,
    truckDamage: createCleanTruckDamage(),
    trailerHealth: 100,
    pupTrailerHealth: null,
    hasCoupledTrailer: false,
    cargoHealth: 100,
    currentGForce: 0,
    peakGForce: 0,
    weather: 'clear',
    weatherDynamic: true,
    weatherCondition: 'clear',
    rainIntensity: 0,
    stormIntensity: 0,
    fogDensity: 0,
    cloudCover: 0.22,
    roadWetness: 0,
    windSpeedKmh: 23,
    windGustIntensity: 0,
    windDirDeg: 112,
    headlightMode: 'off',
    autoHeadlights: true,
    timePeriod: 'day',
    timeClock: '09:07',
    autoTimeCycle: true,
    timeRealTime: false,
    activeLicenseExam: null,
    money: STARTING_CAREER_MONEY_EUR,
    fuelLevel: 500,
    fuelCapacity: 500,
    fuelPercent: 100,
    fuelBurnL100Km: 0,
    fuelUnit: 'L',
    isOutOfFuel: false,
    engineState: 'on',
    engineOffThrottlePulse: false,
    isRefuelling: false,
    isRepairing: false,
    fuelPrice: 1.749,
    nearbyPump: null,
    nearbyRepairBay: null,
    nearbyDrivingSchool: null,
    drivingSchoolPos: null,
    nearbyHubDispatch: null,
    nearbyDealership: null,
    nearbyBaseGate: null,
    nearbyBaseDispatch: null,
    nearbyFerry: null,
    activeFerryCrossing: null,
    gameMode: 'career',
    isAtBase: false,
    companyName: 'Transportes Atlântico',
    companyTag: 'ATL',
    companyAccentColor: '#38bdf8',
    baseOwned: false,
    baseYardLevel: 0,
    baseSlotsUsed: 1,
    baseSlotCapacity: 0,
    baseHasDispatch: false,
    baseHasGarage: false,
    baseHasFuel: false,
    activeTruckId: 'truck_iveco_daily_4x2',
    activeTruckType: 'iveco_daily_4x2',
    activeTruckName: 'Iveco Daily 4×2',
    isRigidTruck: false,
    rigidPtoActive: false,
    rigidWorkMode: 'idle',
    rigidPayloadRatio: 0,
    activeTruckUpgrades: { ...DEFAULT_TRUCK_UPGRADES },
    truckWear: createCleanTruckWear(),
    brakeHeat: 0,
    engineTempC: 86,
    engineHeat: 0,
    currentBiome: 'temperate',
    currentRoadSurface: 'asphalt',
    isOnIce: false,
    iceSlipWarning: false,
    snowChainsOwned: false,
    snowChainsMounted: false,
    desertCoolingOwned: false,
    desertCoolingActive: false,
    altitudeM: 0,
    gradePercent: 0,
    driverPoints: MAX_DRIVER_POINTS,
    maxDriverPoints: MAX_DRIVER_POINTS,
    trafficOffenseTier: 0,
    lastTrafficFine: null,
    waterState: 'none',
    sandSinkRatio: 0,
    isBoggedInSand: false,
    nearbySwapTruck: null,
    repairDiscountRate: 0,
    fuelDiscountRate: 0,
    currentHubId: 'harbor',
    hubReputation: {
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
    },
    activeMission: null,
    missionNavTarget: null,
    examNavTarget: null,
    gps: null,
    lastMissionCompletion: null,
    coupling: { decoupleReady: false, coupledName: null, blocked: null, notice: null, noticeKind: 'info', noticeSeq: 0, noticeDurationMs: 3500 },
  };

  private lastDistanceSamplePos: { x: number; y: number } | null = null;
  private bootFramesRendered: number = 0;
  private deferredSpritesStarted: boolean = false;
  private occlusionPrewarmTimerId: number | null = null;
  private occlusionPrewarmUsesIdle: boolean = false;

  constructor() {
    super({ key: 'MainScene' });
  }

  public preload() {
    this.bootFramesRendered = 0;
    this.deferredSpritesStarted = false;
    let loadedFiles = 0;
    let totalFiles = 0;
    let lastCategoryMsg = 'A carregar recursos gráficos…';

    const onProgress = (ratio: number) => {
      totalFiles = Math.max(totalFiles, this.load.totalToLoad);
      BootProgress.setAssetProgress(ratio, loadedFiles, totalFiles, lastCategoryMsg);
    };
    const onFileComplete = (key: string) => {
      loadedFiles++;
      totalFiles = Math.max(totalFiles, this.load.totalToLoad);
      lastCategoryMsg = getAssetCategoryMessage(key);
      const ratio = totalFiles > 0 ? loadedFiles / totalFiles : 1;
      BootProgress.setAssetProgress(ratio, loadedFiles, totalFiles, lastCategoryMsg);
    };
    const onFileError = () => {
      loadedFiles++;
      totalFiles = Math.max(totalFiles, this.load.totalToLoad);
    };
    const onComplete = () => {
      this.load.off(Phaser.Loader.Events.PROGRESS, onProgress);
      this.load.off(Phaser.Loader.Events.FILE_COMPLETE, onFileComplete);
      this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onFileError);
      BootProgress.setWorldStage(80, 'A construir ilha, estradas e física…');
    };

    this.load.on(Phaser.Loader.Events.PROGRESS, onProgress);
    this.load.on(Phaser.Loader.Events.FILE_COMPLETE, onFileComplete);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onFileError);
    this.load.once(Phaser.Loader.Events.COMPLETE, onComplete);

    // Launch IndexedDB lookup / Web Worker terrain overview + minimap bake in parallel with sprite downloads
    WorldOverviewCache.prewarm(WorldTerrain.DEFAULT_SEED, DEFAULT_WORLD_LAND_PATCHES);

    const activeTruckType = (() => {
      try {
        return ReputationSystem.getInstance().getActiveTruck().type;
      } catch {
        return undefined;
      }
    })();
    SpriteRegistry.preloadCritical(this, activeTruckType);
    totalFiles = this.load.totalToLoad;
    if (totalFiles > 0) {
      BootProgress.setAssetProgress(0, 0, totalFiles, 'A carregar texturas essenciais…');
    } else {
      BootProgress.setWorldStage(80, 'A construir ilha, estradas e física…');
    }
  }

  public create() {
    BootProgress.setWorldStage(84, 'A construir ilha, estradas e física…');
    this.licenseSystem = LicenseSystem.getInstance();
    this.garageSystem = GarageSystem.getInstance();
    this.timeOfDaySystem = TimeOfDaySystem.getInstance();
    this.weatherSystem = WeatherSystem.getInstance();
    this.reputationSystem = ReputationSystem.getInstance();
    this.baseSystem = BaseSystem.getInstance();
    this.missionSystem = MissionSystem.getInstance();
    // Debug hook para testes headless (scripts/smoke-test.mjs usa window.__rig)
    (window as Window & { __rig?: MainScene }).__rig = this;

    // 0. Initialize Phaser 4 WebGL dynamic lighting controller (activated dynamically outside clear noon / editor)
    this.lightingController = new LightingController(this);
    this.lightingController.initLightPool();

    // 1. Build the single procedural island world (terrain + vector roads + prefabs)
    this.world = new World(this);
    this.roadNetwork = RoadNetwork.getInstance();

    // Legacy fallback layers (empty during normal play; populated only on extreme Editor whole-island overview)
    this.flatsGraphics = this.add.graphics().setDepth(1).setLighting(false);
    this.roadFlatsGraphics = this.add.graphics().setDepth(2.4).setLighting(false);
    this.solidsGraphics = this.add.graphics().setDepth(2.8).setLighting(false);
    // Chunked GPU RenderTexture cache for static flats + ground roads + roadFlats + solids (depth 3)
    this.staticWorldChunks = new StaticWorldChunks(this, (chunkRect, scratches) => {
      let hasFlatTex = false;
      let hasRoadFlatTex = false;
      let hasSolidTex = false;
      this.world.objects.render(
        scratches.flats,
        scratches.solids,
        chunkRect,
        undefined,
        scratches.roadFlats,
        scratches.flatCtx
          ? {
              ctx: scratches.flatCtx,
              patterns: scratches.flatPatterns,
              images: scratches.flatImages,
              markUsed: () => {
                hasFlatTex = true;
              },
            }
          : null,
        scratches.solidCtx
          ? {
              ctx: scratches.solidCtx,
              images: scratches.solidImages,
              markUsed: () => {
                hasSolidTex = true;
              },
            }
          : null,
        scratches.roadFlatCtx
          ? {
              ctx: scratches.roadFlatCtx,
              patterns: scratches.roadFlatPatterns,
              images: scratches.roadFlatImages,
              markUsed: () => {
                hasRoadFlatTex = true;
              },
            }
          : null,
      );
      const hasRoadTex = this.drawGroundRoadsInto(
        scratches.roads,
        chunkRect,
        220,
        scratches.roadCtx,
        scratches.roadPatterns,
      );
      return {
        roadCmds: scratches.roads.commandBuffer.length,
        objCmds:
          scratches.flats.commandBuffer.length +
          scratches.roadFlats.commandBuffer.length +
          scratches.solids.commandBuffer.length,
        hasFlatTex,
        hasRoadTex,
        hasRoadFlatTex,
        hasSolidTex,
      };
    });
    this.bridgeSurfaceChunks = new BridgeSurfaceChunks(this);
    // Traffic light LEDs stay emissive (unlit) at depth 14.5 above cantilevered overhead signal housings
    this.lightsGraphics = this.add.graphics().setDepth(14.5).setLighting(false);
    // Seamless batched additive light pools (ground at 4.2 + overhead luminaire spill at 14.2)
    this.worldLightPools = new WorldLightPools(this);
    // Hybrid 2D raycast occlusion & shadow volumes (cached streetlamps at 4.25 + real-time headlights at 4.30/4.35)
    this.lightOcclusionSystem = new LightOcclusionSystem(this);
    // Overhead streetlamp arms & luminaires render above trucks/trailers (depth 10..12)
    this.overheadGraphics = this.add.graphics().setDepth(14).setLighting(false);
    this.overheadLightsGraphics = this.add.graphics().setDepth(14.5).setLighting(false);

    // Fallback road ribbon renderer (used only on extreme Editor overview zoom-out)
    this.roadGraphics = this.add.graphics().setDepth(2).setLighting(false);
    // Low ramp apron (z < 0.28) stays above static ground chunks (3) and below ground vehicles (9..10)
    this.rampBaseGraphics = this.add.graphics().setDepth(3.5).setLighting(false);
    // Elevated viaduct shadow (above ground lamps/vehicles) & bridge deck/rails (below layer-1 vehicles at depth 20..22)
    this.bridgeShadowGraphics = this.add.graphics().setDepth(15).setLighting(false);
    this.bridgeRoadGraphics = this.add.graphics().setDepth(16).setLighting(false);
    this.syncBridgeBarriers();
    // Gas pump & garage bay highlight layer (above vehicles, depth 11)
    this.pumpGraphics = this.add.graphics().setDepth(11).setLighting(false);
    // Mission pickup/delivery GPS marker layer (above vehicles, depth 12)
    this.missionMarkerGraphics = this.add.graphics().setDepth(12).setLighting(false);
    // Impact sparks & hood smoke (above vehicles/bridges, depth 23)
    this.impactGraphics = this.add.graphics().setDepth(23).setLighting(false);
    // Animated mountain wind turbine rotors & aviation beacons (highest world layer, depth 24)
    this.windTurbineGraphics = this.add.graphics().setDepth(24).setLighting(false);

    // Set world physics bounds (island + NW mountain expansion)
    this.matter.world.setBounds(
      World.WORLD_MIN_X,
      World.WORLD_MIN_Y,
      World.WORLD_SPAN_W,
      World.WORLD_SPAN_H,
      64,
      true,
      true,
      true,
      true,
    );
    this.matter.world.drawDebug = this.debugMatter;
    if (this.matter.world.debugGraphic) {
      this.matter.world.debugGraphic.setVisible(this.debugMatter);
      if (!this.debugMatter) this.matter.world.debugGraphic.clear();
    }

    // 2. Spawn parked independent trailers, parked fleet trucks, then active rig
    TrailerManager.getInstance(this).rebuild();
    this.parkedTruckManager = new ParkedTruckManager(this);
    this.spawnVehicleRig(this.currentVehicleConfig);
    const activeFleet = this.reputationSystem.getActiveTruck();
    if (this.reputationSystem.hasSavedFleetState()) {
      // H1: restore persisted active truck pose, fuel, wear, damage, upgrades, and model
      this.truck.applyFleetState(activeFleet);
    } else {
      this.truck.setTruckSpec(activeFleet.type, activeFleet.upgrades, false);
    }
    this.parkedTruckManager.syncWithFleet();
    this.restoreLiveSession();
    this.trafficSystem = new TrafficSystem(this, this.roadNetwork, this.world.objects, this.audio);
    this.unsubReputation?.();
    this.unsubReputation = this.reputationSystem.subscribe(() => {
      this.parkedTruckManager?.syncWithFleet();
    });

    // H1 + Session Autosave: flush live active truck & session snapshot on hide/freeze/unload
    this.pageHideFlushHandler = () => {
      this.syncActiveTruckStateToFleet(true);
    };
    this.visibilityFlushHandler = () => {
      if (document.visibilityState === 'hidden') {
        this.syncActiveTruckStateToFleet(true);
      }
    };
    this.freezeFlushHandler = () => {
      this.syncActiveTruckStateToFleet(true);
    };
    this.beforeUnloadFlushHandler = () => {
      this.syncActiveTruckStateToFleet(true);
    };
    window.addEventListener('pagehide', this.pageHideFlushHandler);
    window.addEventListener('beforeunload', this.beforeUnloadFlushHandler);
    document.addEventListener('visibilitychange', this.visibilityFlushHandler);
    document.addEventListener('freeze', this.freezeFlushHandler);

    this.events.once('shutdown', () => {
      this.syncActiveTruckStateToFleet(true);
      if (this.pageHideFlushHandler) {
        window.removeEventListener('pagehide', this.pageHideFlushHandler);
        this.pageHideFlushHandler = null;
      }
      if (this.beforeUnloadFlushHandler) {
        window.removeEventListener('beforeunload', this.beforeUnloadFlushHandler);
        this.beforeUnloadFlushHandler = null;
      }
      if (this.visibilityFlushHandler) {
        document.removeEventListener('visibilitychange', this.visibilityFlushHandler);
        this.visibilityFlushHandler = null;
      }
      if (this.freezeFlushHandler) {
        document.removeEventListener('freeze', this.freezeFlushHandler);
        this.freezeFlushHandler = null;
      }
      this.unsubReputation?.();
      this.unsubReputation = null;
      if (this.engineStartTimer) {
        this.engineStartTimer.remove(false);
        this.engineStartTimer = null;
      }
      this.audio.dispose();
      this.weatherRenderer?.destroy();
      this.weatherRenderer = null;
      this.examController?.destroy();
      this.examController = null;
      if (this.pupKingpin) {
        this.pupKingpin.destroy();
        this.pupKingpin = null;
      }
      if (this.pupTrailer) {
        this.pupTrailer.destroy();
        this.pupTrailer = null;
      }
      if (this.kingpin) {
        this.kingpin.destroy();
        this.kingpin = null;
      }
      if (this.trailer) {
        this.trailer.destroy();
        this.trailer = null;
      }
      if (this.truck) {
        this.truck.destroy();
        this.truck = undefined as unknown as Truck;
      }
      this.staticWorldChunks?.destroy();
      this.staticWorldChunks = null;
      this.bridgeSurfaceChunks?.destroy();
      this.bridgeSurfaceChunks = null;
      this.worldLightPools?.destroy();
      this.worldLightPools = null;
      this.lightingController?.destroy();
      this.lightingController = null;
      this.telemetryListeners.clear();
      this.editorModeListeners.clear();
      this.zoomListeners.clear();
      this.lastPushedTelemetrySnap = null;
      this.lastPushedZoom = Number.NaN;
      if (this.occlusionPrewarmTimerId !== null) {
        if (
          this.occlusionPrewarmUsesIdle &&
          typeof window !== 'undefined' &&
          typeof window.cancelIdleCallback === 'function'
        ) {
          window.cancelIdleCallback(this.occlusionPrewarmTimerId);
        } else {
          clearTimeout(this.occlusionPrewarmTimerId);
        }
        this.occlusionPrewarmTimerId = null;
        this.occlusionPrewarmUsesIdle = false;
      }
      this.lightOcclusionSystem?.destroy();
      this.lightOcclusionSystem = null;
      for (const txt of this.drivingSchoolTexts.values()) {
        txt.destroy();
      }
      this.drivingSchoolTexts.clear();
      for (const txt of this.hubDispatchTexts.values()) {
        txt.destroy();
      }
      this.hubDispatchTexts.clear();
      for (const txt of this.dealershipTexts.values()) {
        txt.destroy();
      }
      this.dealershipTexts.clear();
      for (const txt of this.baseBannerTexts.values()) {
        txt.destroy();
      }
      this.baseBannerTexts.clear();
      this.world?.destroy();
      this.trafficSystem?.destroy();
      this.trafficSystem = null;
      this.parkedTruckManager?.destroyAll();
      this.deliveredMissionTrailers = [];
      TrailerManager.resetInstance();
      const debugWindow = window as Window & { __rig?: MainScene };
      if (debugWindow.__rig === this) {
        delete debugWindow.__rig;
      }
    });

    // 3. Camera Setup
    this.cameras.main.setBounds(
      World.WORLD_MIN_X,
      World.WORLD_MIN_Y,
      World.WORLD_SPAN_W,
      World.WORLD_SPAN_H,
    );
    this.cameras.main.setBackgroundColor(0x0a2338); // ocean blue behind the island
    this.cameras.main.startFollow(this.truck.container, true, 0.16, 0.16);
    this.cameras.main.centerOn(this.truck.body.position.x, this.truck.body.position.y);
    // Responsive default zoom: small screens (phones) start more zoomed out
    this.cameras.main.setZoom(Phaser.Math.Clamp(
      Math.min(this.scale.width / 900, this.scale.height / 620), 0.5, 1.0,
    ));

    // Mouse wheel camera zoom (drive mode only; the editor has its own zoom handler)
    this.input.on('wheel', (_pointer: Phaser.Input.Pointer, _gameObjects: Phaser.GameObjects.GameObject[], _deltaX: number, deltaY: number) => {
      if (this.isEditorMode) return;
      const newZoom = Phaser.Math.Clamp(this.cameras.main.zoom - deltaY * 0.001, 0.45, 1.8);
      this.cameras.main.setZoom(newZoom);
      this.pushZoomIfChanged();
    });

    // Pinch-to-zoom (touch devices, drive mode): two fingers control the zoom
    this.pinchStartDist = 0;
    // NOTE: the Pointer pool lives on the InputManager (`scene.input.manager.pointers`).
    // There is no `input.activePointers` property (that's only a Game Config option), so
    // using it here would throw and silently break tap-to-refuel / pinch-to-zoom.
    const activePointers = () =>
      this.input.manager.pointers.filter((pt: Phaser.Input.Pointer) => pt.isDown);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.isEditorMode) return;
      const active = activePointers();
      if (active.length === 2) {
        this.pinchStartDist = Phaser.Math.Distance.Between(active[0].x, active[0].y, active[1].x, active[1].y);
      }
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.isEditorMode || this.pinchStartDist <= 0) return;
      const active = activePointers();
      if (active.length < 2) return;
      const d = Phaser.Math.Distance.Between(active[0].x, active[0].y, active[1].x, active[1].y);
      const factor = Phaser.Math.Clamp(d / this.pinchStartDist, 0.85, 1.18);
      this.pinchStartDist = d;
      this.adjustZoom(factor);
    });
    const endPinch = () => {
      if (activePointers().length < 2) this.pinchStartDist = 0;
    };
    this.input.on('pointerup', endPinch);
    this.input.on('pointerupoutside', endPinch);

    // Click / tap on a gas pump to refuel (single pointer, not a pinch)
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (this.isEditorMode) return;
      if (this.isPointerOverMinimap(pointer)) return;
      // Another finger still down → this was a pinch/pan, not a tap
      const active = activePointers();
      if (active.length > 0) return;
      // Convert screen pointer to world coords
      const cam = this.cameras.main;
      const worldPt = cam.getWorldPoint(pointer.x, pointer.y);
      const tx = this.truck.body.position.x;
      const ty = this.truck.body.position.y;
      for (const o of this.world.objects.gasPumps) {
        // Hit-test the pump footprint in local rotated space with screen-space padding
        // that stays comfortable at any zoom — phones start zoomed out (~0.5).
        const pad = 20 / cam.zoom;
        const halfW = o.w / 2 + pad;
        const halfH = o.h / 2 + pad;
        const pdx = worldPt.x - o.x;
        const pdy = worldPt.y - o.y;
        const pCos = Math.cos(-o.angle);
        const pSin = Math.sin(-o.angle);
        const plx = pdx * pCos - pdy * pSin;
        const ply = pdx * pSin + pdy * pCos;
        const inside = Math.abs(plx) <= halfW && Math.abs(ply) <= halfH;
        if (!inside) continue;
        const distToTruck = Phaser.Math.Distance.Between(tx, ty, o.x, o.y);
        if (distToTruck < 120) {
          const pumpX = o.x;
          const pumpY = o.y;
          this.tryRefuel(pumpX, pumpY);
        } else {
          this.setCouplingNotice('Aproxime-se da bomba para abastecer', 'info');
        }
        return;
      }

      // Tap / click on a garage repair bay to service truck & trailer (shared atomic validation in tryRepair)
      for (const bay of this.world.repairBays) {
        const dx = worldPt.x - bay.x;
        const dy = worldPt.y - bay.y;
        const cos = Math.cos(-bay.angle);
        const sin = Math.sin(-bay.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const pad = 22 / cam.zoom;
        if (Math.abs(lx) <= bay.width / 2 + pad && Math.abs(ly) <= bay.height / 2 + pad) {
          this.tryRepair(bay.x, bay.y);
          return;
        }
      }

      // Tap / click on the Driving School reception bay (or building) to open license exams
      for (const school of this.world.drivingSchoolZones) {
        const dx = worldPt.x - school.x;
        const dy = worldPt.y - school.y;
        const cos = Math.cos(-school.angle);
        const sin = Math.sin(-school.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const pad = 26 / cam.zoom;
        const inBay = Math.abs(lx) <= school.width / 2 + pad && Math.abs(ly) <= school.height / 2 + pad;
        const bdx = worldPt.x - school.buildingX;
        const bdy = worldPt.y - school.buildingY;
        const blx = bdx * cos - bdy * sin;
        const bly = bdx * sin + bdy * cos;
        const inBuilding = Math.abs(blx) <= school.buildingW / 2 + pad && Math.abs(bly) <= school.buildingH / 2 + pad;
        if (!inBay && !inBuilding) continue;
        if (this.truck.layer === 0 && this.isPointInZoneBay(tx, ty, school)) {
          this.events.emit('open-driving-school');
        } else {
          this.setCouplingNotice('Entre na área reservada da Escola de Camionagem para fazer exames', 'info');
        }
        return;
      }

      // Tap / click on a HUB Dispatch HQ reception bay (or building) to access missions departing from that HUB
      for (const hq of this.world.hubDispatchZones) {
        const dx = worldPt.x - hq.x;
        const dy = worldPt.y - hq.y;
        const cos = Math.cos(-hq.angle);
        const sin = Math.sin(-hq.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const pad = 26 / cam.zoom;
        const inBay = Math.abs(lx) <= hq.width / 2 + pad && Math.abs(ly) <= hq.height / 2 + pad;
        const bdx = worldPt.x - hq.buildingX;
        const bdy = worldPt.y - hq.buildingY;
        const blx = bdx * cos - bdy * sin;
        const bly = bdx * sin + bdy * cos;
        const inBuilding = Math.abs(blx) <= hq.buildingW / 2 + pad && Math.abs(bly) <= hq.buildingH / 2 + pad;
        if (!inBay && !inBuilding) continue;
        if (this.truck.layer === 0 && this.isPointInZoneBay(tx, ty, hq)) {
          this.events.emit('open-hub-missions', hq.hubId);
        } else {
          this.setCouplingNotice(`Entre na área reservada do despacho de ${hq.hubName} para aceder às missões`, 'info');
        }
        return;
      }

      // Tap / click on a Truck Dealership ("Stand") reception bay or building to browse & acquire trucks
      for (const stand of this.world.dealershipZones) {
        const dx = worldPt.x - stand.x;
        const dy = worldPt.y - stand.y;
        const cos = Math.cos(-stand.angle);
        const sin = Math.sin(-stand.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const pad = 26 / cam.zoom;
        const inBay = Math.abs(lx) <= stand.width / 2 + pad && Math.abs(ly) <= stand.height / 2 + pad;
        const bdx = worldPt.x - stand.buildingX;
        const bdy = worldPt.y - stand.buildingY;
        const blx = bdx * cos - bdy * sin;
        const bly = bdx * sin + bdy * cos;
        const inBuilding = Math.abs(blx) <= stand.buildingW / 2 + pad && Math.abs(bly) <= stand.buildingH / 2 + pad;
        if (!inBay && !inBuilding) continue;
        if (this.truck.layer === 0 && this.isPointInZoneBay(tx, ty, stand)) {
          this.events.emit('open-dealership', stand.dealershipId);
        } else {
          this.setCouplingNotice(`Entre na zona de receção do ${stand.name} para ver os camiões disponíveis`, 'info');
        }
        return;
      }

      // Tap / click on Base Dispatch or Base Gate zone
      const baseGeom = this.baseSystem.getWorldGeometry();
      if (baseGeom.dispatchZone && this.baseSystem.canStartMissionsFromBase()) {
        const dz = baseGeom.dispatchZone;
        if (isPointInsideWorldZone(worldPt.x, worldPt.y, dz, 36 / cam.zoom)) {
          if (this.truck.layer === 0 && isPointInsideWorldZone(tx, ty, dz, 10)) {
            this.events.emit('open-base-missions');
          } else {
            this.setCouplingNotice('Entre na área de receção do Despacho da Base para abrir missões', 'info');
          }
          return;
        }
      }
      if (isPointInsideWorldZone(worldPt.x, worldPt.y, baseGeom.gateZone, 36 / cam.zoom)) {
        if (this.truck.layer === 0 && isPointInsideWorldZone(tx, ty, baseGeom.gateZone, 14)) {
          this.events.emit('open-base-modal');
        } else {
          this.events.emit('open-base-modal');
        }
        return;
      }

      // Tap / click on an unlocked parked fleet truck to take control
      const tappedTruck = this.parkedTruckManager?.findAtPoint(worldPt.x, worldPt.y, 64);
      if (tappedTruck) {
        this.trySwapTruck(tappedTruck.id);
        return;
      }
    });

    // 4. Weather Layers & Exam Controller
    this.weatherRenderer = new WeatherRenderer(this, this.weatherSystem, this.audio);
    this.examController = new ExamController(
      this,
      this.licenseSystem,
      this.garageSystem,
      this.roadNetwork,
      this.world,
    );

    // 4b. Minimap HUD (dedicated overlay scene so camera zoom never scales it)
    this.createMinimap();

    // 5. Keyboard Hotkeys (always ignored while typing in HTML inputs / selects / textareas)
    if (this.input.keyboard) {
      // Toggle Editor Mode with Tab (EditorScene handles exiting when active)
      this.input.keyboard.on('keydown-TAB', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event)) return;
        event.preventDefault();
        if (!this.isEditorMode) this.toggleEditorMode();
      });

      // Toggle Debug Wireframe with P
      this.input.keyboard.on('keydown-P', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event)) return;
        this.togglePhysicsDebug();
      });

      // Reset Truck Spawn / Emergency Tow with R
      this.input.keyboard.on('keydown-R', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.resetVehicleToSpawn();
      });

      // Decouple trailers with C (coupling itself is automatic)
      this.input.keyboard.on('keydown-C', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.decoupleAction();
      });

      // Refuel at a gas pump with F
      this.input.keyboard.on('keydown-F', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.tryRefuel();
      });

      // Repair at a garage service bay, open Ferry terminal, Driving School exams, HUB/Base Dispatch, Dealership Stand, or Base Gate with E
      this.input.keyboard.on('keydown-E', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode || this.activeFerryCrossing) return;
        if (this.nearbyFerry?.readyToBoard) {
          this.events.emit('open-ferry', this.nearbyFerry.terminalId);
        } else if (this.nearbyRepairBay) {
          this.tryRepair();
        } else if (this.nearbyDrivingSchool) {
          this.events.emit('open-driving-school');
        } else if (this.nearbyDealership) {
          this.events.emit('open-dealership', this.nearbyDealership.dealershipId);
        } else if (this.nearbyHubDispatch) {
          this.events.emit('open-hub-missions', this.nearbyHubDispatch.hubId);
        } else if (this.nearbyBaseDispatch) {
          this.events.emit('open-base-missions');
        } else if (this.nearbyBaseGate) {
          this.events.emit('open-base-modal');
        } else {
          this.tryRepair();
        }
      });

      // Swap into nearby parked fleet truck with T
      this.input.keyboard.on('keydown-T', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.trySwapTruck();
      });

      // Mount / unmount portable Snow Chains with N
      this.input.keyboard.on('keydown-N', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.toggleSnowChains();
      });

      // Cycle headlights manually (Off -> Low -> High -> Off) with L; auto re-activates when beams are turned ON
      this.input.keyboard.on('keydown-L', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        if (this.truck) {
          this.truck.cycleHeadlights();
        }
      });

      // Toggle rigid truck PTO / hydraulic mechanism (mixer chute, tipper bed, crane, tail-lift, winch) with V
      this.input.keyboard.on('keydown-V', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.toggleRigidPto();
      });

      // Toggle truck engine ignition ON/OFF with I
      this.input.keyboard.on('keydown-I', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event) || this.isEditorMode) return;
        this.toggleIgnition();
      });

      // Truck air horn (hold H to sound, release to stop)
      this.input.keyboard.on('keydown-H', (event: KeyboardEvent) => {
        if (event.repeat || this.isTypingInInput(event) || this.isEditorMode) return;
        this.startHorn();
      });
      this.input.keyboard.on('keyup-H', () => {
        this.stopHorn();
      });
    }

    // 6. Sound Synthesis Init & Resume on Any User Interaction (TouchControls, HUD, keyboard, or canvas)
    this.audio.attachGestureUnlock();

    // Listen to garage system & dynamic weather updates
    const syncWeatherGripNow = () => {
      if (!this.sys?.isActive() || !this.truck?.body) return;
      const mod = this.garageSystem.getActiveModifier();
      const hours = this.timeOfDaySystem.getSnapshot(mod === 'night').dayProgress * 24;
      this.localWeather = this.weatherSystem.stepPlayerWeather(
        0,
        this.truck.body.position.x,
        this.truck.body.position.y,
        this.truck.altitudeM,
        hours,
        mod,
      );
      this.lastAppliedSurfaceGrip = this.localWeather.surfaceGrip;
      this.truck.setSurfaceGrip(this.localWeather.surfaceGrip);
    };
    const unsubGarWeather = this.garageSystem.subscribe(syncWeatherGripNow);
    const unsubDynWeather = this.weatherSystem.subscribe(syncWeatherGripNow);
    const cleanupWeatherSubs = () => {
      unsubGarWeather();
      unsubDynWeather();
    };
    this.events.once('shutdown', cleanupWeatherSubs);
    this.events.once('destroy', cleanupWeatherSubs);

    BootProgress.setRenderStage();
    this.game.events.emit('main-scene-ready', this);
  }

  // ==========================================
  // PUSH-BASED HUD SUBSCRIPTIONS (P2-03)
  // ==========================================

  /** Subscribes to throttled (~10 Hz) change-filtered telemetry snapshots. */
  public subscribeTelemetry(listener: (snap: MainScene['telemetry']) => void): () => void {
    this.telemetryListeners.add(listener);
    const snap = cloneTelemetrySnapshot(this.telemetry);
    this.lastPushedTelemetrySnap = snap;
    listener(snap);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  /** Subscribes to editor-mode toggle changes. */
  public subscribeEditorMode(listener: (isEditor: boolean) => void): () => void {
    this.editorModeListeners.add(listener);
    listener(this.isEditorMode);
    return () => {
      this.editorModeListeners.delete(listener);
    };
  }

  /** Subscribes to camera zoom changes (covers both Driving Mode and Editor Mode). */
  public subscribeZoom(listener: (zoom: number) => void): () => void {
    this.zoomListeners.add(listener);
    const rounded = Math.round((this.cameras?.main?.zoom ?? 1) * 100) / 100;
    this.lastPushedZoom = rounded;
    listener(rounded);
    return () => {
      this.zoomListeners.delete(listener);
    };
  }

  private pushTelemetryIfChanged(nowMs: number, force = false): void {
    if (this.telemetryListeners.size === 0) return;
    if (!force && nowMs - this.lastTelemetryPushMs < 95) return;
    this.lastTelemetryPushMs = nowMs;
    if (!hasTelemetryChanged(this.lastPushedTelemetrySnap, this.telemetry)) return;
    const snap = cloneTelemetrySnapshot(this.telemetry);
    this.lastPushedTelemetrySnap = snap;
    this.telemetryListeners.forEach((fn) => fn(snap));
  }

  private pushZoomIfChanged(): void {
    if (this.zoomListeners.size === 0) return;
    const rounded = Math.round((this.cameras?.main?.zoom ?? 1) * 100) / 100;
    if (Number.isFinite(this.lastPushedZoom) && Math.abs(rounded - this.lastPushedZoom) < 0.01) {
      return;
    }
    this.lastPushedZoom = rounded;
    this.zoomListeners.forEach((fn) => fn(rounded));
  }

  /**
   * Renders the elevated neon signboard & floating name for every editable `hub_sign`
   * object in the world. Non-dominant hubs show a crisp, always-visible architectural
   * totem; dominant hubs (100% progress) light up with a pulsing neon halo & glow.
   */
  private drawHubSigns(time: number, view: Phaser.Geom.Rectangle) {
    if (!this.hubSignsGraphics) {
      this.hubSignsGraphics = this.add.graphics().setDepth(13);
    }

    const signs = this.world.objects.hubSigns;
    const M = 260;
    const vx0 = view.x - M;
    const vy0 = view.y - M;
    const vx1 = view.x + view.width + M;
    const vy1 = view.y + view.height + M;

    // Collect visible signs & detect whether any visible hub is dominant (needs pulsing animation)
    const activeIds = new Set<string>();
    const visibleSigns: Array<{
      sign: (typeof signs)[number];
      dominant: boolean;
      col: number;
      hexColor: string;
      displayText: string;
    }> = [];
    let anyVisibleDominant = false;
    let stateKey = `${this.world.objects.version}|`;

    for (const sign of signs) {
      activeIds.add(sign.id);
      const inView = sign.x >= vx0 && sign.x <= vx1 && sign.y >= vy0 && sign.y <= vy1;
      if (!inView) {
        const existingText = this.hubSignTexts.get(sign.id);
        if (existingText && existingText.visible) existingText.setVisible(false);
        continue;
      }
      const hubId =
        typeof sign.params?.hubId === 'string' && sign.params.hubId.trim().length > 0
          ? sign.params.hubId.trim()
          : sign.id;
      const hub = this.garageSystem.hasHub(hubId) ? this.garageSystem.getHub(hubId) : null;
      const dominant = !!hub && hub.isDominant;
      if (dominant) anyVisibleDominant = true;
      const rawColor = hub?.color ?? (typeof sign.params?.color === 'string' ? sign.params.color : '#38bdf8');
      const col = hub?.neonColorHex ?? parseInt(rawColor.replace('#', '') || '38bdf8', 16);
      const hexColor = '#' + col.toString(16).padStart(6, '0');
      const label = (hub?.name ?? String(sign.params?.name || 'NOVO HUB')).toUpperCase();
      const badge = (hub?.badge ?? String(sign.params?.badge || 'HUB')).toUpperCase().slice(0, 8);
      const displayText = badge ? `[${badge}] ${label}` : label;
      stateKey += `${sign.id}:${sign.x},${sign.y}:${dominant ? 1 : 0}:${col}:${displayText}|`;
      visibleSigns.push({ sign, dominant, col, hexColor, displayText });
    }

    // Destroy text labels belonging to deleted hub_sign objects
    for (const [id, txt] of this.hubSignTexts.entries()) {
      if (!activeIds.has(id)) {
        txt.destroy();
        this.hubSignTexts.delete(id);
      }
    }

    // Skip expensive Graphics clear/redraw unless visible signs changed or a dominant hub needs a ~15Hz pulse tick
    const needsPulse = anyVisibleDominant && time - this.lastHubSignPulseAt >= 66;
    if (stateKey === this.lastHubSignStateKey && !needsPulse) {
      return;
    }
    this.lastHubSignStateKey = stateKey;
    if (anyVisibleDominant) this.lastHubSignPulseAt = time;

    const g = this.hubSignsGraphics;
    g.clear();
    if (visibleSigns.length === 0) {
      g.setVisible(false);
      return;
    }
    g.setVisible(true);

    const pulse = 0.5 + 0.5 * Math.sin(time / 320);
    for (const item of visibleSigns) {
      const { sign, dominant, col, hexColor, displayText } = item;
      const x = sign.x;
      const y = sign.y;

      // Ground halo (vibrant pulsing when dominant, subtle ring otherwise)
      if (dominant) {
        g.fillStyle(col, 0.1 + 0.07 * pulse);
        g.fillCircle(x, y + 12, 48 + 7 * pulse);
      } else {
        g.fillStyle(col, 0.055);
        g.fillCircle(x, y + 12, 34);
      }

      // Steel mast
      g.fillStyle(0x0f172a, 1);
      g.fillRect(x - 3, y - 16, 6, 36);
      g.fillStyle(0x475569, 0.85);
      g.fillRect(x - 1, y - 14, 2, 32);

      // Signboard panel
      g.fillStyle(0x020617, 0.93);
      g.fillRoundedRect(x - 34, y - 66, 68, 52, 8);
      g.lineStyle(dominant ? 2.4 : 1.8, col, dominant ? 0.85 + 0.15 * pulse : 0.72);
      g.strokeRoundedRect(x - 34, y - 66, 68, 52, 8);

      // Header color strip + glyph bars
      const barAlpha = dominant ? 0.75 + 0.25 * pulse : 0.62;
      g.fillStyle(col, barAlpha);
      g.fillRect(x - 24, y - 56, 48, 5);
      g.fillStyle(col, dominant ? 0.7 + 0.3 * pulse : 0.45);
      g.fillRect(x - 20, y - 45, 34, 4);
      g.fillRect(x - 20, y - 36, 22, 4);
      g.fillRect(x - 20, y - 27, 14, 4);

      // Status LED dot on top-right of panel
      g.fillStyle(dominant ? 0x4ade80 : col, dominant ? 0.85 + 0.15 * pulse : 0.7);
      g.fillCircle(x + 23, y - 31, dominant ? 3.5 : 2.5);

      // Dynamic text label above signboard — ONLY call setText/setColor when changed (avoids per-frame texImage2D!)
      let text = this.hubSignTexts.get(sign.id);
      if (!text) {
        text = this.add.text(x, y - 82, displayText, {
          fontFamily: 'monospace',
          fontSize: '12px',
          fontStyle: 'bold',
          color: hexColor,
          stroke: '#020617',
          strokeThickness: 4,
        }).setOrigin(0.5).setDepth(13);
        text.setData('lastColor', hexColor);
        this.hubSignTexts.set(sign.id, text);
      } else {
        if (text.text !== displayText) text.setText(displayText);
        if (text.getData('lastColor') !== hexColor) {
          text.setColor(hexColor);
          text.setData('lastColor', hexColor);
        }
        if (text.x !== x || text.y !== y - 82) {
          text.setPosition(x, y - 82);
        }
      }
      text.setAlpha(dominant ? 0.85 + 0.15 * pulse : 0.9);
      text.setVisible(true);
    }
  }

  /** Renders a crisp floating academy roof banner above every Driving School headquarters building. */
  private drawDrivingSchoolSigns(view: Phaser.Geom.Rectangle) {
    const zones = this.world.drivingSchoolZones;
    const M = 260;
    const vx0 = view.x - M;
    const vy0 = view.y - M;
    const vx1 = view.x + view.width + M;
    const vy1 = view.y + view.height + M;
    const activeIds = new Set<string>();

    for (const z of zones) {
      activeIds.add(z.buildingId);
      const inView = z.buildingX >= vx0 && z.buildingX <= vx1 && z.buildingY >= vy0 && z.buildingY <= vy1;
      const existing = this.drivingSchoolTexts.get(z.buildingId);
      if (!inView) {
        if (existing && existing.visible) existing.setVisible(false);
        continue;
      }
      const lx = z.buildingX;
      const ly = z.buildingY - z.buildingH / 2 - 26;
      if (!existing) {
        const txt = this.add.text(lx, ly, 'ESCOLA DE CAMIONAGEM', {
          fontFamily: 'monospace',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#fde047',
          backgroundColor: '#020617cc',
          padding: { x: 8, y: 4 },
          stroke: '#020617',
          strokeThickness: 3,
        }).setOrigin(0.5).setDepth(13);
        this.drivingSchoolTexts.set(z.buildingId, txt);
      } else {
        if (existing.x !== lx || existing.y !== ly) existing.setPosition(lx, ly);
        if (!existing.visible) existing.setVisible(true);
      }
    }

    for (const [id, txt] of this.drivingSchoolTexts.entries()) {
      if (!activeIds.has(id)) {
        txt.destroy();
        this.drivingSchoolTexts.delete(id);
      }
    }
  }

  /** Renders a floating dispatch roof banner above every regional HUB headquarters building. */
  private drawHubDispatchSigns(view: Phaser.Geom.Rectangle) {
    const zones = this.world.hubDispatchZones;
    const M = 260;
    const vx0 = view.x - M;
    const vy0 = view.y - M;
    const vx1 = view.x + view.width + M;
    const vy1 = view.y + view.height + M;
    const activeIds = new Set<string>();

    for (const z of zones) {
      activeIds.add(z.buildingId);
      const inView = z.buildingX >= vx0 && z.buildingX <= vx1 && z.buildingY >= vy0 && z.buildingY <= vy1;
      const existing = this.hubDispatchTexts.get(z.buildingId);
      if (!inView) {
        if (existing && existing.visible) existing.setVisible(false);
        continue;
      }
      const label = `DESPACHO · ${z.hubName.toUpperCase()}`;
      const lx = z.buildingX;
      const halfSpanY =
        Math.abs(Math.sin(z.angle)) * (z.buildingW / 2) +
        Math.abs(Math.cos(z.angle)) * (z.buildingH / 2);
      const ly = z.buildingY - halfSpanY - 24;
      if (!existing) {
        const txt = this.add.text(lx, ly, label, {
          fontFamily: 'monospace',
          fontSize: '12px',
          fontStyle: 'bold',
          color: z.hubColor,
          backgroundColor: '#020617cc',
          padding: { x: 8, y: 4 },
          stroke: '#020617',
          strokeThickness: 3,
        }).setOrigin(0.5).setDepth(13);
        this.hubDispatchTexts.set(z.buildingId, txt);
      } else {
        if (existing.text !== label) existing.setText(label);
        if (existing.style.color !== z.hubColor) existing.setColor(z.hubColor);
        if (existing.x !== lx || existing.y !== ly) existing.setPosition(lx, ly);
        if (!existing.visible) existing.setVisible(true);
      }
    }

    for (const [id, txt] of this.hubDispatchTexts.entries()) {
      if (!activeIds.has(id)) {
        txt.destroy();
        this.hubDispatchTexts.delete(id);
      }
    }
  }

  /** Renders a floating showroom roof banner above every Truck Dealership ("Stand") building. */
  private drawDealershipSigns(view: Phaser.Geom.Rectangle) {
    const zones = this.world.dealershipZones;
    const M = 260;
    const vx0 = view.x - M;
    const vy0 = view.y - M;
    const vx1 = view.x + view.width + M;
    const vy1 = view.y + view.height + M;
    const activeIds = new Set<string>();

    for (const z of zones) {
      activeIds.add(z.buildingId);
      const inView = z.buildingX >= vx0 && z.buildingX <= vx1 && z.buildingY >= vy0 && z.buildingY <= vy1;
      const existing = this.dealershipTexts.get(z.buildingId);
      if (!inView) {
        if (existing && existing.visible) existing.setVisible(false);
        continue;
      }
      const label = `STAND · ${z.shortName.toUpperCase()}`;
      const lx = z.buildingX;
      const halfSpanY =
        Math.abs(Math.sin(z.angle)) * (z.buildingW / 2) +
        Math.abs(Math.cos(z.angle)) * (z.buildingH / 2);
      const ly = z.buildingY - halfSpanY - 24;
      if (!existing) {
        const txt = this.add.text(lx, ly, label, {
          fontFamily: 'monospace',
          fontSize: '12px',
          fontStyle: 'bold',
          color: z.accentColor,
          backgroundColor: '#020617dd',
          padding: { x: 8, y: 4 },
          stroke: '#020617',
          strokeThickness: 3,
        }).setOrigin(0.5).setDepth(13);
        this.dealershipTexts.set(z.buildingId, txt);
      } else {
        if (existing.text !== label) existing.setText(label);
        if (existing.style.color !== z.accentColor) existing.setColor(z.accentColor);
        if (existing.x !== lx || existing.y !== ly) existing.setPosition(lx, ly);
        if (!existing.visible) existing.setVisible(true);
      }
    }

    for (const [id, txt] of this.dealershipTexts.entries()) {
      if (!activeIds.has(id)) {
        txt.destroy();
        this.dealershipTexts.delete(id);
      }
    }
  }

  /** Renders dynamic floating banners for the player's Company Base & its active facilities. */
  private drawBaseSigns(view: Phaser.Geom.Rectangle) {
    const geom = this.baseSystem.getWorldGeometry();
    const baseState = this.baseSystem.getBaseState();
    const company = this.baseSystem.getCompanyProfile();
    const M = 280;
    const vx0 = view.x - M;
    const vy0 = view.y - M;
    const vx1 = view.x + view.width + M;
    const vy1 = view.y + view.height + M;

    const specs: Array<{ key: string; x: number; y: number; label: string; color: string }> = [
      {
        key: 'gate',
        x: geom.gateZone.x,
        y: geom.gateZone.y - 68,
        label: baseState.owned
          ? `[${company.tag}] ${company.name.toUpperCase()} · Nv.${baseState.yardLevel}`
          : 'TERRENO BASE À VENDA · 22.000 €',
        color: baseState.owned ? company.accentColor : '#fbbf24',
      },
    ];
    if (geom.dispatchZone) {
      specs.push({
        key: 'dispatch',
        x: geom.dispatchZone.x,
        y: geom.dispatchZone.y - 120,
        label: `DESPACHO · ${company.tag}`,
        color: '#22d3ee',
      });
    }
    if (geom.garageBay) {
      specs.push({
        key: 'garage',
        x: geom.garageBay.x,
        y: geom.garageBay.y - 134,
        label: `GARAGEM ${company.tag} (−55%)`,
        color: '#34d399',
      });
    }
    if (geom.fuelZone) {
      specs.push({
        key: 'fuel',
        x: geom.fuelZone.x,
        y: geom.fuelZone.y - 78,
        label: `BOMBAS ${company.tag} (−55%)`,
        color: '#f59e0b',
      });
    }

    const activeKeys = new Set<string>();
    for (const s of specs) {
      activeKeys.add(s.key);
      const inView = s.x >= vx0 && s.x <= vx1 && s.y >= vy0 && s.y <= vy1;
      const existing = this.baseBannerTexts.get(s.key);
      if (!inView) {
        if (existing && existing.visible) existing.setVisible(false);
        continue;
      }
      if (!existing) {
        const txt = this.add.text(s.x, s.y, s.label, {
          fontFamily: 'monospace',
          fontSize: '12px',
          fontStyle: 'bold',
          color: s.color,
          backgroundColor: '#020617dd',
          padding: { x: 8, y: 4 },
          stroke: '#020617',
          strokeThickness: 3,
        }).setOrigin(0.5).setDepth(13);
        this.baseBannerTexts.set(s.key, txt);
      } else {
        if (existing.text !== s.label) existing.setText(s.label);
        if (existing.style.color !== s.color) existing.setColor(s.color);
        if (existing.x !== s.x || existing.y !== s.y) existing.setPosition(s.x, s.y);
        if (!existing.visible) existing.setVisible(true);
      }
    }

    for (const [k, txt] of this.baseBannerTexts.entries()) {
      if (!activeKeys.has(k)) {
        txt.destroy();
        this.baseBannerTexts.delete(k);
      }
    }
  }

  /** Returns the exam departure spawn pose inside the nearest Driving School yard, if one exists. */
  public getDrivingSchoolExamSpawn(): { x: number; y: number; angle: number } | null {
    const zones = this.world?.drivingSchoolZones ?? [];
    if (zones.length === 0) return null;
    const tx = this.truck?.body?.position?.x ?? this.world.spawnPoint.x;
    const ty = this.truck?.body?.position?.y ?? this.world.spawnPoint.y;
    let best = zones[0];
    let bestD = Phaser.Math.Distance.Between(tx, ty, best.x, best.y);
    for (let i = 1; i < zones.length; i++) {
      const d = Phaser.Math.Distance.Between(tx, ty, zones[i].x, zones[i].y);
      if (d < bestD) {
        best = zones[i];
        bestD = d;
      }
    }
    return {
      x: best.examSpawnX,
      y: best.examSpawnY,
      angle: best.examSpawnAngleDeg,
    };
  }

  /** Single source of truth for syncing live active truck state (pose, fuel, damage, wear) into ReputationSystem. */
  public syncActiveTruckStateToFleet(persist: boolean = false): void {
    if (!this.truck || !this.reputationSystem || !this.garageSystem) return;
    if (this.licenseSystem?.getActiveExam().active) return;
    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    const hub = this.garageSystem.findHubForPosition(tx, ty);
    this.reputationSystem.syncActiveTruckState(this.truck.exportFleetSnapshot(hub), persist);
    if (persist) {
      this.saveLiveSession();
    }
  }

  private exportTrailerSnapshot(tr: Trailer | null): PersistedTrailerPose | null {
    if (!tr) return null;
    return {
      type: tr.type,
      x: tr.body.position.x,
      y: tr.body.position.y,
      angle: tr.body.angle,
      layer: tr.layer,
      trailerHealth: tr.trailerHealth,
      cargoHealth: tr.cargoHealth,
      rearLights: { ...tr.rearLights },
      maxGForce: tr.maxGForce,
      originWobjId: tr.originWobjId ?? tr.wobjId,
    };
  }

  /** Persists complete live gameplay state (active mission, coupled/loose mission trailers, Sandbox truck, time, GPS). */
  public saveLiveSession(): void {
    if (this.isRestoringSession || !this.truck || !this.reputationSystem || !this.garageSystem || this.isEditorMode) {
      return;
    }
    if (this.licenseSystem?.getActiveExam().active) return;

    const mode = this.reputationSystem.getGameMode();
    const mgr = TrailerManager.getInstance(this);
    const coupledLead = this.exportTrailerSnapshot(this.trailer);
    const coupledPup = this.exportTrailerSnapshot(this.pupTrailer);

    const missionPickupLead =
      this.missionPickupLead && this.missionPickupLead !== this.trailer && mgr.isLoose(this.missionPickupLead)
        ? this.exportTrailerSnapshot(this.missionPickupLead)
        : null;
    const missionPickupPup =
      this.missionPickupPup && this.missionPickupPup !== this.pupTrailer && mgr.isLoose(this.missionPickupPup)
        ? this.exportTrailerSnapshot(this.missionPickupPup)
        : null;

    const activeMission = this.missionSystem?.exportActiveMissionSnapshot(this.truck.rigidCargoHealth) ?? null;

    const sandboxTruck =
      mode === 'sandbox'
        ? {
            type: this.truck.truckType,
            upgrades: { ...this.truck.upgrades },
            x: this.truck.body.position.x,
            y: this.truck.body.position.y,
            angle: this.truck.body.angle,
            layer: this.truck.layer,
            fuel: this.truck.fuelLevel,
            damage: {
              ...this.truck.damage,
              rearLights: { ...this.truck.damage.rearLights },
            },
            wear: { ...this.truck.wear },
          }
        : null;

    const session: PersistedModeSession = {
      savedAt: Date.now(),
      coupledLead,
      coupledPup,
      missionPickupLead,
      missionPickupPup,
      activeMission,
      sandboxTruck,
      timeOfDay: this.timeOfDaySystem?.exportSessionState() ?? null,
      gps: this.gpsSystem?.exportSessionState() ?? null,
    };

    saveModeSession(mode, session);
  }

  private deduplicateWorldTrailerObject(wobjId: string | undefined, mgr: TrailerManager): void {
    if (!wobjId) return;
    const dup = mgr.loose.find((tr) => tr.wobjId === wobjId || tr.originWobjId === wobjId);
    if (dup) {
      mgr.removeLoose(dup);
    }
    if (this.world?.objects.get(wobjId)) {
      this.world.objects.remove(wobjId);
      this.world.version++;
    }
  }

  private restoreLooseMissionTrailerFromSnapshot(snap: PersistedTrailerPose, mgr: TrailerManager): Trailer {
    this.deduplicateWorldTrailerObject(snap.originWobjId, mgr);
    const tr = mgr.spawnAt(snap.x, snap.y, snap.type, snap.angle, false);
    tr.originWobjId = snap.originWobjId;
    tr.trailerHealth = snap.trailerHealth;
    tr.cargoHealth = snap.cargoHealth;
    tr.rearLights = { ...snap.rearLights };
    tr.maxGForce = snap.maxGForce;
    const elev = this.roadNetwork.initialLayerAt(snap.x, snap.y);
    const z = snap.layer === 1 ? 1 : elev.layer === snap.layer ? elev.z : 0;
    tr.setElevation(snap.layer, z);
    tr.syncBlocker();
    this.missionSpawnedTrailers.push(tr);
    return tr;
  }

  private restoreCoupledTrailersFromSnapshot(
    leadSnap: PersistedTrailerPose,
    pupSnap: PersistedTrailerPose | null,
    mgr: TrailerManager,
  ): void {
    if (!this.truck || this.truck.isRigid) return;
    this.deduplicateWorldTrailerObject(leadSnap.originWobjId, mgr);

    const lead = new Trailer(this, {
      x: leadSnap.x,
      y: leadSnap.y,
      angle: leadSnap.angle,
      type: leadSnap.type,
    });
    lead.originWobjId = leadSnap.originWobjId;
    lead.setPosition(leadSnap.x, leadSnap.y, leadSnap.angle);
    lead.trailerHealth = leadSnap.trailerHealth;
    lead.cargoHealth = leadSnap.cargoHealth;
    lead.rearLights = { ...leadSnap.rearLights };
    lead.maxGForce = leadSnap.maxGForce;
    lead.setCoupledState(true);

    const noseInset =
      isBitremLeadType(lead.type) ? 14 :
      lead.type === 'long_cargo' ? 18 :
      lead.type === 'flatbed_heavy' || lead.type === 'flatbed_pipes' ? 16 : 14;
    const jackknifeDeg =
      isBitremLeadType(lead.type) ? 65 :
      lead.type === 'long_cargo' ? 72 :
      lead.type === 'flatbed_heavy' || lead.type === 'flatbed_pipes' ? 73 :
      lead.type === 'timber' || lead.type === 'tanker_fuel' || lead.type === 'tanker_crude' ? 74 : 75;

    this.trailer = lead;
    this.decoupleLockout = null;
    this.kingpin = new Kingpin(this, this.truck.body, lead.body, lead.length, {
      parentOffset: { x: 0, y: this.truck.hitchOffsetY },
      trailerOffset: { x: 0, y: -lead.length / 2 + noseInset },
      jackknifeLimitDeg: jackknifeDeg,
      mechanicalLockDeg: 95,
    });

    this.currentVehicleConfig =
      lead.type === 'bitrem_lead' || lead.type === 'bitrem_pup'
        ? 'bitrem'
        : lead.type === 'bitrem_tanker_lead' || lead.type === 'bitrem_tanker_pup'
          ? 'bitrem_tanker'
          : (lead.type as VehicleConfigType);

    let pup: Trailer | null = null;
    if (pupSnap && isBitremLeadType(lead.type)) {
      this.deduplicateWorldTrailerObject(pupSnap.originWobjId, mgr);
      pup = new Trailer(this, {
        x: pupSnap.x,
        y: pupSnap.y,
        angle: pupSnap.angle,
        type: pupSnap.type,
      });
      pup.originWobjId = pupSnap.originWobjId;
      pup.setPosition(pupSnap.x, pupSnap.y, pupSnap.angle);
      pup.trailerHealth = pupSnap.trailerHealth;
      pup.cargoHealth = pupSnap.cargoHealth;
      pup.rearLights = { ...pupSnap.rearLights };
      pup.maxGForce = pupSnap.maxGForce;
      pup.setCoupledState(true);

      this.pupTrailer = pup;
      this.pupKingpin = new Kingpin(this, lead.body, pup.body, pup.length, {
        parentOffset: { x: 0, y: lead.length / 2 - 18 },
        trailerOffset: { x: 0, y: -pup.length / 2 + 14 },
        jackknifeLimitDeg: 65,
        mechanicalLockDeg: 95,
      });
    }

    const truckElev = this.roadNetwork.initialLayerAt(this.truck.body.position.x, this.truck.body.position.y);
    const leadElev = this.roadNetwork.initialLayerAt(lead.body.position.x, lead.body.position.y);
    const pupElev = pup ? this.roadNetwork.initialLayerAt(pup.body.position.x, pup.body.position.y) : null;
    const truckZ = this.truck.layer === 1 ? 1 : truckElev.layer === this.truck.layer ? truckElev.z : 0;
    const leadZ = leadSnap.layer === 1 ? 1 : leadElev.layer === leadSnap.layer ? leadElev.z : 0;
    const pupZ = pup && pupSnap ? (pupSnap.layer === 1 ? 1 : pupElev && pupElev.layer === pupSnap.layer ? pupElev.z : 0) : 0;
    const rigElevatedVisual =
      this.truck.layer === 1 || truckZ >= 0.06 ||
      leadSnap.layer === 1 || leadZ >= 0.06 ||
      (pupSnap !== null && (pupSnap.layer === 1 || pupZ >= 0.06));

    this.truck.setElevation(this.truck.layer, truckZ, rigElevatedVisual);
    lead.setElevation(leadSnap.layer, leadZ, rigElevatedVisual);
    if (pup && pupSnap) {
      pup.setElevation(pupSnap.layer, pupZ, rigElevatedVisual);
    }

    const lit = this.isWebGLLightingActive();
    this.truck.setLightingEnabled(lit);
    lead.setLightingEnabled(lit);
    pup?.setLightingEnabled(lit);
    lead.update(16, false);
    pup?.update(16, false);
  }

  /** Restores interrupted session state (active mission, coupled rig, rigid payload, Sandbox truck, time, GPS). */
  private restoreLiveSession(): void {
    if (!this.truck || !this.reputationSystem || !this.garageSystem) return;
    if (this.licenseSystem?.getActiveExam().active) return;

    const mode = this.reputationSystem.getGameMode();
    const session = loadModeSession(mode);
    if (!session) return;

    this.isRestoringSession = true;
    try {
      if (session.timeOfDay) {
        this.timeOfDaySystem.restoreSessionState(session.timeOfDay);
      }

      if (mode === 'sandbox' && session.sandboxTruck) {
        const hub = this.garageSystem.findHubForPosition(session.sandboxTruck.x, session.sandboxTruck.y);
        const applied = this.reputationSystem.applySandboxActiveTruckSnapshot(session.sandboxTruck, hub);
        this.truck.applyFleetState(applied);
        this.parkedTruckManager?.syncWithFleet();
      }

      const tx = this.truck.body.position.x;
      const ty = this.truck.body.position.y;
      const truckElev = this.roadNetwork.initialLayerAt(tx, ty);
      const truckZ = this.truck.layer === 1 ? 1 : truckElev.layer === this.truck.layer ? truckElev.z : 0;
      this.truck.setElevation(this.truck.layer, truckZ, this.truck.layer === 1 || truckZ >= 0.06);
      this.truck.setLightingEnabled(this.isWebGLLightingActive());

      const mgr = TrailerManager.getInstance(this);
      if (session.coupledLead && !this.truck.isRigid) {
        this.restoreCoupledTrailersFromSnapshot(session.coupledLead, session.coupledPup, mgr);
      }

      if (session.missionPickupLead) {
        this.missionPickupLead = this.restoreLooseMissionTrailerFromSnapshot(session.missionPickupLead, mgr);
      }
      if (session.missionPickupPup) {
        this.missionPickupPup = this.restoreLooseMissionTrailerFromSnapshot(session.missionPickupPup, mgr);
      }

      if (session.activeMission) {
        const res = this.missionSystem.restoreActiveMissionSnapshot(session.activeMission);
        if (res.ok && res.state) {
          this.missionCollisionTracker = this.getTotalRigCollisions();
          const st = res.state;
          if (st.isRigidMission) {
            this.truck.rigidCargoHealth = res.rigidCargoHealth ?? 100;
            const cargoKind = st.mission.rigidCargoKind ?? 'pallets';
            const loadedDrag = st.mission.rigidPayloadDrag ?? 1.2;
            if (st.phase === 'pickup') {
              const prog = Phaser.Math.Clamp(st.loadHoldSec / Math.max(0.1, st.loadRequiredSec), 0, 1);
              this.truck.setRigidPayloadState({
                mode: 'idle',
                payloadRatio: prog,
                workProgress: prog,
                cargoKind,
                payloadDragFactor: 1 + (loadedDrag - 1) * prog,
              });
            } else {
              const totalStops = Math.max(1, st.totalStops);
              const baseRemaining = Math.max(0, (totalStops - st.currentStopIndex) / totalStops);
              this.truck.setRigidPayloadState({
                mode: 'loaded',
                payloadRatio: baseRemaining,
                workProgress: 0,
                cargoKind,
                payloadDragFactor: 1 + (loadedDrag - 1) * baseRemaining,
              });
            }
          } else if (st.phase === 'pickup' && !this.missionPickupLead) {
            this.ensureMissionPickupTrailer(st.mission);
          }
          this.setCouplingNotice(
            `Sessão restaurada — missão retomada: ${st.mission.title}`,
            'info',
            5500,
          );
        }
      }

      if (session.gps) {
        this.gpsSystem.restoreSessionState(session.gps);
      }

      this.missionCollisionTracker = this.getTotalRigCollisions();
    } finally {
      this.isRestoringSession = false;
    }
  }

  private getSingleRigOffset(configType: VehicleConfigType): number {
    const hitchDelta = (this.truck?.hitchOffsetY ?? 35) - 35;
    let base: number;
    switch (configType) {
      case 'long_cargo': base = 155; break;
      case 'flatbed_heavy': base = 140; break;
      case 'flatbed_pipes': base = 136; break;
      case 'tanker_crude': base = 132; break;
      case 'timber': base = 131; break;
      case 'tanker_fuel': base = 128; break;
      case 'tanker_chemical': base = 122; break;
      case 'livestock_cattle': base = 122; break;
      case 'silo_bulk': base = 119; break;
      case 'container_hazmat': base = 117; break;
      case 'tanker_hazmat': base = 117; break;
      case 'livestock_equine': base = 115; break;
      case 'bitrem':
      case 'bitrem_tanker': base = 87.5; break;
      default: base = 115; break;
    }
    return base + hitchDelta;
  }

  public spawnVehicleRig(
    configType: VehicleConfigType,
    options: { repair?: boolean; spawnOverride?: { x: number; y: number; angle: number } } = {},
  ) {
    if (configType !== 'solo' && this.truck?.isRigid) {
      configType = 'solo';
      this.setCouplingNotice('Camião rígido não possui quinta-roda para semi-reboques', 'blocked');
    }
    this.currentVehicleConfig = configType;

    // Destroy existing trailers and joints
    if (this.pupKingpin) {
      this.pupKingpin.destroy();
      this.pupKingpin = null;
    }
    if (this.pupTrailer) {
      this.pupTrailer.destroy();
      this.pupTrailer = null;
    }
    if (this.kingpin) {
      this.kingpin.destroy();
      this.kingpin = null;
    }
    if (this.trailer) {
      this.trailer.destroy();
      this.trailer = null;
    }

    const spawn = options.spawnOverride ?? this.world.spawnPoint;
    const spawnAngleRad = Phaser.Math.DegToRad(spawn.angle || 0);

    if (!this.truck) {
      this.truck = new Truck(this, {
        x: spawn.x,
        y: spawn.y,
        angle: spawnAngleRad,
        surfaceGrip: this.garageSystem.getSurfaceGrip(),
      });
    } else {
      this.truck.setPosition(spawn.x, spawn.y, spawnAngleRad);
    }
    // H3: never grant free repair during normal rig switches (only when explicitly requested, e.g. exam start)
    if (options.repair) {
      this.truck.repairToFull();
    }
    this.truck.resetTelemetry();
    this.truck.resetHazardState();
    this.truck.trailerRollingDragFactor = 1.0;
    this.prevTruckFrontPos = null;
    this.waterSubmergeTimerSec = 0;
    this.prevWaterState = 'none';
    this.jackknifeWearTimer = 0;
    this.currentGForce = 0;
    this.peakGForce = 0;
    this.resetCameraLookAhead();

    if (configType === 'solo') {
      this.missionCollisionTracker = this.getTotalRigCollisions();
      if (this.licenseSystem?.getActiveExam().active) {
        this.examCollisionBaseline = this.getTotalRigCollisions();
      }
      return;
    }

    const backwardX = -Math.sin(spawnAngleRad);
    const backwardY = Math.cos(spawnAngleRad);

    if (configType === 'bitrem' || configType === 'bitrem_tanker') {
      const leadOffset = this.getSingleRigOffset(configType);
      const lx = spawn.x + backwardX * leadOffset;
      const ly = spawn.y + backwardY * leadOffset;
      const leadType: TrailerType = configType === 'bitrem_tanker' ? 'bitrem_tanker_lead' : 'bitrem_lead';
      const pupType: TrailerType = configType === 'bitrem_tanker' ? 'bitrem_tanker_pup' : 'bitrem_pup';

      this.trailer = new Trailer(this, {
        x: lx,
        y: ly,
        angle: spawnAngleRad,
        type: leadType,
      });

      this.kingpin = new Kingpin(this, this.truck.body, this.trailer.body, this.trailer.length, {
        parentOffset: { x: 0, y: this.truck.hitchOffsetY },
        trailerOffset: { x: 0, y: -this.trailer.length / 2 + 14 },
        jackknifeLimitDeg: 65,
        mechanicalLockDeg: 95,
      });

      const pupOffset = BITREM_PUP_OFFSET_PX;
      const px = lx + backwardX * pupOffset;
      const py = ly + backwardY * pupOffset;

      this.pupTrailer = new Trailer(this, {
        x: px,
        y: py,
        angle: spawnAngleRad,
        type: pupType,
      });

      this.pupKingpin = new Kingpin(this, this.trailer.body, this.pupTrailer.body, this.pupTrailer.length, {
        parentOffset: { x: 0, y: this.trailer.length / 2 - 18 },
        trailerOffset: { x: 0, y: -this.pupTrailer.length / 2 + 14 },
        jackknifeLimitDeg: 65,
        mechanicalLockDeg: 95,
      });
    } else {
      const trailerType = configType as TrailerType;
      const offset = this.getSingleRigOffset(configType);
      const tx = spawn.x + backwardX * offset;
      const ty = spawn.y + backwardY * offset;

      this.trailer = new Trailer(this, {
        x: tx,
        y: ty,
        angle: spawnAngleRad,
        type: trailerType,
      });

      const noseInset =
        trailerType === 'long_cargo' ? 18 :
        (trailerType === 'flatbed_heavy' || trailerType === 'flatbed_pipes') ? 16 : 14;
      const jackknifeDeg =
        trailerType === 'long_cargo' ? 72 :
        (trailerType === 'flatbed_heavy' || trailerType === 'flatbed_pipes') ? 73 :
        (trailerType === 'timber' || trailerType === 'tanker_fuel' || trailerType === 'tanker_crude') ? 74 : 75;

      this.kingpin = new Kingpin(this, this.truck.body, this.trailer.body, this.trailer.length, {
        parentOffset: { x: 0, y: this.truck.hitchOffsetY },
        trailerOffset: { x: 0, y: -this.trailer.length / 2 + noseInset },
        jackknifeLimitDeg: jackknifeDeg,
        mechanicalLockDeg: 95,
      });
    }

    this.trailer?.setCoupledState(true);
    this.pupTrailer?.setCoupledState(true);

    const truckElev = this.roadNetwork.initialLayerAt(this.truck.body.position.x, this.truck.body.position.y);
    const leadElev = this.trailer
      ? this.roadNetwork.initialLayerAt(this.trailer.body.position.x, this.trailer.body.position.y)
      : null;
    const pupElev = this.pupTrailer
      ? this.roadNetwork.initialLayerAt(this.pupTrailer.body.position.x, this.pupTrailer.body.position.y)
      : null;
    const rigElevatedVisual =
      truckElev.layer === 1 || truckElev.z >= 0.06 ||
      (leadElev !== null && (leadElev.layer === 1 || leadElev.z >= 0.06)) ||
      (pupElev !== null && (pupElev.layer === 1 || pupElev.z >= 0.06));
    this.truck.setElevation(truckElev.layer, truckElev.z, rigElevatedVisual);
    if (this.trailer && leadElev) {
      this.trailer.setElevation(leadElev.layer, leadElev.z, rigElevatedVisual);
    }
    if (this.pupTrailer && pupElev) {
      this.pupTrailer.setElevation(pupElev.layer, pupElev.z, rigElevatedVisual);
    }
    this.bridgeUnderpassAlpha = 1;

    const lit = this.isWebGLLightingActive();
    this.truck?.setLightingEnabled(lit);
    this.trailer?.setLightingEnabled(lit);
    this.pupTrailer?.setLightingEnabled(lit);

    this.missionCollisionTracker = this.getTotalRigCollisions();
    if (this.licenseSystem?.getActiveExam().active) {
      this.examCollisionBaseline = this.getTotalRigCollisions();
    }
  }

  private static readonly RECOVERY_SOLID_TYPES = new Set([
    'building', 'wall', 'jersey_barrier', 'container_stack',
    'silo', 'crane', 'dock_wall', 'gas_pump', 'air_water',
    'price_sign', 'lamp', 'sign', 'traffic_light', 'roundabout', 'static_truck',
  ]);

  /** Checks whether a candidate recovery point is clear of all static ground-level world solids. */
  private isRecoveryPointClear(px: number, py: number, clearanceRadius: number): boolean {
    const objs = this.world?.objects?.objects;
    if (!objs) return true;
    for (const o of objs) {
      if (!MainScene.RECOVERY_SOLID_TYPES.has(o.type)) continue;
      const hw = (o.w || 40) / 2 + clearanceRadius;
      const hh = (o.h || 40) / 2 + clearanceRadius;
      const dx = px - o.x;
      const dy = py - o.y;
      const ang = -(o.angle || 0);
      const lx = dx * Math.cos(ang) - dy * Math.sin(ang);
      const ly = dx * Math.sin(ang) + dy * Math.cos(ang);
      if (Math.abs(lx) < hw && Math.abs(ly) < hh) {
        return false;
      }
    }
    return true;
  }

  /** Verifies that placing the current rig (truck + optional coupled trailer/pup) at (x, y, angle) clears solids. */
  private isRecoveryRigClear(x: number, y: number, angle: number): boolean {
    if (!this.isRecoveryPointClear(x, y, 36)) return false;
    if (this.trailer) {
      const bx = -Math.sin(angle);
      const by = Math.cos(angle);
      const offset = this.getSingleRigOffset(this.currentVehicleConfig);
      const tx = x + bx * offset;
      const ty = y + by * offset;
      if (!this.isRecoveryPointClear(tx, ty, 34)) return false;
      const tailX = tx + bx * (this.trailer.length * 0.4);
      const tailY = ty + by * (this.trailer.length * 0.4);
      if (!this.isRecoveryPointClear(tailX, tailY, 26)) return false;
      if (this.pupTrailer) {
        const px = tx + bx * 112;
        const py = ty + by * 112;
        if (!this.isRecoveryPointClear(px, py, 32)) return false;
      }
    }
    return true;
  }

  /**
   * Finds the nearest safe recovery point for Career free-drive `R`:
   * - If out of fuel: nearest clear lane beside a gas pump (so the player can refuel with F without soft-lock).
   * - Otherwise: nearest clear ground-level road centerline sample (fallback: nearest workshop repair bay).
   */
  private findCareerRecoverySpot(outOfFuel: boolean): {
    x: number;
    y: number;
    angle: number;
    kind: 'pump' | 'road' | 'bay' | 'spawn';
  } {
    const curX = this.truck.body.position.x;
    const curY = this.truck.body.position.y;
    const curAngle = this.truck.body.angle;

    if (outOfFuel && this.world?.objects?.objects) {
      const pumps = this.world.objects.objects
        .filter((o) => o.type === 'gas_pump')
        .sort(
          (a, b) =>
            Phaser.Math.Distance.Between(curX, curY, a.x, a.y) -
            Phaser.Math.Distance.Between(curX, curY, b.x, b.y),
        );
      const laneOffsets: Array<{ dx: number; dy: number; angle: number }> = [
        { dx: -80, dy: 0, angle: 0 },
        { dx: 80, dy: 0, angle: 0 },
        { dx: -80, dy: 0, angle: Math.PI },
        { dx: 80, dy: 0, angle: Math.PI },
        { dx: 0, dy: -96, angle: Math.PI / 2 },
        { dx: 0, dy: 96, angle: Math.PI / 2 },
      ];
      for (const pump of pumps) {
        for (const cand of laneOffsets) {
          const cx = pump.x + cand.dx;
          const cy = pump.y + cand.dy;
          if (this.isRecoveryRigClear(cx, cy, cand.angle)) {
            return { x: cx, y: cy, angle: cand.angle, kind: 'pump' };
          }
        }
      }
    }

    // Nearest clear ground-level road centerline point, aligned to the road heading closest to current facing
    let bestRoad: { x: number; y: number; angle: number; dist: number } | null = null;
    for (const road of this.roadNetwork.roads) {
      if ((road.layer ?? 0) !== 0) continue;
      const samples = RoadNetwork.sampleRoad(road, 72);
      const margin = this.trailer ? 2 : 0;
      const startIdx = Math.min(margin, Math.max(0, samples.length - 1));
      const endIdx = Math.max(startIdx, samples.length - 1 - margin);
      for (let i = startIdx; i <= endIdx; i++) {
        const s = samples[i];
        const dist = Phaser.Math.Distance.Between(curX, curY, s.x, s.y);
        if (bestRoad && dist >= bestRoad.dist) continue;
        const baseAngle = Math.atan2(s.tx, -s.ty);
        const oppAngle = baseAngle + Math.PI;
        const diffBase = Math.abs(Phaser.Math.Angle.Wrap(baseAngle - curAngle));
        const diffOpp = Math.abs(Phaser.Math.Angle.Wrap(oppAngle - curAngle));
        const primary = diffBase <= diffOpp ? baseAngle : oppAngle;
        const secondary = primary === baseAngle ? oppAngle : baseAngle;
        if (this.isRecoveryRigClear(s.x, s.y, primary)) {
          bestRoad = { x: s.x, y: s.y, angle: primary, dist };
        } else if (this.isRecoveryRigClear(s.x, s.y, secondary)) {
          bestRoad = { x: s.x, y: s.y, angle: secondary, dist };
        }
      }
    }
    if (bestRoad) {
      return { x: bestRoad.x, y: bestRoad.y, angle: bestRoad.angle, kind: 'road' };
    }

    // Fallback: nearest workshop repair bay
    const bays = this.world?.repairBays ?? [];
    let bestBay: { x: number; y: number; angle: number; dist: number } | null = null;
    for (const bay of bays) {
      const dist = Phaser.Math.Distance.Between(curX, curY, bay.x, bay.y);
      if (!bestBay || dist < bestBay.dist) {
        bestBay = { x: bay.x, y: bay.y, angle: (bay.angle ?? 0) + Math.PI / 2, dist };
      }
    }
    if (bestBay) {
      return { x: bestBay.x, y: bestBay.y, angle: bestBay.angle, kind: 'bay' };
    }

    const sp = this.world.spawnPoint;
    return { x: sp.x, y: sp.y, angle: Phaser.Math.DegToRad(sp.angle || 0), kind: 'spawn' };
  }

  public resetVehicleToSpawn(allowDuringExam: boolean = false) {
    // Allow emergency hazard tow even during an active Career mission when bogged in sand or water
    if (
      !allowDuringExam &&
      this.truck &&
      (this.truck.isBoggedInSand || this.truck.waterState !== 'none') &&
      this.reputationSystem?.getGameMode() !== 'sandbox'
    ) {
      this.recoverFromSandOrWaterHazard(
        this.truck.waterState === 'submerged' || this.truck.waterState === 'shallow' ? 'water' : 'sand',
      );
      return;
    }

    if (!allowDuringExam && this.licenseSystem?.getActiveExam().active) {
      this.setCouplingNotice('Reposição (R) bloqueada durante exame ativo', 'blocked');
      return;
    }
    const isSandbox = this.reputationSystem?.isSandbox() === true;
    // H4: Block R during an active Career mission so it cannot heal/reposition mid-delivery
    if (!allowDuringExam && !isSandbox && this.missionSystem?.getActiveMission()) {
      this.setCouplingNotice('Reposição (R) bloqueada durante missão ativa — cancele a missão primeiro', 'blocked', 5000);
      return;
    }

    const isFullReset = allowDuringExam || isSandbox;
    const wasOutOfFuel = this.truck.isOutOfFuel || this.truck.fuelLevel <= 1;

    let targetX: number;
    let targetY: number;
    let targetAngleRad: number;
    let recoveryKind: 'pump' | 'road' | 'bay' | 'spawn' = 'spawn';

    if (isFullReset) {
      const spawn = this.world.spawnPoint;
      targetX = spawn.x;
      targetY = spawn.y;
      targetAngleRad = Phaser.Math.DegToRad(spawn.angle || 0);
    } else {
      // H4 (Option A): Career free-drive emergency recovery to nearest road or gas pump (when dry),
      // strictly preserving truck damage, wear, trailer structure & cargoHealth.
      const spot = this.findCareerRecoverySpot(wasOutOfFuel);
      targetX = spot.x;
      targetY = spot.y;
      targetAngleRad = spot.angle;
      recoveryKind = spot.kind;
    }

    const backwardX = -Math.sin(targetAngleRad);
    const backwardY = Math.cos(targetAngleRad);

    this.truck.setPosition(targetX, targetY, targetAngleRad);
    this.truck.resetHazardState();
    this.prevTruckFrontPos = null;
    this.waterSubmergeTimerSec = 0;
    this.prevWaterState = 'none';

    let towFuelUsed = 0;
    if (isFullReset) {
      this.truck.refuelToFull();
      this.truck.repairToFull();
      this.truck.resetTelemetry();
      this.truck.trailerRollingDragFactor = 1.0;
      this.trailer?.resetIntegrity();
      this.trailer?.resetTelemetry();
      this.pupTrailer?.resetIntegrity();
      this.pupTrailer?.resetTelemetry();
    } else if (!wasOutOfFuel) {
      // Small tow/unstick fuel consumption while preserving damage, wear, and cargo state
      towFuelUsed = Math.min(this.truck.fuelLevel, 5);
      this.truck.fuelLevel = Math.max(0, this.truck.fuelLevel - towFuelUsed);
      if (this.truck.fuelLevel <= 0.01) {
        this.truck.fuelLevel = 0;
        this.truck.isOutOfFuel = true;
      }
    }

    this.jackknifeWearTimer = 0;
    this.currentGForce = 0;
    this.peakGForce = 0;
    this.resetCameraLookAhead();

    const truckElev = this.roadNetwork.initialLayerAt(targetX, targetY);
    let leadElev: { layer: 0 | 1; z: number } | null = null;
    let pupElev: { layer: 0 | 1; z: number } | null = null;

    if (this.trailer) {
      const offset = this.getSingleRigOffset(this.currentVehicleConfig);

      const tx = targetX + backwardX * offset;
      const ty = targetY + backwardY * offset;
      this.trailer.setPosition(tx, ty, targetAngleRad);
      leadElev = this.roadNetwork.initialLayerAt(tx, ty);

      if (this.pupTrailer) {
        const px = tx + backwardX * 112;
        const py = ty + backwardY * 112;
        this.pupTrailer.setPosition(px, py, targetAngleRad);
        pupElev = this.roadNetwork.initialLayerAt(px, py);
      }
    }

    const rigElevatedVisual =
      truckElev.layer === 1 || truckElev.z >= 0.06 ||
      (leadElev !== null && (leadElev.layer === 1 || leadElev.z >= 0.06)) ||
      (pupElev !== null && (pupElev.layer === 1 || pupElev.z >= 0.06));
    this.truck.setElevation(truckElev.layer, truckElev.z, rigElevatedVisual);
    if (this.trailer && leadElev) {
      this.trailer.setElevation(leadElev.layer, leadElev.z, rigElevatedVisual);
    }
    if (this.pupTrailer && pupElev) {
      this.pupTrailer.setElevation(pupElev.layer, pupElev.z, rigElevatedVisual);
    }

    this.missionCollisionTracker = this.getTotalRigCollisions();
    if (this.licenseSystem?.getActiveExam().active) {
      this.examCollisionBaseline = this.getTotalRigCollisions();
    }

    this.bridgeUnderpassAlpha = 1;
    this.syncActiveTruckStateToFleet(true);
    this.playAirBrakeHiss();

    if (!isFullReset) {
      if (wasOutOfFuel && recoveryKind === 'pump') {
        this.setCouplingNotice('Reboque de emergência até à bomba mais próxima — abasteça (F)', 'info', 5500);
      } else if (recoveryKind === 'bay') {
        this.setCouplingNotice('Reboque de emergência: reposicionado na oficina mais próxima (danos e combustível mantidos)', 'info', 5000);
      } else {
        const fuelNote = towFuelUsed > 0 ? `-${Math.round(towFuelUsed)} L combustível; ` : '';
        this.setCouplingNotice(`Reboque de emergência: desencravado na estrada mais próxima (${fuelNote}danos mantidos)`, 'info', 5000);
      }
    }
  }

  /**
   * Emergency hazard recovery when submerged in deep water or bogged down in soft sand.
   * Permitted even mid-mission so players are never soft-locked; preserves cargo/damage
   * (with minor engine/radiator flood wear on water submersion) and charges Career tow fee.
   */
  public recoverFromSandOrWaterHazard(explicitReason?: 'water' | 'sand'): void {
    if (!this.truck || this.isEditorMode || this.activeFerryCrossing) return;
    const reason: 'water' | 'sand' =
      explicitReason ??
      (this.truck.waterState === 'submerged' || this.truck.waterState === 'shallow'
        ? 'water'
        : 'sand');

    const spot = this.findCareerRecoverySpot(false);
    const targetX = spot.x;
    const targetY = spot.y;
    const targetAngleRad = spot.angle;
    const backwardX = -Math.sin(targetAngleRad);
    const backwardY = Math.cos(targetAngleRad);

    this.truck.setPosition(targetX, targetY, targetAngleRad);
    this.matter.body.setVelocity(this.truck.body, { x: 0, y: 0 });
    this.matter.body.setAngularVelocity(this.truck.body, 0);
    this.truck.vLong = 0;
    this.truck.vLat = 0;
    this.truck.currentSpeed = 0;
    this.truck.resetHazardState();
    this.prevTruckFrontPos = null;
    this.waterSubmergeTimerSec = 0;
    this.prevWaterState = 'none';

    const truckElev = this.roadNetwork.initialLayerAt(targetX, targetY);
    let leadElev: { layer: 0 | 1; z: number } | null = null;
    let pupElev: { layer: 0 | 1; z: number } | null = null;

    if (this.trailer) {
      const offset = this.getSingleRigOffset(this.currentVehicleConfig);
      const tx = targetX + backwardX * offset;
      const ty = targetY + backwardY * offset;
      this.trailer.setPosition(tx, ty, targetAngleRad);
      leadElev = this.roadNetwork.initialLayerAt(tx, ty);
      if (this.pupTrailer) {
        const px = tx + backwardX * BITREM_PUP_OFFSET_PX;
        const py = ty + backwardY * BITREM_PUP_OFFSET_PX;
        this.pupTrailer.setPosition(px, py, targetAngleRad);
        pupElev = this.roadNetwork.initialLayerAt(px, py);
      }
    }

    const rigElevatedVisual =
      truckElev.layer === 1 ||
      truckElev.z >= 0.06 ||
      (leadElev !== null && (leadElev.layer === 1 || leadElev.z >= 0.06)) ||
      (pupElev !== null && (pupElev.layer === 1 || pupElev.z >= 0.06));
    this.truck.setElevation(truckElev.layer, truckElev.z, rigElevatedVisual);
    if (this.trailer && leadElev) {
      this.trailer.setElevation(leadElev.layer, leadElev.z, rigElevatedVisual);
    }
    if (this.pupTrailer && pupElev) {
      this.pupTrailer.setElevation(pupElev.layer, pupElev.z, rigElevatedVisual);
    }

    // Minor engine/radiator water ingestion wear on submersion
    if (reason === 'water') {
      this.truck.damage.engine = Math.max(12, Math.round(this.truck.damage.engine - 6));
      const curRad = typeof this.truck.damage.radiator === 'number' ? this.truck.damage.radiator : 100;
      this.truck.damage.radiator = Math.max(10, Math.round(curRad - 8));
      this.audio.playWaterSplash(0.95);
    } else {
      this.playAirBrakeHiss();
    }

    const isSandbox = this.reputationSystem?.isSandbox() === true;
    const rawFee = reason === 'water' ? WATER_TOW_FEE_EUR : SAND_TOW_FEE_EUR;
    const chargedFee = !isSandbox && this.reputationSystem ? this.reputationSystem.applyEmergencyTowFee(rawFee).paidEur : 0;

    if (reason === 'water' && !isSandbox && this.licenseSystem?.getActiveExam().active) {
      this.licenseSystem.recordTrafficViolation('Veículo submerso na água durante o exame');
    }

    this.lastDistanceSamplePos = { x: targetX, y: targetY };
    this.bridgeUnderpassAlpha = 1;
    this.resetCameraLookAhead();
    this.syncActiveTruckStateToFleet(true);

    const feeMsg = chargedFee > 0 ? ` · Reboque −${formatEur(chargedFee)}` : '';
    if (reason === 'water') {
      this.setCouplingNotice(
        `Veículo submerso! Rebocado para a estrada segura mais próxima${feeMsg}`,
        'blocked',
        5500,
      );
    } else {
      this.setCouplingNotice(
        `Desatascado da areia fofa e reposicionado na estrada${feeMsg}`,
        'info',
        5000,
      );
    }
  }

  /** Applies progressive fines, license point deduction, and mission/exam penalties when running a red light. */
  private handleRedLightViolation(violation: RedLightViolationEvent): void {
    this.finedSignalKeys.add(violation.violationKey);
    if (this.finedSignalKeys.size > 64) {
      const oldest = this.finedSignalKeys.values().next().value;
      if (oldest) this.finedSignalKeys.delete(oldest);
    }

    const isSandbox = this.reputationSystem.isSandbox();
    if (isSandbox) {
      const rec = this.reputationSystem.getDriverLicenseRecord();
      const preview = computeProgressiveTrafficFine(rec.trafficOffenseTier);
      this.lastTrafficFineEvent = {
        seq: ++this.trafficFineSeq,
        fineEur: preview.fineEur,
        pointsAfter: rec.driverPoints,
        pointsLost: 0,
        offenseTierAfter: preview.tierUsed,
        multiplier: preview.multiplier,
        isSandbox: true,
        atMs: Date.now(),
      };
      this.audio.playTrafficFineAlert();
      this.setCouplingNotice(
        `Semáforo vermelho! (Sandbox: sem multa · em Carreira custaria ${formatEur(preview.fineEur)})`,
        'info',
        5000,
      );
      return;
    }

    const res = this.reputationSystem.recordRedLightViolation();
    if (this.missionSystem.getActiveMission()) {
      this.missionSystem.recordActiveMissionTrafficViolation(res.fineEur);
    }
    if (this.licenseSystem?.getActiveExam().active) {
      this.licenseSystem.recordTrafficViolation('Passagem em sinal vermelho durante o exame');
    }

    this.lastTrafficFineEvent = {
      seq: ++this.trafficFineSeq,
      fineEur: res.fineEur,
      pointsAfter: res.pointsAfter,
      pointsLost: res.pointsLost,
      offenseTierAfter: res.offenseTierAfter,
      multiplier: res.multiplier,
      isSandbox: false,
      atMs: Date.now(),
    };
    this.audio.playTrafficFineAlert();
    this.setCouplingNotice(
      `Semáforo vermelho! Multa ${formatEur(res.fineEur)} (${res.multiplier}×) · −${res.pointsLost} pts carta (${res.pointsAfter}/${MAX_DRIVER_POINTS})`,
      'blocked',
      5500,
    );
  }

  // ==========================================
  // TRAILER COUPLING (free-drive fifth wheel)
  // ==========================================

  /** World position of the tractor's fifth-wheel hitch (dynamic hitchOffsetY behind cab center). */
  private getTruckHitch(): { x: number; y: number } {
    const a = this.truck.body.angle;
    const h = this.truck.hitchOffsetY;
    return {
      x: this.truck.body.position.x - Math.sin(a) * h,
      y: this.truck.body.position.y + Math.cos(a) * h,
    };
  }

  private setCouplingNotice(
    msg: string,
    kind: 'info' | 'blocked' | 'success' = 'info',
    durationMs: number = 3500,
  ) {
    this.couplingNotice = msg;
    this.couplingNoticeKind = kind;
    this.couplingNoticeDurationMs = durationMs;
    this.couplingNoticeSeq++;
    this.couplingNoticeUntil = this.time.now + durationMs;
  }

  /**
   * Brings the kingpin error into the gentle-correction band (≤25px) with a one-time
   * nudge of a few pixels, so followHitch settles the trailer smoothly instead of
   * triggering its >25px discontinuity snap. The trailer keeps its current position.
   */
  private settleTrailerOntoHitch(t: Trailer, hitch: { x: number; y: number }) {
    const a = t.body.angle;
    const pinX = t.body.position.x + Math.sin(a) * t.kingpinDist;
    const pinY = t.body.position.y - Math.cos(a) * t.kingpinDist;
    const errX = hitch.x - pinX;
    const errY = hitch.y - pinY;
    const d = Math.hypot(errX, errY);
    if (d > 25) {
      const f = (d - 25) / d;
      this.matter.body.setPosition(t.body, {
        x: t.body.position.x + errX * f,
        y: t.body.position.y + errY * f,
      });
      t.container.setPosition(t.body.position.x, t.body.position.y);
    }
  }

  /**
   * C key / HUD button: DECOUPLE only — coupling itself is automatic once the
   * tractor sits in the correct kingpin position (updateAutoCoupling). The
   * bitrem pup comes off first.
   */
  /** Camera zoom step for programmatic zoom adjustments (drive mode only). */
  public adjustZoom(factor: number) {
    if (this.isEditorMode) return;
    this.cameras.main.setZoom(Phaser.Math.Clamp(this.cameras.main.zoom * factor, 0.45, 1.8));
    this.pushZoomIfChanged();
  }

  /** Set exact camera zoom (drive mode only, clamped to [0.45, 1.8]). */
  public setZoom(zoom: number) {
    if (this.isEditorMode) return;
    this.cameras.main.setZoom(Phaser.Math.Clamp(zoom, 0.45, 1.8));
    this.pushZoomIfChanged();
  }

  public decoupleAction() {
    if (!this.truck || this.isEditorMode) return;
    const stopped = Math.abs(this.truck.speedKmh) < 5;

    if (this.pupTrailer) {
      if (!stopped) {
        this.setCouplingNotice('Pare totalmente para desacoplar');
        return;
      }
      this.decoupleTrailer(true);
      this.setCouplingNotice('Bitrem traseiro desacoplado', 'success');
      return;
    }

    if (this.trailer) {
      if (!stopped) {
        this.setCouplingNotice('Pare totalmente para desacoplar');
        return;
      }
      this.decoupleTrailer(false);
      this.setCouplingNotice('Atrelado desacoplado — avança com o trator', 'success');
      return;
    }
    // Nothing coupled — coupling is automatic; nothing to do here
  }

  /** Try to refuel at a nearby gas pump. Press F while stopped next to a pump. */
  public tryRefuel(pumpX?: number, pumpY?: number) {
    if (!this.truck || this.isEditorMode) return;

    // Find the nearest gas pump within reach first (never alter physics before validating)
    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    let nearest: { x: number; y: number; isBaseFuel: boolean } | null = null;
    let nearestDist = pumpX !== undefined ? 0 : 90; // reach distance

    if (pumpX !== undefined) {
      const matched = this.world.objects.gasPumps.find(
        (o) => Phaser.Math.Distance.Between(pumpX, pumpY!, o.x, o.y) <= 16,
      );
      nearest = {
        x: pumpX,
        y: pumpY!,
        isBaseFuel: Boolean(matched?.params?.isBaseFuel),
      };
    } else {
      for (const o of this.world.objects.gasPumps) {
        const d = Phaser.Math.Distance.Between(tx, ty, o.x, o.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = { x: o.x, y: o.y, isBaseFuel: Boolean(o.params?.isBaseFuel) };
        }
      }
    }

    if (!nearest) {
      this.setCouplingNotice('Não há bomba de combustível por perto', 'info');
      return;
    }

    // Must be (nearly) stopped to refuel safely
    if (Math.abs(this.truck.speedKmh) > 5) {
      this.setCouplingNotice('Pare totalmente para abastecer', 'info');
      return;
    }

    // Kill any tiny residual creep once validated
    this.matter.body.setVelocity(this.truck.body, { x: 0, y: 0 });
    this.truck.vLong = 0;
    this.truck.currentSpeed = 0;

    const baseUnitPrice = getFuelUnitPrice(this.truck.truckType);
    const pumpHubId = this.garageSystem.findHubForPosition(nearest.x, nearest.y);
    const fuelDiscount = !this.reputationSystem.isSandbox()
      ? nearest.isBaseFuel
        ? this.baseSystem.getFuelDiscountRate()
        : this.garageSystem.getFuelDiscountRate(pumpHubId)
      : 0;
    const unitPrice = baseUnitPrice * (1 - fuelDiscount);
    const unitLabel = getFuelUnitLabel(this.truck.truckType);
    const needed = Math.max(0, this.truck.fuelCapacity - this.truck.fuelLevel);
    if (needed < 0.5) {
      this.setCouplingNotice('Depósito já está cheio', 'info');
      return;
    }

    const isSandbox = this.reputationSystem.isSandbox();
    let added = 0;
    let noticeText = '';

    if (isSandbox) {
      added = this.truck.refuelToFull();
      noticeText = `Abastecido: +${Math.round(added)} ${unitLabel} · Gratuito (Sandbox)`;
    } else {
      const balance = this.reputationSystem.getMoney();
      // Soft-lock guard: if virtually broke and low on fuel, grant emergency roadside fuel aid
      if (balance < unitPrice * 5 && this.truck.fuelLevel < 35) {
        added = this.truck.refuel(40);
        noticeText = `Assistência de emergência: +${Math.round(added)} ${unitLabel} gratuitos`;
      } else {
        const maxAffordable = balance / unitPrice;
        if (maxAffordable < 1) {
          this.setCouplingNotice(
            `Saldo insuficiente (${formatEur(balance)}) para abastecer`,
            'blocked',
          );
          return;
        }
        const toAdd = Math.min(needed, maxAffordable);
        added = this.truck.refuel(toAdd);
        const cost = Math.min(balance, Math.max(1, Math.round(added * unitPrice)));
        this.reputationSystem.spendMoney(cost, 'fuel');
        this.reputationSystem.recordFuelPurchased(added);
        const partial = added < needed - 1;
        const discountTag =
          fuelDiscount > 0
            ? ` (−${Math.round(fuelDiscount * 100)}% ${nearest.isBaseFuel ? 'Base' : 'HUB'})`
            : '';
        noticeText = partial
          ? `Abastecido (parcial): +${Math.round(added)} ${unitLabel} · −${formatEur(cost)}${discountTag}`
          : `Abastecido: +${Math.round(added)} ${unitLabel} · −${formatEur(cost)}${discountTag}`;
      }
    }

    this.syncActiveTruckStateToFleet(true);

    this.isRefuelling = true;
    this.refuellingPump = nearest;
    this.setCouplingNotice(noticeText, 'success');

    // Play refuel sound
    this.audio.playRefuel();

    // Auto-clear the refuelling flag after a moment
    this.time.delayedCall(1200, () => {
      this.isRefuelling = false;
      this.refuellingPump = null;
      this.audio.playRefuelEnd();
    });
  }

  /** Combined collision counter across tractor + lead trailer + bitrem pup. */
  private getTotalRigCollisions(): number {
    return (
      (this.truck?.collisionCount ?? 0) +
      (this.trailer?.impactCount ?? 0) +
      (this.pupTrailer?.impactCount ?? 0)
    );
  }

  /**
   * Single source of truth for repair-bay reachability (shared by HUD highlight,
   * keyboard E, TouchControls 🔧 button, and canvas tap). Requires ground layer (0)
   * and distance <= REPAIR_BAY_RADIUS (160px) to an actual bay in world.repairBays.
   */
  private findReachableRepairBay(bayX?: number, bayY?: number): RepairBay | null {
    if (!this.truck || this.truck.layer !== 0) return null;
    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    let best: RepairBay | null = null;
    let bestDist = MainScene.REPAIR_BAY_RADIUS;
    for (const bay of this.world.repairBays) {
      if (bayX !== undefined && bayY !== undefined) {
        if (Phaser.Math.Distance.Between(bay.x, bay.y, bayX, bayY) > 8) continue;
      }
      const d = Phaser.Math.Distance.Between(tx, ty, bay.x, bay.y);
      if (d <= bestDist) {
        bestDist = d;
        best = bay;
      }
    }
    return best;
  }

  /**
   * Exact oriented-rectangle (OBB) containment check for painted reception bays
   * (HUB Dispatch HQs and Driving School), so the prompt and active highlight only
   * trigger once the truck actually enters the marked bay.
   */
  private isPointInZoneBay(
    px: number,
    py: number,
    zone: { x: number; y: number; width: number; height: number; angle: number },
  ): boolean {
    const dx = px - zone.x;
    const dy = py - zone.y;
    const cos = Math.cos(-zone.angle);
    const sin = Math.sin(-zone.angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    return Math.abs(lx) <= zone.width / 2 && Math.abs(ly) <= zone.height / 2;
  }

  /**
   * Opens the Workshop itemized Per-Part Repair menu when stopped inside a reachable repair bay.
   */
  public tryRepair(bayX?: number, bayY?: number): boolean {
    if (!this.truck || this.isEditorMode) return false;

    if (this.truck.layer !== 0) {
      this.setCouplingNotice('A oficina só é acessível ao nível do solo', 'info');
      return false;
    }

    const bay = this.findReachableRepairBay(bayX, bayY);
    if (!bay) {
      this.setCouplingNotice(
        bayX !== undefined ? 'Aproxime-se da oficina para reparar' : 'Não há oficina de reparação por perto',
        'info',
      );
      return false;
    }

    const bodySpeedPxS = Math.hypot(this.truck.body.velocity.x, this.truck.body.velocity.y) * 60;
    const liveSpeedKmh = Math.max(Math.abs(this.truck.vLong), bodySpeedPxS) / SPEED_PX_PER_KMH;
    if (liveSpeedKmh > MainScene.REPAIR_MAX_SPEED_KMH) {
      this.setCouplingNotice('Pare totalmente na oficina para reparar', 'info');
      return false;
    }

    this.events.emit('open-workshop', 'repairs');
    return true;
  }

  /**
   * Executes an itemized per-part repair for the selected subsystems, charging the
   * exact damage-scaled cost in Career mode (free in Sandbox) and persisting partial repairs.
   */
  public repairSelectedParts(parts: RepairPartId[]): { ok: boolean; spentEur: number; reason?: string } {
    if (!this.truck || this.isEditorMode) {
      return { ok: false, spentEur: 0, reason: 'Veículo indisponível.' };
    }
    if (this.licenseSystem?.getActiveExam().active) {
      const reason = 'Reparações indisponíveis durante exame ativo';
      this.setCouplingNotice(reason, 'blocked');
      return { ok: false, spentEur: 0, reason };
    }

    const isSandbox = this.reputationSystem.isSandbox();
    let bay: RepairBay | null = this.findReachableRepairBay();
    if (!isSandbox) {
      if (this.truck.layer !== 0) {
        const reason = 'A oficina só é acessível ao nível do solo';
        this.setCouplingNotice(reason, 'info');
        return { ok: false, spentEur: 0, reason };
      }
      if (!bay) {
        const reason = 'Estacione numa oficina para efetuar reparações';
        this.setCouplingNotice(reason, 'info');
        return { ok: false, spentEur: 0, reason };
      }
      const bodySpeedPxS = Math.hypot(this.truck.body.velocity.x, this.truck.body.velocity.y) * 60;
      const liveSpeedKmh = Math.max(Math.abs(this.truck.vLong), bodySpeedPxS) / SPEED_PX_PER_KMH;
      if (liveSpeedKmh > MainScene.REPAIR_MAX_SPEED_KMH) {
        const reason = 'Pare totalmente na oficina para reparar';
        this.setCouplingNotice(reason, 'info');
        return { ok: false, spentEur: 0, reason };
      }
    }

    const repairDiscountRate =
      !isSandbox && bay
        ? bay.isBaseGarage
          ? this.baseSystem.getRepairDiscountRate()
          : this.garageSystem.getRepairDiscountRate(this.garageSystem.findHubForPosition(bay.x, bay.y))
        : 0;

    const breakdown = computeRepairBreakdown({
      truckType: this.truck.truckType,
      damage: this.truck.damage,
      wear: this.truck.wear,
      hasCoupledTrailer: Boolean(this.trailer),
      trailerHealth: this.trailer ? this.trailer.trailerHealth : 100,
      pupTrailerHealth: this.pupTrailer ? this.pupTrailer.trailerHealth : null,
      discountRate: repairDiscountRate,
    });

    const requested = new Set(parts);
    const toRepair = breakdown.parts.filter((p) => requested.has(p.id) && p.needsRepair);
    if (toRepair.length === 0) {
      const reason = 'Nenhuma peça selecionada precisa de reparação.';
      this.setCouplingNotice(reason, 'info');
      return { ok: false, spentEur: 0, reason };
    }

    const totalCost = isSandbox ? 0 : toRepair.reduce((sum, p) => sum + p.costEur, 0);
    if (!isSandbox && totalCost > 0) {
      if (!this.reputationSystem.spendMoney(totalCost, 'repair')) {
        const balance = this.reputationSystem.getMoney();
        const reason = `Saldo insuficiente (${formatEur(balance)} / ${formatEur(totalCost)} necessários)`;
        this.setCouplingNotice(reason, 'blocked');
        return { ok: false, spentEur: 0, reason };
      }
    }

    const idsToRepair = toRepair.map((p) => p.id);
    const truckParts = idsToRepair.filter((id) => id !== 'trailer');
    if (truckParts.length > 0) {
      this.truck.repairParts(truckParts);
    }
    if (idsToRepair.includes('trailer')) {
      this.trailer?.repairStructure();
      this.pupTrailer?.repairStructure();
      this.truck.trailerRollingDragFactor = 1.0;
    }
    this.peakGForce = 0;

    // Persist exact repaired & remaining-damage subsystem states (preserves partial repairs)
    this.syncActiveTruckStateToFleet(true);
    this.missionSystem?.markRepairedDuringMission();

    this.isRepairing = true;
    this.repairingBay = bay ? { x: bay.x, y: bay.y } : null;
    const countLabel = toRepair.length === 1 ? '1 peça' : `${toRepair.length} peças`;
    const discountTag =
      !isSandbox && repairDiscountRate > 0
        ? ` (−${Math.round(repairDiscountRate * 100)}% ${bay?.isBaseGarage ? 'Base' : 'HUB'})`
        : '';
    const priceText = isSandbox ? 'Gratuito (Sandbox)' : `−${formatEur(totalCost)}${discountTag}`;
    this.setCouplingNotice(`Reparação concluída (${countLabel}) · ${priceText}`, 'success');
    this.audio.playRepair();

    this.time.delayedCall(1400, () => {
      this.isRepairing = false;
      this.repairingBay = null;
      this.audio.playRefuelEnd();
    });

    return { ok: true, spentEur: totalCost };
  }

  /**
   * Relocates the player's rig directly to a dominated HUB operational base
   * (or any HUB in Sandbox) when stopped and outside active exams/Career missions.
   */
  public relocateToHub(hubId: HubId): { ok: boolean; reason?: string } {
    if (!this.truck || this.isEditorMode) {
      return { ok: false, reason: 'Indisponível no editor.' };
    }
    if (this.licenseSystem?.getActiveExam().active) {
      const reason = 'Viagem rápida bloqueada durante exame ativo.';
      this.setCouplingNotice(reason, 'blocked');
      return { ok: false, reason };
    }
    const isSandbox = this.reputationSystem.isSandbox();
    if (!isSandbox) {
      const reason = 'Viagem rápida disponível apenas no modo Sandbox.';
      this.setCouplingNotice(reason, 'blocked');
      return { ok: false, reason };
    }
    if (!this.garageSystem.hasHub(hubId)) {
      return { ok: false, reason: 'HUB não encontrado.' };
    }
    if (Math.abs(this.truck.speedKmh) > 5) {
      const reason = 'Pare totalmente o camião antes de viajar para a base.';
      this.setCouplingNotice(reason, 'info');
      return { ok: false, reason };
    }

    const hub = this.garageSystem.getHub(hubId);
    let targetX = hub.locationWorld.x;
    let targetY = hub.locationWorld.y;
    let targetAngleRad = 0;

    // Pick closest clear ground-level road centerline sample to the HUB sign
    let bestRoad: { x: number; y: number; angle: number; dist: number } | null = null;
    for (const road of this.roadNetwork.roads) {
      if ((road.layer ?? 0) !== 0) continue;
      const samples = RoadNetwork.sampleRoad(road, 72);
      const margin = this.trailer ? 2 : 0;
      const startIdx = Math.min(margin, Math.max(0, samples.length - 1));
      const endIdx = Math.max(startIdx, samples.length - 1 - margin);
      for (let i = startIdx; i <= endIdx; i++) {
        const s = samples[i];
        const dist = Phaser.Math.Distance.Between(hub.locationWorld.x, hub.locationWorld.y, s.x, s.y);
        if (dist > hub.regionRadius) continue;
        if (bestRoad && dist >= bestRoad.dist) continue;
        const baseAngle = Math.atan2(s.tx, -s.ty);
        if (this.isRecoveryRigClear(s.x, s.y, baseAngle)) {
          bestRoad = { x: s.x, y: s.y, angle: baseAngle, dist };
        } else if (this.isRecoveryRigClear(s.x, s.y, baseAngle + Math.PI)) {
          bestRoad = { x: s.x, y: s.y, angle: baseAngle + Math.PI, dist };
        }
      }
    }

    if (bestRoad) {
      targetX = bestRoad.x;
      targetY = bestRoad.y;
      targetAngleRad = bestRoad.angle;
    } else if (hub.garageIds.length > 0) {
      const bay = this.world.repairBays.find((b) => hub.garageIds.includes(b.garageId));
      if (bay) {
        targetX = bay.x;
        targetY = bay.y;
        targetAngleRad = (bay.angle ?? 0) + Math.PI / 2;
      }
    }

    const backwardX = -Math.sin(targetAngleRad);
    const backwardY = Math.cos(targetAngleRad);
    this.truck.setPosition(targetX, targetY, targetAngleRad);
    this.truck.resetHazardState();
    this.prevTruckFrontPos = null;
    this.waterSubmergeTimerSec = 0;
    this.prevWaterState = 'none';
    this.matter.body.setVelocity(this.truck.body, { x: 0, y: 0 });
    this.matter.body.setAngularVelocity(this.truck.body, 0);
    this.truck.vLong = 0;
    this.truck.currentSpeed = 0;
    this.lastDistanceSamplePos = { x: targetX, y: targetY };

    const truckElev = this.roadNetwork.initialLayerAt(targetX, targetY);
    let leadElev: { layer: 0 | 1; z: number } | null = null;
    let pupElev: { layer: 0 | 1; z: number } | null = null;

    if (this.trailer) {
      const offset = this.getSingleRigOffset(this.currentVehicleConfig);
      const tx = targetX + backwardX * offset;
      const ty = targetY + backwardY * offset;
      this.trailer.setPosition(tx, ty, targetAngleRad);
      leadElev = this.roadNetwork.initialLayerAt(tx, ty);
      if (this.pupTrailer) {
        const px = tx + backwardX * BITREM_PUP_OFFSET_PX;
        const py = ty + backwardY * BITREM_PUP_OFFSET_PX;
        this.pupTrailer.setPosition(px, py, targetAngleRad);
        pupElev = this.roadNetwork.initialLayerAt(px, py);
      }
    }

    const rigElevatedVisual =
      truckElev.layer === 1 || truckElev.z >= 0.06 ||
      (leadElev !== null && (leadElev.layer === 1 || leadElev.z >= 0.06)) ||
      (pupElev !== null && (pupElev.layer === 1 || pupElev.z >= 0.06));
    this.truck.setElevation(truckElev.layer, truckElev.z, rigElevatedVisual);
    if (this.trailer && leadElev) this.trailer.setElevation(leadElev.layer, leadElev.z, rigElevatedVisual);
    if (this.pupTrailer && pupElev) this.pupTrailer.setElevation(pupElev.layer, pupElev.z, rigElevatedVisual);

    this.resetCameraLookAhead();
    this.bridgeUnderpassAlpha = 1;
    this.syncActiveTruckStateToFleet(true);
    this.parkedTruckManager?.syncWithFleet();
    this.playAirBrakeHiss();
    this.setCouplingNotice(`Base operacional: ${hub.name}`, 'success', 3200);
    return { ok: true };
  }

  /**
   * Physical truck swap: assumes control of an unlocked parked truck within 160px
   * on the same layer while stopped (or remotely when Sandbox mode allows it).
   * Preserves previous truck's exact position, upgrades, damage, wear, and fuel.
   */
  public trySwapTruck(targetTruckId?: string, allowRemoteInSandbox: boolean = false): boolean {
    if (!this.truck || this.isEditorMode) return false;
    if (this.licenseSystem?.getActiveExam().active) {
      this.setCouplingNotice('Não é possível trocar de camião durante um exame', 'blocked');
      return false;
    }

    const sandboxRemote = allowRemoteInSandbox && this.reputationSystem.isSandbox();
    const bodySpeedPxS = Math.hypot(this.truck.body.velocity.x, this.truck.body.velocity.y) * 60;
    const liveSpeedKmh = Math.max(Math.abs(this.truck.vLong), bodySpeedPxS) / SPEED_PX_PER_KMH;
    if (!sandboxRemote && liveSpeedKmh > MainScene.REPAIR_MAX_SPEED_KMH) {
      this.setCouplingNotice('Pare totalmente para assumir controlo de outro camião', 'info');
      return false;
    }

    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    if (!this.reputationSystem.isSandbox()) {
      if (!this.baseSystem.isOwned()) {
        this.setCouplingNotice('Compra o Pátio Base para estacionar e trocar de camião', 'blocked', 4200);
        return false;
      }
      if (!this.baseSystem.isPointInBaseArea(tx, ty, 64)) {
        this.setCouplingNotice('Em modo Carreira, a troca de camião faz-se dentro da tua Base', 'info', 4200);
        return false;
      }
    }

    let resolvedTargetId = targetTruckId;
    if (!resolvedTargetId) {
      const nearby = this.parkedTruckManager?.findNearby(
        tx,
        ty,
        this.truck.layer,
        MainScene.TRUCK_SWAP_RADIUS,
      );
      if (!nearby) {
        this.setCouplingNotice('Nenhum camião da frota por perto (< 160 px)', 'info');
        return false;
      }
      resolvedTargetId = nearby.fleet.id;
    }

    const currentHub = this.garageSystem.findHubForPosition(tx, ty);
    const snapshot = this.truck.exportFleetSnapshot(currentHub);
    const res = this.reputationSystem.swapActiveTruck(resolvedTargetId, snapshot, {
      maxDistancePx: MainScene.TRUCK_SWAP_RADIUS,
      allowRemoteInSandbox: sandboxRemote,
    });
    if (!res.ok || !res.newTruck) {
      this.setCouplingNotice(res.reason || 'Não foi possível trocar de camião', 'blocked');
      return false;
    }

    // Decouple any attached trailers cleanly in place so their state & cargo health remain intact
    if (this.pupTrailer) this.decoupleTrailer(true);
    if (this.trailer) this.decoupleTrailer(false);

    // Apply the newly assumed truck's exact fleet state (model, upgrades, damage, wear, fuel, pose)
    this.truck.applyFleetState(res.newTruck);
    this.truck.setLightingEnabled(this.isWebGLLightingActive());
    this.currentGForce = 0;
    this.peakGForce = 0;
    this.missionCollisionTracker = this.getTotalRigCollisions();
    this.currentVehicleConfig = 'solo';
    this.parkedTruckManager?.syncWithFleet();

    const spec = TRUCK_CATALOG[res.newTruck.type];
    const activeMission = this.missionSystem.getActiveMission();
    let cancelMsg = '';
    if (activeMission && !this.missionSystem.isVehicleCompatibleWithMission(activeMission.mission, res.newTruck.type).compatible) {
      this.cancelActiveMission();
      cancelMsg = ' · Missão ativa cancelada (incompatível com este veículo)';
    }
    this.setCouplingNotice(`Assumiste controlo do ${spec.name}${cancelMsg}`, cancelMsg ? 'info' : 'success', cancelMsg ? 5000 : 3500);
    if (this.truck.isOutOfFuel) {
      this.truck.engineState = 'off';
    } else {
      this.startEngine();
    }
    this.syncActiveTruckStateToFleet(true);
    return true;
  }

  /**
   * Acquires a truck model from a Truck Dealership ("Stand").
   * In Career mode, requires being inside that Stand's reception zone (layer 0).
   * If `swapNow` is true, swaps the player into the newly acquired truck immediately (leaving the
   * previous truck safely parked); otherwise parks the newly acquired truck at the Stand delivery bay.
   */
  public acquireTruckFromDealership(
    dealershipId: DealershipId,
    truckType: TruckType,
    swapNow: boolean = true,
  ): boolean {
    if (!this.truck || this.isEditorMode) return false;
    if (this.licenseSystem?.getActiveExam().active) {
      this.setCouplingNotice('Indisponível durante exame ativo', 'blocked');
      return false;
    }

    const isSandbox = this.reputationSystem.isSandbox();
    const spec = TRUCK_CATALOG[truckType];
    if (!spec) return false;

    const standZone =
      this.world.dealershipZones.find((z) => z.dealershipId === dealershipId) ??
      this.world.dealershipZones[0] ??
      null;

    const effectiveSwapNow = isSandbox ? swapNow : false;

    if (!isSandbox) {
      if (this.truck.layer !== 0 || !this.nearbyDealership || this.nearbyDealership.dealershipId !== dealershipId) {
        this.setCouplingNotice('Conduza até à receção deste Stand para adquirir camiões', 'info');
        return false;
      }
      if (!this.licenseSystem.isUnlocked(spec.requiredLicense)) {
        this.setCouplingNotice(`Requer Carta ${spec.requiredLicense} na Escola de Camionagem`, 'blocked');
        return false;
      }
      const gate = this.baseSystem.canAcquireNewTruckInCareer(
        this.reputationSystem.getCareerClaimedTruckIds().length,
      );
      if (!gate.ok) {
        this.setCouplingNotice(gate.reason || 'Base sem vagas disponíveis', 'blocked', 4800);
        return false;
      }
    }

    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    const currentHub = this.garageSystem.findHubForPosition(tx, ty);
    const snapshot = this.truck.exportFleetSnapshot(currentHub);

    // Choose a clean delivery spot for Sandbox remote delivery (Career always resolves Base slot inside ReputationSystem)
    let deliveryX = standZone ? standZone.deliveryX : tx + 72;
    let deliveryY = standZone ? standZone.deliveryY : ty;
    let deliveryAngle = standZone ? standZone.deliveryAngle : this.truck.body.angle;

    if (standZone) {
      const c = Math.cos(standZone.angle);
      const s = Math.sin(standZone.angle);
      const candidates = [
        { lx: Math.min(standZone.buildingW * 0.34, 128), ly: standZone.buildingH / 2 + 78 },
        { lx: -Math.min(standZone.buildingW * 0.34, 128), ly: standZone.buildingH / 2 + 78 },
        { lx: 0, ly: standZone.buildingH / 2 + 78 },
      ];
      for (const cand of candidates) {
        const wx = Math.round(standZone.buildingX + c * cand.lx - s * cand.ly);
        const wy = Math.round(standZone.buildingY + s * cand.lx + c * cand.ly);
        if (Math.hypot(wx - tx, wy - ty) >= 68) {
          deliveryX = wx;
          deliveryY = wy;
          deliveryAngle = standZone.deliveryAngle;
          break;
        }
      }
    }

    const deliveryHub = this.garageSystem.findHubForPosition(deliveryX, deliveryY);
    const res = this.reputationSystem.acquireTruckFromDealership(
      truckType,
      { x: deliveryX, y: deliveryY, angle: deliveryAngle, layer: 0, locationHub: deliveryHub },
      effectiveSwapNow,
      snapshot,
    );

    if (!res.ok || !res.truck) {
      this.setCouplingNotice(res.reason || 'Não foi possível adquirir este camião', 'blocked');
      return false;
    }

    const spentEur = res.spentEur ?? 0;
    const priceTag = spentEur > 0 ? ` por ${formatEur(spentEur)}` : '';
    if (res.swapped) {
      if (this.pupTrailer) this.decoupleTrailer(true);
      if (this.trailer) this.decoupleTrailer(false);
      this.truck.applyFleetState(res.truck);
      this.truck.setLightingEnabled(this.isWebGLLightingActive());
      this.currentGForce = 0;
      this.peakGForce = 0;
      this.missionCollisionTracker = this.getTotalRigCollisions();
      this.currentVehicleConfig = 'solo';
      this.parkedTruckManager?.syncWithFleet();
      const activeMission = this.missionSystem.getActiveMission();
      let cancelMsg = '';
      if (activeMission && !this.missionSystem.isVehicleCompatibleWithMission(activeMission.mission, res.truck.type).compatible) {
        this.cancelActiveMission();
        cancelMsg = ' · Missão ativa cancelada (incompatível com este veículo)';
      }
      this.setCouplingNotice(
        `${spec.name} comprado${priceTag}! Já estás ao volante.${cancelMsg}`,
        cancelMsg ? 'info' : 'success',
        4800,
      );
    } else {
      this.parkedTruckManager?.syncWithFleet();
      const slotIdx = !isSandbox ? this.baseSystem.getAssignedSlotIndex(res.truck.id) : null;
      const whereLabel = isSandbox
        ? 'estacionado no Stand'
        : slotIdx !== null
          ? `entregue na Base (Vaga ${slotIdx + 1})`
          : 'entregue na Base';
      this.setCouplingNotice(
        `${spec.name} comprado${priceTag} e ${whereLabel}!`,
        'success',
        4500,
      );
    }

    if (res.swapped) {
      if (this.truck.isOutOfFuel) {
        this.truck.engineState = 'off';
      } else {
        this.startEngine();
      }
      this.syncActiveTruckStateToFleet(true);
    } else {
      this.audio.playRefuelEnd();
    }
    return true;
  }

  /**
   * Purchases (if not already owned on this truck) and installs a physical upgrade on the active truck.
   * In Career mode, requires being stopped inside a workshop repair bay (layer 0) and sufficient funds.
   */
  public installTruckUpgrade(
    slot: UpgradeSlot,
    value: EngineUpgradeId | BrakesUpgradeId | SuspensionUpgradeId | TiresUpgradeId,
  ): boolean {
    if (!this.truck || this.isEditorMode) return false;
    if (this.licenseSystem?.getActiveExam().active) {
      this.setCouplingNotice('Upgrades indisponíveis durante exame ativo', 'blocked');
      return false;
    }

    const isSandbox = this.reputationSystem.isSandbox();
    if (!isSandbox) {
      if (this.truck.layer !== 0 || !this.findReachableRepairBay()) {
        this.setCouplingNotice('Conduz até uma oficina para instalar upgrades', 'info');
        return false;
      }
      const bodySpeedPxS = Math.hypot(this.truck.body.velocity.x, this.truck.body.velocity.y) * 60;
      const liveSpeedKmh = Math.max(Math.abs(this.truck.vLong), bodySpeedPxS) / SPEED_PX_PER_KMH;
      if (liveSpeedKmh > MainScene.REPAIR_MAX_SPEED_KMH) {
        this.setCouplingNotice('Pare totalmente na oficina para instalar upgrades', 'info');
        return false;
      }
    }

    const active = this.reputationSystem.getActiveTruck();
    const res = this.reputationSystem.purchaseAndInstallUpgrade(active.id, slot, value);
    if (!res.ok) {
      this.setCouplingNotice(res.reason || 'Não foi possível instalar esta melhoria', 'blocked');
      return false;
    }

    const updated = this.reputationSystem.getActiveTruck();
    this.truck.setUpgrades(updated.upgrades);
    const costNote = isSandbox
      ? 'Gratuito (Sandbox)'
      : res.spentEur > 0
        ? `−${formatEur(res.spentEur)}`
        : '0 € (já adquirida)';
    this.setCouplingNotice(`Melhoria instalada · ${costNote}`, 'success');
    this.audio.playRepair();
    return true;
  }

  /** Exposes current WebGL dynamic lighting toggle for TrailerManager dynamic spawns. */
  public isWebGLLightingActive(): boolean {
    return this.lightingController?.isActive() ?? false;
  }

  /** Destroys any uncoupled trailers dynamically spawned for a previous/cancelled mission. */
  private cleanupMissionSpawnedTrailers(): void {
    const mgr = TrailerManager.getInstance(this);
    for (const tr of this.missionSpawnedTrailers) {
      if (tr !== this.trailer && tr !== this.pupTrailer && mgr.isLoose(tr)) {
        mgr.removeLoose(tr);
      }
    }
    this.missionSpawnedTrailers = [];
    this.missionPickupLead = null;
    this.missionPickupPup = null;
  }

  /** Removes previously delivered auto-decoupled trailers if they occupy a newly accepted mission's docks. */
  private clearDeliveredTrailersBlockingDocks(mission: MissionOffer): void {
    if (this.deliveredMissionTrailers.length === 0) return;
    const mgr = TrailerManager.getInstance(this);
    const docksToKeepClear = [
      mission.targetDock,
      ...(mission.pickupDock ? [mission.pickupDock] : []),
      ...(mission.resolvedStops ? mission.resolvedStops.map((s) => s.dock) : []),
    ];
    const remaining: Trailer[] = [];
    for (const tr of this.deliveredMissionTrailers) {
      if (!mgr.isLoose(tr)) continue;
      if (tr === this.trailer || tr === this.pupTrailer) {
        remaining.push(tr);
        continue;
      }
      const blocksDock = docksToKeepClear.some(
        (d) => Phaser.Math.Distance.Between(tr.body.position.x, tr.body.position.y, d.x, d.y) < 300,
      );
      if (blocksDock) {
        mgr.removeLoose(tr);
      } else {
        remaining.push(tr);
      }
    }
    this.deliveredMissionTrailers = remaining;
  }

  /** Caps the number of loose delivered mission trailers so long sessions never leak sprites/Matter bodies. */
  private pruneDeliveredMissionTrailers(): void {
    const mgr = TrailerManager.getInstance(this);
    const activeLoose: Trailer[] = [];
    for (const tr of this.deliveredMissionTrailers) {
      if (!mgr.isLoose(tr)) continue;
      if (tr === this.trailer || tr === this.pupTrailer) continue;
      activeLoose.push(tr);
    }
    while (activeLoose.length > MainScene.MAX_DELIVERED_MISSION_TRAILERS) {
      const oldest = activeLoose.shift();
      if (oldest) mgr.removeLoose(oldest);
    }
    this.deliveredMissionTrailers = activeLoose;
  }

  /**
   * Guarantees a physical, visible, 100%-cargo trailer of `mission.trailerType` (plus pup
   * for bitrens) exists right at `mission.originHub` so the amber pickup ring ALWAYS sits on
   * a real couplable trailer — reusing an existing pad trailer at that hub if present, or
   * spawning a fresh one in a clear verified hub pickup bay otherwise.
   */
  private ensureMissionPickupTrailer(mission: MissionOffer): void {
    this.cleanupMissionSpawnedTrailers();

    const mgr = TrailerManager.getInstance(this);
    const originHubData = this.garageSystem.getHub(mission.originHub);
    const originPos = originHubData.locationWorld;
    const hubSearchRadius = Math.max(1850, originHubData.regionRadius ?? 1850);
    const isBitrem = isBitremLeadType(mission.trailerType);
    const expectedPupType: TrailerType | null =
      mission.trailerType === 'bitrem_tanker_lead'
        ? 'bitrem_tanker_pup'
        : mission.trailerType === 'bitrem_lead'
          ? 'bitrem_pup'
          : null;

    // 1. Reuse an existing UNDAMAGED loose matching trailer parked cleanly inside originHub.
    // H5: never heal a damaged loose trailer on mission accept (leave damaged ones untouched and spawn a fresh mission trailer instead).
    let bestLead: Trailer | null = null;
    let bestPup: Trailer | null = null;
    let bestDist = Infinity;

    for (const tr of mgr.loose) {
      if (tr.type !== mission.trailerType || tr.layer !== 0) continue;
      if (tr.trailerHealth < 99.5 || tr.cargoHealth < 99.5) continue;
      const dHub = Phaser.Math.Distance.Between(originPos.x, originPos.y, tr.body.position.x, tr.body.position.y);
      if (dHub > hubSearchRadius) continue;

      let matchedPup: Trailer | null = null;
      if (isBitrem && expectedPupType) {
        for (const p of mgr.loose) {
          if (p.type !== expectedPupType || p.layer !== 0) continue;
          if (p.trailerHealth < 99.5 || p.cargoHealth < 99.5) continue;
          const dPup = Phaser.Math.Distance.Between(
            tr.body.position.x,
            tr.body.position.y,
            p.body.position.x,
            p.body.position.y,
          );
          if (dPup <= 280) {
            matchedPup = p;
            break;
          }
        }
        if (!matchedPup) continue;
      }

      if (dHub < bestDist) {
        bestDist = dHub;
        bestLead = tr;
        bestPup = matchedPup;
      }
    }

    if (bestLead) {
      this.missionPickupLead = bestLead;
      this.missionPickupPup = bestPup;
      return;
    }

    // 2. Prefer a FREE universal parking_pad belonging to the origin hub (aligned cleanly
    //    with the bay), falling back to HUB_MISSION_PICKUP_BAYS or safe offset spots around
    //    custom HUBs (never directly on top of the hub_sign mast collider).
    const neededBayLen =
      isBitrem ? 340 :
      mission.trailerType === 'long_cargo' ? 320 :
      mission.trailerType === 'flatbed_heavy' ? 285 :
      240;

    const hubPads = this.world.parkingPads
      .map((pad) => ({
        pad,
        dist: Phaser.Math.Distance.Between(originPos.x, originPos.y, pad.x, pad.y),
        fits: pad.h >= neededBayLen,
      }))
      .filter((entry) => entry.dist <= hubSearchRadius)
      .sort((a, b) => {
        if (a.fits !== b.fits) return a.fits ? -1 : 1;
        return a.dist - b.dist;
      })
      .map((entry) => ({ x: entry.pad.x, y: entry.pad.y, angle: entry.pad.angle }));

    const customFallbackBays: Array<{ x: number; y: number; angle: number }> = [
      { x: originPos.x + 140, y: originPos.y, angle: Math.PI },
      { x: originPos.x - 140, y: originPos.y, angle: 0 },
      { x: originPos.x, y: originPos.y + 160, angle: Math.PI / 2 },
      { x: originPos.x, y: originPos.y - 160, angle: -Math.PI / 2 },
    ];
    if (originHubData.docks.length > 0) {
      const firstDock = originHubData.docks[0];
      const dockAngleRad = (firstDock.requiredAngleDeg * Math.PI) / 180;
      customFallbackBays.unshift({
        x: firstDock.x + Math.cos(dockAngleRad) * 140,
        y: firstDock.y + Math.sin(dockAngleRad) * 140,
        angle: dockAngleRad,
      });
    }

    const fallbackBays = MainScene.HUB_MISSION_PICKUP_BAYS[mission.originHub] ?? customFallbackBays;
    const candidateBays = [...hubPads, ...fallbackBays];

    const isBayClear = (bx: number, by: number, angle: number): boolean => {
      // Rear pup sits behind the lead's bumper along (-sin(angle), cos(angle)) * 167
      const pupX = bx - Math.sin(angle) * 167;
      const pupY = by + Math.cos(angle) * 167;
      const checkPoints = isBitrem ? [{ x: bx, y: by }, { x: pupX, y: pupY }] : [{ x: bx, y: by }];

      for (const pt of checkPoints) {
        if (this.truck && Phaser.Math.Distance.Between(this.truck.body.position.x, this.truck.body.position.y, pt.x, pt.y) < 115) {
          return false;
        }
        if (this.trailer && Phaser.Math.Distance.Between(this.trailer.body.position.x, this.trailer.body.position.y, pt.x, pt.y) < 115) {
          return false;
        }
        if (this.pupTrailer && Phaser.Math.Distance.Between(this.pupTrailer.body.position.x, this.pupTrailer.body.position.y, pt.x, pt.y) < 115) {
          return false;
        }
        for (const tr of mgr.loose) {
          if (Phaser.Math.Distance.Between(tr.body.position.x, tr.body.position.y, pt.x, pt.y) < 95) {
            return false;
          }
        }
        // Avoid overlapping any parked fleet trucks
        if (this.parkedTruckManager) {
          for (const parked of this.parkedTruckManager.getAll()) {
            if (Phaser.Math.Distance.Between(parked.fleet.x, parked.fleet.y, pt.x, pt.y) < 115) {
              return false;
            }
          }
        }
      }
      return true;
    };

    const chosenBay = candidateBays.find((b) => isBayClear(b.x, b.y, b.angle)) ?? candidateBays[0];
    const looseBefore = mgr.loose.length;
    const spawnedLead = mgr.spawnAt(chosenBay.x, chosenBay.y, mission.trailerType, chosenBay.angle, true);
    const newlySpawned = mgr.loose.slice(looseBefore);
    const spawnedPup =
      isBitrem && expectedPupType
        ? newlySpawned.find((tr) => tr.type === expectedPupType) ?? null
        : null;

    this.missionPickupLead = spawnedLead;
    this.missionPickupPup = spawnedPup;
    this.missionSpawnedTrailers = newlySpawned;
  }

  /** Toggles manual PTO / hydraulic work mechanism on rigid trucks when stopped (key V or HUD button). */
  public toggleRigidPto(): void {
    if (!this.truck || this.isEditorMode) return;
    if (!this.truck.isRigid) {
      this.setCouplingNotice('PTO / Hidráulica disponível apenas em camiões rígidos', 'info', 2600);
      return;
    }
    if (this.truck.rigidWorkMode === 'loading' || this.truck.rigidWorkMode === 'unloading') {
      this.setCouplingNotice('Ciclo automático de carga/descarga em curso', 'info', 2400);
      return;
    }
    if (Math.abs(this.truck.speedKmh) > 5) {
      this.setCouplingNotice('Pare totalmente para acionar a hidráulica / PTO', 'blocked', 2600);
      return;
    }
    const active = this.truck.toggleManualPto();
    if (!active) {
      this.setCouplingNotice('Hidráulica / PTO recolhida', 'info', 2200);
      return;
    }
    const msgByType: Partial<Record<TruckType, string>> = {
      concrete_mixer_8x4: 'Betoneira: calha de descarga e tambor em marcha lenta',
      tipper_6x4: 'Basculante: cilindros hidráulicos e caixa elevados',
      flatbed_crane_6x2: 'Grua hidráulica: patolas estabilizadoras e braço ativos',
      school_rigid_4x2: 'Furgão rígido: plataforma elevatória e portas traseiras abertas',
      tatra_phoenix_8x8: 'Expedição 8×8: rampa traseira, guincho e balizas ativos',
    };
    this.setCouplingNotice(msgByType[this.truck.truckType] ?? 'Hidráulica / PTO ativa', 'success', 3200);
  }

  /**
   * Mounts or unmounts portable snow chains on the active truck (hotkey N or HUD toggle).
   * Requires speed <= 10 km/h and ownership of the Snow Chains Kit (or Sandbox mode).
   */
  public toggleSnowChains(): { ok: boolean; mounted: boolean; message: string } {
    if (!this.truck) {
      return { ok: false, mounted: false, message: 'Camião indisponível' };
    }
    const activeFleet = this.reputationSystem.getActiveTruck();
    const isCurrentlyMounted = Boolean(this.truck.upgrades.snowChainsMounted);
    if (Math.abs(this.truck.speedKmh) > 10) {
      const msg = 'Abrande abaixo de 10 km/h para montar ou remover correntes';
      this.setCouplingNotice(msg, 'blocked', 3000);
      return { ok: false, mounted: isCurrentlyMounted, message: msg };
    }
    if (!this.reputationSystem.hasSnowChainsKit(activeFleet.id)) {
      const msg = 'Sem correntes: compre o Kit Correntes de Neve na Oficina (1.450 €) ou equipe Pneus de Gelo';
      this.setCouplingNotice(msg, 'blocked', 3800);
      return { ok: false, mounted: false, message: msg };
    }
    const nextMounted = !isCurrentlyMounted;
    const res = this.reputationSystem.setSnowChainsMounted(activeFleet.id, nextMounted);
    if (!res.ok) {
      this.setCouplingNotice(res.reason ?? 'Não foi possível alterar as correntes', 'blocked', 3000);
      return { ok: false, mounted: isCurrentlyMounted, message: res.reason ?? 'Erro' };
    }
    const updatedTruck = this.reputationSystem.getActiveTruck();
    this.truck.setUpgrades(updatedTruck.upgrades);
    this.audio.playTrailerCouple();
    const msg = nextMounted
      ? 'Correntes de neve montadas — tração máxima em gelo e neve (limite ~50 km/h em asfalto)'
      : 'Correntes de neve removidas — velocidade normal em asfalto restaurada';
    this.setCouplingNotice(msg, nextMounted ? 'success' : 'info', 3400);
    return { ok: true, mounted: nextMounted, message: msg };
  }

  /** Workshop action: purchases the portable Snow Chains kit (if not owned) or toggles mounted state. */
  public buyOrToggleSnowChainsKit(): void {
    if (!this.truck) return;
    const activeFleet = this.reputationSystem.getActiveTruck();
    const owned = this.reputationSystem.hasSnowChainsKit(activeFleet.id);
    if (!owned) {
      const res = this.reputationSystem.purchaseSnowChainsKit(activeFleet.id);
      if (!res.ok) {
        this.setCouplingNotice(res.reason ?? 'Saldo insuficiente para o Kit Correntes de Neve', 'blocked', 3400);
        return;
      }
      this.truck.setUpgrades(this.reputationSystem.getActiveTruck().upgrades);
      this.audio.playRepair();
      this.setCouplingNotice('Kit Correntes de Neve adquirido! Prima N (ou use o HUD) para montar/remover.', 'success', 3800);
      return;
    }
    this.toggleSnowChains();
  }

  /** Workshop action: purchases and installs/toggles the Desert Heavy-Duty Cooling Kit. */
  public buyOrToggleDesertCoolingKit(): void {
    if (!this.truck) return;
    const activeFleet = this.reputationSystem.getActiveTruck();
    const res = this.reputationSystem.purchaseOrToggleDesertCoolingKit(activeFleet.id);
    if (!res.ok) {
      this.setCouplingNotice(res.reason ?? 'Saldo insuficiente para o Kit Refrigeração Deserto', 'blocked', 3400);
      return;
    }
    const updated = this.reputationSystem.getActiveTruck();
    this.truck.setUpgrades(updated.upgrades);
    this.audio.playRepair();
    this.setCouplingNotice(
      res.active
        ? 'Kit Refrigeração Deserto instalado — motor protegido contra calor extremo!'
        : 'Kit Refrigeração Deserto desativado',
      res.active ? 'success' : 'info',
      3400,
    );
  }

  /** Cancels any active hub mission and despawns uncoupled trailers dynamically spawned for it. */
  public cancelActiveMission(): void {
    this.cleanupMissionSpawnedTrailers();
    this.truck?.resetRigidPayload();
    this.missionSystem.cancelActiveMission();
    this.saveLiveSession();
  }

  /** Starts a hub mission, ensures its pickup trailer exists at the origin hub, and syncs state. */
  public acceptMission(
    missionId: string,
    options?: { dispatchSource?: 'menu' | 'hub' | 'base' },
  ): boolean {
    if (!this.truck || this.isEditorMode) return false;
    if (this.licenseSystem?.getActiveExam().active) {
      this.setCouplingNotice('Termina ou cancela o exame antes de aceitar uma missão', 'blocked');
      return false;
    }
    if (options?.dispatchSource !== undefined && this.reputationSystem.getGameMode() !== 'sandbox') {
      const tpl = this.missionSystem.getAllTemplates().find((t) => t.id === missionId);
      const atHubDispatch =
        options.dispatchSource === 'hub' &&
        Boolean(tpl && this.nearbyHubDispatch?.hubId === tpl.originHub);
      const atBaseDispatch =
        options.dispatchSource === 'base' &&
        Boolean(this.nearbyBaseDispatch && this.baseSystem.canStartMissionsFromBase());
      if (tpl && !atHubDispatch && !atBaseDispatch) {
        const hubName = this.garageSystem.getHub(tpl.originHub)?.name ?? tpl.originHub;
        this.setCouplingNotice(
          `Conduza até ao Despacho de ${hubName} ou ao Despacho da tua Base para aceitar esta missão`,
          'blocked',
        );
        return false;
      }
    }
    const forceNight = this.garageSystem.getActiveModifier() === 'night';
    const isNightNow = this.timeOfDaySystem.isWithinNightWindow(forceNight);
    const res = this.missionSystem.acceptMission(missionId, {
      coupledTrailerType: this.trailer?.type ?? null,
      hasPupTrailer: this.pupTrailer !== null,
      isNightNow,
    });
    if (!res.ok || !res.state) {
      this.setCouplingNotice(res.reason || 'Missão indisponível', 'blocked');
      return false;
    }
    this.missionCollisionTracker = this.getTotalRigCollisions();
    this.clearDeliveredTrailersBlockingDocks(res.state.mission);

    if (res.state.isRigidMission) {
      this.cleanupMissionSpawnedTrailers();
      this.truck.resetRigidPayload();
      const cargoLabel = res.state.mission.rigidCargoLabel ?? 'carga rígida';
      const pickupLabel = res.state.mission.pickupDock?.label ?? res.state.mission.originHubName;
      this.setCouplingNotice(
        `Passo 1/2: estacione em ${res.state.mission.originHubName} (${pickupLabel}) para carregar ${cargoLabel}`,
        'info',
        8000,
      );
      this.saveLiveSession();
      return true;
    }

    if (res.state.phase === 'pickup') {
      this.ensureMissionPickupTrailer(res.state.mission);
    } else {
      this.cleanupMissionSpawnedTrailers();
    }

    const nav = this.getActiveMissionNavTarget();
    if (res.state.phase === 'pickup' && nav) {
      const decoupleHint = nav.hasWrongTrailerCoupled ? ' (desengate o atrelado atual com C)' : '';
      this.setCouplingNotice(
        `Passo 1/2: recolha ${nav.trailerLabel} em ${nav.pickupHubName}${decoupleHint}`,
        'info',
        8000,
      );
    } else {
      this.setCouplingNotice(
        `Passo 2/2: entregue em ${res.state.mission.targetHubName} · ${res.state.mission.targetDock.label}`,
        'success',
        8000,
      );
    }
    this.saveLiveSession();
    return true;
  }

  /** Switches between Career and Sandbox modes cleanly, syncing the active & parked fleet. */
  public setGameMode(mode: GameMode): void {
    if (this.licenseSystem?.getActiveExam().active) {
      this.setCouplingNotice('Não é possível mudar de modo durante exame', 'blocked');
      return;
    }
    if (this.reputationSystem.getGameMode() === mode) return;
    if (this.truck) {
      const tx = this.truck.body.position.x;
      const ty = this.truck.body.position.y;
      const hub = this.garageSystem.findHubForPosition(tx, ty);
      this.reputationSystem.syncActiveTruckState(this.truck.exportFleetSnapshot(hub), true);
    }
    this.cancelActiveMission();
    this.reputationSystem.setGameMode(mode);
    // Fixed time-of-day presets are Sandbox-only: returning to Career restores the 24h game cycle
    if (mode === 'career' && !this.timeOfDaySystem.isAutoCycle() && !this.timeOfDaySystem.isRealTime()) {
      this.timeOfDaySystem.setAutoCycle(true);
    }
    this.syncPlayerBaseWorld(true);
    const active = this.reputationSystem.getActiveTruck();
    this.truck?.applyFleetState(active);
    this.parkedTruckManager?.syncWithFleet();
    this.setCouplingNotice(
      mode === 'sandbox'
        ? 'Modo Sandbox ativo — frota, Base Nível 4 e missões desbloqueados (Carreira preservada)'
        : 'Modo Carreira restaurado',
      'info',
      5000,
    );
  }

  /** Rebuilds the physical Base compound in the world and refreshes parked fleet visuals. */
  public syncPlayerBaseWorld(invalidateTerrain: boolean = true): void {
    if (!this.world) return;
    this.world.syncPlayerBaseFromSystem(invalidateTerrain);
    this.parkedTruckManager?.syncWithFleet();
  }

  public purchaseBaseOrExpand(): {
    ok: boolean;
    spentEur: number;
    newLevel?: BaseYardLevel;
    reason?: string;
  } {
    if (!this.truck || this.isEditorMode) {
      return { ok: false, spentEur: 0, reason: 'Indisponível no editor.' };
    }
    if (this.licenseSystem?.getActiveExam().active) {
      return { ok: false, spentEur: 0, reason: 'Indisponível durante exame ativo.' };
    }
    const res = this.baseSystem.purchaseBaseOrExpandYard();
    if (!res.ok) {
      this.setCouplingNotice(res.reason || 'Não foi possível adquirir/expandir o pátio.', 'blocked');
      return res;
    }
    this.syncPlayerBaseWorld(true);
    this.audio.playRefuelEnd();
    const tier = res.newLevel ? BASE_YARD_TIERS[res.newLevel] : null;
    this.setCouplingNotice(
      tier
        ? `Base atualizada: ${tier.label} (${tier.slots} vagas)!`
        : 'Base da empresa atualizada!',
      'success',
      4500,
    );
    return res;
  }

  public purchaseBaseFacility(facilityId: BaseFacilityId): {
    ok: boolean;
    spentEur: number;
    reason?: string;
  } {
    if (!this.truck || this.isEditorMode) {
      return { ok: false, spentEur: 0, reason: 'Indisponível no editor.' };
    }
    if (this.licenseSystem?.getActiveExam().active) {
      return { ok: false, spentEur: 0, reason: 'Indisponível durante exame ativo.' };
    }
    const res = this.baseSystem.purchaseFacility(facilityId);
    if (!res.ok) {
      this.setCouplingNotice(res.reason || 'Não foi possível construir esta instalação.', 'blocked');
      return res;
    }
    this.syncPlayerBaseWorld(true);
    this.audio.playRepair();
    const labelMap: Record<BaseFacilityId, string> = {
      dispatchOffice: 'Escritório de Despacho operacional na Base!',
      workshopGarage: 'Garagem Própria construída (−55% em reparações)!',
      fuelPumps: 'Bombas Privadas operacionais (−55% em combustível)!',
    };
    this.setCouplingNotice(labelMap[facilityId], 'success', 4500);
    return res;
  }

  public updateCompanyProfile(patch: Partial<CompanyProfileState>): CompanyProfileState {
    const updated = this.baseSystem.updateCompanyProfile(patch);
    this.syncPlayerBaseWorld(true);
    return updated;
  }

  /** Relocates an owned fleet truck (or the idle active tractor) to its assigned Base parking slot. */
  public recoverTruckToBase(truckId: string): { ok: boolean; spentEur: number; reason?: string } {
    if (!this.truck || this.isEditorMode) {
      return { ok: false, spentEur: 0, reason: 'Indisponível no editor.' };
    }
    if (this.licenseSystem?.getActiveExam().active) {
      return { ok: false, spentEur: 0, reason: 'Indisponível durante exame ativo.' };
    }
    if (!this.baseSystem.isOwned()) {
      return { ok: false, spentEur: 0, reason: 'Compra primeiro o Pátio Base.' };
    }

    const active = this.reputationSystem.getActiveTruck();
    const isActiveTarget = active.id === truckId;
    if (isActiveTarget) {
      this.syncActiveTruckStateToFleet(false);
    }

    const fleetTarget = this.reputationSystem.getFleet().find((t) => t.id === truckId);
    if (!fleetTarget) {
      return { ok: false, spentEur: 0, reason: 'Camião não encontrado.' };
    }

    const srcX = isActiveTarget ? this.truck.body.position.x : fleetTarget.x;
    const srcY = isActiveTarget ? this.truck.body.position.y : fleetTarget.y;
    const alreadyInBase = this.baseSystem.isPointInBaseArea(srcX, srcY, 12);
    const quote = alreadyInBase ? { distPx: 0, costEur: 0 } : this.baseSystem.computeRecoveryQuote(srcX, srcY);

    const slotIdx = this.baseSystem.assignSlotForTruck(truckId);
    if (slotIdx === null) {
      return { ok: false, spentEur: 0, reason: 'Sem vaga atribuída disponível na Base.' };
    }
    const slotPose = this.baseSystem.getSlotWorldPose(slotIdx);
    if (!slotPose) {
      return { ok: false, spentEur: 0, reason: 'Geometria da vaga da Base indisponível.' };
    }

    const destHub = this.garageSystem.findHubForPosition(slotPose.x, slotPose.y);
    const res = this.reputationSystem.recoverTruckToBase(
      truckId,
      {
        x: slotPose.x,
        y: slotPose.y,
        angle: slotPose.angle,
        layer: slotPose.layer,
        locationHub: destHub,
      },
      quote.costEur,
      {
        hasCoupledTrailer: Boolean(this.trailer || this.pupTrailer),
        hasActiveMission: Boolean(this.missionSystem.getActiveMission()),
      },
    );
    if (!res.ok) {
      this.setCouplingNotice(res.reason || 'Não foi possível recolher o camião.', 'blocked');
      return res;
    }

    if (isActiveTarget) {
      this.truck.setPosition(slotPose.x, slotPose.y, slotPose.angle);
      this.truck.setElevation(0, 0, false);
      this.truck.resetHazardState();
      this.prevTruckFrontPos = null;
      this.waterSubmergeTimerSec = 0;
      this.prevWaterState = 'none';
      this.matter.body.setVelocity(this.truck.body, { x: 0, y: 0 });
      this.matter.body.setAngularVelocity(this.truck.body, 0);
      this.truck.vLong = 0;
      this.truck.currentSpeed = 0;
      this.resetCameraLookAhead();
      this.cameras.main.centerOn(slotPose.x, slotPose.y);
      this.world.updateActiveChunks(slotPose.x, slotPose.y, this.getCameraView(this.cameras.main));
      this.syncActiveTruckStateToFleet(true);
    }
    this.parkedTruckManager?.syncWithFleet();
    this.playAirBrakeHiss();
    const spec = TRUCK_CATALOG[fleetTarget.type];
    const costNote = res.spentEur > 0 ? ` · Reboque −${formatEur(res.spentEur)}` : '';
    this.setCouplingNotice(
      `${spec?.name ?? 'Camião'} estacionado na Vaga ${slotIdx + 1} da Base${costNote}`,
      'success',
      4200,
    );
    return res;
  }

  private spawnImpactFeedback(ev: ImpactEvent, isFragileCargo: boolean) {
    const count = Phaser.Math.Clamp(Math.round(ev.speedPxS / 18), 4, 14);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * (90 + ev.speedPxS * 0.6);
      this.impactSparks.push({
        x: ev.x,
        y: ev.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.18,
        color: isFragileCargo && ev.cargoDamageDealt > 0 ? 0x67e8f9 : i % 2 === 0 ? 0xfacc15 : 0xf97316,
        size: 1.8 + Math.random() * 1.6,
      });
    }
    if (!this.isEditorMode && ev.speedPxS >= 28) {
      const intensity = Phaser.Math.Clamp((ev.speedPxS - 24) / 26000, 0.0015, 0.0085);
      this.cameras.main.shake(120, intensity);
    }
    this.audio.playImpact(ev.speedPxS, isFragileCargo && ev.cargoDamageDealt > 0);
  }

  private updateImpactEffects(dt: number, time: number) {
    const g = this.impactGraphics;
    if (!g) return;

    // Emit engine smoke (low engine) or white radiator steam (overheating radiator < 50%)
    if (
      !this.isEditorMode &&
      this.truck &&
      (this.truck.damage.engine < 40 || this.truck.damage.radiator < 50) &&
      time - this.lastEngineSmokeAt > 180
    ) {
      this.lastEngineSmokeAt = time;
      const a = this.truck.body.angle;
      const hoodX = this.truck.body.position.x + Math.sin(a) * (this.truck.length * 0.36);
      const hoodY = this.truck.body.position.y - Math.cos(a) * (this.truck.length * 0.36);
      const isSteam = this.truck.damage.radiator < 50 && (this.truck.damage.engine >= 40 || Math.random() < 0.55);
      this.impactSparks.push({
        x: hoodX + (Math.random() - 0.5) * 10,
        y: hoodY + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 18,
        vy: -22 - Math.random() * 18,
        life: 0,
        maxLife: isSteam ? 0.65 : 0.55,
        color: isSteam ? 0xe2e8f0 : this.truck.damage.engine <= 15 ? 0x334155 : 0x64748b,
        size: (isSteam ? 5 : 4) + Math.random() * 3,
      });
    }

    // Emit water splashes or soft-sand spray droplets around tires during active hazards
    if (!this.isEditorMode && this.truck) {
      const a = this.truck.body.angle;
      const rearX = this.truck.body.position.x - Math.sin(a) * (this.truck.length * 0.25);
      const rearY = this.truck.body.position.y + Math.cos(a) * (this.truck.length * 0.25);
      if (this.truck.waterState !== 'none' && Math.abs(this.truck.vLong) > 8 && time - this.lastWaterParticleAt > 75) {
        this.lastWaterParticleAt = time;
        for (let i = 0; i < 3; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 25 + Math.random() * 55;
          this.impactSparks.push({
            x: this.truck.body.position.x + (Math.random() - 0.5) * this.truck.width,
            y: this.truck.body.position.y + (Math.random() - 0.5) * this.truck.length * 0.6,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0,
            maxLife: 0.35 + Math.random() * 0.2,
            color: i === 0 ? 0xe0f2fe : 0x38bdf8,
            size: 2.5 + Math.random() * 2.2,
          });
        }
      } else if (
        this.truck.hazardKind === 'soft_sand' &&
        this.truck.sandSinkRatio > 0.14 &&
        this.truck.isAccelerating &&
        time - this.lastSandParticleAt > 70
      ) {
        this.lastSandParticleAt = time;
        for (let i = 0; i < 3; i++) {
          const spread = (Math.random() - 0.5) * 0.9;
          const jetAng = a + Math.PI * 0.5 + spread;
          const spd = 30 + Math.random() * 45;
          this.impactSparks.push({
            x: rearX + (Math.random() - 0.5) * this.truck.width * 0.8,
            y: rearY + (Math.random() - 0.5) * 14,
            vx: Math.sin(jetAng) * spd,
            vy: -Math.cos(jetAng) * spd,
            life: 0,
            maxLife: 0.4 + Math.random() * 0.2,
            color: i % 2 === 0 ? 0xe7c68c : 0xc29b61,
            size: 2.4 + Math.random() * 2.4,
          });
        }
      }
    }

    if (this.impactSparks.length === 0) {
      if (this.impactGraphicsDirty) {
        g.clear();
        this.impactGraphicsDirty = false;
      }
      return;
    }

    g.clear();
    const alive: typeof this.impactSparks = [];
    for (const p of this.impactSparks) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      const alpha = 1 - p.life / p.maxLife;
      g.fillStyle(p.color, alpha * 0.9);
      g.fillCircle(p.x, p.y, p.size * (0.6 + 0.4 * alpha));
      alive.push(p);
    }
    this.impactSparks = alive;
    this.impactGraphicsDirty = alive.length > 0;
  }

  /**
   * Automatic fifth-wheel coupling: whenever the tractor's hitch sits in the
   * kingpin zone (close + aligned), the usual validations run — success couples
   * immediately, failure raises exactly one error toast per zone entry.
   */
  private updateAutoCoupling() {
    const mgr = TrailerManager.getInstance(this);
    const creepSpeed = Math.abs(this.truck.speedKmh) < 11;

    const fail = (key: string, msg: string, kind: 'info' | 'blocked') => {
      if (this.autoCoupleErrorKey !== key) {
        this.autoCoupleErrorKey = key;
        this.setCouplingNotice(msg, kind);
      }
    };
    const reset = () => { this.autoCoupleErrorKey = null; };

    // Bitrem: auto-couple the pup onto the lead's rear fifth wheel. Parked
    // pup bodies exclude the trailer bit (TRAILER_PARKED_PUP_*), while their
    // blocker starts 30px past the kingpin, so the lead slides cleanly under
    // the pup's nose lip without breaking trailer-to-trailer collisions.
    if (this.trailer) {
      if (isBitremLeadType(this.trailer.type) && !this.pupTrailer) {
        const cand = mgr.findCouplablePup(this.trailer, 30, 28);
        if (!cand) { reset(); return; }
        if (!this.decoupleLockoutArmed(cand.trailer)) { reset(); return; }
        const key = `pup_${cand.trailer.body.id}`;
        if (!this.licenseSystem.isUnlocked('H')) { fail(key, 'Requer licença H', 'blocked'); return; }
        if (!creepSpeed) { fail(key, 'Ralentiza para engatar o bitrem traseiro', 'info'); return; }
        reset();
        this.couplePup(cand);
        return;
      }
      reset();
      return;
    }

    // Solo tractor: auto-couple the nearest aligned trailer in the kingpin zone (same layer)
    const hitch = this.getTruckHitch();
    const cand = mgr.findCouplable(hitch.x, hitch.y, this.truck.body.angle, 30, 28, ['bitrem_pup', 'bitrem_tanker_pup'], this.truck.layer);
    if (!cand) { reset(); return; }
    if (!this.decoupleLockoutArmed(cand.trailer)) { reset(); return; }

    const key = `lead_${cand.trailer.body.id}`;
    if (this.truck.isRigid) {
      fail(key, 'Camião rígido — não possui quinta-roda para semi-reboques', 'blocked');
      return;
    }
    const lic = TRAILER_TYPE_TO_LICENSE[cand.trailer.type];
    if (!this.licenseSystem.isUnlocked(lic)) { fail(key, `${cand.trailer.cargoName} — requer licença ${lic}`, 'blocked'); return; }
    if (!creepSpeed) { fail(key, 'Ralentiza para engatar', 'info'); return; }
    reset();
    this.coupleTrailer(cand);
  }

  /** Rear fifth-wheel world point of a bitrem lead (same offset the pup Kingpin uses). */
  private getLeadRearHitch(lead: Trailer): { x: number; y: number } {
    const a = lead.body.angle;
    const offY = lead.length / 2 - 18;
    return {
      x: lead.body.position.x - Math.sin(a) * offY,
      y: lead.body.position.y + Math.cos(a) * offY,
    };
  }

  /**
   * Dock capture assist: when the coupled trailer's tail sits inside a dock
   * bay at creep speed, the rear tyres "grip" — yaw and lateral drift are
   * damped, the trailer is softly squared to the wall and settles against the
   * stop bumpers. Without this the kinematic hitch follower overpowers the
   * contact solver and the tail slides sideways along the pier faces.
   * Covers both dock kinds: `dock_wall` bays and `warehouse_docks` doors.
   */
  private updateDockCapture() {
    if (!this.trailer || !this.kingpin) return;
    const t = this.trailer;
    const bw = t.body;
    // Only at creep speed (~<20 km/h) — never fight a moving driver
    if (Math.hypot(bw.velocity.x, bw.velocity.y) > 3 || Math.abs(this.truck.currentSpeed) > 90) return;

    const angle = bw.angle;
    const tailX = bw.position.x - Math.sin(angle) * (t.length / 2);
    const tailY = bw.position.y + Math.cos(angle) * (t.length / 2);

    for (const o of this.world.objects.objects) {
      if (o.type !== 'dock_wall' && !(o.type === 'building' && o.variant === 'warehouse_docks')) continue;
      const c = Math.cos(o.angle), s = Math.sin(o.angle);
      const dx = tailX - o.x, dy = tailY - o.y;
      const lx = dx * c + dy * s;
      const ly = -dx * s + dy * c;

      // Per-kind bay geometry: door centres, mouth half-width, settle face
      let centres: number[] = [];
      let halfMouth: number;
      let stopLy: number;
      if (o.type === 'dock_wall') {
        const bays = this.world.objects.dockWallBays(o);
        centres = bays.centres;
        halfMouth = bays.gap / 2 - 4;
        stopLy = -o.h / 2 + 10; // stop bumpers inside the bay (local -y end)
        // Tail must be inside the bay mouth (approaching from the +y side)
        if (ly > o.h / 2 + 30 || ly < -o.h / 2 - 12) continue;
      } else {
        // warehouse_docks: doors evenly spaced along the SOUTH wall (local +y)
        const nd = Math.max(1, Math.floor(Number(o.params?.docks) || 5));
        const spacing = o.w / nd;
        for (let i = 0; i < nd; i++) centres.push(-o.w / 2 + (i + 0.5) * spacing);
        halfMouth = 30;
        stopLy = o.h / 2; // the wall face itself is the stop
        if (ly > o.h / 2 + 46 || ly < -o.h / 2) continue;
      }

      let bayCx: number | null = null;
      for (const cx of centres) {
        if (Math.abs(lx - cx) <= halfMouth) { bayCx = cx; break; }
      }
      if (bayCx === null) continue;
      // Alignment: trailer axis must be near-perpendicular to the wall (mod π)
      let d = angle - (o.angle + Math.PI / 2);
      while (d > Math.PI / 2) d -= Math.PI;
      while (d < -Math.PI / 2) d += Math.PI;
      if (Math.abs(Phaser.Math.RadToDeg(d)) > 25) continue;

      // --- engage ---
      const nx = -s, ny = c; // wall local +y (bay mouth side)
      const tx = c, ty = s;  // along the wall
      let vx = bw.velocity.x, vy = bw.velocity.y;
      // Absorb into the rubber stop: kill approach once the tail is ~26px
      // from the settle face
      if (ly - stopLy < 26) {
        const vn = vx * nx + vy * ny;
        if (vn < 0) { vx -= vn * nx; vy -= vn * ny; }
      }
      // Rear tyres grip: damp drift along the wall
      const vt = vx * tx + vy * ty;
      vx -= vt * 0.25; vy -= vt * 0.25;
      // Gentle pull toward the bay axis
      const pull = Phaser.Math.Clamp(-(lx - bayCx) * 0.015, -0.4, 0.4);
      vx += pull * tx; vy += pull * ty;
      this.matter.body.setVelocity(bw, { x: vx, y: vy });
      // Walk the tail back onto the bay axis (soft lateral clamp, capped step)
      const latErr = bayCx - lx;
      if (Math.abs(latErr) > 1) {
        const step = Phaser.Math.Clamp(latErr * 0.15, -1.5, 1.5);
        this.matter.body.setPosition(bw, {
          x: bw.position.x + step * tx,
          y: bw.position.y + step * ty,
        });
      }
      // Damp yaw + square the trailer to the wall (firm while captured)
      this.matter.body.setAngularVelocity(bw, bw.angularVelocity * 0.75);
      this.matter.body.setAngle(bw, angle + Phaser.Math.Clamp(d * 0.1, -0.01, 0.01));
      // The tractor is kinematic — clamp its push into the dock too, or the
      // hitch follower keeps pressing and re-generates the sideways slide.
      const tb = this.truck.body;
      const tvn = tb.velocity.x * nx + tb.velocity.y * ny;
      if (tvn < 0) {
        this.matter.body.setVelocity(tb, { x: tb.velocity.x - tvn * nx, y: tb.velocity.y - tvn * ny });
      }
      break;
    }
  }

  /** Attaches a parked trailer to the tractor's fifth wheel (mirrors spawnVehicleRig params). */
  private coupleTrailer(cand: CouplingCandidate) {
    const t = cand.trailer;
    const mgr = TrailerManager.getInstance(this);

    mgr.prepareForCoupling(t);
    mgr.adopt(t);
    // If this trailer was editor-placed, its data-only world object must go —
    // otherwise a later rebuild would respawn a duplicate at the old position.
    if (t.wobjId) {
      t.originWobjId = t.wobjId;
      this.world.objects.remove(t.wobjId);
      this.world.version++;
      t.wobjId = undefined;
    }

    // No teleport: the trailer stays exactly where the tractor engaged it. The
    // kingpin's gentle per-frame correction settles it onto the fifth wheel with
    // only a slight movement — the physical "clunk" of engaging.
    this.settleTrailerOntoHitch(t, this.getTruckHitch());

    let trailerOffY: number;
    let jackknife: number;
    if (isBitremLeadType(t.type)) {
      trailerOffY = -t.length / 2 + 14;
      jackknife = 65;
    } else if (t.type === 'long_cargo') {
      trailerOffY = -t.length / 2 + 18;
      jackknife = 72;
    } else if (t.type === 'flatbed_heavy') {
      trailerOffY = -t.length / 2 + 16;
      jackknife = 73;
    } else if (t.type === 'timber' || t.type === 'tanker_fuel') {
      trailerOffY = -t.length / 2 + 14;
      jackknife = 74;
    } else {
      trailerOffY = -t.length / 2 + 14;
      jackknife = 75;
    }

    this.trailer = t;
    this.decoupleLockout = null;
    this.kingpin = new Kingpin(this, this.truck.body, t.body, t.length, {
      parentOffset: { x: 0, y: this.truck.hitchOffsetY },
      trailerOffset: { x: 0, y: trailerOffY },
      jackknifeLimitDeg: jackknife,
      mechanicalLockDeg: 95,
    });

    // Keep reset-spawn offsets consistent with the manually built rig
    this.currentVehicleConfig =
      t.type === 'bitrem_lead' || t.type === 'bitrem_pup' ? 'bitrem' :
      t.type === 'bitrem_tanker_lead' || t.type === 'bitrem_tanker_pup' ? 'bitrem_tanker' :
      (t.type as VehicleConfigType);

    this.setCouplingNotice(`Acoplado: ${t.cargoName}`, 'success');
    this.audio.playTrailerCouple();
    this.saveLiveSession();
  }

  /** Attaches a pup to the rear fifth wheel of the coupled bitrem lead. */
  private couplePup(cand: CouplingCandidate) {
    const lead = this.trailer!;
    const t = cand.trailer;
    const mgr = TrailerManager.getInstance(this);

    mgr.prepareForCoupling(t);
    mgr.adopt(t);

    // No teleport: same gentle settle as the main coupling
    this.settleTrailerOntoHitch(t, this.getLeadRearHitch(lead));
    // Editor-placed pup: drop the backing world object (no respawn duplicates)
    if (t.wobjId) {
      t.originWobjId = t.wobjId;
      this.world.objects.remove(t.wobjId);
      this.world.version++;
      t.wobjId = undefined;
    }

    this.pupTrailer = t;
    this.decoupleLockout = null;
    this.pupKingpin = new Kingpin(this, lead.body, t.body, t.length, {
      parentOffset: { x: 0, y: lead.length / 2 - 18 },
      trailerOffset: { x: 0, y: -t.length / 2 + 14 },
      jackknifeLimitDeg: 65,
      mechanicalLockDeg: 95,
    });

    this.setCouplingNotice(`Acoplado: ${t.cargoName}`, 'success');
    this.audio.playTrailerCouple();
    this.saveLiveSession();
  }

  /**
   * Detaches the pup (or the lead trailer), parks it clear of the rig and freezes
   * it back into a static, couplable-later body.
   */
  private decoupleTrailer(isPup: boolean) {
    const t = isPup ? this.pupTrailer : this.trailer;
    if (!t) return;

    // NO repositioning — the trailer stays exactly where it is (like real
    // life: the tractor is the one that pulls away). The nose plate sits over
    // the tractor's open rear fifth-wheel strip, so restoring the collision
    // mask creates no overlap. The old "park clear" teleport was jumping the
    // box backward through walls.
    // Re-lock guard: block immediate auto-recoupling of this trailer until
    // the tractor pulls away (pin > 90px from the hitch) + 1.2s cooldown.
    this.decoupleLockout = { id: t.body.id, armed: false };
    this.decoupleLockoutUntil = this.time.now + 1200;

    if (isPup) {
      this.pupKingpin?.destroy();
      this.pupKingpin = null;
      this.pupTrailer = null;
    } else {
      this.kingpin?.destroy();
      this.kingpin = null;
      this.trailer = null;
    }

    // Kill residual kinematic velocity so the box doesn't creep when frozen
    this.matter.body.setVelocity(t.body, { x: 0, y: 0 });
    this.matter.body.setAngularVelocity(t.body, 0);

    t.isReversing = false;
    t.update(16, false); // reset lamps to idle
    TrailerManager.getInstance(this).release(t);
    this.audio.playTrailerDecouple();

    // Edge-case #18: if the player decouples the required trailer during an active mission,
    // lock the GPS/minimap pickup beacon directly onto this detached trailer and notify them clearly.
    const activeMission = this.missionSystem?.getActiveMission();
    if (activeMission) {
      const mType = activeMission.mission.trailerType;
      const expectedPup: TrailerType | null =
        mType === 'bitrem_tanker_lead'
          ? 'bitrem_tanker_pup'
          : mType === 'bitrem_lead'
            ? 'bitrem_pup'
            : null;
      if (isPup && expectedPup && t.type === expectedPup) {
        this.missionPickupPup = t;
        this.setCouplingNotice(
          'Reboque traseiro da missão desengatado — volte a engatar para concluir a entrega',
          'blocked',
          4500,
        );
      } else if (!isPup && t.type === mType) {
        this.missionPickupLead = t;
        this.setCouplingNotice(
          'Atrelado da missão desengatado — siga o marcador âmbar para voltar a engatar',
          'blocked',
          4500,
        );
      }
    }
    this.saveLiveSession();
  }

  /**
   * Re-lock guard after a decouple: the hitch often still sits at the pin, so
   * the auto-coupler would instantly grab the same trailer back. Arming is
   * evaluated EVERY frame (not just when a candidate is in the zone — it could
   * otherwise never arm): after the cooldown, the lockout releases once the
   * tractor has pulled just clear of the coupling zone (pin > 45px — the
   * auto-couple radius itself is 30px).
   */
  private updateDecoupleLockoutArming() {
    const lock = this.decoupleLockout;
    if (!lock || lock.armed) return;
    if (this.time.now < this.decoupleLockoutUntil) return;
    const t = TrailerManager.getInstance(this).loose.find((tr) => tr.body.id === lock.id);
    if (!t) { this.decoupleLockout = null; return; }

    // Hitch point that would re-couple it: the truck's fifth wheel for a lead
    // trailer, the lead's rear fifth wheel for a pup.
    let hx: number, hy: number;
    if (this.trailer && isBitremLeadType(this.trailer.type)) {
      const h = this.getLeadRearHitch(this.trailer);
      hx = h.x; hy = h.y;
    } else if (!this.trailer) {
      const h = this.getTruckHitch();
      hx = h.x; hy = h.y;
    } else {
      return; // a standard trailer is coupled — nothing can couple anyway
    }
    const a = t.body.angle;
    const kx = t.body.position.x + Math.sin(a) * t.kingpinDist;
    const ky = t.body.position.y - Math.cos(a) * t.kingpinDist;
    if (Phaser.Math.Distance.Between(hx, hy, kx, ky) > 45) {
      lock.armed = true;
    }
  }

  /** Candidate-level check: is this trailer past its post-decouple lockout? */
  private decoupleLockoutArmed(t: Trailer): boolean {
    const lock = this.decoupleLockout;
    return !lock || lock.id !== t.body.id || lock.armed;
  }

  /** Builds the coupling HUD state (decouple button live / blocked indicator / notice). */
  private computeCouplingState(time: number): MainScene['telemetry']['coupling'] {
    const stopped = Math.abs(this.truck.speedKmh) < 5;
    const notice = time < this.couplingNoticeUntil ? this.couplingNotice : null;
    const noticeKind = this.couplingNoticeKind;
    const seq = this.couplingNoticeSeq;
    const noticeDurationMs = this.couplingNoticeDurationMs;

    if (this.pupTrailer) {
      return {
        decoupleReady: stopped,
        coupledName: this.pupTrailer.cargoName,
        blocked: null,
        notice,
        noticeKind,
        noticeSeq: seq,
        noticeDurationMs,
      };
    }

    if (this.trailer) {
      return {
        decoupleReady: stopped,
        coupledName: this.trailer.cargoName,
        blocked: null,
        notice,
        noticeKind,
        noticeSeq: seq,
        noticeDurationMs,
      };
    }

    // Solo: amber indicator while sitting in a locked trailer's kingpin zone (same layer)
    const mgr = TrailerManager.getInstance(this);
    const hitch = this.getTruckHitch();
    const cand = mgr.findCouplable(hitch.x, hitch.y, this.truck.body.angle, 30, 28, ['bitrem_pup', 'bitrem_tanker_pup'], this.truck.layer);
    if (cand) {
      if (this.truck.isRigid) {
        return {
          decoupleReady: false,
          coupledName: null,
          blocked: 'Camião rígido — sem quinta-roda para semi-reboques',
          notice,
          noticeKind,
          noticeSeq: seq,
          noticeDurationMs,
        };
      }
      const lic = TRAILER_TYPE_TO_LICENSE[cand.trailer.type];
      if (!this.licenseSystem.isUnlocked(lic)) {
        return {
          decoupleReady: false,
          coupledName: null,
          blocked: `${cand.trailer.cargoName} — requer licença ${lic}`,
          notice,
          noticeKind,
          noticeSeq: seq,
          noticeDurationMs,
        };
      }
    }
    return {
      decoupleReady: false,
      coupledName: null,
      blocked: null,
      notice,
      noticeKind,
      noticeSeq: seq,
      noticeDurationMs,
    };
  }

  public toggleEditorMode(commit: boolean = true) {
    this.isEditorMode = !this.isEditorMode;
    if (this.isEditorMode) {
      // Immediately clear active night shadow overlays so the editor viewport stays unshaded
      this.lightOcclusionSystem?.hideAll();
      // Detach follow AND drop the camera bounds: while editing, the MainScene camera is
      // driven by the EditorScene (synced every frame) and must roam/zoom freely. Keeping
      // the map-sized bounds made Phaser re-center the camera whenever the fitted view
      // exceeded them, which drifted the tiles away from the editor grid overlay.
      this.preEditorZoom = this.cameras.main.zoom;
      this.resetCameraLookAhead();
      this.cameras.main.stopFollow();
      this.cameras.main.removeBounds();
      this.scene.launch('EditorScene');
      this.scene.bringToTop('EditorScene');
      this.scene.bringToTop('MinimapScene');
    } else {
      // Qualquer saída do editor grava as alterações (auto-save no fim da sessão),
      // a menos que o utilizador tenha cancelado (commit=false → restaura snapshot).
      this.world.endEditorSession(commit);
      const baseObj = this.world.objects.findPlayerBaseObject();
      if (baseObj) {
        this.baseSystem.setGateAnchor(extractGateAnchorFromBaseObject(baseObj));
      }
      this.scene.stop('EditorScene');
      this.cameras.main.setBounds(
        World.WORLD_MIN_X,
        World.WORLD_MIN_Y,
        World.WORLD_SPAN_W,
        World.WORLD_SPAN_H,
      );
      this.cameras.main.setZoom(this.preEditorZoom);
      this.cameras.main.startFollow(this.truck.container, true, 0.16, 0.16);
      this.resetCameraLookAhead();
      this.scene.bringToTop('MinimapScene');
    }
    this.trafficSystem?.setEditorMode(this.isEditorMode);
    this.editorModeListeners.forEach((fn) => fn(this.isEditorMode));
    this.pushZoomIfChanged();
  }

  /** Resets the driving camera look-ahead offset cleanly back to centered on the truck. */
  private resetCameraLookAhead(): void {
    this.camLookAheadX = 0;
    this.camLookAheadY = 0;
    this.cameras?.main?.setFollowOffset(0, 0);
  }

  /**
   * Smoothly leads the camera ahead of the truck along its direction of motion so the
   * truck shifts slightly opposite the movement vector and exposes more road ahead.
   * Smoothly glides back to exact center when the truck slows down and stops.
   */
  private updateCameraLookAhead(dt: number): void {
    const cam = this.cameras?.main;
    if (!cam || !this.truck) return;

    const zoom = Math.max(0.25, cam.zoom || 1);
    const viewW = cam.width / zoom;
    const viewH = cam.height / zoom;

    // Directional viewport budget: gives a natural ~25-26% rule-of-thirds shift on both
    // 16:9 desktop and portrait mobile screens while keeping the rig clear of HUD/pedals.
    const maxAxisX = Math.min(300, viewW * 0.26);
    const maxAxisY = Math.min(240, viewH * 0.26);

    const speedKmh = this.truck.speedKmh;
    const vLong = this.truck.vLong;

    let targetX = 0;
    let targetY = 0;

    // Below 3 km/h deadzone (~7 px/s), target returns to (0, 0) to re-center smoothly on the truck
    if (speedKmh >= 3) {
      const isReversing = vLong < -0.25;
      const sign = isReversing ? -1 : 1;
      const angle = this.truck.body.angle;
      let dirX = Math.sin(angle) * sign;
      let dirY = -Math.cos(angle) * sign;

      // Blend actual travel vector (65%) with truck heading (35%) so turns anticipate the arc smoothly
      const velMag = Math.hypot(this.truck.vx, this.truck.vy);
      if (velMag > 8) {
        const vxN = this.truck.vx / velMag;
        const vyN = this.truck.vy / velMag;
        const bx = vxN * 0.65 + dirX * 0.35;
        const by = vyN * 0.65 + dirY * 0.35;
        const bLen = Math.hypot(bx, by);
        if (bLen > 0.001) {
          dirX = bx / bLen;
          dirY = by / bLen;
        }
      }

      let leadFactor = 0;
      if (isReversing) {
        // Controlled rear look-ahead when backing up (saturates around 21 km/h)
        const rawRev = Phaser.Math.Clamp((speedKmh - 3) / 18, 0, 1);
        leadFactor = Math.pow(rawRev, 0.8) * 0.65;
      } else {
        // Progressive forward curve calibrated for truck highway speeds (3 -> 82 km/h)
        const rawT = Phaser.Math.Clamp((speedKmh - 3) / 79, 0, 1);
        leadFactor = Math.pow(rawT, 0.72);
      }

      // Add mild velocity lag compensation for Phaser's 0.16 follow lerp (~0.085s) so the
      // actual camera midpoint reaches the intended screen framing while cruising.
      const lagCompX = Phaser.Math.Clamp(this.truck.vx * 0.085, -45, 45);
      const lagCompY = Phaser.Math.Clamp(this.truck.vy * 0.085, -45, 45);

      targetX = Phaser.Math.Clamp(dirX * maxAxisX * leadFactor + lagCompX, -maxAxisX * 1.08, maxAxisX * 1.08);
      targetY = Phaser.Math.Clamp(dirY * maxAxisY * leadFactor + lagCompY, -maxAxisY * 1.08, maxAxisY * 1.08);
    }

    // Framerate-independent exponential smoothing (slightly gentler when re-centering to rest)
    const isReturningToCenter = targetX === 0 && targetY === 0;
    const rate = isReturningToCenter ? 2.4 : 3.2;
    const alpha = 1 - Math.exp(-rate * dt);

    this.camLookAheadX += (targetX - this.camLookAheadX) * alpha;
    this.camLookAheadY += (targetY - this.camLookAheadY) * alpha;

    if (isReturningToCenter && Math.hypot(this.camLookAheadX, this.camLookAheadY) < 0.25) {
      this.camLookAheadX = 0;
      this.camLookAheadY = 0;
    }

    // Phaser's Camera.preRender computes `fx = follow.x - followOffset.x`,
    // so negating (camLookAheadX, camLookAheadY) shifts the camera midpoint AHEAD of the truck.
    cam.setFollowOffset(-this.camLookAheadX, -this.camLookAheadY);
  }

  public reseedWorld() {
    this.world.reseed();
    this.deliveredMissionTrailers = [];
    TrailerManager.getInstance(this).rebuild();
  }

  /** Respawns every independent 'trailer' world object (optionally preserving damage). */
  public rebuildTrailers(preserveDamage: boolean = false) {
    this.deliveredMissionTrailers = [];
    TrailerManager.getInstance(this).rebuild(preserveDamage);
  }

  public togglePhysicsDebug() {
    this.debugMatter = !this.debugMatter;
    this.matter.world.drawDebug = this.debugMatter;
    if (this.matter.world.debugGraphic) {
      this.matter.world.debugGraphic.setVisible(this.debugMatter);
      if (!this.debugMatter) this.matter.world.debugGraphic.clear();
    }
  }

  public update(time: number, delta: number) {
    const dt = Math.min(Math.max(delta / 1000, 0.001), 0.05);

    // Time of day progression + dynamic regional weather fronts + coordinated traffic light cycle
    this.timeOfDaySystem.update(delta);
    const activeWeatherMod = this.garageSystem.getActiveModifier();
    const forceNight = activeWeatherMod === 'night';
    const timeSnap = this.timeOfDaySystem.getSnapshot(forceNight);
    this.weatherSystem.update(
      dt,
      World.WORLD_MIN_X,
      World.WORLD_MIN_Y,
      World.WORLD_SPAN_W,
      World.WORLD_SPAN_H,
    );
    if (this.truck) {
      this.localWeather = this.weatherSystem.stepPlayerWeather(
        dt,
        this.truck.body.position.x,
        this.truck.body.position.y,
        this.truck.altitudeM,
        timeSnap.dayProgress * 24,
        activeWeatherMod,
        this.truck.currentBiome,
      );
      if (Math.abs(this.localWeather.surfaceGrip - this.lastAppliedSurfaceGrip) > 0.004) {
        this.lastAppliedSurfaceGrip = this.localWeather.surfaceGrip;
        this.truck.setSurfaceGrip(this.localWeather.surfaceGrip);
      }
    }
    this.world.update(delta);

    // Keep exam target dock (marker + painted dock tile) in sync with the active exam
    this.examController?.syncExamTarget(time, {
      getTotalRigCollisions: () => this.getTotalRigCollisions(),
      onExamPrepared: () => {
        this.examCollisionBaseline = this.getTotalRigCollisions();
        this.currentGForce = 0;
        this.peakGForce = 0;
      },
      getDynamicObstacles: () => {
        const obs: Array<{ x: number; y: number; r: number }> = [];
        const mgr = TrailerManager.getInstance(this);
        for (const tr of mgr.loose) {
          obs.push({ x: tr.body.position.x, y: tr.body.position.y, r: 120 });
        }
        if (this.parkedTruckManager) {
          for (const parked of this.parkedTruckManager.getAll()) {
            obs.push({ x: parked.fleet.x, y: parked.fleet.y, r: 90 });
          }
        }
        return obs;
      },
    });

    // Keep Matter bridge ramp walls / deck guardrails synced with roadNetwork edits
    this.syncBridgeBarriers();

    // Static world chunks (flats + ground roads + roadFlats + solids) & elevated bridges
    const cam = this.cameras.main;
    const liveView = this.getCameraView(cam);

    // Neon hub signs for dominated regional hubs (viewport-culled & memoized)
    this.drawHubSigns(time, liveView);
    this.drawDrivingSchoolSigns(liveView);
    this.drawHubDispatchSigns(liveView);
    this.drawDealershipSigns(liveView);
    this.drawBaseSigns(liveView);

    this.renderStaticWorldAndRoads(cam, liveView);
    // Gas pump highlight (nearby / refuelling)
    this.renderPumps();
    // Spinning wind turbine rotors, aviation beacons & proximity-fading overhead fuel station canopies
    if (this.windTurbineGraphics) {
      if (cam.zoom >= 0.08) {
        this.world.objects.renderWindTurbines(
          this.windTurbineGraphics,
          liveView,
          time,
          this.isEditorMode ? 0 : timeSnap.lampFactor,
        );
        const focusX = this.truck ? this.truck.body.position.x : liveView.centerX;
        const focusY = this.truck ? this.truck.body.position.y : liveView.centerY;
        this.world.objects.renderGasCanopies(
          liveView,
          focusX,
          focusY,
          this.isEditorMode,
          dt,
        );
        const timeSec = time * 0.001;
        this.world.objects.renderPineCanopies(
          liveView,
          focusX,
          focusY,
          this.isEditorMode,
          dt,
          220,
          timeSec,
          this.localWeather.windVx,
          this.localWeather.windVy,
          this.localWeather.windSpeedKmh,
          this.localWeather.rainIntensity,
        );
        this.world.terrain.updateCanopyWind(
          timeSec,
          this.localWeather.windVx,
          this.localWeather.windVy,
          this.localWeather.windSpeedKmh,
          this.localWeather.rainIntensity,
          liveView,
          cam.zoom,
          this.isEditorMode,
        );
      } else {
        this.windTurbineGraphics.clear();
        this.world.objects.hideDynamicSprites();
        this.world.terrain.updateCanopyWind(0, 0, 0, 0, 0, liveView, cam.zoom, true);
      }
    }

    // Lightweight animated traffic lights, streetlamp arms, bulb cores & seamless light pools
    if (this.lightsGraphics && this.overheadGraphics && this.overheadLightsGraphics && cam.zoom >= 0.12) {
      const lampFactor = this.isEditorMode ? 0 : timeSnap.lampFactor;
      const midX = liveView.x + liveView.width * 0.5;
      const midY = liveView.y + liveView.height * 0.5;

      // 0. Overhead cantilevered streetlamp & traffic-light sprites (depth 14, above vehicles)
      this.world.objects.renderOverheadLamps(liveView, 420);
      this.world.objects.renderOverheadTrafficLights(liveView, 380);

      // 1. Traffic lights: redraw ONLY on phase flip, >200px move, zoom change, or object edit
      const objVer = this.world.objects.version;
      const phaseKey = this.world.objects.getTrafficLightPhaseKey();
      const lastT = this.lastTrafficRender;
      if (
        Number.isNaN(lastT.x) ||
        phaseKey !== lastT.phase ||
        Math.hypot(midX - lastT.x, midY - lastT.y) > 200 ||
        Math.abs(cam.zoom - lastT.zoom) > 0.02 ||
        objVer !== lastT.version
      ) {
        this.world.objects.renderTrafficLights(this.lightsGraphics, liveView, 380);
        this.lastTrafficRender = { x: midX, y: midY, zoom: cam.zoom, version: objVer, phase: phaseKey };
      }

      // 2. Overhead streetlamp arms (depth 14): redraw ONLY on >200px move, zoom change, or world edit
      const lastO = this.lastObjRender;
      if (
        Number.isNaN(lastO.x) ||
        Math.hypot(midX - lastO.x, midY - lastO.y) > 200 ||
        Math.abs(cam.zoom - lastO.zoom) > 0.02 ||
        objVer !== lastO.version
      ) {
        this.overheadGraphics.clear();
        this.world.objects.renderOverhead(this.overheadGraphics, liveView, 420);
        this.lastObjRender = { x: midX, y: midY, zoom: cam.zoom, version: objVer };
      }

      // 3. Glowing streetlamp bulb cores (depth 14.5): redraw geometry only on >200px move; modulate alpha cheaply
      if (lampFactor > 0.03) {
        const lastB = this.lastLampBulbRender;
        if (
          Number.isNaN(lastB.x) ||
          Math.hypot(midX - lastB.x, midY - lastB.y) > 200 ||
          Math.abs(cam.zoom - lastB.zoom) > 0.02 ||
          objVer !== lastB.version
        ) {
          this.world.objects.renderLampBulbs(this.overheadLightsGraphics, liveView, 420);
          this.lastLampBulbRender = { x: midX, y: midY, zoom: cam.zoom, version: objVer };
        }
        this.overheadLightsGraphics.setVisible(true).setAlpha(lampFactor);
      } else {
        this.overheadLightsGraphics.setVisible(false);
      }

      // 4. Seamless additive radial light pools across 100% of the viewport (zero pop-in at any zoom)
      const hubGlowSpots: HubGlowSpot[] = [];
      if (lampFactor > 0.03) {
        for (const sign of this.world.objects.hubSigns) {
          const hubId =
            typeof sign.params?.hubId === 'string' && sign.params.hubId.trim().length > 0
              ? sign.params.hubId.trim()
              : sign.id;
          const hub = this.garageSystem.hasHub(hubId) ? this.garageSystem.getHub(hubId) : null;
          const rawColor = hub?.color ?? (typeof sign.params?.color === 'string' ? sign.params.color : '#38bdf8');
          const color = hub?.neonColorHex ?? parseInt(rawColor.replace('#', '') || '38bdf8', 16);
          hubGlowSpots.push({
            x: sign.x,
            y: sign.y,
            color,
          });
        }
      }
      this.lightOcclusionSystem?.updateStaticLamps(
        this.world.objects,
        liveView,
        cam.zoom,
        lampFactor,
        this.isEditorMode,
      );
      this.worldLightPools?.update(
        this.world.objects,
        liveView,
        cam.zoom,
        lampFactor,
        hubGlowSpots,
        this.isEditorMode,
        this.lightOcclusionSystem?.getOccludedEmitterIds(),
      );
    } else {
      this.lightsGraphics?.clear();
      this.overheadGraphics?.clear();
      this.overheadLightsGraphics?.setVisible(false);
      this.world.objects.hideOverheadSprites();
      this.worldLightPools?.hideAll();
      this.lightOcclusionSystem?.hideAll();
      this.lastObjRender.x = Number.NaN;
      this.lastTrafficRender.x = Number.NaN;
      this.lastLampBulbRender.x = Number.NaN;
    }

    // Stream physics + terrain chunks around the player; cycle the traffic lights
    if (this.truck) {
      this.world.updateActiveChunks(this.truck.body.position.x, this.truck.body.position.y, this.getCameraView(this.cameras.main));
      const tx = this.truck.body.position.x;
      const ty = this.truck.body.position.y;

      // Resolve vertical layer & continuous bridge ramp elevation for truck + coupled trailers
      const tElev = this.roadNetwork.resolveVehicleElevation(
        tx,
        ty,
        this.truck.layer,
        this.truck.elevationZ,
        this.truck.body.angle,
        this.truck.length * 0.5,
      );
      const lElev = this.trailer
        ? this.roadNetwork.resolveVehicleElevation(
            this.trailer.body.position.x,
            this.trailer.body.position.y,
            this.trailer.layer,
            this.trailer.elevationZ,
            this.trailer.body.angle,
            this.trailer.length * 0.5,
          )
        : null;
      const pElev = this.pupTrailer
        ? this.roadNetwork.resolveVehicleElevation(
            this.pupTrailer.body.position.x,
            this.pupTrailer.body.position.y,
            this.pupTrailer.layer,
            this.pupTrailer.elevationZ,
            this.pupTrailer.body.angle,
            this.pupTrailer.length * 0.5,
          )
        : null;
      const rigElevatedVisual =
        tElev.layer === 1 || tElev.z >= 0.06 ||
        (lElev !== null && (lElev.layer === 1 || lElev.z >= 0.06)) ||
        (pElev !== null && (pElev.layer === 1 || pElev.z >= 0.06));

      this.truck.setElevation(tElev.layer, tElev.z, rigElevatedVisual);
      if (this.trailer && lElev) {
        this.trailer.setElevation(lElev.layer, lElev.z, rigElevatedVisual);
      }
      if (this.pupTrailer && pElev) {
        this.pupTrailer.setElevation(pElev.layer, pElev.z, rigElevatedVisual);
      }

      // Surface grip & biome from road network (layer-aware), ground paved floor prefabs & painted/natural terrain
      const roadSurf = this.roadNetwork.surfaceAt(tx, ty, this.truck.layer);
      const roadGrip = this.roadNetwork.gripAt(tx, ty, this.truck.layer);
      const padGrip = this.truck.layer === 0 ? this.world.objects.pavedGripAt(tx, ty) : 0;
      const paintedMat = this.truck.layer === 0 ? this.world.terrain.getPaintedMaterialAt(tx, ty) : null;
      const paintedGrip = this.truck.layer === 0 ? this.world.terrain.paintedGripAt(tx, ty) : 0;
      const biome = this.world.terrain.biomeAt(tx, ty);
      let effectiveTerrainMat: string | null = paintedMat;
      if (!effectiveTerrainMat && this.truck.layer === 0) {
        const reg = this.world.terrain.regionAt(tx, ty);
        if (reg === 12) effectiveTerrainMat = 'glacier_ice';
        else if (reg === 11) effectiveTerrainMat = 'snow';
        else if (reg === 16) effectiveTerrainMat = 'oasis';
      }
      const effectiveRoadSurf: RoadSurface | 'offroad' =
        roadSurf !== 'offroad'
          ? roadSurf
          : padGrip >= 0.8
            ? 'asphalt'
            : padGrip > 0
              ? 'dirt'
              : 'offroad';
      const effectiveGrip =
        roadSurf === 'ice'
          ? 0.18
          : roadGrip > 0.56 || padGrip > 0
            ? Math.max(roadGrip, padGrip)
            : paintedGrip > 0
              ? paintedGrip
              : roadGrip;
      this.truck.setRoadGrip(effectiveGrip);
      this.truck.setEnvironmentSurface(effectiveRoadSurf, biome, effectiveTerrainMat);

      // Water immersion & soft-sand terrain hazard classification (bridges, roads, paved docks & ferry decks exempt)
      let onFerryDeck = false;
      if (this.truck.layer === 0 && !this.activeFerryCrossing) {
        for (const berth of this.world.ferryBerths) {
          const dxF = tx - berth.x;
          const dyF = ty - berth.y;
          if (Math.abs(dxF) > berth.w && Math.abs(dyF) > berth.w) continue;
          const rad = Phaser.Math.DegToRad(-berth.angleDeg);
          const cosF = Math.cos(rad);
          const sinF = Math.sin(rad);
          const lx = dxF * cosF - dyF * sinF;
          const ly = dxF * sinF + dyF * cosF;
          if (Math.abs(lx) <= berth.w * 0.52 && Math.abs(ly) <= berth.h * 0.55) {
            onFerryDeck = true;
            break;
          }
        }
      }
      const coastMetric = this.world.terrain.coastMetric(tx, ty);
      const isBeachCell = this.world.terrain.isBeach(tx, ty);
      const shoreKind = this.world.terrain.shoreKindAt(tx, ty);
      const terrainReg = this.world.terrain.regionAt(tx, ty, coastMetric);
      const hazardKind = classifyTerrainHazard({
        layer: this.truck.layer,
        elevationZ: this.truck.elevationZ,
        roadSurface: effectiveRoadSurf,
        padGrip,
        onFerryDeck,
        activeFerryCrossing: Boolean(this.activeFerryCrossing),
        paintedMaterial: paintedMat,
        coastMetric,
        isBeach: isBeachCell,
        shoreKind,
        biome,
        region: terrainReg,
      });
      this.truck.setTerrainHazard(hazardKind);
      if (this.truck.waterState !== this.prevWaterState) {
        if (this.prevWaterState === 'none' && Math.abs(this.truck.vLong) > 10) {
          this.audio.playWaterSplash(this.truck.waterState === 'submerged' ? 0.9 : 0.6);
        }
        this.prevWaterState = this.truck.waterState;
      }
      if (!this.isEditorMode && !this.activeFerryCrossing && this.truck.waterState === 'submerged') {
        this.waterSubmergeTimerSec += dt;
        if (this.waterSubmergeTimerSec >= WATER_SUBMERGE_TOW_SEC) {
          this.recoverFromSandOrWaterHazard('water');
        }
      } else {
        this.waterSubmergeTimerSec = Math.max(0, this.waterSubmergeTimerSec - dt * 2);
      }

      // Mountain terrain elevation & longitudinal slope physics along truck heading
      const slope = this.world.terrain.slopeAt(tx, ty);
      const tAng = this.truck.body.angle;
      const longGrade =
        (slope.dhdx * Math.sin(tAng) + slope.dhdy * -Math.cos(tAng)) * 0.42;
      this.truck.setTerrainSlope(slope.altitudeM, longGrade);

      // Synchronized crosswind gusts: solo tractors are unaffected (low profile & heavy chassis),
      // while coupled trailers (especially high-sided box/reefer/container/bitrem) feel counter-steerable lateral gusts.
      if (!this.isEditorMode && this.localWeather.windGustIntensity > 0.24) {
        const dvLat = computeCrosswindLateralImpulse({
          hasTrailer: Boolean(this.trailer),
          trailerType: this.trailer?.type ?? null,
          hasPupTrailer: Boolean(this.pupTrailer),
          isRigidTruck: this.truck.isRigid,
          windVx: this.localWeather.windVx,
          windVy: this.localWeather.windVy,
          truckAngleRad: tAng,
          vLongPxS: this.truck.vLong,
          windGustIntensity: this.localWeather.windGustIntensity,
          dtSec: dt,
        });
        if (dvLat !== 0) {
          this.truck.applyExternalLateralWind(dvLat);
        }
      }

      // Fade overhead viaduct deck while driving underneath on ground layer
      const underBridge =
        !this.isEditorMode &&
        this.truck.layer === 0 &&
        this.truck.elevationZ < 0.08 &&
        this.roadNetwork.isUnderElevatedBridge(tx, ty);
      const targetAlpha = underBridge ? 0.42 : 1.0;
      this.bridgeUnderpassAlpha += (targetAlpha - this.bridgeUnderpassAlpha) * Math.min(1, dt * 8);
      this.bridgeRoadGraphics?.setAlpha(this.bridgeUnderpassAlpha);
      this.bridgeSurfaceChunks?.setElevatedAlpha(this.bridgeUnderpassAlpha);
      this.bridgeShadowGraphics?.setAlpha(0.18 + 0.82 * ((this.bridgeUnderpassAlpha - 0.42) / 0.58));
    }

    // Advance active maritime ferry crossing sequence if underway and push live overlay telemetry
    if (this.activeFerryCrossing) {
      this.updateActiveFerryCrossing(delta);
      this.nearbyFerry = null;
      this.telemetry.nearbyFerry = null;
      this.telemetry.activeFerryCrossing = this.activeFerryCrossing
        ? {
            routeId: this.activeFerryCrossing.routeId,
            fromName: this.activeFerryCrossing.fromName,
            toName: this.activeFerryCrossing.toName,
            toBiomeLabel: this.activeFerryCrossing.toBiomeLabel,
            distanceNm: this.activeFerryCrossing.distanceNm,
            crossingMinutes: this.activeFerryCrossing.crossingMinutes,
            fareEur: this.activeFerryCrossing.fareEur,
            progress: this.activeFerryCrossing.progress,
          }
        : null;
      this.telemetry.timeClock = this.timeOfDaySystem.getSnapshot(false).clockText;
    }

    // When not in editor mode (and not mid-voyage on a ferry), update vehicle driving physics
    if (!this.isEditorMode && !this.activeFerryCrossing) {
      this.truck.trailerRollingDragFactor = Math.max(
        this.trailer?.rollingDragFactor ?? 1.0,
        this.pupTrailer?.rollingDragFactor ?? 1.0,
      );
      this.truck.ambientDarkness = timeSnap.lampFactor;
      const prevVLong = this.truck.vLong;
      this.truck.update(delta);

      const curPosX = this.truck.body.position.x;
      const curPosY = this.truck.body.position.y;
      if (this.lastDistanceSamplePos) {
        const stepPx = Math.hypot(curPosX - this.lastDistanceSamplePos.x, curPosY - this.lastDistanceSamplePos.y);
        if (stepPx > 0.05 && stepPx < 120) {
          this.reputationSystem.addDrivenDistanceKm(stepPx / 1000);
        }
      }
      this.lastDistanceSamplePos = { x: curPosX, y: curPosY };

      // Red-light stop-bar enforcement (2s grace window after turning red, ground-level only)
      const currFront = computeTruckFrontProbe(curPosX, curPosY, this.truck.body.angle, this.truck.length);
      if (this.prevTruckFrontPos) {
        const redViolation = evaluateRedLightCrossings({
          stopLines: this.world.objects.getTrafficStopLines(),
          totalClockMs: this.world.objects.getTotalLightClockMs(),
          prevFront: this.prevTruckFrontPos,
          currFront,
          truckAngleRad: this.truck.body.angle,
          truckLayer: this.truck.layer,
          speedKmh: this.truck.speedKmh,
          finedKeys: this.finedSignalKeys,
        });
        if (redViolation) {
          this.handleRedLightViolation(redViolation);
        }
      }
      this.prevTruckFrontPos = currFront;

      // If the coupled trailer's tail is blocked by an obstacle, the tractor
      // cannot keep backing into it — clamp its push so the rig stops like a
      // real one (the follower's imposed velocity would otherwise keep
      // compacting the rig against the wall).
      const blockedTrailer = this.pupTrailer?.tailBlocked
        ? this.pupTrailer
        : this.trailer?.tailBlocked
          ? this.trailer
          : null;
      if (blockedTrailer) {
        const ta = blockedTrailer.body.angle;
        const fx = Math.sin(ta), fy = -Math.cos(ta);
        const v = this.truck.body.velocity;
        const vl = v.x * fx + v.y * fy;
        if (vl < 0) this.matter.body.setVelocity(this.truck.body, { x: v.x - vl * fx, y: v.y - vl * fy });
      }

      this.updateCameraLookAhead(dt);

      let artTelemetry: ArticulationTelemetry = {
        angleDeg: 0,
        angleRad: 0,
        isJackknifed: false,
        isMechanicalLocked: false,
        jackknifeSeverity: 0,
        tailSwingOffsetPx: 0,
        tailSwingWorldPos: { x: 0, y: 0 },
        offTrackingDeltaPx: 0,
        offTrackingWorldPos: { x: 0, y: 0 },
      };
      let pupTelemetry: ArticulationTelemetry | null = null;

      if (this.trailer && this.kingpin) {
        const truckAngle = this.truck.body.angle;
        const hitchOff = this.truck.hitchOffsetY;
        const truckHitchX = this.truck.body.position.x - Math.sin(truckAngle) * hitchOff;
        const truckHitchY = this.truck.body.position.y + Math.cos(truckAngle) * hitchOff;
        const truckVx = this.truck.vx;
        const truckVy = this.truck.vy;
        const truckOmega = this.truck.omega;
        const hitchVx = truckVx - truckOmega * (Math.cos(truckAngle) * hitchOff);
        const hitchVy = truckVy - truckOmega * (Math.sin(truckAngle) * hitchOff);

        this.trailer.followHitch(truckHitchX, truckHitchY, hitchVx, hitchVy, truckAngle, delta, this.truck.isBraking);
        artTelemetry = this.kingpin.update(this.truck.isReversing, this.truck.speedKmh);
        this.kingpin.renderDebug(artTelemetry, this.debugMatter);
        this.updateDockCapture();
      }

      if (this.pupTrailer && this.pupKingpin && this.trailer) {
        const leadAngle = this.trailer.body.angle;
        const leadHitchDist = this.trailer.length / 2 - 18;
        const pupHitchX = this.trailer.body.position.x - Math.sin(leadAngle) * leadHitchDist;
        const pupHitchY = this.trailer.body.position.y + Math.cos(leadAngle) * leadHitchDist;
        const leadVx = this.trailer.vx;
        const leadVy = this.trailer.vy;
        const leadOmega = this.trailer.omega;
        const pupHitchVx = leadVx - leadOmega * (Math.cos(leadAngle) * leadHitchDist);
        const pupHitchVy = leadVy - leadOmega * (Math.sin(leadAngle) * leadHitchDist);

        this.pupTrailer.followHitch(pupHitchX, pupHitchY, pupHitchVx, pupHitchVy, leadAngle, delta, this.truck.isBraking);
        pupTelemetry = this.pupKingpin.update(this.truck.isReversing, this.truck.speedKmh);
        this.pupKingpin.renderDebug(pupTelemetry, this.debugMatter);
      }

      // Autonomous AI Traffic (multi-vehicle fleet, wide-turn swept-path yielding, emergency units, resource visits, horns)
      this.trafficSystem?.update({
        timeMs: time,
        dt,
        playerRig: {
          x: this.truck.body.position.x,
          y: this.truck.body.position.y,
          angle: this.truck.body.angle,
          vx: this.truck.vx,
          vy: this.truck.vy,
          vLong: this.truck.vLong,
          currentSteerAngle: this.truck.currentSteerAngle,
          wheelbase: this.truck.wheelbase,
          width: this.truck.width,
          length: this.truck.length,
          layer: this.truck.layer,
          trailer: this.trailer
            ? {
                x: this.trailer.body.position.x,
                y: this.trailer.body.position.y,
                angle: this.trailer.body.angle,
                width: this.trailer.width,
                length: this.trailer.length,
              }
            : null,
          pupTrailer: this.pupTrailer
            ? {
                x: this.pupTrailer.body.position.x,
                y: this.pupTrailer.body.position.y,
                angle: this.pupTrailer.body.angle,
                width: this.pupTrailer.width,
                length: this.pupTrailer.length,
              }
            : null,
        },
        viewRect: liveView,
        ambientDarkness: timeSnap.lampFactor,
        hourOfDay: forceNight ? 23.0 : (((timeSnap.dayProgress * 24) % 24) + 24) % 24,
        adverseWeather: this.localWeather.rainIntensity > 0.15 || this.localWeather.fogDensity > 0.15,
        isEditorMode: false,
        biomeAt: (x: number, y: number) => this.world.terrain.biomeAt(x, y),
      });

      const anyJackknife = artTelemetry.isJackknifed || (pupTelemetry?.isJackknifed ?? false);
      const anyMechanicalLocked = artTelemetry.isMechanicalLocked || (pupTelemetry?.isMechanicalLocked ?? false);
      const combinedArtDeg =
        pupTelemetry && Math.abs(pupTelemetry.angleDeg) > Math.abs(artTelemetry.angleDeg)
          ? pupTelemetry.angleDeg
          : artTelemetry.angleDeg;
      const combinedJackknifeSeverity = Math.max(
        artTelemetry.jackknifeSeverity,
        pupTelemetry?.jackknifeSeverity ?? 0,
      );

      // Physical G-force accelerometer (lateral + longitudinal driving G, plus peak impact G)
      const latAccel = Math.abs(this.truck.vLong * this.truck.omega);
      const longAccel = Math.abs(this.truck.vLong - prevVLong) / dt;
      const latG = accelPxS2ToG(latAccel);
      const longG = accelPxS2ToG(longAccel);
      const drivingG = Math.hypot(latG, longG);
      const impactG = Math.max(this.trailer?.lastImpactG ?? 0, this.pupTrailer?.lastImpactG ?? 0);
      if (this.trailer) this.trailer.lastImpactG = 0;
      if (this.pupTrailer) this.pupTrailer.lastImpactG = 0;
      const instantG = Math.max(drivingG, impactG);
      this.currentGForce = Math.round(instantG * 100) / 100;
      this.peakGForce = Math.max(this.peakGForce, this.currentGForce);

      // Sustained jackknife, cornering G-force, and high-speed dirt/off-road cargo/trailer wear
      if (this.trailer) {
        const profile = CARGO_PROFILES[this.trailer.type] || CARGO_PROFILES.standard;
        const pupProfile = this.pupTrailer
          ? CARGO_PROFILES[this.pupTrailer.type] || CARGO_PROFILES.standard
          : null;

        if (anyJackknife && Math.abs(this.truck.vLong) > 6) {
          this.jackknifeWearTimer += dt;
          if (this.jackknifeWearTimer > 0.6) {
            const jScale = anyMechanicalLocked ? 1.5 : 1.0;
            this.trailer.applyContinuousWear(
              profile.jackknifeRate * 0.65 * jScale * dt,
              profile.jackknifeRate * jScale * dt,
            );
            if (this.pupTrailer && pupProfile) {
              this.pupTrailer.applyContinuousWear(
                pupProfile.jackknifeRate * 0.55 * jScale * dt,
                pupProfile.jackknifeRate * jScale * dt,
              );
            }
          }
        } else {
          this.jackknifeWearTimer = Math.max(0, this.jackknifeWearTimer - dt * 2);
        }

        this.trailer.maxGForce = Math.max(this.trailer.maxGForce, latG);
        if (this.pupTrailer) {
          this.pupTrailer.maxGForce = Math.max(this.pupTrailer.maxGForce, latG);
        }

        const absSpeed = Math.abs(this.truck.vLong);
        if (absSpeed > 65) {
          if (latAccel > profile.lateralGThreshold) {
            const excess = (latAccel - profile.lateralGThreshold) / 100;
            this.trailer.applyContinuousWear(0, excess * 2.2 * dt);
          }
          if (this.pupTrailer && pupProfile && latAccel > pupProfile.lateralGThreshold) {
            const pupExcess = (latAccel - pupProfile.lateralGThreshold) / 100;
            this.pupTrailer.applyContinuousWear(0, pupExcess * 2.2 * dt);
          }
          // Surface- and tire-aware cargo vibration wear (desert_sand/snow/ice roads are safe at normal speeds)
          const surfWearRate = computeSurfaceCargoWearRate(
            this.truck.currentRoadSurface,
            absSpeed,
            profile.offroadPenaltyRate,
            this.truck.effectiveStats,
          );
          if (surfWearRate > 0) {
            this.trailer.applyContinuousWear(0, surfWearRate * dt);
          }
          if (this.pupTrailer && pupProfile) {
            const pupSurfWearRate = computeSurfaceCargoWearRate(
              this.truck.currentRoadSurface,
              absSpeed,
              pupProfile.offroadPenaltyRate,
              this.truck.effectiveStats,
            );
            if (pupSurfWearRate > 0) {
              this.pupTrailer.applyContinuousWear(0, pupSurfWearRate * dt);
            }
          }
        }
      }

      // Consume impact events for sparks, camera shake, and synthesized impact audio
      if (this.truck.lastImpactEvent) {
        this.spawnImpactFeedback(this.truck.lastImpactEvent, false);
        this.truck.lastImpactEvent = null;
      }
      if (this.trailer?.lastImpactEvent) {
        this.spawnImpactFeedback(this.trailer.lastImpactEvent, this.trailer.isFragile);
        this.trailer.lastImpactEvent = null;
      }
      if (this.pupTrailer?.lastImpactEvent) {
        this.spawnImpactFeedback(this.pupTrailer.lastImpactEvent, this.pupTrailer.isFragile);
        this.pupTrailer.lastImpactEvent = null;
      }
      this.updateImpactEffects(dt, time);

      // Automatic fifth-wheel coupling (tractor sits in the kingpin zone)
      this.updateDecoupleLockoutArming();
      this.updateAutoCoupling();

      // Check Docking Sensor Proximity
      const inDock = this.checkDockAlignment();

      const minTrailerHealth = Math.min(
        this.trailer?.trailerHealth ?? 100,
        this.pupTrailer?.trailerHealth ?? 100,
      );
      const minCargoHealth = Math.min(
        this.trailer?.cargoHealth ?? 100,
        this.pupTrailer?.cargoHealth ?? 100,
      );
      const totalRigCollisions = this.getTotalRigCollisions();

      // Sync live towing/weather flags into Truck physics (suspension empty grip, brake heat, wet tires)
      this.truck.hasCoupledTrailer = this.trailer !== null;
      this.truck.isWeatherWet =
        this.localWeather.roadWetness >= 0.25 ||
        this.garageSystem.getActiveModifier() === 'rain' ||
        this.garageSystem.getActiveModifier() === 'storm';

      // Update Active License Exam
      const activeExam = this.licenseSystem.getActiveExam();
      if (activeExam.active) {
        this.licenseSystem.updateExam(
          dt,
          Math.max(0, totalRigCollisions - this.examCollisionBaseline),
          anyJackknife,
          inDock.inZone,
          inDock.alignmentDeg,
          minCargoHealth,
          this.truck.isReversing,
          drivingG,
          impactG,
          this.currentVehicleConfig,
        );
      }

      // Gas pump, garage repair bay, driving school & parked fleet truck proximity detection
      this.nearbyPump = null;
      this.nearbyRepairBay = null;
      this.nearbyDrivingSchool = null;
      this.nearbyHubDispatch = null;
      this.nearbyDealership = null;
      this.nearbyBaseGate = null;
      this.nearbyBaseDispatch = null;
      this.nearbyFerry = null;
      this.nearbySwapTruck = null;
      const tx = this.truck.body.position.x;
      const ty = this.truck.body.position.y;
      const currentHubId = this.garageSystem.findHubForPosition(tx, ty);
      let nearestDist = 110; // highlight distance
      for (const o of this.world.objects.gasPumps) {
        const d = Phaser.Math.Distance.Between(tx, ty, o.x, o.y);
        if (d < nearestDist) {
          nearestDist = d;
          this.nearbyPump = { x: o.x, y: o.y, isBaseFuel: Boolean(o.params?.isBaseFuel) };
        }
      }
      const reachableBay = this.findReachableRepairBay();
      if (reachableBay) {
        this.nearbyRepairBay = {
          x: reachableBay.x,
          y: reachableBay.y,
          garageId: reachableBay.garageId,
          isBaseGarage: Boolean(reachableBay.isBaseGarage),
        };
      }
      let nearestSchoolPos: { x: number; y: number; dist: number } | null = null;
      let nearestSchoolDist = Infinity;
      for (const school of this.world.drivingSchoolZones) {
        const d = Phaser.Math.Distance.Between(tx, ty, school.x, school.y);
        if (d < nearestSchoolDist) {
          nearestSchoolDist = d;
          nearestSchoolPos = { x: school.x, y: school.y, dist: Math.round(d) };
        }
        if (this.truck.layer === 0 && this.isPointInZoneBay(tx, ty, school)) {
          if (!this.nearbyDrivingSchool || d < this.nearbyDrivingSchool.dist) {
            this.nearbyDrivingSchool = {
              x: school.x,
              y: school.y,
              dist: Math.round(d),
              buildingId: school.buildingId,
            };
          }
        }
      }
      let nearestHubDispatchDist = Infinity;
      for (const hq of this.world.hubDispatchZones) {
        if (this.truck.layer !== 0) break;
        if (!this.isPointInZoneBay(tx, ty, hq)) continue;
        const d = Phaser.Math.Distance.Between(tx, ty, hq.x, hq.y);
        if (d < nearestHubDispatchDist) {
          nearestHubDispatchDist = d;
          this.nearbyHubDispatch = {
            hubId: hq.hubId as HubId,
            hubName: hq.hubName,
            hubColor: hq.hubColor,
            x: hq.x,
            y: hq.y,
            dist: Math.round(d),
            buildingId: hq.buildingId,
          };
        }
      }
      let nearestDealershipDist = Infinity;
      for (const stand of this.world.dealershipZones) {
        if (this.truck.layer !== 0) break;
        if (!this.isPointInZoneBay(tx, ty, stand)) continue;
        const d = Phaser.Math.Distance.Between(tx, ty, stand.x, stand.y);
        if (d < nearestDealershipDist) {
          nearestDealershipDist = d;
          this.nearbyDealership = {
            dealershipId: stand.dealershipId,
            name: stand.name,
            subtitle: stand.subtitle,
            accentColor: stand.accentColor,
            x: stand.x,
            y: stand.y,
            dist: Math.round(d),
            buildingId: stand.buildingId,
          };
        }
      }
      if (this.truck.layer === 0) {
        const baseGeom = this.baseSystem.getWorldGeometry();
        const baseState = this.baseSystem.getBaseState();
        const company = this.baseSystem.getCompanyProfile();
        if (isPointInsideWorldZone(tx, ty, baseGeom.gateZone, 14)) {
          this.nearbyBaseGate = {
            owned: baseState.owned,
            yardLevel: baseState.yardLevel,
            slotCapacity: BASE_YARD_TIERS[baseState.yardLevel].slots,
            x: baseGeom.gateZone.x,
            y: baseGeom.gateZone.y,
            dist: Math.round(Phaser.Math.Distance.Between(tx, ty, baseGeom.gateZone.x, baseGeom.gateZone.y)),
          };
        }
        if (
          baseGeom.dispatchZone &&
          this.baseSystem.canStartMissionsFromBase() &&
          isPointInsideWorldZone(tx, ty, baseGeom.dispatchZone, 10)
        ) {
          this.nearbyBaseDispatch = {
            x: baseGeom.dispatchZone.x,
            y: baseGeom.dispatchZone.y,
            dist: Math.round(Phaser.Math.Distance.Between(tx, ty, baseGeom.dispatchZone.x, baseGeom.dispatchZone.y)),
            companyName: company.name,
            companyTag: company.tag,
            accentColor: company.accentColor,
          };
        }
      }
      if (this.truck.layer === 0 && !this.activeFerryCrossing) {
        let bestFerryDist = Infinity;
        for (const berth of this.world.ferryBerths) {
          const quickDist = Phaser.Math.Distance.Between(tx, ty, berth.x, berth.y);
          if (quickDist > berth.w * 0.95) continue;
          const evalRes = evaluateFerryBoarding({
            berth,
            truckX: tx,
            truckY: ty,
            truckAngleRad: this.truck.body.angle,
            speedKmh: this.truck.speedKmh,
            hasTrailer: Boolean(this.trailer),
            trailerX: this.trailer?.body.position.x,
            trailerY: this.trailer?.body.position.y,
            hasPupTrailer: Boolean(this.pupTrailer),
            pupX: this.pupTrailer?.body.position.x,
            pupY: this.pupTrailer?.body.position.y,
          });
          if (evalRes.inProximity && evalRes.distPx < bestFerryDist) {
            bestFerryDist = evalRes.distPx;
            const spec = FERRY_TERMINAL_CATALOG[berth.terminalId];
            this.nearbyFerry = {
              terminalId: berth.terminalId,
              terminalName: berth.name,
              shortName: spec.shortName,
              color: berth.color,
              x: berth.x,
              y: berth.y,
              dist: Math.round(evalRes.distPx),
              truckOnDeck: evalRes.truckOnDeck,
              trailerOnDeck: evalRes.trailerOnDeck,
              aligned: evalRes.aligned,
              stopped: evalRes.stopped,
              readyToBoard: evalRes.readyToBoard,
              hint: evalRes.hint,
            };
          }
        }
      }
      const nearbyFleet = this.parkedTruckManager?.findNearby(
        tx,
        ty,
        this.truck.layer,
        MainScene.TRUCK_SWAP_RADIUS,
      );
      if (nearbyFleet) {
        const spec = TRUCK_CATALOG[nearbyFleet.fleet.type];
        this.nearbySwapTruck = {
          id: nearbyFleet.fleet.id,
          type: nearbyFleet.fleet.type,
          name: spec.name,
          dist: Math.round(nearbyFleet.dist),
        };
      }
      this.parkedTruckManager?.updateHighlights(this.nearbySwapTruck?.id ?? null, time);

      // Update Active Hub Mission & render world GPS marker
      const activeMissionBefore = this.missionSystem.getActiveMission();
      if (activeMissionBefore) {
        const td = this.resolveMissionDeliveryDock(activeMissionBefore);
        const mDock = this.checkSpecificDockAlignment(td);
        const distToDock = Phaser.Math.Distance.Between(tx, ty, td.x, td.y);
        const colDelta = Math.max(0, totalRigCollisions - this.missionCollisionTracker);
        this.missionCollisionTracker = totalRigCollisions;
        const isNightNow = this.timeOfDaySystem.isWithinNightWindow(forceNight);
        const prevPhase = activeMissionBefore.phase;
        const prevStopIndex = activeMissionBefore.currentStopIndex;

        let inPickupDock = false;
        let pickupAlignDeg = 999;
        if (activeMissionBefore.isRigidMission) {
          const fallbackPickup = activeMissionBefore.mission.pickupDock ?? activeMissionBefore.mission.targetDock;
          const livePickupDock = this.garageSystem.resolveLiveDock(
            activeMissionBefore.mission.originHub,
            fallbackPickup.id,
            activeMissionBefore.mission.pickupDockIndex ?? 0,
            fallbackPickup,
          );
          const pDock = this.checkSpecificDockAlignment(livePickupDock);
          inPickupDock = pDock.inZone;
          pickupAlignDeg = Math.abs(pDock.alignmentDeg);

          if (activeMissionBefore.phase === 'transit') {
            if (colDelta > 0) {
              this.truck.applyRigidCargoShock(colDelta * 8);
            }
            const gLim = activeMissionBefore.mission.strictGForceLimit;
            if (gLim && this.currentGForce > gLim) {
              this.truck.applyRigidCargoShock((this.currentGForce - gLim) * 14 * dt);
            }
          }
        }

        const effectiveCargoHealth = activeMissionBefore.isRigidMission
          ? Math.round(this.truck.rigidCargoHealth)
          : minCargoHealth;

        const completed = this.missionSystem.updateActiveMission({
          dt,
          coupledTrailerType: this.trailer?.type ?? null,
          hasPupTrailer: this.pupTrailer !== null,
          cargoHealth: effectiveCargoHealth,
          currentGForce: this.currentGForce,
          isJackknifed: anyJackknife,
          onDirtOrOffroad: this.truck.roadGrip <= 0.7,
          speedPxS: Math.abs(this.truck.vLong),
          speedKmh: this.truck.speedKmh,
          inTargetDock: mDock.inZone,
          dockAlignDeg: Math.abs(mDock.alignmentDeg),
          distToTargetDockPx: distToDock,
          newCollisionsDelta: colDelta,
          isNightNow,
          inPickupDock,
          pickupAlignDeg,
          isReversing: this.truck.isReversing,
        });
        if (completed) {
          this.missionPickupLead = null;
          this.missionPickupPup = null;
          this.missionSpawnedTrailers = [];
          const deliveredPup = this.pupTrailer;
          const deliveredLead = this.trailer;
          const hadCoupledTrailer = deliveredLead !== null || deliveredPup !== null;
          if (deliveredPup) {
            this.decoupleTrailer(true);
            this.deliveredMissionTrailers.push(deliveredPup);
          }
          if (deliveredLead) {
            this.decoupleTrailer(false);
            this.deliveredMissionTrailers.push(deliveredLead);
          }
          this.pruneDeliveredMissionTrailers();
          this.truck.resetRigidPayload();
          this.syncActiveTruckStateToFleet(true);
          this.parkedTruckManager?.syncWithFleet();
          const decoupleMsg = hadCoupledTrailer ? ' · Atrelado desacoplado' : '';
          const unlockMsg =
            completed.newlyUnlockedTrucks.length > 0
              ? ` · Novo camião: ${completed.newlyUnlockedTrucks.map((k) => TRUCK_CATALOG[k].name).join(', ')}`
              : '';
          const domMsg =
            completed.newlyDominatedHubs.length > 0
              ? ` · 🏆 HUB Dominado: ${completed.newlyDominatedHubs.map((id) => this.garageSystem.getHub(id).name).join(', ')}`
              : '';
          this.setCouplingNotice(
            `Entrega Rating ${completed.rating}! +${formatEur(completed.payoutEur)} · +${completed.reputationAwarded} rep${decoupleMsg}${unlockMsg}${domMsg}`,
            'success',
            7000,
          );
          this.audio.playRefuelEnd();
        } else {
          const activeAfter = this.missionSystem.getActiveMission();
          if (activeAfter?.isRigidMission) {
            if (prevPhase === 'pickup' && activeAfter.phase === 'transit') {
              const revHint = activeAfter.mission.requireReverseUnload ? ' (bascular em marcha-atrás R)' : '';
              this.setCouplingNotice(
                `Carga concluída! Siga para ${activeAfter.mission.targetHubName} · ${activeAfter.mission.targetDock.label}${revHint}`,
                'success',
                7000,
              );
              this.audio.playRefuelEnd();
            } else if (activeAfter.currentStopIndex > prevStopIndex) {
              this.setCouplingNotice(
                `Paragem ${prevStopIndex + 1}/${activeAfter.totalStops} descarregada! Próximo destino: ${activeAfter.mission.targetHubName} · ${activeAfter.mission.targetDock.label}`,
                'success',
                7000,
              );
              this.audio.playRefuelEnd();
            }

            const cargoKind = activeAfter.mission.rigidCargoKind ?? 'pallets';
            const loadedDrag = activeAfter.mission.rigidPayloadDrag ?? 1.2;
            if (activeAfter.phase === 'pickup') {
              const prog = Phaser.Math.Clamp(
                activeAfter.loadHoldSec / Math.max(0.1, activeAfter.loadRequiredSec),
                0,
                1,
              );
              this.truck.setRigidPayloadState({
                mode: activeAfter.loadHoldSec > 0.02 ? 'loading' : 'idle',
                payloadRatio: prog,
                workProgress: prog,
                cargoKind,
                payloadDragFactor: 1 + (loadedDrag - 1) * prog,
              });
            } else {
              const totalStops = Math.max(1, activeAfter.totalStops);
              const stopSlice = 1 / totalStops;
              const baseRemaining = Math.max(0, (totalStops - activeAfter.currentStopIndex) * stopSlice);
              const unloadProg = Phaser.Math.Clamp(
                activeAfter.dockHoldSec / Math.max(0.1, activeAfter.unloadRequiredSec),
                0,
                1,
              );
              const isUnloading = activeAfter.dockHoldSec > 0.02;
              const livePayloadRatio = isUnloading
                ? Math.max(0, baseRemaining - stopSlice * unloadProg)
                : baseRemaining;
              this.truck.setRigidPayloadState({
                mode: isUnloading ? 'unloading' : 'loaded',
                payloadRatio: livePayloadRatio,
                workProgress: unloadProg,
                cargoKind,
                payloadDragFactor: 1 + (loadedDrag - 1) * livePayloadRatio,
              });
            }
          } else if (activeAfter && prevPhase === 'pickup' && activeAfter.phase === 'transit') {
            this.setCouplingNotice(
              `Atrelado engatado! Siga para ${activeAfter.mission.targetHubName} · ${activeAfter.mission.targetDock.label}`,
              'success',
              7000,
            );
          } else if (activeAfter && activeAfter.currentStopIndex > prevStopIndex) {
            const prevStopOp = activeAfter.mission.resolvedStops?.[prevStopIndex]?.operation ?? 'unload';
            this.setCouplingNotice(
              `Etapa ${prevStopIndex + 1}/${activeAfter.totalStops} (${prevStopOp === 'load' ? 'Carga' : 'Descarga'}) concluída! Próximo destino: ${activeAfter.mission.targetHubName} · ${activeAfter.mission.targetDock.label}`,
              'success',
              7000,
            );
            this.audio.playRefuelEnd();
          } else if (activeAfter && prevPhase === 'transit' && activeAfter.phase === 'pickup') {
            this.setCouplingNotice(
              'Atrelado da missão desengatado — volte a acoplar para retomar a entrega',
              'info',
              6500,
            );
          }
          if (activeAfter && (activeAfter.phase !== prevPhase || activeAfter.currentStopIndex !== prevStopIndex)) {
            this.syncActiveTruckStateToFleet(true);
          }
        }
      } else if (this.truck.rigidWorkMode !== 'idle') {
        this.truck.resetRigidPayload();
      }
      const missionNavTarget = this.getActiveMissionNavTarget();
      const examNavTarget = this.getActiveExamNavTarget();

      // Sync automatic GPS destination with active exam or mission (automatically active during missions/exams)
      if (examNavTarget) {
        const legKey = `exam:${examNavTarget.licenseId}:${examNavTarget.phase}`;
        const label =
          examNavTarget.phase === 'recouple'
            ? `Reengatar ${examNavTarget.trailerLabel ?? 'atrelado'}`
            : `Doca do Exame (${examNavTarget.licenseId})`;
        this.gpsSystem.syncAutoDestination(
          {
            x: examNavTarget.x,
            y: examNavTarget.y,
            label,
            subtitle: examNavTarget.targetHubName,
            kind: 'exam',
            colorHex: examNavTarget.colorHex,
          },
          legKey,
        );
      } else if (missionNavTarget) {
        const activeM = this.missionSystem.getActiveMission();
        const legKey = `mission:${activeM?.mission.id ?? 'active'}:${missionNavTarget.phase}:${missionNavTarget.stopIndex ?? 0}:${missionNavTarget.needsPupOnly ? 'pup' : 'lead'}`;
        const label =
          missionNavTarget.phase === 'pickup'
            ? missionNavTarget.isRigidMission
              ? `Carregar · ${missionNavTarget.rigidCargoLabel ?? missionNavTarget.pickupHubName}`
              : `Recolher ${missionNavTarget.trailerLabel}`
            : (missionNavTarget.totalStops ?? 1) > 1
              ? `Paragem ${(missionNavTarget.stopIndex ?? 0) + 1}/${missionNavTarget.totalStops} · ${missionNavTarget.currentStopOperation === 'load' ? 'Carregar' : 'Entregar'} · ${missionNavTarget.targetHubName}`
              : `Entregar · ${missionNavTarget.targetHubName}`;
        const subtitle =
          missionNavTarget.phase === 'pickup'
            ? missionNavTarget.pickupHubName
            : missionNavTarget.targetDockLabel;
        this.gpsSystem.syncAutoDestination(
          {
            x: missionNavTarget.x,
            y: missionNavTarget.y,
            label,
            subtitle,
            kind: 'mission',
            colorHex: missionNavTarget.phase === 'pickup' ? 0xf59e0b : 0x10b981,
          },
          legKey,
        );
      } else {
        this.gpsSystem.syncAutoDestination(null, null);
      }

      // Throttled GPS route update (~8Hz) or immediate when destination needs first solve
      const gpsSnapBefore = this.gpsSystem.getSnapshot();
      const gpsNeedsImmediate =
        this.gpsSystem.getEffectiveDestination().dest !== null && gpsSnapBefore.path.length < 2;
      if (gpsNeedsImmediate || time - this.lastGpsUpdateAt >= 120) {
        this.lastGpsUpdateAt = time;
        const gpsRes = this.gpsSystem.update(
          this.roadNetwork,
          tx,
          ty,
          this.truck.body.angle,
          this.truck.layer,
          time,
          this.truck.speedKmh,
          this.truck.isReversing,
          this.world.ferryBerths,
        );
        if (gpsRes.arrivedLabel) {
          this.setCouplingNotice(`Chegou ao destino GPS: ${gpsRes.arrivedLabel}`, 'success', 4500);
          this.audio.playRefuelEnd();
        }
      }

      this.renderMissionWorldMarker(time, missionNavTarget, examNavTarget);

      // H1: Throttled autosave of active truck pose, fuel, damage & wear every 5 seconds
      if (time - this.lastFleetAutosaveAt >= 5000) {
        this.lastFleetAutosaveAt = time;
        this.syncActiveTruckStateToFleet(true);
      }

      // Pulse animation for the highlight
      this.pumpPulsePhase = (this.pumpPulsePhase + dt * 2) % 1;

      const activeFleetRec = this.reputationSystem.getActiveTruck();
      const activeTruckSpec = TRUCK_CATALOG[this.truck.truckType] ?? TRUCK_CATALOG.iveco_daily_4x2;

      const activeMissionLive = this.missionSystem.getActiveMission();
      const displayCargoHealth = activeMissionLive?.isRigidMission
        ? Math.round(this.truck.rigidCargoHealth)
        : Math.round(minCargoHealth);

      const activeBaseState = this.baseSystem.getBaseState();
      const activeCompany = this.baseSystem.getCompanyProfile();
      const isAtBase =
        this.baseSystem.isOwned() && this.baseSystem.isPointInBaseArea(tx, ty, 36);

      // Update Telemetry Cache
      this.telemetry = {
        speedKmh: this.truck.speedKmh,
        steeringDeg: Math.round(Phaser.Math.RadToDeg(this.truck.currentSteerAngle)),
        articulationDeg: Math.round(combinedArtDeg),
        isJackknifed: anyJackknife,
        isMechanicalLocked: anyMechanicalLocked,
        jackknifeSeverity: combinedJackknifeSeverity,
        tailSwingPx: Math.round(artTelemetry.tailSwingOffsetPx),
        offTrackingPx: Math.round(artTelemetry.offTrackingDeltaPx),
        isReversing: this.truck.isReversing,
        collisions: totalRigCollisions,
        fragileHealth: displayCargoHealth,
        truckHealth: this.truck.health,
        truckDamage: {
          ...this.truck.damage,
          rearLights: { ...this.truck.damage.rearLights },
        },
        trailerHealth: Math.round(minTrailerHealth),
        pupTrailerHealth: this.pupTrailer ? Math.round(this.pupTrailer.trailerHealth) : null,
        hasCoupledTrailer: Boolean(this.trailer),
        cargoHealth: displayCargoHealth,
        currentGForce: this.currentGForce,
        peakGForce: this.peakGForce,
        weather: this.garageSystem.getActiveModifier(),
        weatherDynamic: this.weatherSystem.isDynamicEnabled(),
        weatherCondition: this.localWeather.dominantCondition,
        rainIntensity: Math.round(this.localWeather.rainIntensity * 100) / 100,
        stormIntensity: Math.round(this.localWeather.stormIntensity * 100) / 100,
        fogDensity: Math.round(this.localWeather.fogDensity * 100) / 100,
        cloudCover: Math.round(this.localWeather.cloudCover * 100) / 100,
        roadWetness: Math.round(this.localWeather.roadWetness * 100) / 100,
        windSpeedKmh: this.localWeather.windSpeedKmh,
        windGustIntensity: Math.round(this.localWeather.windGustIntensity * 100) / 100,
        windDirDeg: Math.round(((Math.atan2(this.localWeather.windVx, -this.localWeather.windVy) * 180) / Math.PI + 360) % 360),
        headlightMode: this.truck.headlightMode,
        autoHeadlights: this.truck.autoHeadlights,
        timePeriod: timeSnap.period,
        timeClock: timeSnap.clockText,
        autoTimeCycle: timeSnap.autoCycle,
        timeRealTime: timeSnap.realTime,
        activeLicenseExam: this.licenseSystem.getActiveExam(),
        money: this.reputationSystem.getMoney(),
        fuelLevel: Math.round(this.truck.fuelLevel * 10) / 10,
        fuelCapacity: this.truck.fuelCapacity,
        fuelPercent: this.truck.isOutOfFuel ? 0 : Math.round(this.truck.fuelPercent * 10) / 10,
        fuelBurnL100Km: Math.round(this.truck.instantFuelL100Km * 10) / 10,
        fuelUnit: getFuelUnitLabel(this.truck.truckType),
        isOutOfFuel: this.truck.isOutOfFuel,
        engineState: this.truck.isOutOfFuel ? 'off' : this.truck.engineState,
        engineOffThrottlePulse: this.truck.isThrottleRequestedWhileOff,
        isRefuelling: this.isRefuelling,
        isRepairing: this.isRepairing,
        fuelPrice: getFuelUnitPrice(this.truck.truckType),
        nearbyPump: this.nearbyPump ? { ...this.nearbyPump } : null,
        nearbyRepairBay: this.nearbyRepairBay
          ? {
              x: this.nearbyRepairBay.x,
              y: this.nearbyRepairBay.y,
              isBaseGarage: Boolean(this.nearbyRepairBay.isBaseGarage),
            }
          : null,
        nearbyDrivingSchool: this.nearbyDrivingSchool
          ? { x: this.nearbyDrivingSchool.x, y: this.nearbyDrivingSchool.y, dist: this.nearbyDrivingSchool.dist }
          : null,
        drivingSchoolPos: nearestSchoolPos,
        nearbyHubDispatch: this.nearbyHubDispatch
          ? {
              hubId: this.nearbyHubDispatch.hubId,
              hubName: this.nearbyHubDispatch.hubName,
              hubColor: this.nearbyHubDispatch.hubColor,
              x: this.nearbyHubDispatch.x,
              y: this.nearbyHubDispatch.y,
              dist: this.nearbyHubDispatch.dist,
            }
          : null,
        nearbyDealership: this.nearbyDealership
          ? {
              dealershipId: this.nearbyDealership.dealershipId,
              name: this.nearbyDealership.name,
              subtitle: this.nearbyDealership.subtitle,
              accentColor: this.nearbyDealership.accentColor,
              x: this.nearbyDealership.x,
              y: this.nearbyDealership.y,
              dist: this.nearbyDealership.dist,
            }
          : null,
        nearbyBaseGate: this.nearbyBaseGate ? { ...this.nearbyBaseGate } : null,
        nearbyBaseDispatch: this.nearbyBaseDispatch ? { ...this.nearbyBaseDispatch } : null,
        nearbyFerry: this.nearbyFerry ? { ...this.nearbyFerry } : null,
        activeFerryCrossing: null,
        gameMode: this.reputationSystem.getGameMode(),
        isAtBase,
        companyName: activeCompany.name,
        companyTag: activeCompany.tag,
        companyAccentColor: activeCompany.accentColor,
        baseOwned: activeBaseState.owned && activeBaseState.yardLevel > 0,
        baseYardLevel: activeBaseState.owned ? activeBaseState.yardLevel : 0,
        baseSlotsUsed: this.baseSystem.getUsedSlotCount(),
        baseSlotCapacity: this.baseSystem.getSlotCapacity(),
        baseHasDispatch: this.baseSystem.canStartMissionsFromBase(),
        baseHasGarage: this.baseSystem.hasWorkshopGarage(),
        baseHasFuel: this.baseSystem.hasFuelPumps(),
        activeTruckId: activeFleetRec.id,
        activeTruckType: this.truck.truckType,
        activeTruckName: activeTruckSpec.name,
        isRigidTruck: this.truck.isRigid,
        rigidPtoActive: this.truck.manualPtoActive,
        rigidWorkMode: this.truck.rigidWorkMode,
        rigidPayloadRatio: Math.round(this.truck.rigidPayloadRatio * 100) / 100,
        activeTruckUpgrades: { ...this.truck.upgrades },
        truckWear: {
          engine: Math.round(this.truck.wear.engine),
          brakes: Math.round(this.truck.wear.brakes),
          tires: Math.round(this.truck.wear.tires),
        },
        brakeHeat: Math.round(this.truck.brakeHeat * 100) / 100,
        engineTempC: this.truck.engineTempC,
        engineHeat: Math.round(this.truck.engineHeat * 100) / 100,
        currentBiome: this.truck.currentBiome,
        currentRoadSurface: this.truck.currentRoadSurface,
        isOnIce:
          this.truck.currentRoadSurface === 'ice' ||
          this.truck.currentTerrainMaterial === 'glacier_ice',
        iceSlipWarning: this.truck.iceSlipWarning,
        snowChainsOwned: this.reputationSystem.hasSnowChainsKit(activeFleetRec.id),
        snowChainsMounted: Boolean(this.truck.upgrades.snowChainsMounted),
        desertCoolingOwned: this.reputationSystem.hasDesertCoolingKit(activeFleetRec.id),
        desertCoolingActive: Boolean(this.truck.upgrades.desertCooling),
        altitudeM: Math.round(this.truck.altitudeM),
        gradePercent: Math.round(this.truck.terrainGrade * 1000) / 10,
        driverPoints: this.reputationSystem.getDriverLicenseRecord().driverPoints,
        maxDriverPoints: MAX_DRIVER_POINTS,
        trafficOffenseTier: this.reputationSystem.getDriverLicenseRecord().trafficOffenseTier,
        lastTrafficFine:
          this.lastTrafficFineEvent && Date.now() - this.lastTrafficFineEvent.atMs < 5500
            ? this.lastTrafficFineEvent
            : null,
        waterState: this.truck.waterState,
        sandSinkRatio: Math.round(this.truck.sandSinkRatio * 100) / 100,
        isBoggedInSand: this.truck.isBoggedInSand,
        nearbySwapTruck: this.nearbySwapTruck,
        repairDiscountRate: this.nearbyRepairBay
          ? this.nearbyRepairBay.isBaseGarage
            ? this.baseSystem.getRepairDiscountRate()
            : this.garageSystem.getRepairDiscountRate(
                this.garageSystem.findHubForPosition(this.nearbyRepairBay.x, this.nearbyRepairBay.y),
              )
          : 0,
        fuelDiscountRate: this.nearbyPump
          ? this.nearbyPump.isBaseFuel
            ? this.baseSystem.getFuelDiscountRate()
            : this.garageSystem.getFuelDiscountRate(
                this.garageSystem.findHubForPosition(this.nearbyPump.x, this.nearbyPump.y),
              )
          : 0,
        currentHubId,
        hubReputation: this.reputationSystem.getAllHubReputation(),
        activeMission: activeMissionLive,
        missionNavTarget,
        examNavTarget,
        gps: this.gpsSystem.getHudState(),
        lastMissionCompletion: this.missionSystem.getLastCompletion(),
        coupling: this.computeCouplingState(time),
      };

      // Automatic engine shutdown when running dry + helpful notice if pressing throttle while OFF
      if (!this.prevTruckOutOfFuel && this.truck.isOutOfFuel && this.truck.engineState !== 'off') {
        this.stopEngine();
      }
      this.prevTruckOutOfFuel = this.truck.isOutOfFuel;
      if (this.truck.isThrottleRequestedWhileOff && time - this.lastEngineOffNoticeAt > 3500) {
        this.lastEngineOffNoticeAt = time;
        this.setCouplingNotice(
          'Motor desligado — prime o botão Ignição (ou tecla I) para ligar',
          'info',
          2800,
        );
      }

      // Sound Updates
      this.audio.updateEngine({
        timeMs: time,
        speedKmh: this.truck.speedKmh,
        isAccelerating: this.truck.isAccelerating,
        isReversing: this.truck.isReversing,
        isOutOfFuel: this.truck.isOutOfFuel,
        engineHealth: this.truck.damage.engine,
        engineState: this.truck.engineState,
        isBraking: this.truck.isBraking,
        rainIntensity: this.localWeather.rainIntensity,
      });
    } else if (this.impactGraphicsDirty) {
      this.impactGraphics?.clear();
      this.impactGraphicsDirty = false;
    }

    // Real Phaser 4 WebGL dynamic lighting & atmospheric weather
    this.lightingController?.update({
      snap: timeSnap,
      cam,
      isEditorMode: this.isEditorMode,
      truck: this.truck ?? null,
      trailer: this.trailer,
      pupTrailer: this.pupTrailer,
      world: this.world ?? null,
      localWeather: this.localWeather,
      forcedWeather: this.garageSystem.getActiveModifier(),
      lightningFlashAlpha: this.weatherRenderer?.getLightningFlashAlpha() ?? 0,
      nowMs: this.time.now,
      lightOcclusionSystem: this.lightOcclusionSystem,
      trafficSystem: this.trafficSystem,
      parkedTruckManager: this.parkedTruckManager ?? null,
      looseTrailers: TrailerManager.getInstance(this).loose,
      onLightingActiveChanged: (enabled) => this.applyLightingEnabledToSceneTargets(enabled),
    });
    const renderBiome: WorldBiome = this.truck
      ? this.truck.currentBiome
      : this.world?.terrain.biomeAt(cam.midPoint.x, cam.midPoint.y) ?? 'temperate';
    this.weatherRenderer?.render(
      time,
      delta,
      timeSnap,
      this.localWeather,
      this.isEditorMode,
      this.truck
        ? {
            x: this.truck.body.position.x,
            y: this.truck.body.position.y,
            angle: this.truck.body.angle,
            headlightMode: this.truck.headlightMode,
          }
        : null,
      renderBiome,
    );

    if (this.bootFramesRendered < 2 && this.truck && this.world) {
      this.bootFramesRendered++;
      if (this.bootFramesRendered >= 2) {
        BootProgress.markReady();
        if (!this.deferredSpritesStarted) {
          this.deferredSpritesStarted = true;
          SpriteRegistry.preloadDeferred(
            this,
            () => {
              this.world?.terrain?.refreshTileTextures();
              this.staticWorldChunks?.refreshLoadedTextures();
              if (this.bridgeSurfaceChunks?.refreshAssets()) {
                this.bridgeRenderVersion = -1;
              }
              // Upgrade any vector fallbacks (truck wheels/chains, trailers, parked fleet trucks, streetlamps, traffic lights)
              // to sprites now that their deferred Tier-2 textures have finished streaming.
              this.truck?.refreshTextures();
              TrailerManager.getInstance().refreshTextures();
              this.parkedTruckManager?.refreshTextures();
              this.lastObjRender.x = Number.NaN;
              this.lastTrafficRender.x = Number.NaN;
              this.lastLampBulbRender.x = Number.NaN;
            },
            () => {
              // Lazily pre-build the static lamp occlusion atlas once after Tier-2 finishes while idle
              const targetWorld = this.world;
              const runPrewarm = () => {
                this.occlusionPrewarmTimerId = null;
                this.occlusionPrewarmUsesIdle = false;
                if (!this.sys?.isActive() || !this.world || this.world !== targetWorld) return;
                this.lightOcclusionSystem?.prewarmStaticCache(targetWorld.objects);
              };
              if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
                this.occlusionPrewarmUsesIdle = true;
                this.occlusionPrewarmTimerId = window.requestIdleCallback(runPrewarm, {
                  timeout: 1500,
                });
              } else {
                this.occlusionPrewarmUsesIdle = false;
                this.occlusionPrewarmTimerId = window.setTimeout(runPrewarm, 0);
              }
            },
          );
        }
      }
    }

    this.pushTelemetryIfChanged(time);
    this.pushZoomIfChanged();
  }

  private normalizeAngleDiffDeg(actualRad: number, requiredDeg: number): number {
    let diffDeg = Phaser.Math.RadToDeg(actualRad) - requiredDeg;
    while (diffDeg > 180) diffDeg -= 360;
    while (diffDeg < -180) diffDeg += 360;
    return diffDeg;
  }

  /** Signed deviation to the nearest parallel heading (mod 180° -> [-90°, +90°]) for open roadside bays. */
  private normalizeAxisAngleDiffDeg(actualRad: number, requiredDeg: number): number {
    let diffDeg = Phaser.Math.RadToDeg(actualRad) - requiredDeg;
    while (diffDeg > 90) diffDeg -= 180;
    while (diffDeg < -90) diffDeg += 180;
    return diffDeg;
  }

  private checkDockAlignment(): { inZone: boolean; alignmentDeg: number } {
    const checkBody = this.trailer?.body || this.truck.body;

    // During an exam only the exam's target dock counts for the pass condition.
    // Evaluate in the dock's rotated local frame and accept either parallel heading
    // along the bay axis (open roadside exam bays can be entered from either direction).
    // For bitrem rigs, BOTH lead and pup trailers must be inside the dock zone and aligned.
    const exam = this.licenseSystem.getActiveExam();
    if (exam.active && exam.licenseId) {
      const td = this.examController?.getExamDockWorld() || this.licenseSystem.getLicense(exam.licenseId).exam.targetDock;
      const angleRad = Phaser.Math.DegToRad(td.requiredAngleDeg);
      const cos = Math.cos(-angleRad);
      const sin = Math.sin(-angleRad);
      const maxLx = td.width * 0.5 + 26;
      const maxLy = td.height * 0.5 + 28;
      const isInsideRotatedDock = (px: number, py: number): boolean => {
        const dx = px - td.x;
        const dy = py - td.y;
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        return Math.abs(lx) <= maxLx && Math.abs(ly) <= maxLy;
      };

      if (isInsideRotatedDock(checkBody.position.x, checkBody.position.y)) {
        const leadDiff = this.normalizeAxisAngleDiffDeg(checkBody.angle, td.requiredAngleDeg);
        if (this.trailer && this.pupTrailer) {
          if (!isInsideRotatedDock(this.pupTrailer.body.position.x, this.pupTrailer.body.position.y)) {
            return { inZone: false, alignmentDeg: 999 };
          }
          const pupDiff = this.normalizeAxisAngleDiffDeg(this.pupTrailer.body.angle, td.requiredAngleDeg);
          const worstDiff = Math.abs(leadDiff) >= Math.abs(pupDiff) ? leadDiff : pupDiff;
          return { inZone: true, alignmentDeg: Math.round(worstDiff) };
        }
        return { inZone: true, alignmentDeg: Math.round(leadDiff) };
      }
      return { inZone: false, alignmentDeg: 999 };
    }

    for (const dock of this.world.dockZones) {
      const dist = Phaser.Math.Distance.Between(checkBody.position.x, checkBody.position.y, dock.x, dock.y);
      if (dist < 70) {
        const leadDiff = this.normalizeAngleDiffDeg(checkBody.angle, dock.requiredAngle);
        if (this.trailer && this.pupTrailer) {
          const pupDist = Phaser.Math.Distance.Between(
            this.pupTrailer.body.position.x,
            this.pupTrailer.body.position.y,
            dock.x,
            dock.y,
          );
          if (pupDist >= 145) continue;
          const pupDiff = this.normalizeAngleDiffDeg(this.pupTrailer.body.angle, dock.requiredAngle);
          const worstDiff = Math.abs(leadDiff) >= Math.abs(pupDiff) ? leadDiff : pupDiff;
          return { inZone: true, alignmentDeg: Math.round(worstDiff) };
        }
        return { inZone: true, alignmentDeg: Math.round(leadDiff) };
      }
    }
    return { inZone: false, alignmentDeg: 999 };
  }

  /**
   * Resolves the live delivery target for an active mission.
   *
   * Prefers a FREE universal `parking_pad` belonging to the target hub (aligned with the
   * bay and clear of loose trailers, parked fleet trucks and the player's own rig) so the
   * delivery zone always lines up with the painted pads and never lands on an occupied bay.
   * Falls back to the target `dock` when the hub has no suitable free pad.
   */
  private resolveMissionDeliveryDock(active: ActiveMissionState): HubDockSpec {
    const gar = this.garageSystem;
    const liveDock = gar.resolveLiveDock(
      active.mission.targetHub,
      active.mission.targetDockId ?? active.mission.targetDock.id,
      active.mission.targetDockIndex,
      active.mission.targetDock,
    );

    const hub = gar.getHub(active.mission.targetHub);
    const regionRadius = hub.regionRadius ?? 2400;
    const isBitrem =
      active.mission.trailerType === 'bitrem_lead' ||
      active.mission.trailerType === 'bitrem_tanker_lead';
    const neededLen = isBitrem
      ? 340
      : active.mission.trailerType === 'long_cargo'
        ? 320
        : active.mission.trailerType === 'flatbed_heavy'
          ? 285
          : 240;

    const candidates = this.world.parkingPads
      .map((pad) => ({
        pad,
        dist: Phaser.Math.Distance.Between(liveDock.x, liveDock.y, pad.x, pad.y),
      }))
      .filter((entry) => entry.dist <= regionRadius && entry.pad.h >= neededLen)
      .sort((a, b) => a.dist - b.dist);

    const isPadClear = (x: number, y: number): boolean => {
      const mgr = TrailerManager.getInstance(this);
      for (const tr of mgr.loose) {
        if (tr === this.trailer || tr === this.pupTrailer) continue;
        if (Phaser.Math.Distance.Between(tr.body.position.x, tr.body.position.y, x, y) < 120) {
          return false;
        }
      }
      if (this.parkedTruckManager) {
        for (const parked of this.parkedTruckManager.getAll()) {
          if (Phaser.Math.Distance.Between(parked.fleet.x, parked.fleet.y, x, y) < 120) {
            return false;
          }
        }
      }
      return true;
    };

    for (const { pad } of candidates) {
      if (!isPadClear(pad.x, pad.y)) continue;
      return {
        id: pad.id,
        label: `Estacionamento ${hub.name}`,
        x: Math.round(pad.x),
        y: Math.round(pad.y),
        width: Math.round(pad.w),
        height: Math.round(pad.h),
        requiredAngleDeg: Math.round(Phaser.Math.RadToDeg(pad.angle)),
      };
    }

    return liveDock;
  }

  /** Evaluates rig alignment against a specific hub delivery dock in its rotated local frame (supports single trailers & bitrens). */
  private checkSpecificDockAlignment(td: HubDockSpec): { inZone: boolean; alignmentDeg: number } {
    const checkBody = this.trailer?.body || this.truck.body;
    const angleRad = Phaser.Math.DegToRad(td.requiredAngleDeg);
    const cos = Math.cos(-angleRad);
    const sin = Math.sin(-angleRad);
    const isBitrem = Boolean(this.trailer && this.pupTrailer);
    const maxLx = td.width * 0.5 + 24;
    // Standard trailers fit within the painted 300px dock (+34px tolerance); bitrens (lead+pup ~167px apart)
    // need extra longitudinal allowance along the bay axis while staying tightly aligned laterally.
    const maxLy = td.height * 0.5 + (isBitrem ? 110 : 34);

    const isInsideDock = (px: number, py: number): boolean => {
      const dx = px - td.x;
      const dy = py - td.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      return Math.abs(lx) <= maxLx && Math.abs(ly) <= maxLy;
    };

    if (!isInsideDock(checkBody.position.x, checkBody.position.y)) {
      return { inZone: false, alignmentDeg: 999 };
    }
    const leadDiff = this.normalizeAxisAngleDiffDeg(checkBody.angle, td.requiredAngleDeg);
    if (this.trailer && this.pupTrailer) {
      if (!isInsideDock(this.pupTrailer.body.position.x, this.pupTrailer.body.position.y)) {
        return { inZone: false, alignmentDeg: 999 };
      }
      const pupDiff = this.normalizeAxisAngleDiffDeg(this.pupTrailer.body.angle, td.requiredAngleDeg);
      const worstDiff = Math.abs(leadDiff) >= Math.abs(pupDiff) ? leadDiff : pupDiff;
      return { inZone: true, alignmentDeg: Math.round(worstDiff) };
    }
    return { inZone: true, alignmentDeg: Math.round(leadDiff) };
  }

  /**
   * Single source of truth for active mission navigation (world GPS arrow, MinimapScene,
   * WorldMapModal, and HUD banner).
   * - During 'pickup': ALWAYS resolves to the pickup trailer (preferring the matching trailer
   *   closest to `originHub`, or closest to the truck when re-coupling / fetching a bitrem pup)
   *   and NEVER falls back to the delivery dock.
   * - During 'transit': resolves directly to `mission.targetDock`.
   */
  public getActiveMissionNavTarget(): MissionNavTarget | null {
    const active = this.missionSystem?.getActiveMission();
    if (!active || !this.truck || this.isEditorMode) return null;

    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    const liveDock = this.resolveMissionDeliveryDock(active);
    const deliveryPos = {
      x: liveDock.x,
      y: liveDock.y,
    };

    if (active.isRigidMission) {
      const cargoLabel = active.mission.rigidCargoLabel ?? 'Carga Rígida';
      if (active.phase === 'pickup') {
        const fallbackPickup = active.mission.pickupDock ?? liveDock;
        const livePickup = this.garageSystem.resolveLiveDock(
          active.mission.originHub,
          fallbackPickup.id,
          active.mission.pickupDockIndex ?? 0,
          fallbackPickup,
        );
        return {
          phase: 'pickup',
          x: livePickup.x,
          y: livePickup.y,
          distPx: Phaser.Math.Distance.Between(tx, ty, livePickup.x, livePickup.y),
          trailerType: active.mission.trailerType,
          trailerLabel: cargoLabel,
          needsPupOnly: false,
          pickupHubName: active.mission.originHubName,
          targetHubName: active.mission.targetHubName,
          targetDockLabel: liveDock.label,
          pickupPos: { x: livePickup.x, y: livePickup.y },
          deliveryPos,
          hasWrongTrailerCoupled: false,
          isRigidMission: true,
          rigidCargoLabel: cargoLabel,
          stopIndex: 0,
          totalStops: active.totalStops,
          requireReverseUnload: active.mission.requireReverseUnload,
        };
      }
      return {
        phase: 'transit',
        x: deliveryPos.x,
        y: deliveryPos.y,
        distPx: Phaser.Math.Distance.Between(tx, ty, deliveryPos.x, deliveryPos.y),
        trailerType: active.mission.trailerType,
        trailerLabel: cargoLabel,
        needsPupOnly: false,
        pickupHubName: active.mission.originHubName,
        targetHubName: active.mission.targetHubName,
        targetDockLabel: liveDock.label,
        pickupPos: null,
        deliveryPos,
        hasWrongTrailerCoupled: false,
        isRigidMission: true,
        rigidCargoLabel: cargoLabel,
        stopIndex: active.currentStopIndex,
        totalStops: active.totalStops,
        requireReverseUnload: active.mission.requireReverseUnload,
      };
    }

    const isBitremMission =
      active.mission.trailerType === 'bitrem_lead' ||
      active.mission.trailerType === 'bitrem_tanker_lead';

    if (active.phase === 'pickup') {
      const needsPupOnly =
        isBitremMission &&
        this.trailer?.type === active.mission.trailerType &&
        this.pupTrailer === null;

      const searchType: TrailerType = needsPupOnly
        ? active.mission.trailerType === 'bitrem_tanker_lead'
          ? 'bitrem_tanker_pup'
          : 'bitrem_pup'
        : active.mission.trailerType;

      const hasWrongTrailerCoupled =
        !needsPupOnly &&
        this.trailer !== null &&
        this.trailer.type !== active.mission.trailerType;

      const originHubPos = this.garageSystem.getHub(active.mission.originHub).locationWorld;
      const mgr = TrailerManager.getInstance(this);

      // 1. If we already have a dedicated live pickup trailer for this mission (initial spawn or just decoupled), lock onto it directly.
      let targetTrailer: Trailer | null = null;
      if (needsPupOnly && mgr.isLoose(this.missionPickupPup)) {
        targetTrailer = this.missionPickupPup;
      } else if (!needsPupOnly && mgr.isLoose(this.missionPickupLead)) {
        targetTrailer = this.missionPickupLead;
      }

      // 2. Otherwise find the best matching loose trailer (nearest to truck when re-coupling
      //    a dropped trailer or fetching a pup; nearest to originHub on initial pickup).
      if (!targetTrailer) {
        const refX = needsPupOnly || active.hasPickedUpOnce ? tx : originHubPos.x;
        const refY = needsPupOnly || active.hasPickedUpOnce ? ty : originHubPos.y;
        let bestDist = Infinity;
        for (const tr of mgr.loose) {
          if (tr.type !== searchType) continue;
          const d = Phaser.Math.Distance.Between(refX, refY, tr.body.position.x, tr.body.position.y);
          if (d < bestDist) {
            bestDist = d;
            targetTrailer = tr;
          }
        }
      }

      // 3. Safety net: if ZERO matching loose trailers exist (e.g. after world rebuild),
      //    spawn one right now at originHub so the amber beacon NEVER sits on empty asphalt.
      if (!targetTrailer && !needsPupOnly) {
        this.ensureMissionPickupTrailer(active.mission);
        targetTrailer = this.missionPickupLead;
      }

      const bestX = targetTrailer ? targetTrailer.body.position.x : originHubPos.x;
      const bestY = targetTrailer ? targetTrailer.body.position.y : originHubPos.y;

      const pickupHubId = this.garageSystem.findHubForPosition(bestX, bestY);
      const pickupHubName = this.garageSystem.getHub(pickupHubId).name;

      return {
        phase: 'pickup',
        x: bestX,
        y: bestY,
        distPx: Phaser.Math.Distance.Between(tx, ty, bestX, bestY),
        trailerType: searchType,
        trailerLabel: TRAILER_TYPE_LABELS[searchType] ?? searchType,
        needsPupOnly,
        pickupHubName,
        targetHubName: active.mission.targetHubName,
        targetDockLabel: liveDock.label,
        pickupPos: { x: bestX, y: bestY },
        deliveryPos,
        hasWrongTrailerCoupled,
      };
    }

    return {
      phase: 'transit',
      x: deliveryPos.x,
      y: deliveryPos.y,
      distPx: Phaser.Math.Distance.Between(tx, ty, deliveryPos.x, deliveryPos.y),
      trailerType: active.mission.trailerType,
      trailerLabel: TRAILER_TYPE_LABELS[active.mission.trailerType] ?? active.mission.trailerType,
      needsPupOnly: false,
      pickupHubName: active.mission.originHubName,
      targetHubName: active.mission.targetHubName,
      targetDockLabel: liveDock.label,
      pickupPos: null,
      deliveryPos,
      hasWrongTrailerCoupled: false,
      stopIndex: active.currentStopIndex,
      totalStops: active.totalStops,
      currentStopOperation: active.mission.resolvedStops?.[active.currentStopIndex]?.operation ?? 'unload',
    };
  }

  /**
   * Single source of truth for active license exam navigation (world GPS chevron, MinimapScene,
   * WorldMapModal, and HUD banner) using the same emerald/amber system as missions:
   * - Amber ('recouple'): if the required exam trailer (or bitrem pup) is decoupled, points to it.
   * - Amber ('align'): inside the exam dock zone while alignment or reverse requirement isn't met yet.
   * - Emerald ('dock'): driving toward the exam target dock (or aligned & holding inside it).
   */
  public getActiveExamNavTarget(): ExamNavTarget | null {
    const exam = this.licenseSystem?.getActiveExam();
    if (!exam || !exam.active || !exam.licenseId || !this.truck || this.isEditorMode) return null;

    const lic = this.licenseSystem.getLicense(exam.licenseId);
    const td = this.examController?.getExamDockWorld() || lic.exam.targetDock;
    const dockPos = { x: td.x, y: td.y };
    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    const targetHubId = this.garageSystem.findHubForPosition(dockPos.x, dockPos.y);
    const targetHubName = this.garageSystem.getHub(targetHubId).name;

    // Detect if the required exam trailer (or bitrem pup) was decoupled during the exam
    const isBitrem = lic.exam.vehicleType === 'bitrem';
    const expectedLeadType: TrailerType =
      lic.exam.vehicleType === 'bitrem' ? 'bitrem_lead' : lic.exam.vehicleType;
    const missingLead = this.trailer?.type !== expectedLeadType;
    const missingPup = isBitrem && !missingLead && this.pupTrailer?.type !== 'bitrem_pup';

    if (missingLead || missingPup) {
      const searchType: TrailerType = missingPup ? 'bitrem_pup' : expectedLeadType;
      const mgr = TrailerManager.getInstance(this);
      let nearestTrailer: Trailer | null = null;
      let bestDist = Infinity;
      for (const tr of mgr.loose) {
        if (tr.type !== searchType) continue;
        const d = Phaser.Math.Distance.Between(tx, ty, tr.body.position.x, tr.body.position.y);
        if (d < bestDist) {
          bestDist = d;
          nearestTrailer = tr;
        }
      }
      if (nearestTrailer) {
        return {
          licenseId: exam.licenseId,
          phase: 'recouple',
          colorHex: 0xf59e0b,
          x: nearestTrailer.body.position.x,
          y: nearestTrailer.body.position.y,
          distPx: bestDist,
          dockPos,
          targetHubName,
          trailerLabel: TRAILER_TYPE_LABELS[searchType] ?? searchType,
          requireReverse: lic.exam.requireReverse,
          reversedDuringExam: exam.reversedDuringExam,
          maxCollisions: lic.exam.maxCollisions,
          examTitle: lic.exam.title,
        };
      }
    }

    const needsAdjustInDock = exam.inDockZone && exam.dockHoldSec <= 0;
    return {
      licenseId: exam.licenseId,
      phase: needsAdjustInDock ? 'align' : 'dock',
      colorHex: needsAdjustInDock ? 0xf59e0b : 0x10b981,
      x: dockPos.x,
      y: dockPos.y,
      distPx: Phaser.Math.Distance.Between(tx, ty, dockPos.x, dockPos.y),
      dockPos,
      targetHubName,
      trailerLabel: null,
      requireReverse: lic.exam.requireReverse,
      reversedDuringExam: exam.reversedDuringExam,
      maxCollisions: lic.exam.maxCollisions,
      examTitle: lic.exam.title,
    };
  }

  /** Draws crisp directional GPS chevron orbiting the truck toward a world target. */
  private drawDirectionalGpsChevron(
    g: Phaser.GameObjects.Graphics,
    tx: number,
    ty: number,
    targetX: number,
    targetY: number,
    color: number,
  ): void {
    const ang = Math.atan2(targetY - ty, targetX - tx);
    const r = 82;
    const px = tx + Math.cos(ang) * r;
    const py = ty + Math.sin(ang) * r;
    const tipX = tx + Math.cos(ang) * (r + 16);
    const tipY = ty + Math.sin(ang) * (r + 16);
    const perpX = -Math.sin(ang) * 8;
    const perpY = Math.cos(ang) * 8;
    g.lineStyle(2, 0x0f172a, 0.9);
    g.fillStyle(color, 0.92);
    g.fillTriangle(tipX, tipY, px + perpX, py + perpY, px - perpX, py - perpY);
    g.strokeTriangle(tipX, tipY, px + perpX, py + perpY, px - perpX, py - perpY);
  }

  /** Draws active exam or mission target highlight & directional green/amber GPS chevron around truck. */
  private renderMissionWorldMarker(
    time: number,
    nav?: MissionNavTarget | null,
    examNav?: ExamNavTarget | null,
  ): void {
    const g = this.missionMarkerGraphics;
    if (!g) return;
    g.clear();
    if (this.isEditorMode || !this.truck) return;

    const pulse = 0.5 + 0.5 * Math.sin(time * 0.006);
    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;

    // Active license exam takes priority over any background mission (matching HUD & Minimap)
    const activeExamNav = examNav !== undefined ? examNav : this.getActiveExamNavTarget();
    if (activeExamNav) {
      if (activeExamNav.phase === 'recouple') {
        g.lineStyle(3.5, activeExamNav.colorHex, 0.65 + 0.35 * pulse);
        g.strokeCircle(activeExamNav.x, activeExamNav.y, 56 + 10 * pulse);
        g.lineStyle(2, 0xfef3c7, 0.5 + 0.3 * pulse);
        g.strokeCircle(activeExamNav.x, activeExamNav.y, 38 + 4 * pulse);
      }
      if (activeExamNav.distPx > 180) {
        this.drawDirectionalGpsChevron(g, tx, ty, activeExamNav.x, activeExamNav.y, activeExamNav.colorHex);
      }
      return;
    }

    // Active mission objective marker
    const target = nav ?? this.getActiveMissionNavTarget();
    const active = this.missionSystem?.getActiveMission();
    if (target && active) {
      const color = target.phase === 'pickup' ? 0xf59e0b : 0x10b981;

      if (target.phase === 'pickup' && active.isRigidMission) {
        const fallbackPickup = active.mission.pickupDock ?? active.mission.targetDock;
        const pd = this.garageSystem.resolveLiveDock(
          active.mission.originHub,
          fallbackPickup.id,
          active.mission.pickupDockIndex ?? 0,
          fallbackPickup,
        );
        const angleRad = Phaser.Math.DegToRad(pd.requiredAngleDeg);
        const hw = pd.width / 2;
        const hh = pd.height / 2;
        const loadRatio = Phaser.Math.Clamp(active.loadHoldSec / Math.max(0.1, active.loadRequiredSec), 0, 1);
        g.save();
        g.translateCanvas(pd.x, pd.y);
        if (angleRad !== 0) g.rotateCanvas(angleRad);
        g.fillStyle(color, 0.12 + 0.08 * pulse);
        g.fillRoundedRect(-hw, -hh, pd.width, pd.height, 6);
        if (loadRatio > 0.01) {
          const fillH = pd.height * loadRatio;
          g.fillStyle(color, 0.32);
          g.fillRoundedRect(-hw + 3, hh - fillH, pd.width - 6, fillH, 4);
        }
        g.lineStyle(3.2, color, 0.74 + 0.26 * pulse);
        g.strokeRoundedRect(-hw, -hh, pd.width, pd.height, 6);
        const pad = 10 + 4 * pulse;
        g.lineStyle(2, color, 0.35 + 0.3 * pulse);
        g.strokeRoundedRect(-hw - pad, -hh - pad, pd.width + pad * 2, pd.height + pad * 2, 10);
        g.lineStyle(2, color, 0.55 + 0.25 * pulse);
        g.lineBetween(0, -hh * 0.68, 0, hh * 0.68);
        g.restore();
      } else if (target.phase === 'pickup') {
        g.lineStyle(3.5, color, 0.65 + 0.35 * pulse);
        g.strokeCircle(target.x, target.y, 56 + 10 * pulse);
        g.lineStyle(2, 0xfef3c7, 0.5 + 0.3 * pulse);
        g.strokeCircle(target.x, target.y, 38 + 4 * pulse);
      } else {
        const td = this.resolveMissionDeliveryDock(active);
        const angleRad = Phaser.Math.DegToRad(td.requiredAngleDeg);
        const hw = td.width / 2;
        const hh = td.height / 2;
        const unloadRatio = active.isRigidMission
          ? Phaser.Math.Clamp(active.dockHoldSec / Math.max(0.1, active.unloadRequiredSec), 0, 1)
          : 0;
        g.save();
        g.translateCanvas(td.x, td.y);
        if (angleRad !== 0) g.rotateCanvas(angleRad);
        g.fillStyle(color, 0.1 + 0.08 * pulse);
        g.fillRoundedRect(-hw, -hh, td.width, td.height, 6);
        if (unloadRatio > 0.01) {
          const fillH = td.height * unloadRatio;
          g.fillStyle(color, 0.34);
          g.fillRoundedRect(-hw + 3, hh - fillH, td.width - 6, fillH, 4);
        }
        g.lineStyle(3.2, color, 0.72 + 0.28 * pulse);
        g.strokeRoundedRect(-hw, -hh, td.width, td.height, 6);
        // Subtle outer pulsing halo & center longitudinal alignment guide
        const pad = 10 + 4 * pulse;
        g.lineStyle(2, color, 0.35 + 0.3 * pulse);
        g.strokeRoundedRect(-hw - pad, -hh - pad, td.width + pad * 2, td.height + pad * 2, 10);
        g.lineStyle(2, color, 0.5 + 0.3 * pulse);
        g.lineBetween(0, -hh * 0.68, 0, hh * 0.68);
        g.restore();
      }

      if (target.distPx > 180) {
        this.drawDirectionalGpsChevron(g, tx, ty, target.x, target.y, color);
      }
    }

    // Manual / POI GPS destination ring & directional chevron in world space
    const gpsSnap = this.gpsSystem?.getSnapshot();
    if (gpsSnap?.active && gpsSnap.destination && !gpsSnap.isAutoMission) {
      const d = gpsSnap.destination;
      const col = d.colorHex ?? 0x22d3ee;
      g.lineStyle(3.2, col, 0.65 + 0.32 * pulse);
      g.strokeCircle(d.x, d.y, 52 + 10 * pulse);
      g.fillStyle(col, 0.14 + 0.08 * pulse);
      g.fillCircle(d.x, d.y, 36);
      g.fillStyle(col, 0.95);
      g.fillCircle(d.x, d.y, 8);

      // Draw orbiting cyan chevron toward manual GPS target if no mission chevron is already orbiting
      if (!target || !active) {
        const directDist = Phaser.Math.Distance.Between(tx, ty, d.x, d.y);
        if (directDist > 180) {
          this.drawDirectionalGpsChevron(g, tx, ty, d.x, d.y, col);
        }
      }
    }
  }

  /** Sets a manual GPS destination (custom map pin or selected POI) and solves its road route immediately. */
  public setManualGpsDestination(dest: {
    x: number;
    y: number;
    label: string;
    subtitle?: string;
    kind?: 'manual_pin' | 'poi';
    colorHex?: number;
    poiId?: string;
  }): void {
    this.gpsSystem.setManualDestination(dest);
    if (this.truck && this.roadNetwork) {
      const now = this.time?.now ?? performance.now();
      this.gpsSystem.update(
        this.roadNetwork,
        this.truck.body.position.x,
        this.truck.body.position.y,
        this.truck.body.angle,
        this.truck.layer,
        now,
        this.truck.speedKmh,
        this.truck.isReversing,
        this.world.ferryBerths,
      );
      this.lastGpsUpdateAt = now;
      this.telemetry.gps = this.gpsSystem.getHudState();
    }
    this.setCouplingNotice(`GPS definido: ${dest.label}`, 'info', 3000);
    this.saveLiveSession();
  }

  /** Cancels the currently active GPS route (clears manual pin/POI or mutes active mission/exam GPS leg). */
  public cancelGpsDestination(): void {
    const res = this.gpsSystem.cancelDestination();
    this.telemetry.gps = this.gpsSystem.getHudState();
    if (res.clearedManual || res.mutedAuto) {
      this.setCouplingNotice('Destino GPS cancelado', 'info', 2500);
    }
    this.saveLiveSession();
  }

  /** Restores automatic GPS routing for an active mission or exam if previously cancelled/overridden. */
  public resumeAutoGpsDestination(): void {
    this.gpsSystem.resumeAutoDestination();
    if (this.truck && this.roadNetwork) {
      const now = this.time?.now ?? performance.now();
      this.gpsSystem.update(
        this.roadNetwork,
        this.truck.body.position.x,
        this.truck.body.position.y,
        this.truck.body.angle,
        this.truck.layer,
        now,
        this.truck.speedKmh,
        this.truck.isReversing,
        this.world.ferryBerths,
      );
      this.lastGpsUpdateAt = now;
      this.telemetry.gps = this.gpsSystem.getHudState();
    }
    this.saveLiveSession();
  }

  public getGpsRouteSnapshot(): GpsRouteSnapshot {
    return this.gpsSystem.getSnapshot();
  }

  public getWorldPois(): GpsPoiItem[] {
    if (!this.world || !this.garageSystem) return [];
    const activeTruckId = this.reputationSystem?.getActiveTruck()?.id ?? this.telemetry.activeTruckId;
    return collectWorldPois(this.world, this.garageSystem, this.reputationSystem ?? null, activeTruckId);
  }

  /** Returns available maritime crossings from the terminal the player is currently docked at. */
  public getFerryRoutesForActiveTerminal(overrideTerminalId?: FerryTerminalId): {
    terminalId: FerryTerminalId;
    terminalName: string;
    subtitle: string;
    routes: FerryRouteOption[];
    hasTrailer: boolean;
    hasPupTrailer: boolean;
    moneyEur: number;
    isSandbox: boolean;
    readyToBoard: boolean;
    hint: string;
  } | null {
    if (!this.world) return null;
    const terminalId = overrideTerminalId ?? this.nearbyFerry?.terminalId;
    if (!terminalId) return null;
    const spec = FERRY_TERMINAL_CATALOG[terminalId];
    const hasTrailer = Boolean(this.trailer);
    const hasPupTrailer = Boolean(this.pupTrailer);
    const isSandbox = this.reputationSystem?.isSandbox() === true;
    const moneyEur = this.reputationSystem?.getMoney() ?? 0;
    const routes = getRoutesFromTerminal(terminalId, this.world.ferryBerths, {
      hasTrailer,
      hasPupTrailer,
      moneyEur,
      isSandbox,
    });
    return {
      terminalId,
      terminalName: spec.name,
      subtitle: spec.subtitle,
      routes,
      hasTrailer,
      hasPupTrailer,
      moneyEur,
      isSandbox,
      readyToBoard: Boolean(this.nearbyFerry?.readyToBoard && this.nearbyFerry.terminalId === terminalId),
      hint: this.nearbyFerry?.hint ?? 'Estacione o conjunto no convés do ferry para zarpar',
    };
  }

  /** Initiates a Ro-Ro ferry crossing from the currently boarded terminal along `routeId`. */
  public boardFerry(routeId: string): { ok: boolean; reason?: string } {
    if (this.activeFerryCrossing) {
      return { ok: false, reason: 'Travessia marítima já em curso.' };
    }
    if (!this.nearbyFerry || !this.nearbyFerry.readyToBoard) {
      return {
        ok: false,
        reason: this.nearbyFerry?.hint ?? 'Estacione o camião dentro do convés do ferry primeiro.',
      };
    }
    const info = this.getFerryRoutesForActiveTerminal(this.nearbyFerry.terminalId);
    const chosen = info?.routes.find((r) => r.route.id === routeId);
    if (!chosen) {
      return { ok: false, reason: 'Rota marítima indisponível a partir deste terminal.' };
    }
    if (!chosen.isSandbox && !chosen.canAfford) {
      return {
        ok: false,
        reason: `Saldo insuficiente: precisa de ${chosen.fareEur} € para o bilhete do ferry.`,
      };
    }
    if (!chosen.isSandbox && chosen.fareEur > 0) {
      const paid = this.reputationSystem.spendMoney(chosen.fareEur, 'ferry');
      if (!paid) {
        return { ok: false, reason: `Saldo insuficiente para o bilhete (${chosen.fareEur} €).` };
      }
    }
    this.reputationSystem.recordFerryCrossing();

    const originSpec = FERRY_TERMINAL_CATALOG[this.nearbyFerry.terminalId];
    this.activeFerryCrossing = {
      routeId: chosen.route.id,
      fromId: originSpec.id,
      fromName: originSpec.shortName,
      toId: chosen.destination.id,
      toName: chosen.destination.shortName,
      toBiomeLabel: chosen.destination.biomeLabel,
      distanceNm: chosen.route.distanceNm,
      crossingMinutes: chosen.route.crossingMinutes,
      fareEur: chosen.fareEur,
      destBerth: chosen.destBerth,
      elapsedMs: 0,
      durationMs: 2600,
      progress: 0,
      teleported: false,
    };

    // Freeze rig immediately for departure and sound ship's foghorn
    this.matter.body.setVelocity(this.truck.body, { x: 0, y: 0 });
    this.matter.body.setAngularVelocity(this.truck.body, 0);
    if (this.trailer) {
      this.matter.body.setVelocity(this.trailer.body, { x: 0, y: 0 });
      this.matter.body.setAngularVelocity(this.trailer.body, 0);
    }
    if (this.pupTrailer) {
      this.matter.body.setVelocity(this.pupTrailer.body, { x: 0, y: 0 });
      this.matter.body.setAngularVelocity(this.pupTrailer.body, 0);
    }
    this.audio.playFerryHorn();
    return { ok: true };
  }

  /** Advances the smooth Ro-Ro sea crossing sequence and places the rig cleanly on the destination deck. */
  private updateActiveFerryCrossing(delta: number): void {
    const c = this.activeFerryCrossing;
    if (!c) return;

    c.elapsedMs += Math.min(delta, 60);
    c.progress = Phaser.Math.Clamp(c.elapsedMs / c.durationMs, 0, 1);

    // Keep truck & trailers stationary during transit
    this.matter.body.setVelocity(this.truck.body, { x: 0, y: 0 });
    this.matter.body.setAngularVelocity(this.truck.body, 0);
    if (this.trailer) {
      this.matter.body.setVelocity(this.trailer.body, { x: 0, y: 0 });
      this.matter.body.setAngularVelocity(this.trailer.body, 0);
    }
    if (this.pupTrailer) {
      this.matter.body.setVelocity(this.pupTrailer.body, { x: 0, y: 0 });
      this.matter.body.setAngularVelocity(this.pupTrailer.body, 0);
    }

    if (!c.teleported && c.progress >= 0.5) {
      c.teleported = true;
      const leadOffset = this.trailer ? this.getSingleRigOffset(this.currentVehicleConfig) : 138;
      const pose = computeFerryDisembarkPose(c.destBerth, {
        hasTrailer: Boolean(this.trailer),
        hasPupTrailer: Boolean(this.pupTrailer),
        leadSpacingPx: leadOffset,
        pupSpacingPx: BITREM_PUP_OFFSET_PX,
      });

      this.truck.setPosition(pose.truckX, pose.truckY, pose.truckAngleRad);
      this.truck.setElevation(0, 0, false);
      this.truck.resetHazardState();
      this.prevTruckFrontPos = null;
      this.waterSubmergeTimerSec = 0;
      this.prevWaterState = 'none';
      if (this.trailer) {
        this.trailer.setPosition(pose.trailerX, pose.trailerY, pose.truckAngleRad);
        this.trailer.setElevation(0, 0, false);
      }
      if (this.pupTrailer) {
        this.pupTrailer.setPosition(pose.pupX, pose.pupY, pose.truckAngleRad);
        this.pupTrailer.setElevation(0, 0, false);
      }

      // Advance world clock & cool brakes/engine naturally during sea voyage
      this.timeOfDaySystem.advanceMinutes(c.crossingMinutes);
      this.truck.brakeHeat = Math.max(0, this.truck.brakeHeat - 0.65);
      this.truck.engineHeat = Math.max(0, this.truck.engineHeat - 0.55);
      this.resetCameraLookAhead();
      this.cameras.main.centerOn(pose.truckX, pose.truckY);
      this.world.updateActiveChunks(pose.truckX, pose.truckY, this.getCameraView(this.cameras.main));
      this.syncActiveTruckStateToFleet(true);
    }

    if (c.progress >= 1) {
      const destName = c.toName;
      const durText = formatCrossingDuration(c.crossingMinutes);
      const fareNote = c.fareEur > 0 ? ` · ${c.fareEur} €` : '';
      this.activeFerryCrossing = null;
      this.playAirBrakeHiss();
      this.setCouplingNotice(
        `Chegada ao ${destName} (${durText}${fareNote}) — acelere em frente para desembarcar`,
        'success',
        5500,
      );
    }
  }



  // ==========================================
  // VECTOR ROAD RENDERER (Phase 1)
  // ==========================================

  /** Surface fill / edge / centreline colours per road type */
  private static readonly ROAD_STYLE: Record<string, { fill: number; fillAlt: number; edge: number; dash: number | null }> = {
    asphalt:     { fill: 0x1e2634, fillAlt: 0x1e2634, edge: 0x3a4457, dash: 0xfacc15 },
    cobble:      { fill: 0x3d4350, fillAlt: 0x383e4a, edge: 0x262b34, dash: null },
    dirt:        { fill: 0x6b4f2e, fillAlt: 0x5d4527, edge: 0x4a361e, dash: null },
    snow:        { fill: 0xdbeafe, fillAlt: 0xe2e8f0, edge: 0x94a3b8, dash: 0x64748b },
    ice:         { fill: 0x93c5fd, fillAlt: 0xbae6fd, edge: 0x38bdf8, dash: 0xe0f2fe },
    desert_sand: { fill: 0xd4a36a, fillAlt: 0xc89254, edge: 0x9a6b38, dash: null },
  };

  private static readonly ROAD_DASH_LEN = 26;
  private static readonly ROAD_DASH_GAP = 22;

  /**
   * Live camera view derived from scroll/zoom. `cam.worldView` is only filled
   * during preRender, so reading it in update() before the first preRender
   * returns an empty rect — that poisoned the first static-object draw (empty
   * view → nothing drawn → `lastObjRender` recorded → no redraw until the
   * camera actually moved), which is why lamps only appeared after a zoom
   * or once the truck drove.
   */
  private getCameraView(cam: Phaser.Cameras.Scene2D.Camera): Phaser.Geom.Rectangle {
    return new Phaser.Geom.Rectangle(
      cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom),
      cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom),
      cam.width / cam.zoom,
      cam.height / cam.zoom,
    );
  }

  /** Diagnostic stats for chunked static rendering & seamless light pools (used by smoke tests). */
  public getStaticChunkStats(): StaticChunkStats | null {
    return this.staticWorldChunks?.getStats() ?? null;
  }

  public getLightPoolStats(): LightPoolStats | null {
    return this.worldLightPools?.getStats() ?? null;
  }

  public getShadowMode(): ShadowQualityMode {
    return this.lightOcclusionSystem?.getMode() ?? 'off';
  }

  public setShadowMode(mode: ShadowQualityMode): void {
    this.lightOcclusionSystem?.setMode(mode);
  }

  public getLightOcclusionStats(): LightOcclusionStats | null {
    return this.lightOcclusionSystem?.getStats() ?? null;
  }

  public getMinimapTrafficVehicles(): MinimapTrafficDot[] {
    return this.trafficSystem?.getMinimapVehicles() ?? [];
  }

  /**
   * Streams chunked GPU RenderTextures for all static ground layers (flats, ground
   * roads, roadFlats, solids) and keeps elevated bridges cached per `roadNetwork.version`.
   * Only falls back to direct roadGraphics drawing on extreme Editor whole-island zoom-outs.
   */
  private renderStaticWorldAndRoads(cam: Phaser.Cameras.Scene2D.Camera, view: Phaser.Geom.Rectangle) {
    // 1. Elevated viaducts & low ramp aprons: viewport-culled with generous 1200px margin
    //    so distant bridges don't re-tessellate ~10,600 Graphics commands on the CPU every frame!
    const bridgeCaches = this.roadNetwork.getBridgeCaches();
    const bTexRes = this.bridgeSurfaceChunks?.update(view, this.roadNetwork.version, bridgeCaches);
    const useShadowOnly = Boolean(bTexRes && bTexRes.active && !bTexRes.fallbackActive);

    const bMidX = view.x + view.width * 0.5;
    const bMidY = view.y + view.height * 0.5;
    const bHalfW = view.width * 0.5;
    const bHalfH = view.height * 0.5;
    const lastB = this.lastBridgeRender;
    const needsBridgeRebuild =
      this.bridgeRenderVersion !== this.roadNetwork.version ||
      this.lastBridgeShadowOnly !== useShadowOnly ||
      Number.isNaN(lastB.x) ||
      Math.abs(bMidX - lastB.x) > 420 ||
      Math.abs(bMidY - lastB.y) > 420 ||
      bHalfW > lastB.halfW + 320 ||
      bHalfH > lastB.halfH + 320;
    if (needsBridgeRebuild) {
      this.bridgeRenderVersion = this.roadNetwork.version;
      this.lastBridgeShadowOnly = useShadowOnly;
      this.lastBridgeRender = { x: bMidX, y: bMidY, halfW: bHalfW, halfH: bHalfH };
      this.rampBaseGraphics?.clear();
      this.bridgeShadowGraphics?.clear();
      this.bridgeRoadGraphics?.clear();
      const bMargin = 1200;
      const bMinX = view.x - bMargin;
      const bMinY = view.y - bMargin;
      const bMaxX = view.x + view.width + bMargin;
      const bMaxY = view.y + view.height + bMargin;
      for (const cache of bridgeCaches) {
        this.renderBridgeCache(cache, bMinX, bMinY, bMaxX, bMaxY, useShadowOnly);
      }
      this.rampBaseGraphics?.setVisible(!useShadowOnly && (this.rampBaseGraphics.commandBuffer.length ?? 0) > 0);
      this.bridgeShadowGraphics?.setVisible((this.bridgeShadowGraphics.commandBuffer.length ?? 0) > 0);
      this.bridgeRoadGraphics?.setVisible(!useShadowOnly && (this.bridgeRoadGraphics.commandBuffer.length ?? 0) > 0);
    }

    // 2. Chunked static world textures (flats + ground roads + roadFlats + solids)
    const res = this.staticWorldChunks?.update(
      view,
      this.roadNetwork.version,
      this.world.objects.version,
      {
        roadDirtyBounds: this.roadNetwork.lastEditBounds,
        maxVisibleRebakes: this.isEditorMode ? 6 : undefined,
      },
    );

    if (res && !res.fallbackActive) {
      // Clear fallback direct Graphics if we just left extreme Editor overview zoom-out
      if (this.roadGraphics && this.roadGraphics.commandBuffer.length > 0) {
        this.roadGraphics.clear();
        this.flatsGraphics?.clear();
        this.roadFlatsGraphics?.clear();
        this.solidsGraphics?.clear();
      }
      return;
    }

    // 3. Extreme Editor overview zoom-out fallback (>56 chunks visible): draw roads directly
    if (!this.roadGraphics) return;
    const moved =
      Math.abs(cam.scrollX - this.roadCamX) > 40 ||
      Math.abs(cam.scrollY - this.roadCamY) > 40 ||
      Math.abs(cam.zoom - this.roadCamZoom) > 0.01;
    if (!moved && this.roadRenderVersion === this.roadNetwork.version) return;
    this.roadCamX = cam.scrollX;
    this.roadCamY = cam.scrollY;
    this.roadCamZoom = cam.zoom;
    this.roadRenderVersion = this.roadNetwork.version;

    this.roadGraphics.clear();
    this.drawGroundRoadsInto(this.roadGraphics, view, 220);
  }

  /** Draws all layer-0 (ground) vector road ribbons intersecting `view + margin` into `g`.
   *  When `roadCtx` & `roadPatterns` are provided, asphalt, cobble and dirt carriageways are rasterized
   *  as seamless textured polygons (baked once per static chunk) while markings stay crisp on `g`. */
  private drawGroundRoadsInto(
    g: Phaser.GameObjects.Graphics,
    view: Phaser.Geom.Rectangle,
    margin = 220,
    roadCtx?: CanvasRenderingContext2D | null,
    roadPatterns?: RoadSurfacePatterns | null,
  ): boolean {
    const vx0 = view.x - margin, vy0 = view.y - margin;
    const vx1 = view.x + view.width + margin, vy1 = view.y + view.height + margin;
    let drewRoadTex = false;

    for (const road of this.roadNetwork.roads) {
      if ((road.layer ?? 0) > 0) continue; // elevated bridges render above ground vehicles
      // O(1) cached bounds reject
      const b = this.roadNetwork.getRoadBounds(road);
      if (b.maxX < vx0 || b.minX > vx1 || b.maxY < vy0 || b.minY > vy1) continue;

      const style = MainScene.ROAD_STYLE[road.surface] || MainScene.ROAD_STYLE.asphalt;
      const samples = this.roadNetwork.getRoadSamples(road, 26);
      if (samples.length === 0) continue;

      // 1. Carriageway ribbon (seamless textured polygon for asphalt/cobble/dirt chunks, vector fallback otherwise)
      const inView = (s: RoadSample) => s.x >= vx0 - 200 && s.x <= vx1 + 200 && s.y >= vy0 - 200 && s.y <= vy1 + 200;
      const surfacePattern = roadPatterns ? roadPatterns[road.surface] : null;
      if (roadCtx && surfacePattern) {
        if (this.fillTexturedRoadRibbon(roadCtx, surfacePattern, road.surface, samples, vx0, vy0, vx1, vy1)) {
          drewRoadTex = true;
        }
      } else {
        let altIdx = 0;
        for (let i = 0; i < samples.length - 1; i++) {
          const a = samples[i], bS = samples[i + 1];
          // Cusp guard: at near-reversals the perpendicular quad folds into a bowtie spike
          if (a.tx * bS.tx + a.ty * bS.ty < 0.2) { altIdx++; continue; }
          const mx = (a.x + bS.x) / 2, my = (a.y + bS.y) / 2;
          if (mx < vx0 || mx > vx1 || my < vy0 || my > vy1) { altIdx++; continue; }
          const fill = road.surface === 'asphalt' ? style.fill : (altIdx % 6 < 3 ? style.fill : style.fillAlt);
          this.fillRibbonQuad(g, a, bS, fill);
          altIdx++;
        }
      }

      // 2. Edge lines (skip on dirt & loose desert sand — unpaved roads have no painted markings)
      if (road.surface !== 'dirt' && road.surface !== 'desert_sand') {
        for (const side of [-1, 1]) {
          g.lineStyle(road.surface === 'ice' ? 4 : 3, style.edge, road.surface === 'ice' ? 0.92 : 0.85);
          let started = false;
          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            if (!inView(s)) {
              if (started) { g.strokePath(); started = false; }
              continue;
            }
            const off = s.w / 2 - 5;
            const px = s.x - s.ty * off * side;
            const py = s.y + s.tx * off * side;
            if (!started) {
              g.beginPath();
              g.moveTo(px, py);
              started = true;
            } else {
              g.lineTo(px, py);
            }
          }
          if (started) g.strokePath();
        }
      }

      // 2b. Arctic high-visibility orange snow poles along snow & glacial ice roads
      if (road.surface === 'snow' || road.surface === 'ice') {
        const POLE_STEP = 180;
        let poleAcc = 90;
        for (let i = 0; i < samples.length - 1; i++) {
          const a = samples[i], bS = samples[i + 1];
          const segLen = Math.hypot(bS.x - a.x, bS.y - a.y);
          if (segLen < 0.001) continue;
          poleAcc += segLen;
          if (poleAcc < POLE_STEP) continue;
          poleAcc = 0;
          if (!inView(a)) continue;
          for (const side of [-1, 1]) {
            const off = a.w / 2 + 8;
            const px = a.x - a.ty * off * side;
            const py = a.y + a.tx * off * side;
            g.fillStyle(0x0f172a, 0.55);
            g.fillCircle(px + 2, py + 2, 4.2);
            g.fillStyle(road.surface === 'ice' ? 0x38bdf8 : 0xf97316, 0.96);
            g.fillCircle(px, py, 3.8);
            g.fillStyle(0xf8fafc, 0.95);
            g.fillCircle(px, py, 1.5);
          }
        }
      }

      // 3. Centreline / multi-lane highway divider + dashed white lane markings / one-way chevrons
      const lanesPerDir = road.lanesPerDir ?? 1;
      if (lanesPerDir >= 2 && road.surface !== 'dirt' && road.surface !== 'desert_sand') {
        this.drawMultiLaneMarkings(g, samples, lanesPerDir, Boolean(road.oneWay), style.dash, vx0, vy0, vx1, vy1);
      } else if (road.oneWay) {
        this.drawDirectionChevrons(g, samples, vx0, vy0, vx1, vy1);
      } else if (style.dash !== null) {
        const ON = MainScene.ROAD_DASH_LEN, OFF = MainScene.ROAD_DASH_GAP, PERIOD = ON + OFF;
        g.lineStyle(5, style.dash, 0.9);
        let s = 0; // arc-length position along the whole centreline (deterministic across chunks)
        for (let i = 0; i < samples.length - 1; i++) {
          const a = samples[i], bS = samples[i + 1];
          const len = Math.hypot(bS.x - a.x, bS.y - a.y);
          if (len < 0.001) continue;
          if (a.tx * bS.tx + a.ty * bS.ty < 0.2) { s += len; continue; } // cusp guard
          let t = 0;
          while (t < len) {
            const phase = s % PERIOD;
            if (phase < ON) {
              const run = Math.min(len - t, ON - phase); // exact dash length
              const t1 = t + run;
              const mx = (a.x + bS.x) / 2, my = (a.y + bS.y) / 2;
              if (mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1) {
                g.beginPath();
                g.moveTo(Phaser.Math.Linear(a.x, bS.x, t / len), Phaser.Math.Linear(a.y, bS.y, t / len));
                g.lineTo(Phaser.Math.Linear(a.x, bS.x, t1 / len), Phaser.Math.Linear(a.y, bS.y, t1 / len));
                g.strokePath();
              }
              s += run; t = t1;
            } else {
              const run = Math.min(len - t, PERIOD - phase); // exact gap length
              s += run; t += run;
            }
          }
        }
      }

      // 4. Mountain uphill grade chevrons (subtle visual slope cue on sloped mountain roads)
      if (b.minX < 150 || b.minY < 150) {
        const CHEVRON_STEP = 280;
        let distAcc = 120;
        for (let i = 0; i < samples.length - 1; i++) {
          const a = samples[i], bS = samples[i + 1];
          const segLen = Math.hypot(bS.x - a.x, bS.y - a.y);
          if (segLen < 0.001) continue;
          distAcc += segLen;
          if (distAcc < CHEVRON_STEP) continue;
          distAcc = 0;
          if (a.x < vx0 || a.x > vx1 || a.y < vy0 || a.y > vy1) continue;
          const sl = this.world.terrain.slopeAt(a.x, a.y);
          if (sl.slopePercent < 4.0) continue;
          const dotUp = a.tx * sl.dhdx + a.ty * sl.dhdy;
          if (Math.abs(dotUp) < 0.0015) continue;
          const dir = dotUp > 0 ? 1 : -1;
          const ux = a.tx * dir;
          const uy = a.ty * dir;
          const nx = -uy;
          const ny = ux;
          const halfSpan = Math.min(20, a.w * 0.22);
          const back = 13;
          g.lineStyle(3, 0xfef08a, 0.26);
          for (const shift of [-7, 7]) {
            const cx = a.x + ux * shift;
            const cy = a.y + uy * shift;
            g.beginPath();
            g.moveTo(cx - ux * back + nx * halfSpan, cy - uy * back + ny * halfSpan);
            g.lineTo(cx, cy);
            g.lineTo(cx - ux * back - nx * halfSpan, cy - uy * back - ny * halfSpan);
            g.strokePath();
          }
        }
      }

      // 5. Protective metallic road guardrails (curves / shoulders — baked cleanly into static chunks)
      const guardrailRuns = this.roadNetwork.getRoadGuardrailRuns(road.id);
      if (guardrailRuns.length > 0) {
        const strokeRun = (
          pts: Array<{ x: number; y: number; tx: number; ty: number }>,
          lineW: number,
          color: number,
          alpha: number,
          ox = 0,
          oy = 0,
        ) => {
          g.lineStyle(lineW, color, alpha);
          let drawing = false;
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const vis = p.x >= vx0 - 120 && p.x <= vx1 + 120 && p.y >= vy0 - 120 && p.y <= vy1 + 120;
            if (!vis) {
              if (drawing) { g.strokePath(); drawing = false; }
              continue;
            }
            if (!drawing) {
              g.beginPath();
              g.moveTo(p.x + ox, p.y + oy);
              drawing = true;
            } else {
              g.lineTo(p.x + ox, p.y + oy);
            }
          }
          if (drawing) g.strokePath();
        };

        for (const run of guardrailRuns) {
          const pts = run.points;
          if (pts.length < 2) continue;

          // Drop shadow beside the road shoulder
          strokeRun(pts, 9, 0x050810, 0.34, 2.5, 3);

          // Steel support posts every ~32px (drawn slightly outboard of the W-beam)
          let postAcc = 12;
          g.fillStyle(0x334155, 0.96);
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i], bS = pts[i + 1];
            const segLen = Math.hypot(bS.x - a.x, bS.y - a.y);
            if (segLen < 0.001) continue;
            let d = 0;
            while (d < segLen) {
              const step = Math.min(segLen - d, 32 - postAcc);
              d += step;
              postAcc += step;
              if (postAcc >= 31.99) {
                postAcc = 0;
                const u = d / segLen;
                const px = a.x + (bS.x - a.x) * u;
                const py = a.y + (bS.y - a.y) * u;
                if (px >= vx0 - 40 && px <= vx1 + 40 && py >= vy0 - 40 && py <= vy1 + 40) {
                  const nx = -a.ty * run.side;
                  const ny = a.tx * run.side;
                  g.fillCircle(px + nx * 2.5, py + ny * 2.5, 3.2);
                }
              }
            }
          }

          // Galvanized W-beam rail: outer dark steel casing + bright silver beam + ridge highlight
          strokeRun(pts, 7.5, 0x1e293b, 0.96);
          strokeRun(pts, 4.4, 0x94a3b8, 0.98);
          strokeRun(pts, 1.5, 0xe2e8f0, 0.9);

          // Flared terminal end-caps at the start and end of the run
          const pStart = pts[0];
          const pEnd = pts[pts.length - 1];
          for (const [ep, dir] of [[pStart, -1], [pEnd, 1]] as const) {
            if (ep.x >= vx0 - 40 && ep.x <= vx1 + 40 && ep.y >= vy0 - 40 && ep.y <= vy1 + 40) {
              const nx = -ep.ty * run.side;
              const ny = ep.tx * run.side;
              const ex = ep.x + ep.tx * dir * 8 + nx * 4;
              const ey = ep.y + ep.ty * dir * 8 + ny * 4;
              g.lineStyle(5.5, 0x1e293b, 0.96);
              g.lineBetween(ep.x, ep.y, ex, ey);
              g.lineStyle(2.8, 0xcbd5e1, 0.95);
              g.lineBetween(ep.x, ep.y, ex, ey);
              g.fillStyle(0xf59e0b, 0.95);
              g.fillCircle(ex, ey, 2.4);
            }
          }

          // Cat's-eye road delineator reflectors every ~64px
          let refAcc = 24;
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i], bS = pts[i + 1];
            const segLen = Math.hypot(bS.x - a.x, bS.y - a.y);
            if (segLen < 0.001) continue;
            let d = 0;
            while (d < segLen) {
              const step = Math.min(segLen - d, 64 - refAcc);
              d += step;
              refAcc += step;
              if (refAcc >= 63.99) {
                refAcc = 0;
                const u = d / segLen;
                const px = a.x + (bS.x - a.x) * u;
                const py = a.y + (bS.y - a.y) * u;
                if (px >= vx0 - 40 && px <= vx1 + 40 && py >= vy0 - 40 && py <= vy1 + 40) {
                  g.fillStyle(0x0f172a, 0.9);
                  g.fillCircle(px, py, 2.7);
                  g.fillStyle(run.side === -1 ? 0xfbbf24 : 0xf8fafc, 0.98);
                  g.fillCircle(px, py, 1.8);
                }
              }
            }
          }
        }
      }
    }
    return drewRoadTex;
  }

  /**
   * Traces contiguous non-cusp runs of a road as single Canvas2D polygons filled
   * with the world-aligned seamless surface pattern (`road_asphalt`, `road_cobble`, or `road_dirt`)
   * plus a calibrated tonal glaze and lateral-only shoulder/curb definition.
   * Drawing contiguous polygons eliminates anti-aliasing hairlines between adjacent segments.
   */
  private fillTexturedRoadRibbon(
    ctx: CanvasRenderingContext2D,
    pattern: CanvasPattern,
    surface: RoadSurface,
    samples: RoadSample[],
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
  ): boolean {
    let drewAny = false;
    let runStart = -1;

    const glaze =
      surface === 'cobble'
        ? 'rgba(18, 21, 28, 0.24)'
        : surface === 'dirt'
        ? 'rgba(38, 24, 12, 0.14)'
        : surface === 'snow'
        ? 'rgba(226, 238, 250, 0.14)'
        : surface === 'ice'
        ? 'rgba(125, 211, 252, 0.24)'
        : surface === 'desert_sand'
        ? 'rgba(161, 98, 28, 0.16)'
        : 'rgba(13, 18, 26, 0.34)';
    const edgeColor =
      surface === 'cobble'
        ? 'rgba(24, 28, 36, 0.65)'
        : surface === 'dirt'
        ? 'rgba(42, 28, 16, 0.45)'
        : surface === 'snow'
        ? 'rgba(148, 163, 184, 0.55)'
        : surface === 'ice'
        ? 'rgba(56, 189, 248, 0.78)'
        : surface === 'desert_sand'
        ? 'rgba(146, 86, 36, 0.46)'
        : 'rgba(10, 14, 22, 0.55)';
    const edgeWidth =
      surface === 'dirt' || surface === 'desert_sand'
        ? 3
        : surface === 'cobble' || surface === 'ice'
        ? 2.8
        : 2;

    const flushRun = (startIdx: number, endIdx: number) => {
      if (endIdx <= startIdx) return;
      ctx.beginPath();
      for (let k = startIdx; k <= endIdx; k++) {
        const s = samples[k];
        const nx = -s.ty * (s.w / 2);
        const ny = s.tx * (s.w / 2);
        if (k === startIdx) ctx.moveTo(s.x + nx, s.y + ny);
        else ctx.lineTo(s.x + nx, s.y + ny);
      }
      for (let k = endIdx; k >= startIdx; k--) {
        const s = samples[k];
        const nx = -s.ty * (s.w / 2);
        const ny = s.tx * (s.w / 2);
        ctx.lineTo(s.x - nx, s.y - ny);
      }
      ctx.closePath();

      // 1. Seamless road surface texture
      ctx.fillStyle = pattern;
      ctx.fill();

      // 2. Calibrated tonal glaze so lane markings & vehicles pop cleanly
      ctx.fillStyle = glaze;
      ctx.fill();

      // 3. Curb/shoulder edge definition ONLY along the two lateral edges (never across start/end caps at intersections)
      ctx.strokeStyle = edgeColor;
      ctx.lineWidth = edgeWidth;
      for (const side of [1, -1]) {
        ctx.beginPath();
        for (let k = startIdx; k <= endIdx; k++) {
          const s = samples[k];
          const nx = -s.ty * (s.w / 2) * side;
          const ny = s.tx * (s.w / 2) * side;
          if (k === startIdx) ctx.moveTo(s.x + nx, s.y + ny);
          else ctx.lineTo(s.x + nx, s.y + ny);
        }
        ctx.stroke();
      }

      drewAny = true;
    };

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const bS = samples[i + 1];
      const cusp = a.tx * bS.tx + a.ty * bS.ty < 0.2;
      const mx = (a.x + bS.x) * 0.5;
      const my = (a.y + bS.y) * 0.5;
      const visible = !cusp && mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1;

      if (visible) {
        if (runStart < 0) runStart = i;
      } else if (runStart >= 0) {
        flushRun(runStart, i);
        runStart = -1;
      }
    }
    if (runStart >= 0) {
      flushRun(runStart, samples.length - 1);
    }

    return drewAny;
  }

  /** Syncs static Matter rectangles for ramp retaining walls & elevated deck guardrails. */
  private syncBridgeBarriers() {
    if (this.bridgeBarrierVersion === this.roadNetwork.version) return;
    this.bridgeBarrierVersion = this.roadNetwork.version;

    for (const b of this.bridgeBarrierBodies) {
      this.matter.world.remove(b);
    }
    this.bridgeBarrierBodies = [];

    for (const seg of this.roadNetwork.getBridgeBarriers()) {
      const isRamp = seg.kind === 'ramp_wall';
      const body = this.matter.add.rectangle(seg.x, seg.y, seg.length, seg.thickness, {
        isStatic: true,
        angle: seg.angle,
        label: isRamp ? 'bridge_ramp_wall' : 'bridge_deck_rail',
        friction: 0.25,
        restitution: 0.05,
        collisionFilter: {
          category: isRamp ? COLLISION_CAT.RAMP_WALL : COLLISION_CAT.BRIDGE_RAIL,
          mask: isRamp ? COLLISION_MASK.RAMP_WALL : COLLISION_MASK.BRIDGE_RAIL,
        },
      });
      this.bridgeBarrierBodies.push(body);
    }

    // Ground-level protective road guardrails (collide with ground layer 0 only; low friction so skidding trucks glide safely)
    for (const seg of this.roadNetwork.getRoadGuardrails()) {
      const body = this.matter.add.rectangle(seg.x, seg.y, seg.length, seg.thickness, {
        isStatic: true,
        angle: seg.angle,
        label: 'road_guardrail',
        friction: 0.16,
        restitution: 0.06,
        collisionFilter: {
          category: COLLISION_CAT.GROUND_OBS,
          mask: COLLISION_MASK.GROUND_OBS,
        },
      });
      this.bridgeBarrierBodies.push(body);
    }
  }

  /** Draws one elevated viaduct (drop shadow + carriageway + markings + ramp walls + deck guardrails). */
  private renderBridgeCache(
    cache: BridgeRoadCache,
    vx0: number, vy0: number, vx1: number, vy1: number,
    shadowOnly: boolean = false,
  ) {
    const sg = this.bridgeShadowGraphics;
    const bg = this.bridgeRoadGraphics;
    if (!bg) return;
    const rg = this.rampBaseGraphics ?? bg;
    const RAMP_PORTAL_Z = 0.28;

    const { road, samples, totalLen } = cache;
    if (samples.length < 2) return;
    const style = MainScene.ROAD_STYLE[road.surface] || MainScene.ROAD_STYLE.asphalt;
    const inView = (s: RoadSample) => s.x >= vx0 - 200 && s.x <= vx1 + 200 && s.y >= vy0 - 200 && s.y <= vy1 + 200;

    // 1. Drop shadow under elevated spans (z >= 0.28 so ramp portal aprons don't cast overhead shadows)
    if (sg) {
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i], b = samples[i + 1];
        if (a.tx * b.tx + a.ty * b.ty < 0.2) continue;
        const zAvg = (a.z + b.z) * 0.5;
        if (zAvg < RAMP_PORTAL_Z) continue;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (mx < vx0 || mx > vx1 || my < vy0 || my > vy1) continue;
        const oxA = 14 * a.z, oyA = 18 * a.z;
        const oxB = 14 * b.z, oyB = 18 * b.z;
        const anx = -a.ty * (a.w / 2 + 6), any = a.tx * (a.w / 2 + 6);
        const bnx = -b.ty * (b.w / 2 + 6), bny = b.tx * (b.w / 2 + 6);
        sg.fillStyle(0x04070d, 0.42 * zAvg);
        sg.beginPath();
        sg.moveTo(a.x + oxA + anx, a.y + oyA + any);
        sg.lineTo(b.x + oxB + bnx, b.y + oyB + bny);
        sg.lineTo(b.x + oxB - bnx, b.y + oyB - bny);
        sg.lineTo(a.x + oxA - anx, a.y + oyA - any);
        sg.closePath();
        sg.fillPath();
      }
    }

    if (shadowOnly) return;

    // 2. Carriageway ribbon (low ramp portal apron z < 0.28 at depth 2.6, elevated span z >= 0.28 at depth 16)
    let altIdx = 0;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], b = samples[i + 1];
      if (a.tx * b.tx + a.ty * b.ty < 0.2) { altIdx++; continue; }
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (mx < vx0 || mx > vx1 || my < vy0 || my > vy1) { altIdx++; continue; }
      const fill = road.surface === 'asphalt' ? style.fill : (altIdx % 6 < 3 ? style.fill : style.fillAlt);
      const zAvg = (a.z + b.z) * 0.5;
      this.fillRibbonQuad(zAvg < RAMP_PORTAL_Z ? rg : bg, a, b, fill);
      altIdx++;
    }

    // 3. Road edge lines (split cleanly at z = 0.28)
    if (road.surface !== 'dirt') {
      const edgeTargets = rg === bg ? [bg] : [rg, bg];
      for (const target of edgeTargets) {
        const isLow = rg !== bg && target === rg;
        target.lineStyle(3, style.edge, 0.85);
        for (const side of [-1, 1]) {
          let drawing = false;
          for (let i = 0; i < samples.length - 1; i++) {
            const a = samples[i], b = samples[i + 1];
            if (a.tx * b.tx + a.ty * b.ty < 0.2) {
              if (drawing) { target.strokePath(); drawing = false; }
              continue;
            }
            const zMid = (a.z + b.z) * 0.5;
            const match = rg === bg ? true : (isLow ? zMid < RAMP_PORTAL_Z : zMid >= RAMP_PORTAL_Z);
            if (!match || (!inView(a) && !inView(b))) {
              if (drawing) { target.strokePath(); drawing = false; }
              continue;
            }
            const offA = a.w / 2 - 5;
            const offB = b.w / 2 - 5;
            const ax = a.x - a.ty * offA * side, ay = a.y + a.tx * offA * side;
            const bx = b.x - b.ty * offB * side, by = b.y + b.tx * offB * side;
            if (!drawing) {
              target.beginPath();
              target.moveTo(ax, ay);
              drawing = true;
            }
            target.lineTo(bx, by);
          }
          if (drawing) target.strokePath();
        }
      }
    }

    // 4. Centreline / highway lanes or one-way chevrons
    const lanesPerDir = road.lanesPerDir ?? 1;
    if (lanesPerDir >= 2 && road.surface !== 'dirt' && road.surface !== 'desert_sand') {
      this.drawMultiLaneMarkings(
        bg,
        samples,
        lanesPerDir,
        Boolean(road.oneWay),
        style.dash,
        vx0, vy0, vx1, vy1,
        rg !== bg ? rg : undefined,
        RAMP_PORTAL_Z,
      );
    } else if (road.oneWay) {
      this.drawDirectionChevrons(bg, samples, vx0, vy0, vx1, vy1, rg !== bg ? rg : undefined, RAMP_PORTAL_Z);
    } else if (style.dash !== null) {
      const ON = MainScene.ROAD_DASH_LEN, OFF = MainScene.ROAD_DASH_GAP, PERIOD = ON + OFF;
      bg.lineStyle(5, style.dash, 0.9);
      if (rg !== bg) rg.lineStyle(5, style.dash, 0.9);
      let s = 0;
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i], b = samples[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.001) continue;
        if (a.tx * b.tx + a.ty * b.ty < 0.2) { s += len; continue; }
        let t = 0;
        while (t < len) {
          const phase = s % PERIOD;
          if (phase < ON) {
            const run = Math.min(len - t, ON - phase);
            const t1 = t + run;
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            if (mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1) {
              const zMid = Phaser.Math.Linear(a.z, b.z, (t + t1) / (2 * len));
              const target = zMid < RAMP_PORTAL_Z ? rg : bg;
              target.beginPath();
              target.moveTo(Phaser.Math.Linear(a.x, b.x, t / len), Phaser.Math.Linear(a.y, b.y, t / len));
              target.lineTo(Phaser.Math.Linear(a.x, b.x, t1 / len), Phaser.Math.Linear(a.y, b.y, t1 / len));
              target.strokePath();
            }
            s += run; t = t1;
          } else {
            const run = Math.min(len - t, PERIOD - phase);
            s += run; t += run;
          }
        }
      }
    }

    // 5. Ramp uphill slope chevrons (subtle shoulder markers showing incline)
    if (!road.closed) {
      bg.lineStyle(2.5, 0x94a3b8, 0.35);
      if (rg !== bg) rg.lineStyle(2.5, 0x94a3b8, 0.35);
      for (let i = 1; i < samples.length - 1; i += 3) {
        const s = samples[i];
        if (s.z < 0.08 || s.z >= 0.92 || !inView(s)) continue;
        const target = s.z < RAMP_PORTAL_Z ? rg : bg;
        const dirSign = s.s < totalLen * 0.5 ? 1 : -1; // point uphill toward deck
        const ux = s.tx * dirSign, uy = s.ty * dirSign;
        const nx = -uy, ny = ux;
        for (const side of [-1, 1]) {
          const off = Math.max(10, s.w / 2 - 14);
          const cx = s.x - s.ty * off * side;
          const cy = s.y + s.tx * off * side;
          target.beginPath();
          target.moveTo(cx - ux * 5 + nx * 6, cy - uy * 5 + ny * 6);
          target.lineTo(cx + ux * 5, cy + uy * 5);
          target.lineTo(cx - ux * 5 - nx * 6, cy - uy * 5 - ny * 6);
          target.strokePath();
        }
      }
    }

    // 6. Ramp retaining walls & deck guardrails (matching physical portal clearances)
    let startClear = 12;
    let endClear = 12;
    if (!road.closed) {
      const p0 = samples[0], pLast = samples[samples.length - 1];
      for (const n of IntersectionSystem.getInstance().nodes) {
        if (n.layer !== 0) continue;
        const maxW = n.arms.reduce((m, arm) => Math.max(m, arm.width), 0);
        if (Phaser.Math.Distance.Between(p0.x, p0.y, n.x, n.y) < maxW / 2 + 45) {
          startClear = Math.max(startClear, maxW / 2 + 10);
        }
        if (Phaser.Math.Distance.Between(pLast.x, pLast.y, n.x, n.y) < maxW / 2 + 45) {
          endClear = Math.max(endClear, maxW / 2 + 10);
        }
      }
    }

    const strokeSideBarriers = (kind: 'ramp_wall' | 'deck_rail', lineW: number, color: number, alpha: number) => {
      const targets = kind === 'ramp_wall' && rg !== bg ? [rg, bg] : [bg];
      for (const target of targets) {
        const isLow = rg !== bg && target === rg;
        target.lineStyle(lineW, color, alpha);
        for (const side of [-1, 1]) {
          let drawing = false;
          for (let i = 0; i < samples.length - 1; i++) {
            const a = samples[i], b = samples[i + 1];
            if (a.tx * b.tx + a.ty * b.ty < 0.2) {
              if (drawing) { target.strokePath(); drawing = false; }
              continue;
            }
            const sMid = (a.s + b.s) * 0.5;
            const zMid = (a.z + b.z) * 0.5;
            const heightMatch = kind === 'deck_rail'
              ? zMid >= 0.94
              : (rg === bg ? zMid < 0.94 : (isLow ? zMid < RAMP_PORTAL_Z : zMid >= RAMP_PORTAL_Z && zMid < 0.94));
            const active =
              zMid >= 0.05 &&
              (road.closed || (sMid >= startClear && sMid <= totalLen - endClear)) &&
              heightMatch &&
              (inView(a) || inView(b));

            if (!active) {
              if (drawing) { target.strokePath(); drawing = false; }
              continue;
            }
            const offA = a.w / 2 + 5;
            const offB = b.w / 2 + 5;
            const ax = a.x - a.ty * offA * side, ay = a.y + a.tx * offA * side;
            const bx = b.x - b.ty * offB * side, by = b.y + b.tx * offB * side;
            if (!drawing) {
              target.beginPath();
              target.moveTo(ax, ay);
              drawing = true;
            }
            target.lineTo(bx, by);
          }
          if (drawing) target.strokePath();
        }
      }
    };

    // Concrete ramp retaining walls + coping
    strokeSideBarriers('ramp_wall', 8, 0x334155, 0.95);
    strokeSideBarriers('ramp_wall', 3, 0x64748b, 0.95);
    // Elevated deck outer kerb + bright metallic guardrail
    strokeSideBarriers('deck_rail', 9, 0x1e293b, 0.96);
    strokeSideBarriers('deck_rail', 4, 0x94a3b8, 0.98);
  }

  /** Draws a highlight ring around the gas pump or garage repair bay when the truck is
   *  within range, or actively refuelling/repairing. */
  private renderPumps() {
    const g = this.pumpGraphics;
    if (!g) return;
    if (this.isEditorMode || !this.truck) {
      if (this.pumpGraphicsDirty) {
        g.clear();
        this.pumpGraphicsDirty = false;
      }
      return;
    }

    const cam = this.cameras.main;
    const view = cam.worldView;
    const M = 160;

    const tx = this.truck.body.position.x;
    const ty = this.truck.body.position.y;
    let cleared = false;

    const ensureCleared = () => {
      if (!cleared) {
        g.clear();
        cleared = true;
        this.pumpGraphicsDirty = true;
      }
    };

    const drawPump = (x: number, y: number, mode: 'near' | 'active') => {
      // Cull to viewport
      if (x + 80 < view.x - M || x - 80 > view.x + view.width + M ||
          y + 80 < view.y - M || y - 80 > view.y + view.height + M) return;

      ensureCleared();
      const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
      const isActive = mode === 'active';
      const ringR = isActive ? 40 + pulse * 10 : 36 + pulse * 6;

      // Outer pulsing ring — clearly indicates "interactive zone"
      g.lineStyle(isActive ? 5 : 3, isActive ? 0x22c55e : 0x10b981, isActive ? 1 : 0.7);
      g.beginPath();
      g.arc(x, y, ringR, 0, Math.PI * 2);
      g.strokePath();

      // Inner fill
      g.fillStyle(isActive ? 0x22c55e : 0x10b981, isActive ? 0.3 : 0.15);
      g.beginPath();
      g.arc(x, y, ringR * 0.45, 0, Math.PI * 2);
      g.fillPath();

      // Drop marker at top
      g.fillStyle(isActive ? 0x22c55e : 0x10b981, 1);
      g.beginPath();
      g.arc(x, y - ringR - 8, 5, 0, Math.PI * 2);
      g.fillPath();

      // When nearby: a secondary larger ring as a "tap here" hint
      if (!isActive) {
        g.lineStyle(1, 0x10b981, 0.35);
        g.beginPath();
        g.arc(x, y, ringR + 12, 0, Math.PI * 2);
        g.strokePath();
      }
    };

    for (const o of this.world.objects.gasPumps) {
      const dist = Phaser.Math.Distance.Between(tx, ty, o.x, o.y);

      if (this.refuellingPump && this.refuellingPump.x === o.x && this.refuellingPump.y === o.y) {
        // Actively refuelling this pump — always show
        drawPump(o.x, o.y, 'active');
      } else if (dist <= 110) {
        // Within refuel range — show the "near" highlight
        drawPump(o.x, o.y, 'near');
      }
    }

    // Garage repair bay active & proximity highlight (static bay outline lives in cached solidsGraphics)
    if (this.truck.layer === 0 || this.repairingBay !== null) {
      const hasRepairableDamage =
        this.truck.health < 100 ||
        (this.trailer ? this.trailer.trailerHealth < 100 : false) ||
        (this.pupTrailer ? this.pupTrailer.trailerHealth < 100 : false);

      for (const bay of this.world.repairBays) {
        if (bay.x + 140 < view.x - M || bay.x - 140 > view.x + view.width + M ||
            bay.y + 140 < view.y - M || bay.y - 140 > view.y + view.height + M) continue;

        const isActive =
          this.repairingBay !== null &&
          Math.abs(this.repairingBay.x - bay.x) < 2 &&
          Math.abs(this.repairingBay.y - bay.y) < 2;
        const dist = Phaser.Math.Distance.Between(tx, ty, bay.x, bay.y);
        const isNear = this.truck.layer === 0 && dist <= 160;
        if (!isActive && !isNear) continue;

        ensureCleared();
        const hw = bay.width / 2;
        const hh = bay.height / 2;
        const c = Math.cos(bay.angle);
        const s = Math.sin(bay.angle);
        const toW = (lx: number, ly: number) => ({ x: bay.x + lx * c - ly * s, y: bay.y + lx * s + ly * c });
        const corners = [toW(-hw, -hh), toW(hw, -hh), toW(hw, hh), toW(-hw, hh)];
        const bayCol = isActive ? 0x22c55e : hasRepairableDamage ? 0xf59e0b : 0x38bdf8;
        const bayAlpha = isActive ? 0.95 : 0.72;

        g.lineStyle(3, bayCol, bayAlpha);
        g.beginPath();
        g.moveTo(corners[0].x, corners[0].y);
        g.lineTo(corners[1].x, corners[1].y);
        g.lineTo(corners[2].x, corners[2].y);
        g.lineTo(corners[3].x, corners[3].y);
        g.closePath();
        g.strokePath();

        const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
        const ringR = isActive ? 42 + pulse * 10 : 34 + pulse * 6;
        g.lineStyle(isActive ? 4.5 : 2.5, bayCol, isActive ? 0.95 : 0.75);
        g.beginPath();
        g.arc(bay.x, bay.y, ringR, 0, Math.PI * 2);
        g.strokePath();
      }
    }

    // Driving School reception bay highlight (always softly pulses when visible, brightens within interaction range)
    if (this.truck.layer === 0) {
      for (const school of this.world.drivingSchoolZones) {
        if (school.x + 200 < view.x - M || school.x - 200 > view.x + view.width + M ||
            school.y + 200 < view.y - M || school.y - 200 > view.y + view.height + M) continue;
        const isNear = this.isPointInZoneBay(tx, ty, school);
        ensureCleared();
        const hw = school.width / 2;
        const hh = school.height / 2;
        const c = Math.cos(school.angle);
        const s = Math.sin(school.angle);
        const toW = (lx: number, ly: number) => ({ x: school.x + lx * c - ly * s, y: school.y + lx * s + ly * c });
        const corners = [toW(-hw, -hh), toW(hw, -hh), toW(hw, hh), toW(-hw, hh)];
        const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
        const col = isNear ? 0x22d3ee : 0xfacc15;
        const alpha = isNear ? 0.8 + pulse * 0.2 : 0.45 + pulse * 0.2;

        g.lineStyle(isNear ? 3.5 : 2, col, alpha);
        g.beginPath();
        g.moveTo(corners[0].x, corners[0].y);
        g.lineTo(corners[1].x, corners[1].y);
        g.lineTo(corners[2].x, corners[2].y);
        g.lineTo(corners[3].x, corners[3].y);
        g.closePath();
        g.strokePath();

        const ringR = isNear ? 36 + pulse * 8 : 26 + pulse * 4;
        g.lineStyle(isNear ? 3 : 2, col, isNear ? 0.9 : 0.55);
        g.beginPath();
        g.arc(school.x, school.y, ringR, 0, Math.PI * 2);
        g.strokePath();
      }

      // HUB Dispatch HQ reception bay highlights (tinted by each HUB's color)
      for (const hq of this.world.hubDispatchZones) {
        if (hq.x + 220 < view.x - M || hq.x - 220 > view.x + view.width + M ||
            hq.y + 220 < view.y - M || hq.y - 220 > view.y + view.height + M) continue;
        const isNear = this.isPointInZoneBay(tx, ty, hq);
        ensureCleared();
        const hw = hq.width / 2;
        const hh = hq.height / 2;
        const c = Math.cos(hq.angle);
        const s = Math.sin(hq.angle);
        const toW = (lx: number, ly: number) => ({ x: hq.x + lx * c - ly * s, y: hq.y + lx * s + ly * c });
        const corners = [toW(-hw, -hh), toW(hw, -hh), toW(hw, hh), toW(-hw, hh)];
        const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
        const col = isNear ? 0xffffff : hq.hubColorHex;
        const alpha = isNear ? 0.85 + pulse * 0.15 : 0.45 + pulse * 0.22;

        g.lineStyle(isNear ? 3.5 : 2, col, alpha);
        g.beginPath();
        g.moveTo(corners[0].x, corners[0].y);
        g.lineTo(corners[1].x, corners[1].y);
        g.lineTo(corners[2].x, corners[2].y);
        g.lineTo(corners[3].x, corners[3].y);
        g.closePath();
        g.strokePath();

        const ringR = isNear ? 36 + pulse * 8 : 26 + pulse * 4;
        g.lineStyle(isNear ? 3 : 2, hq.hubColorHex, isNear ? 0.95 : 0.55);
        g.beginPath();
        g.arc(hq.x, hq.y, ringR, 0, Math.PI * 2);
        g.strokePath();
      }

      // Truck Dealership ("Stand") reception bay highlights
      for (const stand of this.world.dealershipZones) {
        if (stand.x + 240 < view.x - M || stand.x - 240 > view.x + view.width + M ||
            stand.y + 240 < view.y - M || stand.y - 240 > view.y + view.height + M) continue;
        const isNear = this.isPointInZoneBay(tx, ty, stand);
        ensureCleared();
        const hw = stand.width / 2;
        const hh = stand.height / 2;
        const c = Math.cos(stand.angle);
        const s = Math.sin(stand.angle);
        const toW = (lx: number, ly: number) => ({ x: stand.x + lx * c - ly * s, y: stand.y + lx * s + ly * c });
        const corners = [toW(-hw, -hh), toW(hw, -hh), toW(hw, hh), toW(-hw, hh)];
        const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
        const col = isNear ? 0xffffff : stand.accentHex;
        const alpha = isNear ? 0.88 + pulse * 0.12 : 0.48 + pulse * 0.24;

        g.lineStyle(isNear ? 3.5 : 2, col, alpha);
        g.beginPath();
        g.moveTo(corners[0].x, corners[0].y);
        g.lineTo(corners[1].x, corners[1].y);
        g.lineTo(corners[2].x, corners[2].y);
        g.lineTo(corners[3].x, corners[3].y);
        g.closePath();
        g.strokePath();

        const ringR = isNear ? 36 + pulse * 8 : 26 + pulse * 4;
        g.lineStyle(isNear ? 3 : 2, stand.accentHex, isNear ? 0.95 : 0.6);
        g.beginPath();
        g.arc(stand.x, stand.y, ringR, 0, Math.PI * 2);
        g.strokePath();
      }

      // Player Base Gate & Dispatch Office zone highlights
      const baseGeom = this.baseSystem.getWorldGeometry();
      const baseState = this.baseSystem.getBaseState();
      const company = this.baseSystem.getCompanyProfile();
      const accentNum = Number.parseInt(company.accentColor.replace('#', ''), 16) || 0x38bdf8;
      const drawBaseZoneHighlight = (
        zone: { x: number; y: number; w: number; h: number; angle: number },
        isNear: boolean,
        baseHex: number,
      ) => {
        if (
          zone.x + 240 < view.x - M ||
          zone.x - 240 > view.x + view.width + M ||
          zone.y + 240 < view.y - M ||
          zone.y - 240 > view.y + view.height + M
        ) {
          return;
        }
        ensureCleared();
        const hw = zone.w * 0.5;
        const hh = zone.h * 0.5;
        const c = Math.cos(zone.angle);
        const s = Math.sin(zone.angle);
        const toW = (lx: number, ly: number) => ({
          x: zone.x + lx * c - ly * s,
          y: zone.y + lx * s + ly * c,
        });
        const corners = [toW(-hw, -hh), toW(hw, -hh), toW(hw, hh), toW(-hw, hh)];
        const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
        const col = isNear ? 0xffffff : baseHex;
        const alpha = isNear ? 0.88 + pulse * 0.12 : 0.45 + pulse * 0.2;
        g.lineStyle(isNear ? 3.5 : 2, col, alpha);
        g.beginPath();
        g.moveTo(corners[0].x, corners[0].y);
        g.lineTo(corners[1].x, corners[1].y);
        g.lineTo(corners[2].x, corners[2].y);
        g.lineTo(corners[3].x, corners[3].y);
        g.closePath();
        g.strokePath();
      };
      drawBaseZoneHighlight(
        baseGeom.gateZone,
        Boolean(this.nearbyBaseGate),
        baseState.owned ? accentNum : 0xfbbf24,
      );
      if (baseGeom.dispatchZone && this.baseSystem.canStartMissionsFromBase()) {
        drawBaseZoneHighlight(baseGeom.dispatchZone, Boolean(this.nearbyBaseDispatch), 0x22d3ee);
      }

      // Ro-Ro Ferry car-deck boarding zone highlights & readiness feedback
      for (const berth of this.world.ferryBerths) {
        if (berth.x + 440 < view.x - M || berth.x - 440 > view.x + view.width + M ||
            berth.y + 440 < view.y - M || berth.y - 440 > view.y + view.height + M) continue;
        ensureCleared();
        const isCurrent = this.nearbyFerry?.terminalId === berth.terminalId;
        const isReady = Boolean(isCurrent && this.nearbyFerry?.readyToBoard);
        const rad = (berth.angleDeg * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const toW = (lx: number, ly: number) => ({ x: berth.x + lx * c - ly * s, y: berth.y + lx * s + ly * c });
        const minX = -berth.w * 0.46;
        const maxX = berth.w * 0.34;
        const halfY = berth.h * 0.34;
        const corners = [toW(minX, -halfY), toW(maxX, -halfY), toW(maxX, halfY), toW(minX, halfY)];
        const pulse = Math.sin(this.pumpPulsePhase * Math.PI * 2) * 0.5 + 0.5;
        const spec = FERRY_TERMINAL_CATALOG[berth.terminalId];
        const col = isReady ? 0x10b981 : isCurrent ? 0x38bdf8 : spec.colorHex;
        const alpha = isReady ? 0.85 + pulse * 0.15 : isCurrent ? 0.68 + pulse * 0.2 : 0.38 + pulse * 0.18;

        g.lineStyle(isReady ? 4 : isCurrent ? 3 : 2, col, alpha);
        g.beginPath();
        g.moveTo(corners[0].x, corners[0].y);
        g.lineTo(corners[1].x, corners[1].y);
        g.lineTo(corners[2].x, corners[2].y);
        g.lineTo(corners[3].x, corners[3].y);
        g.closePath();
        g.strokePath();

        // Pulsing boarding beacon at deck center
        const centerPt = toW(-berth.w * 0.06, 0);
        const ringR = isReady ? 34 + pulse * 10 : 24 + pulse * 6;
        g.lineStyle(isReady ? 3.5 : 2, col, isReady ? 0.95 : 0.6);
        g.beginPath();
        g.arc(centerPt.x, centerPt.y, ringR, 0, Math.PI * 2);
        g.strokePath();
      }
    }

    if (!cleared && this.pumpGraphicsDirty) {
      g.clear();
      this.pumpGraphicsDirty = false;
    }
  }

  /** Draws double-amber highway median dividers and dashed white multi-lane separators, adapting cleanly through 1<->2<->3 convergence tapers. */
  private drawMultiLaneMarkings(
    g: Phaser.GameObjects.Graphics,
    samples: RoadSample[],
    lanesPerDir: number,
    oneWay: boolean,
    styleDash: number | null,
    vx0: number, vy0: number, vx1: number, vy1: number,
    lowG?: Phaser.GameObjects.Graphics,
    lowZThreshold = 0,
  ) {
    const nominalFullW = Math.max(
      samples.reduce((m, s) => (s.w > m ? s.w : m), 0),
      oneWay ? (lanesPerDir === 3 ? 208 : 144) : (lanesPerDir === 3 ? 336 : 240),
    );
    const INNER = 6;
    const EDGE = 5;

    if (!oneWay) {
      const laneW = Math.max(14, (nominalFullW * 0.5 - EDGE - INNER) / lanesPerDir);
      const usableHalf = (w: number) => Math.max(0, w * 0.5 - EDGE - INNER);
      const multiMedianActive = (s: RoadSample) => usableHalf(s.w) >= 1.32 * laneW;
      const singleThroatActive = (s: RoadSample) => usableHalf(s.w) < 1.32 * laneW;

      // Standard 1+1 dashed centreline inside 1-lane convergence throats
      if (styleDash !== null) {
        this.drawDashedOffsetLine(
          g,
          samples,
          () => 0,
          vx0, vy0, vx1, vy1,
          5,
          styleDash,
          0.9,
          MainScene.ROAD_DASH_LEN,
          MainScene.ROAD_DASH_GAP,
          lowG,
          lowZThreshold,
          singleThroatActive,
        );
      }

      // Median barrier strip + twin solid amber center lines wherever >=2 lanes per direction open
      this.drawOffsetPathLine(g, samples, () => 0, vx0, vy0, vx1, vy1, 5.5, 0x0f172a, 0.84, lowG, lowZThreshold, multiMedianActive);
      this.drawOffsetPathLine(g, samples, () => -4.2, vx0, vy0, vx1, vy1, 2.4, 0xfbbf24, 0.94, lowG, lowZThreshold, multiMedianActive);
      this.drawOffsetPathLine(g, samples, () => 4.2, vx0, vy0, vx1, vy1, 2.4, 0xfbbf24, 0.94, lowG, lowZThreshold, multiMedianActive);

      for (const side of [-1, 1]) {
        for (let k = 1; k < lanesPerDir; k++) {
          const fixedOffset = side * (INNER + k * laneW);
          const thresholdHalf = (k + 0.34) * laneW;
          this.drawDashedOffsetLine(
            g,
            samples,
            () => fixedOffset,
            vx0, vy0, vx1, vy1,
            2.6,
            0xf8fafc,
            0.82,
            24,
            24,
            lowG,
            lowZThreshold,
            (s) => usableHalf(s.w) >= thresholdHalf,
          );
        }
      }
    } else {
      const laneW = Math.max(14, (nominalFullW - 2 * EDGE) / lanesPerDir);
      const usableFull = (w: number) => Math.max(0, w - 2 * EDGE);
      for (let k = 1; k < lanesPerDir; k++) {
        const thresholdFull = (k + 0.34) * laneW;
        this.drawDashedOffsetLine(
          g,
          samples,
          (w) => Math.max(12, w * 0.5 - EDGE) - k * laneW,
          vx0, vy0, vx1, vy1,
          2.6,
          0xf8fafc,
          0.82,
          24,
          24,
          lowG,
          lowZThreshold,
          (s) => usableFull(s.w) >= thresholdFull,
        );
      }
      this.drawDirectionChevrons(g, samples, vx0, vy0, vx1, vy1, lowG, lowZThreshold);
    }
  }

  private drawOffsetPathLine(
    g: Phaser.GameObjects.Graphics,
    samples: RoadSample[],
    offsetFn: (w: number) => number,
    vx0: number, vy0: number, vx1: number, vy1: number,
    lineW: number,
    color: number,
    alpha: number,
    lowG?: Phaser.GameObjects.Graphics,
    lowZThreshold = 0,
    activeFn?: (s: RoadSample) => boolean,
  ) {
    const targets = lowG && lowG !== g ? [lowG, g] : [g];
    const inView = (s: RoadSample) => s.x >= vx0 - 200 && s.x <= vx1 + 200 && s.y >= vy0 - 200 && s.y <= vy1 + 200;
    for (const target of targets) {
      const isLow = Boolean(lowG && lowG !== g && target === lowG);
      target.lineStyle(lineW, color, alpha);
      let drawing = false;
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i], b = samples[i + 1];
        if (a.tx * b.tx + a.ty * b.ty < 0.2) {
          if (drawing) { target.strokePath(); drawing = false; }
          continue;
        }
        if (activeFn && (!activeFn(a) || !activeFn(b))) {
          if (drawing) { target.strokePath(); drawing = false; }
          continue;
        }
        const zMid = ((a.z ?? 0) + (b.z ?? 0)) * 0.5;
        const match = !lowG || lowG === g ? true : (isLow ? zMid < lowZThreshold : zMid >= lowZThreshold);
        if (!match || (!inView(a) && !inView(b))) {
          if (drawing) { target.strokePath(); drawing = false; }
          continue;
        }
        const offA = offsetFn(a.w);
        const offB = offsetFn(b.w);
        const ax = a.x - a.ty * offA, ay = a.y + a.tx * offA;
        const bx = b.x - b.ty * offB, by = b.y + b.tx * offB;
        if (!drawing) {
          target.beginPath();
          target.moveTo(ax, ay);
          drawing = true;
        }
        target.lineTo(bx, by);
      }
      if (drawing) target.strokePath();
    }
  }

  private drawDashedOffsetLine(
    g: Phaser.GameObjects.Graphics,
    samples: RoadSample[],
    offsetFn: (w: number) => number,
    vx0: number, vy0: number, vx1: number, vy1: number,
    lineW: number,
    color: number,
    alpha: number,
    dashOn: number,
    dashGap: number,
    lowG?: Phaser.GameObjects.Graphics,
    lowZThreshold = 0,
    activeFn?: (s: RoadSample) => boolean,
  ) {
    const PERIOD = dashOn + dashGap;
    g.lineStyle(lineW, color, alpha);
    if (lowG && lowG !== g) lowG.lineStyle(lineW, color, alpha);
    let s = 0;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], bS = samples[i + 1];
      const len = Math.hypot(bS.x - a.x, bS.y - a.y);
      if (len < 0.001) continue;
      if (a.tx * bS.tx + a.ty * bS.ty < 0.2) { s += len; continue; }
      if (activeFn && (!activeFn(a) || !activeFn(bS))) { s += len; continue; }
      const offA = offsetFn(a.w);
      const offB = offsetFn(bS.w);
      const ax = a.x - a.ty * offA, ay = a.y + a.tx * offA;
      const bx = bS.x - bS.ty * offB, by = bS.y + bS.tx * offB;
      let t = 0;
      while (t < len) {
        const phase = s % PERIOD;
        if (phase < dashOn) {
          const run = Math.min(len - t, dashOn - phase);
          const t1 = t + run;
          const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
          if (mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1) {
            const zMid = lowG && lowG !== g ? Phaser.Math.Linear(a.z ?? 0, bS.z ?? 0, (t + t1) / (2 * len)) : 1;
            const target = lowG && lowG !== g && zMid < lowZThreshold ? lowG : g;
            target.beginPath();
            target.moveTo(Phaser.Math.Linear(ax, bx, t / len), Phaser.Math.Linear(ay, by, t / len));
            target.lineTo(Phaser.Math.Linear(ax, bx, t1 / len), Phaser.Math.Linear(ay, by, t1 / len));
            target.strokePath();
          }
          s += run; t = t1;
        } else {
          const run = Math.min(len - t, PERIOD - phase);
          s += run; t += run;
        }
      }
    }
  }

  /** Direction chevrons for one-way roads (every ~420px along the centreline) */
  private drawDirectionChevrons(
    g: Phaser.GameObjects.Graphics,
    samples: RoadSample[],
    vx0: number, vy0: number, vx1: number, vy1: number,
    lowG?: Phaser.GameObjects.Graphics,
    lowZThreshold = 0,
  ) {
    const STEP = 420;
    let s = 0;
    let next = STEP / 2;
    g.lineStyle(4, 0xfacc15, 0.45);
    if (lowG) lowG.lineStyle(4, 0xfacc15, 0.45);
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], b = samples[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.001) continue;
      while (next <= s + len) {
        const t = (next - s) / len;
        const px = Phaser.Math.Linear(a.x, b.x, t);
        const py = Phaser.Math.Linear(a.y, b.y, t);
        if (px >= vx0 && px <= vx1 && py >= vy0 && py <= vy1) {
          // Tangent at that position (lerped), chevron pointing along travel
          const tx = Phaser.Math.Linear(a.tx, b.tx, t);
          const ty = Phaser.Math.Linear(a.ty, b.ty, t);
          const bx = -ty, by = tx; // normal
          const r = 14;
          const z = lowG ? Phaser.Math.Linear(a.z ?? 0, b.z ?? 0, t) : 1;
          const target = lowG && z < lowZThreshold ? lowG : g;
          target.beginPath();
          target.moveTo(px - tx * r + bx * r * 0.8, py - ty * r + by * r * 0.8);
          target.lineTo(px + tx * r * 0.6, py + ty * r * 0.6);
          target.lineTo(px - tx * r - bx * r * 0.8, py - ty * r - by * r * 0.8);
          target.strokePath();
        }
        next += STEP;
      }
      s += len;
    }
  }

  /** Fills one ribbon quad between two samples (perpendicular corners). */
  private fillRibbonQuad(g: Phaser.GameObjects.Graphics, a: RoadSample, b: RoadSample, color: number) {    const anx = -a.ty * (a.w / 2), any = a.tx * (a.w / 2);
    const bnx = -b.ty * (b.w / 2), bny = b.tx * (b.w / 2);
    g.fillStyle(color, 1);
    g.beginPath();
    g.moveTo(a.x + anx, a.y + any);
    g.lineTo(b.x + bnx, b.y + bny);
    g.lineTo(b.x - bnx, b.y - bny);
    g.lineTo(a.x - anx, a.y - any);
    g.closePath();
    g.fillPath();
  }

  // ==========================================
  // MINIMAP (full-map HUD overview in MinimapScene)
  // ==========================================

  private createMinimap() {
    this.scene.launch('MinimapScene');
    this.scene.bringToTop('MinimapScene');

    // Toggle minimap with M only in Editor mode (in Drive mode, M opens the Strategic World Map)
    if (this.input.keyboard) {
      this.input.keyboard.on('keydown-M', (event: KeyboardEvent) => {
        if (this.isTypingInInput(event)) return;
        if (this.isEditorMode) this.toggleMinimap();
      });
    }
  }

  /** True when focus is inside an HTML text input, textarea, select, or contentEditable field. */
  private isTypingInInput(e?: KeyboardEvent): boolean {
    const check = (el: EventTarget | Element | null | undefined): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    return check(e?.target) || check(typeof document !== 'undefined' ? document.activeElement : null);
  }

  public toggleMinimap() {
    this.minimapVisible = !this.minimapVisible;
  }

  public isMinimapVisible(): boolean {
    return this.minimapVisible;
  }

  public getExamDockWorld(): LicenseExam['targetDock'] | null {
    return this.examController?.getExamDockWorld() ?? null;
  }

  public getMinimapRect(): { x: number; y: number; width: number; height: number } {
    const size = this.scale.width < 640 ? 116 : 150;
    return {
      x: this.scale.width - size - 10,
      y: 58,
      width: size,
      height: size,
    };
  }

  /**
   * Screen-space rect covered by the minimap; the editor uses it to avoid painting
   * tiles underneath it.
   */
  public isPointerOverMinimap(pointer: Phaser.Input.Pointer): boolean {
    if (!this.minimapVisible) return false;
    const r = this.getMinimapRect();
    const m = 5; // small tolerance for the border glow
    return (
      pointer.x >= r.x - m &&
      pointer.y >= r.y - m &&
      pointer.x <= r.x + r.width + m &&
      pointer.y <= r.y + r.height + m
    );
  }

  // ==========================================
  // PHASER 4 WEBGL DYNAMIC LIGHTING
  // ==========================================

  private applyLightingEnabledToSceneTargets(enabled: boolean): void {
    this.world?.terrain?.setLightingEnabled(enabled);
    this.world?.objects?.setLightingEnabled(enabled);
    this.staticWorldChunks?.setLightingEnabled(enabled);
    this.bridgeSurfaceChunks?.setLightingEnabled(enabled);
    this.flatsGraphics?.setLighting(enabled);
    this.roadGraphics?.setLighting(enabled);
    this.rampBaseGraphics?.setLighting(enabled);
    this.bridgeRoadGraphics?.setLighting(enabled);
    this.roadFlatsGraphics?.setLighting(enabled);
    this.solidsGraphics?.setLighting(enabled);
    this.overheadGraphics?.setLighting(enabled);
    this.truck?.setLightingEnabled(enabled);
    this.trailer?.setLightingEnabled(enabled);
    this.pupTrailer?.setLightingEnabled(enabled);
    this.parkedTruckManager?.setLightingEnabled(enabled);
    for (const t of TrailerManager.getInstance(this).loose) {
      t.setLightingEnabled(enabled);
    }
  }

  /**
   * Triggers a realistic lightning flash (double-pulse flicker + optional forked sky bolt
   * + delayed speed-of-sound Web Audio thunderclap) via WeatherRenderer.
   */
  public triggerLightningFlash(forceCloseBolt: boolean = false): void {
    this.weatherRenderer?.triggerLightningFlash(forceCloseBolt);
  }

  // ==========================================
  // ENGINE IGNITION & AUDIO DELEGATES
  // ==========================================
  public startEngine(): boolean {
    if (!this.truck || this.isEditorMode) return false;
    this.audio.init();
    if (this.truck.isOutOfFuel || this.truck.fuelLevel <= 0) {
      this.truck.engineState = 'off';
      this.setCouplingNotice('Sem combustível — abasteça antes de ligar o motor', 'blocked', 3200);
      return false;
    }
    if (this.truck.engineState === 'starting') return true;
    if (this.engineStartTimer) {
      this.engineStartTimer.remove(false);
      this.engineStartTimer = null;
    }
    this.truck.engineState = 'starting';
    this.telemetry.engineState = 'starting';
    this.audio.playEngineStart();
    this.engineStartTimer = this.time.delayedCall(1600, () => {
      this.engineStartTimer = null;
      if (!this.truck || this.truck.isOutOfFuel || this.truck.engineState !== 'starting') return;
      this.truck.engineState = 'on';
      this.telemetry.engineState = 'on';
    });
    return true;
  }

  public stopEngine(): void {
    if (!this.truck) return;
    if (this.engineStartTimer) {
      this.engineStartTimer.remove(false);
      this.engineStartTimer = null;
    }
    const wasActive = this.truck.engineState !== 'off';
    this.truck.engineState = 'off';
    this.telemetry.engineState = 'off';
    if (wasActive) {
      this.audio.init();
      this.audio.playEngineStop();
    }
  }

  public toggleIgnition(): void {
    if (!this.truck || this.isEditorMode) return;
    if (this.truck.engineState === 'off') {
      this.startEngine();
    } else {
      this.stopEngine();
    }
  }

  public startHorn(): void {
    if (!this.truck || this.isEditorMode) return;
    this.audio.startPlayerHorn();
  }

  public stopHorn(): void {
    this.audio.stopPlayerHorn();
  }

  public playAirBrakeHiss() {
    this.audio.playAirBrakeHiss();
  }

  public setSoundEnabled(enabled: boolean) {
    this.audio.setEnabled(
      enabled,
      Boolean(this.truck?.isOutOfFuel || this.truck?.engineState !== 'on'),
    );
  }
}
