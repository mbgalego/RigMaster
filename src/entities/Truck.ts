import Phaser from 'phaser';
import { COLLISION_CAT, COLLISION_MASK, type MatterCollisionEvent } from '../physics/CollisionLayers';
import type { EngineIgnitionState } from '../systems/AudioCatalog';
import {
  RearLightsDamageState,
  TruckDamageState,
  ImpactEvent,
  MIN_TRUCK_DAMAGE_SPEED_PXS,
  DAMAGE_COOLDOWN_MS,
  createCleanRearLightsDamage,
  createCleanTruckDamage,
  computeCombinedLightsHealth,
  computeTruckOverall,
  computeNormalImpactSpeedPxS,
  localizeImpact,
  applyTruckImpactDamage,
  getEffectiveHeadlightStates,
  getTruckEffectiveRearLightStates,
} from '../systems/DamageSystem';
import {
  DEFAULT_TRUCK_UPGRADES,
  ENGINE_UPGRADES,
  TRUCK_CATALOG,
  computeEffectiveTruckStats,
  pxPerSecToKmh,
  type EffectiveTruckStats,
  type TruckType,
  type TruckUpgrades,
} from '../systems/TruckCatalog';
import { computeFuelBurn, type RepairPartId } from '../systems/EconomyMath';
import {
  createCleanTruckWear,
  type ActiveTruckSnapshot,
  type FleetTruckState,
  type TruckWearState,
} from '../systems/ReputationSystem';
import type { HubId } from '../systems/GarageSystem';
import type { RoadSurface } from '../systems/RoadNetwork';
import type { WorldBiome } from '../world/WorldTerrain';
import {
  computeHazardPhysicsEffects,
  stepSandSinkRatio,
  type TerrainHazardSurface,
  type WaterState,
} from '../world/TerrainHazardMath';
import { SpriteRegistry } from '../systems/SpriteRegistry';

export type HeadlightMode = 'off' | 'low' | 'high';
export type RigidWorkMode = 'idle' | 'loading' | 'loaded' | 'unloading';
export type RigidCargoVisualKind = 'none' | 'concrete' | 'gravel' | 'machinery' | 'pallets' | 'expedition';

export interface TruckConfig {
  x: number;
  y: number;
  angle?: number;
  width?: number;
  length?: number;
  steerSpeed?: number;
  maxSteerAngle?: number;
  surfaceGrip?: number;
  truckType?: TruckType;
  upgrades?: TruckUpgrades;
}

export class Truck {
  public scene: Phaser.Scene;
  public body: MatterJS.BodyType;
  public container: Phaser.GameObjects.Container;
  public cabGraphics: Phaser.GameObjects.Graphics;
  public cabSprite: Phaser.GameObjects.Image | null = null;
  public rigidAnimGraphics: Phaser.GameObjects.Graphics;
  public damageGraphics: Phaser.GameObjects.Graphics;
  public wheelGraphics: Phaser.GameObjects.Graphics;
  private frontWheelSprites: Phaser.GameObjects.Image[] = [];
  // Rear dual tires draw ABOVE the chassis so both tires of each pair stay visible (vector fallback)
  public rearWheelsGraphics: Phaser.GameObjects.Graphics;
  public lightsGraphics: Phaser.GameObjects.Graphics;
  public beamGraphics: Phaser.GameObjects.Graphics;
  private usingCabSprite: boolean = false;
  private lightingEnabled: boolean = false;

  public width: number;
  public length: number;
  public wheelbase: number = 56;
  /** Longitudinal offset (+Y behind cab center) of the fifth-wheel hitch plate. */
  public hitchOffsetY: number = 25;
  // Front-solid zone proxy: covers the tractor EXCEPT the rear fifth-wheel
  // strip. Pairs ONLY with trailer bodies so the cab cannot pass through a
  // trailer's kingpin nose zone, while the rear strip stays open to slide
  // under the nose plate (allowed intersection: trailer nose x truck rear).
  public frontBody: MatterJS.BodyType;
  private frontDepth: number = 36;
  private frontDesired: { x: number; y: number } | null = null;
  public maxForwardSpeed: number = 190; // in px/s (~78-85 km/h map-scale highway cruising)
  public maxReverseSpeed: number = 48;  // in px/s (~18-20 km/h controlled maneuvering reverse)
  public engineAccel: number = 55;      // in px/s^2 - realistic heavy diesel torque
  public brakeForce: number = 154;      // in px/s^2 - pneumatic air brakes
  public steerSpeed: number = 2.4;      // rad/s - weighted power steering
  public maxSteerAngle: number = 0.56;  // ~32 degrees
  public currentSteerAngle: number = 0;
  public surfaceGrip: number = 1.0;
  /** Vertical layer (0 = ground, 1 = elevated viaduct) and continuous ramp progress z in [0, 1]. */
  public layer: 0 | 1 = 0;
  public elevationZ: number = 0;
  /** Terrain altitude in metres (0 = coastal plain, ~640 = Serra dos Ventos summit). */
  public altitudeM: number = 0;
  /** Signed longitudinal road grade along tractor forward vector (+0.08 = 8% uphill, -0.08 = 8% downhill). */
  public terrainGrade: number = 0;
  public vLong: number = 0;             // Longitudinal forward speed (px/s)
  public vLat: number = 0;              // Lateral slip speed (px/s)
  public currentSpeed: number = 0;      // In px/s
  public vx: number = 0;                // World X linear velocity (px/s)
  public vy: number = 0;                // World Y linear velocity (px/s)
  public omega: number = 0;             // World angular velocity (rad/s)

  // Telemetry & State
  public speedKmh: number = 0;
  public isReversing: boolean = false;
  public isBraking: boolean = false;
  public isAccelerating: boolean = false;
  public peakImpactSpeed: number = 0;
  public collisionCount: number = 0;
  public headlightMode: HeadlightMode = 'off';
  /** When true, ambient light & adverse weather automatically toggle low beams ON/OFF (manual controls override cleanly). */
  public autoHeadlights: boolean = true;
  public ambientDarkness: number = 0; // 0 = day, 1 = night (drives volumetric beam scatter)

  // Truck Model, Sidegrade Upgrades & Operational Wear
  public truckType: TruckType = 'iveco_daily_4x2';
  public upgrades: TruckUpgrades = { ...DEFAULT_TRUCK_UPGRADES };
  public effectiveStats: EffectiveTruckStats = computeEffectiveTruckStats(
    'iveco_daily_4x2',
    DEFAULT_TRUCK_UPGRADES,
  );
  public wear: TruckWearState = createCleanTruckWear();
  /** Thermal brake load 0..1 (above 0.55 triggers progressive brake fade). */
  public brakeHeat: number = 0;
  /** Engine coolant temperature in °C (~86°C normal, >108°C warning, 122°C critical in desert heat). */
  public engineTempC: number = 86;
  /** Normalized thermal stress 0..1 (0 = normal operating temp, 1 = critical overheat). */
  public engineHeat: number = 0;
  /** Current road surface under tractor ('offroad' when off-road). */
  public currentRoadSurface: RoadSurface | 'offroad' = 'asphalt';
  /** Current world biome under tractor. */
  public currentBiome: WorldBiome = 'temperate';
  /** Painted terrain material under tractor (e.g. 'glacier_ice', 'snow', 'oasis'). */
  public currentTerrainMaterial: string | null = null;
  /** True when driving on glacial ice without snow chains or studded ice tires. */
  public iceSlipWarning: boolean = false;
  /** Terrain hazard surface classification (solid, shallow water, deep water, soft sand). */
  public hazardKind: TerrainHazardSurface = 'solid';
  public waterState: WaterState = 'none';
  public sandSinkRatio: number = 0;
  public isBoggedInSand: boolean = false;
  public hasCoupledTrailer: boolean = false;
  public isWeatherWet: boolean = false;

  // Damage & Mechanical Integrity
  public damage: TruckDamageState = createCleanTruckDamage();
  public lastImpactEvent: ImpactEvent | null = null;
  private lastDamageAt: number = -1000;
  private lastChassisVisualTier: number = 3; // 3=clean, 2=<80%, 1=<45%, 0=<20%
  private lastWheelsKey: string = '';
  private lastLightsKey: string = '';
  public trailerRollingDragFactor: number = 1.0;

  // Rigid / Vocational Payload & Procedural Mechanism State
  public rigidPayloadRatio: number = 0; // 0 = empty, 1 = full
  public rigidWorkMode: RigidWorkMode = 'idle';
  public rigidWorkProgress: number = 0; // 0..1 active load/unload cycle
  public rigidCargoKind: RigidCargoVisualKind = 'none';
  public rigidPayloadDragFactor: number = 1.0;
  public rigidCargoHealth: number = 100;
  public manualPtoActive: boolean = false;
  private rigidDrumPhase: number = 0;
  private rigidAnimTime: number = 0;
  private rigidWorkBlend: number = 0;

  public get isRigid(): boolean {
    return Boolean(TRUCK_CATALOG[this.truckType]?.isRigid);
  }

  public get health(): number {
    return this.damage.overall;
  }

  public get isLimpMode(): boolean {
    return this.damage.engine <= 15;
  }

  public get rearLights(): RearLightsDamageState {
    return this.damage.rearLights;
  }

  /** Sets live payload & work-cycle animation state for rigid/vocational trucks. */
  public setRigidPayloadState(params: {
    mode: RigidWorkMode;
    payloadRatio: number;
    workProgress: number;
    cargoKind: RigidCargoVisualKind;
    payloadDragFactor: number;
  }): void {
    this.rigidWorkMode = params.mode;
    this.rigidPayloadRatio = Phaser.Math.Clamp(params.payloadRatio, 0, 1);
    this.rigidWorkProgress = Phaser.Math.Clamp(params.workProgress, 0, 1);
    this.rigidCargoKind = params.cargoKind;
    this.rigidPayloadDragFactor = Math.max(1.0, params.payloadDragFactor);
    if (params.mode !== 'idle') {
      this.manualPtoActive = false;
    }
  }

  /** Clears rigid payload state cleanly (mission end, cancel, truck swap). */
  public resetRigidPayload(): void {
    this.rigidPayloadRatio = 0;
    this.rigidWorkMode = 'idle';
    this.rigidWorkProgress = 0;
    this.rigidCargoKind = 'none';
    this.rigidPayloadDragFactor = 1.0;
    this.rigidCargoHealth = 100;
    this.manualPtoActive = false;
  }

  /** Toggles manual PTO hydraulic demo animation when stopped in a rigid truck. */
  public toggleManualPto(): boolean {
    if (!this.isRigid) return false;
    if (Math.abs(this.speedKmh) > 5) return false;
    this.manualPtoActive = !this.manualPtoActive;
    return this.manualPtoActive;
  }

  /** Applies impact or excessive-G cargo degradation to onboard rigid cargo. */
  public applyRigidCargoShock(loss: number): void {
    if (loss <= 0 || this.rigidPayloadRatio <= 0.05) return;
    this.rigidCargoHealth = Math.max(0, this.rigidCargoHealth - loss);
  }

  /** Applies a truck model + sidegrades, updating live physics, dimensions, and cab/axle rendering. */
  public setTruckSpec(
    type: TruckType,
    upgrades?: TruckUpgrades,
    resetFuel: boolean = false,
  ): void {
    this.truckType = type;
    if (upgrades) {
      this.upgrades = { ...upgrades };
    }
    const spec = TRUCK_CATALOG[this.truckType] ?? TRUCK_CATALOG.iveco_daily_4x2;
    const dimsChanged = this.width !== spec.width || this.length !== spec.length;
    this.width = spec.width;
    this.length = spec.length;
    this.wheelbase = spec.wheelbase;
    this.frontDepth = Math.round(this.length * 0.47);
    this.hitchOffsetY = Math.round(this.length / 2 - 13);

    this.recomputeEffectiveSpecs(resetFuel);
    if (dimsChanged && this.body && this.frontBody) {
      this.rebuildPhysicsBodies();
    }
    this.lastWheelsKey = '';
    this.lastLightsKey = '';
    this.resetRigidPayload();
    this.rigidWorkBlend = 0;
    this.drawTruck();
    this.drawWheels();
    this.drawLights();
    this.drawRigidAnimations();
  }

  /** Rebuilds main and front-solid Matter bodies when switching between tractors of different physical size. */
  private rebuildPhysicsBodies(): void {
    const x = this.body.position.x;
    const y = this.body.position.y;
    const angle = this.body.angle;
    const prevLayer = this.layer;

    if (this.scene.matter?.world) {
      this.scene.matter.world.remove(this.body);
      this.scene.matter.world.remove(this.frontBody);
    }

    const matter = this.scene.matter;
    this.body = matter.add.rectangle(x, y, this.width, this.length, {
      mass: 65,
      frictionAir: 0.05,
      friction: 0.8,
      restitution: 0.0,
      angle,
      label: 'truck_cab',
      collisionFilter: {
        category: prevLayer === 1 ? COLLISION_CAT.TRUCK_L1 : COLLISION_CAT.TRUCK_L0,
        mask: prevLayer === 1 ? COLLISION_MASK.TRUCK_L1 : COLLISION_MASK.TRUCK_L0,
        group: -1,
      },
      render: { visible: false },
    }) as unknown as MatterJS.BodyType;
    this.scene.matter.body.setInertia(this.body, Infinity);

    const fzOffX = (this.frontDepth / 2) * Math.sin(angle);
    const fzOffY = -(this.frontDepth / 2) * Math.cos(angle);
    this.frontBody = matter.add.rectangle(x + fzOffX, y + fzOffY, this.width, this.length - this.frontDepth, {
      mass: 5,
      frictionAir: 1,
      friction: 0,
      restitution: 0,
      angle,
      label: 'truck_front_zone',
      collisionFilter: {
        category: prevLayer === 1 ? COLLISION_CAT.FRONT_L1 : COLLISION_CAT.FRONT_L0,
        mask: prevLayer === 1 ? COLLISION_MASK.FRONT_L1 : COLLISION_MASK.FRONT_L0,
        group: 0,
      },
      render: { visible: false },
    }) as unknown as MatterJS.BodyType;

    this.frontDesired = null;
    this.syncFrontBody();
  }

  /** Updates installed sidegrade upgrades immediately (workshop tuning & snow chains). */
  public setUpgrades(upgrades: TruckUpgrades): void {
    this.upgrades = { ...upgrades };
    this.recomputeEffectiveSpecs(false);
    this.lastWheelsKey = '';
    this.drawWheels();
  }

  /** Refreshes cab and steered front wheel sprites after deferred Tier-2 textures finish loading. */
  public refreshTextures(): void {
    const prevUsingCab = this.usingCabSprite;
    this.drawTruck();
    this.lastWheelsKey = '';
    this.drawWheels();
    if (prevUsingCab !== this.usingCabSprite) {
      this.lastLightsKey = '';
      this.drawLights();
    }
  }

  private recomputeEffectiveSpecs(resetFuel: boolean): void {
    const spec = TRUCK_CATALOG[this.truckType] ?? TRUCK_CATALOG.iveco_daily_4x2;
    this.effectiveStats = computeEffectiveTruckStats(this.truckType, this.upgrades);
    this.maxForwardSpeed = this.effectiveStats.maxForwardSpeed;
    this.maxReverseSpeed = this.effectiveStats.maxReverseSpeed;
    this.engineAccel = this.effectiveStats.engineAccel;
    this.brakeForce = this.effectiveStats.brakeForce;
    this.maxSteerAngle = Phaser.Math.DegToRad(Math.min(38, spec.maxSteerAngleDeg)) * (32 / 38);
    const prevCap = this.fuelCapacity || 500;
    this.fuelCapacity = this.effectiveStats.fuelCapacityL;
    this.fuelWarningThreshold = Math.round(this.fuelCapacity * 0.2);
    if (resetFuel) {
      this.fuelLevel = this.fuelCapacity;
    } else if (prevCap !== this.fuelCapacity) {
      const ratio = Phaser.Math.Clamp(this.fuelLevel / prevCap, 0, 1);
      this.fuelLevel = ratio * this.fuelCapacity;
    } else {
      this.fuelLevel = Math.min(this.fuelLevel, this.fuelCapacity);
    }
    this.isOutOfFuel = this.fuelLevel <= 0;
    this.iceSlipWarning =
      (this.currentRoadSurface === 'ice' || this.currentTerrainMaterial === 'glacier_ice') &&
      this.effectiveStats.iceGrip < 0.72;
  }

  /** Restores exact state from a persisted FleetTruckState (boot or physical swap). */
  public applyFleetState(fleet: FleetTruckState): void {
    this.resetTelemetry();
    this.setTruckSpec(fleet.type, fleet.upgrades, false);
    this.damage = {
      ...fleet.damage,
      rearLights: { ...fleet.damage.rearLights },
    };
    this.wear = { ...fleet.wear };
    this.brakeHeat = 0;
    this.engineHeat = 0;
    this.engineTempC = 86;
    this.fuelLevel = Phaser.Math.Clamp(fleet.fuel, 0, this.fuelCapacity);
    this.isOutOfFuel = this.fuelLevel <= 0;
    this.setPosition(fleet.x, fleet.y, fleet.angle);
    this.setElevation(fleet.layer, fleet.layer === 1 ? 1 : 0);
    this.lastChassisVisualTier =
      this.damage.chassis >= 80 ? 3 : this.damage.chassis >= 45 ? 2 : this.damage.chassis >= 20 ? 1 : 0;
    this.lastLightsKey = '';
    this.drawTruck();
    this.drawLights();
  }

  /** Captures live position, wear, damage, and fuel to persist back into ReputationSystem. */
  public exportFleetSnapshot(locationHub: HubId): ActiveTruckSnapshot {
    return {
      x: this.body.position.x,
      y: this.body.position.y,
      angle: this.body.angle,
      layer: this.layer,
      locationHub,
      damage: {
        ...this.damage,
        rearLights: { ...this.damage.rearLights },
      },
      wear: { ...this.wear },
      fuel: this.fuelLevel,
    };
  }

  /** Computes effective braking deceleration (px/s^2) accounting for thermal fade, cold ceramic & pad wear. */
  public getEffectiveBrakeForce(): number {
    const fadeStart = 0.55;
    const fadeNorm = Phaser.Math.Clamp((this.brakeHeat - fadeStart) / (1 - fadeStart), 0, 1);
    const thermalMult = 1 - fadeNorm * 0.45;
    const coldBlend = Phaser.Math.Clamp(this.brakeHeat / 0.25, 0, 1);
    const coldMult = Phaser.Math.Linear(this.effectiveStats.coldBrakeMult, 1.0, coldBlend);
    const wearMult = Phaser.Math.Linear(0.72, 1.0, Phaser.Math.Clamp(this.wear.brakes / 100, 0, 1));
    return this.brakeForce * thermalMult * coldMult * wearMult;
  }

  /**
   * Computes surface-, tire-, weather-, suspension-, and wear-adjusted total lateral/traction grip.
   * For stock Iveco on dry asphalt (100% tires), returns 1.0 (preserving baseline calibration).
   */
  public getEffectiveTotalGrip(): number {
    const stats = this.effectiveStats;
    const tireWearFactor = Phaser.Math.Linear(0.78, 1.0, Phaser.Math.Clamp(this.wear.tires / 100, 0, 1));
    const emptyFactor = this.hasCoupledTrailer ? 1.0 : stats.emptyGripMult;

    // Glacial Ice road or frozen glacier terrain: strictly demands studded tires or mounted snow chains
    if (this.currentRoadSurface === 'ice' || this.currentTerrainMaterial === 'glacier_ice') {
      const iceWeatherMult = this.isWeatherWet ? 0.92 : 1.0;
      const iceGrip = stats.iceGrip * iceWeatherMult * emptyFactor * tireWearFactor;
      return Phaser.Math.Clamp(iceGrip, 0.14, 0.96);
    }

    let surfaceFactor: number;
    if (this.currentRoadSurface === 'snow' || this.currentTerrainMaterial === 'snow') {
      // Compacted snow road or snowfield: rewards winter tires, snow chains, or studded tires
      surfaceFactor = Phaser.Math.Clamp(0.40 + 0.56 * stats.snowGrip, 0.36, 0.98);
    } else if (this.currentRoadSurface === 'desert_sand') {
      // Loose desert sand track: rewards All-Terrain and Off-Road Mud/Sand tires
      surfaceFactor = Phaser.Math.Clamp(0.46 + 0.50 * stats.sandGrip, 0.42, 0.98);
    } else if (
      this.currentRoadSurface === 'offroad' &&
      this.currentBiome === 'desert' &&
      this.currentTerrainMaterial !== 'oasis'
    ) {
      // Deep off-road desert dunes: heavy drag unless equipped with off-road tires
      surfaceFactor = Phaser.Math.Clamp(0.32 + 0.56 * stats.sandGrip, 0.30, 0.92);
    } else if (this.roadGrip >= 0.92) {
      surfaceFactor = this.roadGrip * stats.asphaltGrip;
    } else if (this.roadGrip >= 0.62) {
      // Dirt road (base ~0.68): scaled by tire dirtGrip (highway 0.5 -> ~0.62, all_terrain 0.85 -> ~0.85, mud 1.0 -> ~0.95+)
      surfaceFactor = Phaser.Math.Clamp(this.roadGrip * (0.62 + 0.76 * stats.dirtGrip), 0.35, 1.0);
    } else {
      // Off-road grass/verge (base ~0.55)
      surfaceFactor = Phaser.Math.Clamp(this.roadGrip * (0.64 + 0.72 * stats.offroadGrip), 0.3, 0.98);
    }

    const weatherFactor = this.isWeatherWet
      ? Phaser.Math.Clamp(this.surfaceGrip * stats.wetWinterGrip, 0.25, 0.98)
      : this.surfaceGrip;

    return Phaser.Math.Clamp(surfaceFactor * weatherFactor * emptyFactor * tireWearFactor, 0.24, 1.05);
  }

  /** Resets collision/impact telemetry counters cleanly (spawn, respawn, exam start). */
  public resetTelemetry(): void {
    this.collisionCount = 0;
    this.peakImpactSpeed = 0;
    this.lastDamageAt = -1000;
    this.lastImpactEvent = null;
  }

  /** Restores all mechanical, structural, and wear subsystems to 100% (keeps upgrades & fuel). */
  public repairToFull(): void {
    this.damage = createCleanTruckDamage();
    this.wear = createCleanTruckWear();
    this.brakeHeat = 0;
    this.engineHeat = 0;
    this.engineTempC = 86;
    this.lastImpactEvent = null;
    this.lastLightsKey = '';
    if (this.lastChassisVisualTier !== 3) {
      this.lastChassisVisualTier = 3;
      this.drawTruck();
    }
    this.drawLights();
  }

  /**
   * Selectively repairs only the requested truck subsystems (for itemized workshop repairs).
   * Recomputes overall health and refreshes visual cab/light states cleanly.
   */
  public repairParts(parts: RepairPartId[]): void {
    let chassisChanged = false;
    let lightsChanged = false;

    for (const part of parts) {
      if (part === 'chassis') {
        this.damage.chassis = 100;
        chassisChanged = true;
      } else if (part === 'engine') {
        this.damage.engine = 100;
        this.wear.engine = 100;
        this.engineHeat = Math.min(this.engineHeat, 0.25);
      } else if (part === 'radiator') {
        this.damage.radiator = 100;
        this.engineHeat = 0;
        this.engineTempC = 86;
      } else if (part === 'steering') {
        this.damage.steering = 100;
        this.damage.steerPull = 0;
      } else if (part === 'brakes') {
        this.wear.brakes = 100;
        this.brakeHeat = 0;
      } else if (part === 'tires') {
        this.wear.tires = 100;
      } else if (part === 'lights') {
        this.damage.leftLight = 100;
        this.damage.rightLight = 100;
        this.damage.rearLights = createCleanRearLightsDamage();
        this.damage.lights = computeCombinedLightsHealth(this.damage);
        lightsChanged = true;
      }
    }

    this.damage.overall = computeTruckOverall(this.damage);
    this.lastImpactEvent = null;

    if (chassisChanged && this.lastChassisVisualTier !== 3) {
      this.lastChassisVisualTier = 3;
      this.drawTruck();
    }
    if (lightsChanged) {
      this.lastLightsKey = '';
      this.drawLights();
    }
  }

  public get headlightsOn(): boolean {
    return this.headlightMode !== 'off';
  }

  public set headlightsOn(value: boolean) {
    this.headlightMode = value ? 'low' : 'off';
  }

  // ========================================================================
  // FUEL SYSTEM (realistic scaled diesel / electric consumption)
  // ========================================================================
  public fuelCapacity: number = 500;      // liters (or kWh equivalent for electric)
  public fuelLevel: number = 500;         // current fuel in tank
  public fuelWarningThreshold: number = 100; // liters below which the HUD warns (20%)
  public isOutOfFuel: boolean = false;
  public engineState: EngineIgnitionState = 'on';
  public isThrottleRequestedWhileOff: boolean = false;
  public isRefuelling: boolean = false;
  /** Smoothed instantaneous consumption readout in L/100km (or kWh/100km). */
  public instantFuelL100Km: number = 0;
  private _lastBodyX: number = 0;
  private _lastBodyY: number = 0;

  /** Refills the tank by `liters` (clamped to capacity). Returns liters actually added. */
  public refuel(liters: number): number {
    const space = this.fuelCapacity - this.fuelLevel;
    const added = Math.max(0, Math.min(liters, space));
    this.fuelLevel += added;
    this.isOutOfFuel = this.fuelLevel <= 0;
    return added;
  }

  /** Fills the tank to 100%. */
  public refuelToFull(): number {
    return this.refuel(this.fuelCapacity);
  }

  /**
   * Consumes fuel using the realistic scaled EconomyMath model:
   * weighs vehicle class, towed trailer / rigid payload drag, uphill grade,
   * throttle load, engine upgrades, and engine/radiator damage.
   */
  private consumeFuel(distancePx: number, dtSec: number) {
    if (this.fuelLevel <= 0 || this.engineState !== 'on') {
      this.instantFuelL100Km = 0;
      return;
    }
    const engSpec = ENGINE_UPGRADES[this.upgrades.engine] ?? ENGINE_UPGRADES.stock;
    const res = computeFuelBurn({
      truckType: this.truckType,
      distancePx,
      dtSec,
      speedKmh: this.speedKmh,
      isAccelerating: this.isAccelerating,
      isBraking: this.isBraking,
      terrainGrade: this.terrainGrade,
      trailerRollingDragFactor: this.trailerRollingDragFactor,
      rigidPayloadDragFactor: this.rigidPayloadDragFactor,
      hasCoupledTrailer: this.hasCoupledTrailer,
      engineFuelMult: engSpec.fuelConsumptionMult,
      engineHealth: this.damage.engine,
      radiatorHealth: typeof this.damage.radiator === 'number' ? this.damage.radiator : 100,
    });

    // Smooth telemetry readout so L/100km display feels like a real truck trip computer
    const blend = Math.min(1, dtSec * 3.5);
    this.instantFuelL100Km = Phaser.Math.Linear(this.instantFuelL100Km, res.instantL100Km, blend);

    if (res.litersBurned > 0) {
      this.fuelLevel = Math.max(0, this.fuelLevel - res.litersBurned);
      if (this.fuelLevel <= 0) {
        this.fuelLevel = 0;
        this.isOutOfFuel = true;
        this.instantFuelL100Km = 0;
      }
    }
  }

  public get fuelPercent(): number {
    return (this.fuelLevel / this.fuelCapacity) * 100;
  }

  // Touch inputs
  public touchInput = {
    steer: 0, // -1 (left) to +1 (right)
    throttle: 0, // 0 to 1
    brake: 0, // 0 to 1
    handbrake: false,
    gear: 'D' as 'D' | 'R',
  };

  // Keyboard controls
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;
  private keySpace!: Phaser.Input.Keyboard.Key;
  private keyboardSteer: number = 0; // normalized [-1..+1] progressive keyboard wheel target

  constructor(scene: Phaser.Scene, config: TruckConfig) {
    this.scene = scene;
    this.truckType = config.truckType ?? 'iveco_daily_4x2';
    const spec = TRUCK_CATALOG[this.truckType] ?? TRUCK_CATALOG.iveco_daily_4x2;
    this.width = config.width || spec.width;
    this.length = config.length || spec.length;
    this.wheelbase = spec.wheelbase;
    this.frontDepth = Math.round(this.length * 0.47);
    this.hitchOffsetY = Math.round(this.length / 2 - 13);
    this.upgrades = config.upgrades ? { ...config.upgrades } : { ...DEFAULT_TRUCK_UPGRADES };
    this.recomputeEffectiveSpecs(true);
    this.steerSpeed = config.steerSpeed || 2.4;
    if (config.maxSteerAngle) this.maxSteerAngle = config.maxSteerAngle;
    this.surfaceGrip = config.surfaceGrip !== undefined ? config.surfaceGrip : 1.0;
    this._lastBodyX = config.x;
    this._lastBodyY = config.y;

    const spawnX = config.x;
    const spawnY = config.y;
    const spawnAngle = config.angle || 0;

    // Create Matter.js physics body with infinite rotational inertia
    // This strictly prevents constraint recoil from spinning the truck out of control!
    const matter = scene.matter;
    this.body = matter.add.rectangle(spawnX, spawnY, this.width, this.length, {
      mass: 65,
      frictionAir: 0.05,
      friction: 0.8,
      restitution: 0.0,
      angle: spawnAngle,
      label: 'truck_cab',
      // mask 0x0009 = obstacles (0x0001) + trailer blockers (0x0008). Free
      // trailers' bodies exclude the tractor bit (kingpin corridor), so the
      // blocker proxy bodies are what physically block the tractor.
      collisionFilter: {
        category: COLLISION_CAT.TRUCK_L0,
        mask: COLLISION_MASK.TRUCK_L0,
        group: -1,
      },
      render: {
        visible: false,
      },
    }) as unknown as MatterJS.BodyType;

    // Enforce infinite inertia on Matter body directly
    this.scene.matter.body.setInertia(this.body, Infinity);

    // Front-solid zone proxy (rear 45px of the tractor stay open for the
    // pass-under corridor). Dynamic so Matter resolves contacts against it;
    // syncFrontBody transfers those corrections back onto the main body.
    const fzOffX = (this.frontDepth / 2) * Math.sin(spawnAngle);
    const fzOffY = -(this.frontDepth / 2) * Math.cos(spawnAngle);
    this.frontBody = matter.add.rectangle(spawnX + fzOffX, spawnY + fzOffY, this.width, this.length - this.frontDepth, {
      mass: 5,
      frictionAir: 1,
      friction: 0,
      restitution: 0,
      angle: spawnAngle,
      label: 'truck_front_zone',
      collisionFilter: { category: COLLISION_CAT.FRONT_L0, mask: COLLISION_MASK.FRONT_L0, group: 0 },
      render: { visible: false },
    }) as unknown as MatterJS.BodyType;

    // Visual container
    this.container = scene.add.container(spawnX, spawnY);
    this.container.setDepth(10);

    this.wheelGraphics = scene.add.graphics().setLighting(false);
    this.rearWheelsGraphics = scene.add.graphics().setLighting(false);
    this.cabGraphics = scene.add.graphics().setLighting(false);
    this.rigidAnimGraphics = scene.add.graphics().setLighting(false);
    this.damageGraphics = scene.add.graphics().setLighting(false);
    this.beamGraphics = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setLighting(false);
    this.lightsGraphics = scene.add.graphics().setLighting(false);

    this.container.add([
      this.wheelGraphics,
      this.cabGraphics,
      this.rearWheelsGraphics,
      this.rigidAnimGraphics,
      this.damageGraphics,
      this.beamGraphics,
      this.lightsGraphics,
    ]);

    this.setupInput();
    this.setupCollisions();
    this.drawTruck();
    this.drawRigidAnimations();
  }

  private setupInput() {
    if (this.scene.input && this.scene.input.keyboard) {
      const kb = this.scene.input.keyboard;
      // enableCapture = false so Phaser never calls preventDefault() on W/A/S/D/Space/Arrows
      // while the player is typing inside HTML inputs (Mission Editor, Hub Sign Inspector, etc.).
      const spaceKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE, false);
      this.cursors = {
        up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP, false),
        down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN, false),
        left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT, false),
        right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT, false),
        space: spaceKey,
        shift: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT, false),
      };
      this.keyW = kb.addKey(Phaser.Input.Keyboard.KeyCodes.W, false);
      this.keyA = kb.addKey(Phaser.Input.Keyboard.KeyCodes.A, false);
      this.keyS = kb.addKey(Phaser.Input.Keyboard.KeyCodes.S, false);
      this.keyD = kb.addKey(Phaser.Input.Keyboard.KeyCodes.D, false);
      this.keySpace = spaceKey;
    }
  }

  private collisionHandler: ((event: MatterCollisionEvent) => void) | null = null;

  private setupCollisions() {
    this.collisionHandler = (event: MatterCollisionEvent) => {
      const now = this.scene.time?.now ?? performance.now();
      for (const pair of event.pairs ?? []) {
        if (pair.bodyA === this.body || pair.bodyB === this.body) {
          const other = pair.bodyA === this.body ? pair.bodyB : pair.bodyA;
          if (!other) continue;
          const sc = this.scene as unknown as {
            trailer?: { body: MatterJS.BodyType } | null;
            pupTrailer?: { body: MatterJS.BodyType } | null;
          };
          if (other === sc.trailer?.body || other === sc.pupTrailer?.body) continue;

          const normal = pair.collision?.normal;
          const speedPxS = Math.max(
            computeNormalImpactSpeedPxS(
              this.vx,
              this.vy,
              0,
              0,
              this.body.velocity.x,
              this.body.velocity.y,
              other.velocity?.x ?? 0,
              other.velocity?.y ?? 0,
              normal,
            ),
            Math.abs(this.vLong) * 0.5,
          );
          this.peakImpactSpeed = Math.max(this.peakImpactSpeed, Math.abs(this.vLong), speedPxS);

          if (now - this.lastDamageAt >= DAMAGE_COOLDOWN_MS && speedPxS >= MIN_TRUCK_DAMAGE_SPEED_PXS) {
            this.collisionCount++;
            const support = pair.collision?.supports?.[0];
            const contactPt = support
              ? { x: support.x, y: support.y }
              : {
                  x: (this.body.position.x + (other.position?.x ?? this.body.position.x)) * 0.5,
                  y: (this.body.position.y + (other.position?.y ?? this.body.position.y)) * 0.5,
                };
            const { zone, sideSign } = localizeImpact(
              this.body.position.x,
              this.body.position.y,
              this.body.angle,
              this.width,
              this.length,
              contactPt,
            );
            const dealt = applyTruckImpactDamage(this.damage, speedPxS, zone, sideSign);
            this.lastDamageAt = now;
            this.lastImpactEvent = {
              x: contactPt.x,
              y: contactPt.y,
              speedPxS,
              zone,
              sideSign,
              target: 'truck',
              damageDealt: dealt,
              cargoDamageDealt: 0,
            };
            const tier = this.damage.chassis >= 80 ? 3 : this.damage.chassis >= 45 ? 2 : this.damage.chassis >= 20 ? 1 : 0;
            if (tier !== this.lastChassisVisualTier) {
              this.lastChassisVisualTier = tier;
              this.drawTruck();
            }
          }

          // Physical rebound against obstacles
          this.vLong = -this.vLong * 0.2;
          this.currentSpeed = this.vLong;
        }
      }
    };
    this.scene.matter.world.on('collisionstart', this.collisionHandler);
  }

  public setSurfaceGrip(grip: number) {
    this.surfaceGrip = Phaser.Math.Clamp(grip, 0.25, 1.0);
  }

  /**
   * Vector-road layer factor (asphalt 1.0 → dirt 0.68 → off-road 0.5).
   * Multiplied with the weather-driven surfaceGrip in the physics model.
   */
  public roadGrip: number = 1.0;

  public setRoadGrip(grip: number) {
    this.roadGrip = Phaser.Math.Clamp(grip, 0.16, 1.0);
  }

  /** Updates live road surface, world biome, and painted terrain material under the tractor. */
  public setEnvironmentSurface(
    surface: RoadSurface | 'offroad',
    biome: WorldBiome,
    paintedMaterial: string | null = null,
  ) {
    this.currentRoadSurface = surface;
    this.currentBiome = biome;
    this.currentTerrainMaterial = paintedMaterial;
    this.iceSlipWarning =
      (surface === 'ice' || paintedMaterial === 'glacier_ice') &&
      this.effectiveStats.iceGrip < 0.72;
  }

  /** Updates live water/soft-sand terrain hazard classification under the tractor. */
  public setTerrainHazard(kind: TerrainHazardSurface): void {
    this.hazardKind = kind;
    this.waterState =
      kind === 'water_deep' ? 'submerged' : kind === 'water_shallow' ? 'shallow' : 'none';
  }

  /** Clears soft-sand sink and water hazard states cleanly (e.g. after tow or reset). */
  public resetHazardState(): void {
    this.hazardKind = 'solid';
    this.waterState = 'none';
    this.sandSinkRatio = 0;
    this.isBoggedInSand = false;
  }

  /** Applies an external crosswind lateral velocity impulse (e.g. Desert sandstorm gusts). */
  public applyExternalLateralWind(dvLatPxS: number) {
    if (Math.abs(this.vLong) < 18) return;
    const cap = this.maxForwardSpeed * 0.35;
    this.vLat = Phaser.Math.Clamp(this.vLat + dvLatPxS, -cap, cap);
  }

  /** Sets live terrain altitude (m) and signed longitudinal grade (+ uphill, - downhill). */
  public setTerrainSlope(altitudeM: number, grade: number) {
    this.altitudeM = Math.max(0, altitudeM);
    this.terrainGrade = Phaser.Math.Clamp(grade, -0.25, 0.25);
  }

  /** Updates vertical layer & continuous ramp elevation (updates depth and Matter collision masks). */
  public setElevation(layer: 0 | 1, z: number, forceElevatedVisual: boolean = false) {
    this.elevationZ = Phaser.Math.Clamp(z, 0, 1);
    // Render above ramp/bridge graphics (depth 16) as soon as climbing a ramp (z >= 0.06) or on layer 1
    const elevatedVisual = forceElevatedVisual || layer === 1 || this.elevationZ >= 0.06;
    const targetDepth = elevatedVisual ? 20 : 10;
    if (this.container.depth !== targetDepth) {
      this.container.setDepth(targetDepth);
    }

    if (this.layer === layer) return;
    this.layer = layer;
    if (layer === 1) {
      this.body.collisionFilter.category = COLLISION_CAT.TRUCK_L1;
      this.body.collisionFilter.mask = COLLISION_MASK.TRUCK_L1;
      this.frontBody.collisionFilter.category = COLLISION_CAT.FRONT_L1;
      this.frontBody.collisionFilter.mask = COLLISION_MASK.FRONT_L1;
    } else {
      this.body.collisionFilter.category = COLLISION_CAT.TRUCK_L0;
      this.body.collisionFilter.mask = COLLISION_MASK.TRUCK_L0;
      this.frontBody.collisionFilter.category = COLLISION_CAT.FRONT_L0;
      this.frontBody.collisionFilter.mask = COLLISION_MASK.FRONT_L0;
    }
  }

  public setTouchSteer(steer: number) {
    this.touchInput.steer = Phaser.Math.Clamp(steer, -1, 1);
  }

  public setTouchThrottle(throttle: number) {
    this.touchInput.throttle = Phaser.Math.Clamp(throttle, 0, 1);
  }

  public setTouchBrake(brake: number) {
    this.touchInput.brake = Phaser.Math.Clamp(brake, 0, 1);
  }

  public setTouchGear(gear: 'D' | 'R') {
    this.touchInput.gear = gear;
  }

  public setTouchHandbrake(handbrake: boolean) {
    this.touchInput.handbrake = handbrake;
  }

  public setLightingEnabled(enabled: boolean) {
    this.lightingEnabled = enabled;
    this.wheelGraphics.setLighting(enabled);
    for (const img of this.frontWheelSprites) {
      img.setLighting(enabled);
    }
    this.rearWheelsGraphics.setLighting(enabled);
    this.cabGraphics.setLighting(enabled);
    this.damageGraphics.setLighting(enabled);
    this.cabSprite?.setLighting(enabled);
  }

  public setHeadlightMode(mode: HeadlightMode) {
    if (this.headlightMode === mode) return;
    this.headlightMode = mode;
    this.drawLights();
  }

  public setAutoHeadlights(enabled: boolean) {
    this.autoHeadlights = enabled;
    if (enabled && this.headlightMode === 'high') {
      this.setHeadlightMode('low');
    }
  }

  public toggleAutoHeadlights() {
    this.setAutoHeadlights(!this.autoHeadlights);
  }

  /**
   * Called each frame by MainScene's ambient-light/weather sensor when `autoHeadlights` is active.
   * Respects manual high-beam engagement until the driver switches high beams back off.
   */
  public applyAutoHeadlights(shouldTurnOn: boolean) {
    if (!this.autoHeadlights || this.headlightMode === 'high') return;
    const target: HeadlightMode = shouldTurnOn ? 'low' : 'off';
    if (this.headlightMode !== target) {
      this.setHeadlightMode(target);
    }
  }

  public toggleLowBeam() {
    if (this.headlightMode === 'low') {
      this.autoHeadlights = false;
      this.setHeadlightMode('off');
    } else {
      this.autoHeadlights = true;
      this.setHeadlightMode('low');
    }
  }

  public toggleHighBeam() {
    if (this.headlightMode === 'high') {
      this.setHeadlightMode(this.autoHeadlights ? 'low' : 'off');
    } else {
      this.autoHeadlights = true;
      this.setHeadlightMode('high');
    }
  }

  public cycleHeadlights() {
    const next: HeadlightMode =
      this.headlightMode === 'off' ? 'low' : this.headlightMode === 'low' ? 'high' : 'off';
    this.autoHeadlights = next !== 'off';
    this.setHeadlightMode(next);
  }

  public update(delta: number) {
    if (!this.body) return;

    // Clamped delta time for rock-solid stability
    const dt = Math.max(Math.min(delta / 1000, 0.033), 0.001);

    // 1. Steering Input (Analog Touch direct; Keyboard speed-sensitive & progressive)
    // Steering system damage slows steering response (heavier rack) in addition to lateral pull.
    const steerResponseScale = Phaser.Math.Linear(0.55, 1.0, Phaser.Math.Clamp(this.damage.steering / 100, 0, 1));
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const typingInDomInput =
      activeEl instanceof HTMLElement &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT' ||
        activeEl.isContentEditable);

    const keyUp = !typingInDomInput && ((this.cursors && this.cursors.up.isDown) || (this.keyW && this.keyW.isDown));
    const keyDown = !typingInDomInput && ((this.cursors && this.cursors.down.isDown) || (this.keyS && this.keyS.isDown));
    const keyLeft = !typingInDomInput && ((this.cursors && this.cursors.left.isDown) || (this.keyA && this.keyA.isDown));
    const keyRight = !typingInDomInput && ((this.cursors && this.cursors.right.isDown) || (this.keyD && this.keyD.isDown));
    const keyHandbrake = !typingInDomInput && Boolean(this.keySpace && this.keySpace.isDown);

    if (Math.abs(this.touchInput.steer) > 0.02) {
      const targetSteer = this.touchInput.steer * this.maxSteerAngle;
      this.keyboardSteer = this.touchInput.steer;
      this.currentSteerAngle = Phaser.Math.Linear(
        this.currentSteerAngle,
        targetSteer,
        Math.min(1, this.steerSpeed * dt * 3.5 * steerResponseScale)
      );
    } else {
      const kbDir = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
      // Keep full steering authority when stopped, creeping or reversing (<= 35 px/s forward)
      const speedNorm = Phaser.Math.Clamp((Math.max(0, this.vLong) - 35) / (this.maxForwardSpeed - 35), 0, 1);

      if (kbDir !== 0) {
        if (kbDir * this.keyboardSteer < -0.02) {
          // Brisk counter-steering back toward center so corrections never feel sluggish
          const counterRate = Phaser.Math.Linear(4.8, 3.6, speedNorm) * steerResponseScale;
          const step = counterRate * dt;
          if (Math.abs(this.keyboardSteer) <= step) {
            this.keyboardSteer = 0;
          } else {
            this.keyboardSteer += kbDir * step;
          }
        } else {
          // Progressive ramp: micro-taps near center stay gentle at road speed while
          // holding the key still reaches full lock rapidly during slow maneuvers
          const absKb = Math.abs(this.keyboardSteer);
          const minRate = Phaser.Math.Linear(1.9, 1.05, speedNorm);
          const maxRate = Phaser.Math.Linear(3.8, 2.3, speedNorm);
          const rate = Phaser.Math.Linear(minRate, maxRate, absKb) * steerResponseScale;
          this.keyboardSteer = Phaser.Math.Clamp(this.keyboardSteer + kbDir * rate * dt, -1, 1);
        }
      } else {
        // Self-aligning centering torque when keys are released
        const rollFactor = Phaser.Math.Clamp(Math.abs(this.vLong) / 80, 0, 1);
        const centerRate = Phaser.Math.Linear(2.2, 4.2, rollFactor) * steerResponseScale;
        const step = centerRate * dt;
        if (Math.abs(this.keyboardSteer) <= step) {
          this.keyboardSteer = 0;
        } else {
          this.keyboardSteer -= Math.sign(this.keyboardSteer) * step;
        }
      }

      // Non-linear sensitivity curve (finer control near straight-ahead, full 1.0 at lock)
      const absKb = Math.abs(this.keyboardSteer);
      const linearWeight = Phaser.Math.Linear(0.70, 0.45, speedNorm);
      const curvedNorm =
        Math.sign(this.keyboardSteer) * (linearWeight * absKb + (1 - linearWeight) * absKb * absKb);

      // Speed-dependent max keyboard angle (100% at maneuvers/reverse, ~68% at top forward speed)
      const maxKbAngleScale = Phaser.Math.Linear(1.0, 0.68, speedNorm);
      const targetSteer = curvedNorm * this.maxSteerAngle * maxKbAngleScale;

      const wheelTrackRate = Phaser.Math.Linear(14, 11, speedNorm) * steerResponseScale;
      this.currentSteerAngle = Phaser.Math.Linear(
        this.currentSteerAngle,
        targetSteer,
        Math.min(1, wheelTrackRate * dt)
      );
      if (kbDir === 0 && Math.abs(this.currentSteerAngle) < 0.002) {
        this.currentSteerAngle = 0;
      }
    }

    // 2. Throttle & Brake: Continuous Weighted Diesel Acceleration
    // When engine is off/starting or out of fuel, throttle produces no torque (natural coasting instead).
    const isEngineRunning = this.engineState === 'on' && !this.isOutOfFuel;
    const rawThrottleInput = keyUp || this.touchInput.throttle > 0.05;
    this.isThrottleRequestedWhileOff = !isEngineRunning && !this.isOutOfFuel && rawThrottleInput;
    const isThrottleActive = isEngineRunning && rawThrottleInput;
    const isBrakeActive = keyDown || this.touchInput.brake > 0.05;
    const isHandbrake = keyHandbrake || this.touchInput.handbrake;

    // Surface rolling resistance & longitudinal traction + mechanical wear + radiator cooling + upgrade scaling:
    const engineHp = this.damage.engine;
    const radiatorHp = typeof this.damage.radiator === 'number' ? this.damage.radiator : 100;
    const radiatorThermalScale =
      radiatorHp >= 55 ? 1.0 : Phaser.Math.Linear(0.76, 1.0, Phaser.Math.Clamp(radiatorHp / 55, 0, 1));
    const engineWearScale = Phaser.Math.Linear(0.76, 1.0, Phaser.Math.Clamp(this.wear.engine / 100, 0, 1));
    // Desert extreme-heat engine thermal derate (mitigated by Desert Cooling Kit)
    const overheatPowerScale =
      this.engineHeat >= 0.80
        ? Phaser.Math.Linear(1.0, 0.55, Phaser.Math.Clamp((this.engineHeat - 0.80) / 0.20, 0, 1))
        : 1.0;

    const enginePowerScale =
      (engineHp <= 15
        ? 0.34
        : engineHp >= 85
          ? 1.0
          : Phaser.Math.Linear(0.48, 1.0, (engineHp - 15) / 70)) *
      engineWearScale *
      radiatorThermalScale *
      overheatPowerScale;
    const engineMaxSpeedScale =
      (engineHp <= 15
        ? 0.35
        : engineHp >= 85
          ? 1.0
          : Phaser.Math.Linear(0.55, 1.0, (engineHp - 15) / 70)) *
      Phaser.Math.Linear(0.86, 1.0, Phaser.Math.Clamp(this.wear.engine / 100, 0, 1)) *
      Phaser.Math.Linear(0.84, 1.0, Phaser.Math.Clamp(radiatorHp / 55, 0, 1)) *
      Phaser.Math.Linear(1.0, 0.78, Phaser.Math.Clamp((this.engineHeat - 0.78) / 0.22, 0, 1));

    const effectiveGrip = this.getEffectiveTotalGrip();
    const surfaceLoss = Math.max(0, 1 - Math.min(1, effectiveGrip));
    const activeLoadDrag = Math.max(this.trailerRollingDragFactor, this.rigidPayloadDragFactor);
    const rawTrailerDragLoss = Math.max(0, activeLoadDrag - 1);
    const trailerDragLoss = rawTrailerDragLoss * this.effectiveStats.heavyLoadDragScale;
    const isOffroadDesertSand =
      this.currentRoadSurface === 'offroad' &&
      this.currentBiome === 'desert' &&
      this.currentTerrainMaterial !== 'oasis';
    const isDriveInputEngaged =
      isThrottleActive || (isEngineRunning && isBrakeActive && keyDown && !isHandbrake && this.vLong <= 2);
    this.sandSinkRatio = stepSandSinkRatio({
      currentSink: this.sandSinkRatio,
      hazardKind: this.hazardKind,
      sandGrip: this.effectiveStats.sandGrip,
      throttleActive: isDriveInputEngaged,
      absSpeedPx: Math.abs(this.vLong),
      dtSec: dt,
    });
    const hazardFx = computeHazardPhysicsEffects({
      hazardKind: this.hazardKind,
      sandSinkRatio: this.sandSinkRatio,
      sandGrip: this.effectiveStats.sandGrip,
    });
    this.isBoggedInSand = hazardFx.isBoggedInSand;

    const sandDragMult =
      this.hazardKind === 'soft_sand'
        ? 1.0
        : isOffroadDesertSand
          ? 1.42 - 0.30 * this.effectiveStats.sandGrip
          : 1.0;
    const rollingMult = (1 + surfaceLoss * 2.2) * (1 + trailerDragLoss) * sandDragMult * hazardFx.rollingMult;
    const chainsOnDryAsphalt =
      Boolean(this.upgrades.snowChainsMounted) &&
      (this.currentRoadSurface === 'asphalt' || this.currentRoadSurface === 'cobble');
    const chainsSpeedCapMult = chainsOnDryAsphalt ? 0.64 : 1.0;
    const effectiveMaxFwd =
      this.maxForwardSpeed *
      chainsSpeedCapMult *
      (1 - surfaceLoss * 0.45) *
      Math.max(0.65, 1 - trailerDragLoss * 0.35) *
      engineMaxSpeedScale *
      hazardFx.maxFwdMult;
    const effectiveMaxRev =
      this.maxReverseSpeed *
      Math.max(0.75, 1 - trailerDragLoss * 0.25) *
      Math.max(0.45, engineMaxSpeedScale) *
      hazardFx.maxRevMult;
    const surfaceAccelScale =
      (1 - surfaceLoss * 0.32) *
      Math.max(0.55, 1 - trailerDragLoss * 0.45) *
      enginePowerScale *
      hazardFx.accelMult;
    const coastDecel = 18 * rollingMult * dt;
    // Wet/low-grip asphalt stretches stopping distances; glacial ice without chains stretches
    // stopping distances dramatically (~3x). Keep >= 0.45 grip on the exact calibrated 0.62..1.0 curve.
    const brakeGripFactor =
      effectiveGrip < 0.45
        ? Phaser.Math.Linear(0.22, 0.79, Phaser.Math.Clamp((effectiveGrip - 0.14) / 0.31, 0, 1))
        : Phaser.Math.Linear(0.62, 1.0, Phaser.Math.Clamp(effectiveGrip, 0, 1));
    const effectiveBrake = this.getEffectiveBrakeForce() * brakeGripFactor;

    // Mountain slope gravity (positive grade = uphill pulling backward; negative grade = downhill pushing forward)
    const isLoadedHeavy = this.hasCoupledTrailer || this.rigidPayloadDragFactor > 1.05;
    const slopeMassMult = isLoadedHeavy
      ? 1.0 + Math.min(0.65, (activeLoadDrag - 1) * 1.4 + (this.hasCoupledTrailer ? 0.22 : 0.14))
      : 0.72;
    const slopeAccel = Math.abs(this.terrainGrade) > 0.008 ? -195 * this.terrainGrade * slopeMassMult : 0;
    const uphillRevMax =
      slopeAccel > 0
        ? effectiveMaxRev * Phaser.Math.Clamp(1 - Math.abs(this.terrainGrade) * 1.8, 0.48, 1.0)
        : effectiveMaxRev;

    this.isBraking = false;
    this.isAccelerating = false;
    let serviceBrakeLoad = 0;
    let slopeHandled = false;

    if (isHandbrake) {
      this.isBraking = true;
      serviceBrakeLoad = Math.abs(this.vLong) > 8 ? 0.8 : 0;
      const handbrakeForce = 300 * brakeGripFactor;
      if (this.vLong > 0) {
        this.vLong = Math.max(0, this.vLong - handbrakeForce * dt);
      } else if (this.vLong < 0) {
        this.vLong = Math.min(0, this.vLong + handbrakeForce * dt);
      }
      if (Math.abs(this.vLong) < 4) slopeHandled = true;
    } else if (isThrottleActive) {
      this.isAccelerating = true;
      const throttleMult = keyUp ? 1.0 : this.touchInput.throttle;

      if (this.touchInput.gear === 'D' || keyUp) {
        // Forward drive: progressive diesel torque curve + low-gear crawler reserve on steep climbs
        if (this.vLong < -2) {
          // Rolling backward: apply service brake to bring to standstill first
          this.vLong += effectiveBrake * dt;
          this.isBraking = true;
          serviceBrakeLoad = 0.85;
        } else if (this.vLong > effectiveMaxFwd) {
          // Entered a higher-resistance surface above its cruising speed: bleed excess smoothly
          this.vLong = Math.max(effectiveMaxFwd, this.vLong - coastDecel * 1.5);
        } else {
          const speedRatio = Math.min(Math.max(0, this.vLong) / effectiveMaxFwd, 1.0);
          const torqueFactor = Math.max(0.35, 1.0 - speedRatio * 0.65);
          let fwdAccel = this.engineAccel * torqueFactor * throttleMult * surfaceAccelScale;
          // 1st-gear crawler torque ensures loaded diesel trucks never stall on steep mountain climbs
          if (slopeAccel < 0 && speedRatio < 0.35) {
            const lowGearBlend = 1 - speedRatio / 0.35;
            const climbFloor = Math.abs(slopeAccel) + 18 * throttleMult * enginePowerScale;
            fwdAccel = Math.max(fwdAccel, Phaser.Math.Linear(fwdAccel, climbFloor, lowGearBlend));
          }
          const netFwd = fwdAccel + slopeAccel;
          const cap = slopeAccel > 0 ? effectiveMaxFwd * 1.28 : effectiveMaxFwd;
          this.vLong = Phaser.Math.Clamp(this.vLong + netFwd * dt, -effectiveMaxRev * 1.25, cap);
          slopeHandled = true;
        }
      } else {
        // Reverse drive in R gear (high-torque crawler gear ratio — slow but strong even uphill)
        if (this.vLong > 2) {
          this.vLong = Math.max(0, this.vLong - effectiveBrake * dt);
          this.isBraking = true;
          serviceBrakeLoad = 0.85;
          if (this.vLong <= 2) slopeHandled = true;
        } else {
          const revRatio = Math.min(Math.max(0, -this.vLong) / Math.max(1, uphillRevMax), 1.0);
          const revTorqueFactor = Math.max(0.55, 1.0 - revRatio * 0.45);
          let revAccel =
            this.engineAccel * 1.15 * revTorqueFactor * throttleMult * (1 - surfaceLoss * 0.25) * enginePowerScale;
          if (slopeAccel > 0) {
            revAccel = Math.max(revAccel, slopeAccel + 28 * throttleMult * enginePowerScale);
          }
          const netRev = -revAccel + slopeAccel;
          const minRevCap = slopeAccel < 0 ? -effectiveMaxRev * 1.2 : -uphillRevMax;
          this.vLong = Math.max(minRevCap, this.vLong + netRev * dt);
          slopeHandled = true;
        }
      }
    } else if (isBrakeActive) {
      this.isBraking = true;
      const brakeMult = keyDown ? 1.0 : this.touchInput.brake;

      if (!keyDown || !isEngineRunning) {
        // Service foot brake pedal (Touch) OR S key when engine is off/out of fuel (includes hill-hold when stopped):
        if (this.vLong > 1.5) {
          this.vLong = Math.max(0, this.vLong - effectiveBrake * brakeMult * dt);
          serviceBrakeLoad = brakeMult;
        } else if (this.vLong < -1.5) {
          this.vLong = Math.min(0, this.vLong + effectiveBrake * brakeMult * dt);
          serviceBrakeLoad = brakeMult;
        } else {
          this.vLong = 0;
          slopeHandled = true;
        }
      } else {
        // S key on keyboard (brakes forward first, then backs up with crawler reverse torque)
        if (this.vLong > 2.0) {
          this.vLong = Math.max(0, this.vLong - effectiveBrake * dt);
          serviceBrakeLoad = 1.0;
          if (this.vLong <= 2.0) slopeHandled = true;
        } else {
          // Crawler reverse on S key (slow, controlled, high diesel torque even backing uphill)
          this.isBraking = false;
          this.isAccelerating = true;
          const revRatio = Math.min(Math.max(0, -this.vLong) / Math.max(1, uphillRevMax), 1.0);
          const revTorqueFactor = Math.max(0.55, 1.0 - revRatio * 0.45);
          let revAccel =
            this.engineAccel * 1.1 * revTorqueFactor * brakeMult * (1 - surfaceLoss * 0.25) * enginePowerScale;
          if (slopeAccel > 0) {
            revAccel = Math.max(revAccel, slopeAccel + 28 * brakeMult * enginePowerScale);
          }
          const netRev = -revAccel + slopeAccel;
          const minRevCap = slopeAccel < 0 ? -effectiveMaxRev * 1.2 : -uphillRevMax;
          this.vLong = Math.max(minRevCap, this.vLong + netRev * dt);
          this.isReversing = true;
          slopeHandled = true;
        }
      }
    } else {
      // Natural rolling resistance (scaled by surface) and diesel engine compression coasting
      if (this.vLong > coastDecel) {
        this.vLong -= coastDecel;
      } else if (this.vLong < -coastDecel) {
        this.vLong += coastDecel;
      } else {
        this.vLong = 0;
      }
    }

    // ---- Mountain Slope Gravity (when coasting or braking in motion) ----
    if (slopeAccel !== 0 && !slopeHandled) {
      const downhillOverspeedCap = effectiveMaxFwd * 1.28;
      this.vLong = Phaser.Math.Clamp(
        this.vLong + slopeAccel * dt,
        -effectiveMaxRev * 1.25,
        downhillOverspeedCap,
      );
    }

    // ---- Brake thermal model (fade & cooling) & operational wear ----
    const absSpeedNorm = Phaser.Math.Clamp(Math.abs(this.vLong) / Math.max(1, this.maxForwardSpeed), 0, 1);
    const downhillBrakeHeatBoost = this.terrainGrade < -0.02 ? 1 + Math.abs(this.terrainGrade) * 5.5 : 1;
    const loadHeatFactor =
      (this.hasCoupledTrailer ? 1.35 : this.rigidPayloadDragFactor > 1.05 ? 1.24 : 0.85) * downhillBrakeHeatBoost;
    if (serviceBrakeLoad > 0.05 && absSpeedNorm > 0.08) {
      const heatGain =
        0.24 * serviceBrakeLoad * absSpeedNorm * loadHeatFactor * this.effectiveStats.brakeFadeRateMult * dt;
      this.brakeHeat = Phaser.Math.Clamp(this.brakeHeat + heatGain, 0, 1);
      // Gentle brake pad wear during active braking
      this.wear.brakes = Math.max(
        0,
        this.wear.brakes - 0.12 * serviceBrakeLoad * absSpeedNorm * this.effectiveStats.brakeWearMult * dt,
      );
    } else {
      const airflowCool = 0.08 + 0.1 * absSpeedNorm;
      this.brakeHeat = Math.max(0, this.brakeHeat - airflowCool * this.effectiveStats.brakeCoolRateMult * dt);
    }
    // ---- Desert / Radiator Engine Thermal Model ----
    const radHp = typeof this.damage.radiator === 'number' ? this.damage.radiator : 100;
    const desertCoolingActive = Boolean(this.effectiveStats.desertCooling);
    if (this.currentBiome === 'desert' || radHp < 60) {
      const biomeHeatBase = this.currentBiome === 'desert' ? 1.0 : 0.35;
      const radPenalty = radHp >= 75 ? 1.0 : 1.0 + ((75 - radHp) / 75) * 1.4;
      const throttleDemand = this.engineState === 'on' ? (this.isAccelerating ? 1.0 : 0.12) : 0;
      const uphillStress = this.terrainGrade > 0.01 ? 1 + this.terrainGrade * 6.5 : 1.0;
      const loadStress = 0.8 + (activeLoadDrag - 1) * 1.35 + (this.hasCoupledTrailer ? 0.22 : 0);
      const sandStress = isOffroadDesertSand ? 1.25 : 1.0;
      const coolingKitHeatMult = desertCoolingActive ? 0.42 : 1.0;
      const heatRate =
        0.030 * biomeHeatBase * radPenalty * throttleDemand * uphillStress * loadStress * sandStress * coolingKitHeatMult;
      const coolRate = (0.011 + 0.010 * absSpeedNorm) * (desertCoolingActive ? 1.55 : 1.0) * (this.isAccelerating ? 0.65 : 1.35);
      this.engineHeat = Phaser.Math.Clamp(this.engineHeat + (heatRate - coolRate) * dt, 0, 1);
    } else {
      const coldBiomeBoost = this.currentBiome === 'snow' ? 1.7 : this.currentBiome === 'alpine' ? 1.25 : 1.0;
      this.engineHeat = Math.max(0, this.engineHeat - (0.048 + 0.03 * absSpeedNorm) * coldBiomeBoost * dt);
    }
    const baseTempC =
      this.currentBiome === 'desert'
        ? 92
        : this.currentBiome === 'savanna'
          ? 89
          : this.currentBiome === 'snow'
            ? 78
            : 86;
    this.engineTempC = Math.round(Phaser.Math.Linear(baseTempC, 124, this.engineHeat));

    if (this.isAccelerating && absSpeedNorm > 0.05) {
      const overheatWearMult =
        (radHp >= 75 ? 1.0 : 1.0 + ((75 - radHp) / 75) * 2.2) *
        (this.engineHeat >= 0.78 ? 2.4 : 1.0);
      this.wear.engine = Math.max(
        0,
        this.wear.engine - 0.025 * absSpeedNorm * this.effectiveStats.engineWearMult * overheatWearMult * dt,
      );
    }
    if (absSpeedNorm > 0.05) {
      const turnStress = 1 + Math.abs(this.currentSteerAngle) * 1.4;
      const chainsAsphaltWearMult = chainsOnDryAsphalt ? 2.2 : 1.0;
      this.wear.tires = Math.max(
        0,
        this.wear.tires - 0.03 * absSpeedNorm * turnStress * this.effectiveStats.tireWearMult * chainsAsphaltWearMult * dt,
      );
    }

    this.isReversing = this.vLong < -2;
    // Map-scale speedometer conversion (~80 km/h highway baseline; see SPEED_PX_PER_KMH).
    this.speedKmh = pxPerSecToKmh(this.vLong);
    this.currentSpeed = this.vLong;

    // 3. Realistic Lateral Tire Grip (surface + tires + weather + suspension empty stability)
    const totalGrip = Math.min(1.0, effectiveGrip);
    const absSpeedPx = Math.abs(this.vLong);
    const wheelbase = this.wheelbase;
    const isSevereIceSlip = totalGrip < 0.45;

    // Low-speed maneuvering stays crisp in rain; on severe ice without chains/studded tires,
    // even moderate speeds suffer pronounced understeer and tail washout.
    const speedSteerBlend = isSevereIceSlip
      ? Phaser.Math.SmoothStep(absSpeedPx, 14, 95)
      : Phaser.Math.SmoothStep(absSpeedPx, 36, 145);
    const highSpeedSteerAuthority = isSevereIceSlip
      ? Phaser.Math.Clamp(Phaser.Math.Linear(0.36, 0.76, (totalGrip - 0.14) / 0.31), 0.36, 0.76)
      : Phaser.Math.Clamp(Phaser.Math.Linear(0.58, 1.0, totalGrip), 0.58, 1.0);
    const steerAuthority = Phaser.Math.Linear(1.0, highSpeedSteerAuthority, speedSteerBlend);

    const emptyStab = this.hasCoupledTrailer ? 1.0 : this.effectiveStats.emptyStabilityMult;
    const dampFloor = isSevereIceSlip ? 0.06 : 0.2;
    const gripLatDamping = Phaser.Math.Clamp(0.97 * totalGrip * emptyStab, dampFloor, 0.99);
    // Extra scrub only on low-grip surfaces while creeping, so a wet truck cannot
    // slide sideways during parking. Dry grip (totalGrip = 1) keeps the old value.
    const lowSpeedScrub = Phaser.Math.SmoothStep(absSpeedPx, 12, 70); // 0 stopped, 1 rolling
    const lowSpeedGripGuard = (1 - totalGrip) * (1 - lowSpeedScrub) * (isSevereIceSlip ? 0.42 : 0.8);
    const lateralDamping = Phaser.Math.Clamp(gripLatDamping + lowSpeedGripGuard, dampFloor, 0.995);
    // Framerate-independent slip decay (matches the old per-frame value at 60 fps)
    this.vLat *= Math.pow(1.0 - lateralDamping, dt * 60);

    // At speed on a low-grip surface the tail washes wide instead of following the
    // wheel: bleed lateral velocity opposite the turn direction.
    const slipSpeedThreshold = isSevereIceSlip ? 16 : 34;
    if (absSpeedPx > slipSpeedThreshold) {
      const yawDemand = (this.vLong / wheelbase) * Math.tan(this.currentSteerAngle);
      const slipDrive = (1 - totalGrip) * speedSteerBlend * (isSevereIceSlip ? 1.85 : 1.0);
      this.vLat += -Math.sign(yawDemand) * absSpeedPx * 4.0 * slipDrive * dt;
      const slipCap = this.maxForwardSpeed * (isSevereIceSlip ? 0.58 : 0.4);
      this.vLat = Phaser.Math.Clamp(this.vLat, -slipCap, slipCap);
    }
    if (Math.abs(this.vLat) < 0.1) this.vLat = 0;

    // 4. Ackermann Steering & Angular Velocity (rad/s) with model wheelbase & steering wear pull
    const steerWear = Math.max(0, (80 - this.damage.steering) / 80);
    const speedRollWeight = Phaser.Math.Clamp(absSpeedPx / 35, 0, 1);
    const pullBias = this.damage.steerPull * steerWear * 0.065 * speedRollWeight;
    const effectiveSteer = Phaser.Math.Clamp(
      this.currentSteerAngle * steerAuthority + pullBias,
      -this.maxSteerAngle,
      this.maxSteerAngle,
    );
    const omega = (this.vLong / wheelbase) * Math.tan(effectiveSteer);

    // 5. Apply Natural Velocity to Matter.js Body
    const angle = this.body.angle;
    const fwdX = Math.sin(angle);
    const fwdY = -Math.cos(angle);
    const latX = Math.cos(angle);
    const latY = Math.sin(angle);

    // Lateral velocity at center of mass due to rear axle pivot
    const rearAxleDist = wheelbase * 0.5;
    const pivotLatV = this.vLong * (rearAxleDist / wheelbase) * Math.tan(effectiveSteer);

    const targetVx = fwdX * this.vLong + latX * (this.vLat + pivotLatV);
    const targetVy = fwdY * this.vLong + latY * (this.vLat + pivotLatV);

    this.vx = targetVx;
    this.vy = targetVy;
    this.omega = omega;

    // In Matter.js, body.velocity is added to position every frame step.
    // Multiplying by dt applies true physical velocity (pixels per second).
    this.scene.matter.body.setVelocity(this.body, { x: targetVx * dt, y: targetVy * dt });
    this.scene.matter.body.setAngularVelocity(this.body, omega * dt);

    // 6. Visual container follows physics body
    this.container.setPosition(this.body.position.x, this.body.position.y);
    this.container.setRotation(this.body.angle);

    // ---- Fuel consumption (realistic scaled diesel / electric) -------------
    const dx = this.body.position.x - this._lastBodyX;
    const dy = this.body.position.y - this._lastBodyY;
    const moved = Math.hypot(dx, dy);
    this._lastBodyX = this.body.position.x;
    this._lastBodyY = this.body.position.y;
    this.consumeFuel(moved, dt);

    // 7. Keep the front-solid zone proxy glued to the tractor
    this.syncFrontBody();

    this.drawWheels();
    this.drawLights();
    this.updateRigidAnimation(dt);
  }

  /**
   * Advances vehicle-specific procedural animations for rigid/vocational trucks
   * (rotating concrete mixer drum + chute, hydraulic tipper bed + gravel spill,
   * articulating crane boom + outriggers, rigid box rear tail-lift, Tatra 8x8 winch/beacons).
   */
  private updateRigidAnimation(dt: number): void {
    if (!this.isRigid) {
      if (this.rigidWorkBlend > 0) {
        this.rigidWorkBlend = 0;
        this.rigidAnimGraphics.clear();
      }
      return;
    }

    // Driving away automatically stows manual PTO demo mode
    if (this.manualPtoActive && Math.abs(this.speedKmh) > 5) {
      this.manualPtoActive = false;
    }

    this.rigidAnimTime += dt;

    // Smooth deployment blend for active work modes or manual PTO preview
    const isWorking =
      this.rigidWorkMode === 'loading' ||
      this.rigidWorkMode === 'unloading' ||
      this.manualPtoActive;
    const targetBlend = isWorking ? 1 : 0;
    const blendRate = isWorking ? 2.6 : 3.2;
    if (this.rigidWorkBlend < targetBlend) {
      this.rigidWorkBlend = Math.min(targetBlend, this.rigidWorkBlend + blendRate * dt);
    } else if (this.rigidWorkBlend > targetBlend) {
      this.rigidWorkBlend = Math.max(targetBlend, this.rigidWorkBlend - blendRate * dt);
    }

    // Concrete mixer drum always spins smoothly in idle/drive, speeds up on throttle/loading, reverses on pour
    if (this.truckType === 'concrete_mixer_8x4') {
      let drumSpeed = 1.35;
      if (this.rigidWorkMode === 'unloading' || this.manualPtoActive) {
        drumSpeed = -4.2;
      } else if (this.rigidWorkMode === 'loading') {
        drumSpeed = 4.8;
      } else if (this.rigidWorkMode === 'loaded') {
        drumSpeed = 2.0 + (this.isAccelerating ? 1.4 : 0);
      } else if (this.isAccelerating) {
        drumSpeed = 2.4;
      }
      this.rigidDrumPhase = (this.rigidDrumPhase + drumSpeed * dt) % (Math.PI * 2);
    }

    this.drawRigidAnimations();
  }

  /** Draws procedural top-down overlays and mechanical animations for the 5 rigid trucks. */
  private drawRigidAnimations(): void {
    const g = this.rigidAnimGraphics;
    g.clear();
    if (!this.isRigid) return;

    const w = this.width;
    const l = this.length;
    const hw = w / 2;
    const hl = l / 2;
    const t = this.rigidAnimTime;
    const blend = this.rigidWorkBlend;
    const fill = this.manualPtoActive ? 0.85 : this.rigidPayloadRatio;
    const unloading = this.rigidWorkMode === 'unloading' || this.manualPtoActive;
    const loading = this.rigidWorkMode === 'loading';
    const beaconFlash = Math.sin(t * 11) > 0;
    const beaconAlt = Math.sin(t * 11 + Math.PI) > 0;

    // 1. BETONEIRA 8x4 — spinning helical drum stripes + rear discharge chute + roof amber beacon
    if (this.truckType === 'concrete_mixer_8x4') {
      const drumTop = -hl + l * 0.30;
      const drumH = l * 0.56;
      const drumW = w * 0.72;
      const drumHalfW = drumW / 2;
      const drumCenterY = drumTop + drumH * 0.5;

      // Subtle dark drum barrel mask so animated stripes read crisply over the top-down sprite
      g.fillStyle(0x1e293b, 0.28);
      g.fillRoundedRect(-drumHalfW, drumTop, drumW, drumH, 10);

      // 4 rolling diagonal chevron bands simulating cylindrical drum rotation
      const bandCount = 4;
      const phaseNorm = ((this.rigidDrumPhase / (Math.PI * 2)) % 1 + 1) % 1;
      for (let i = 0; i < bandCount; i++) {
        const u = (i / bandCount + phaseNorm) % 1;
        // Map u across drum width (-1..+1) with cosine depth shading
        const lat = (u * 2 - 1) * (drumHalfW - 2.5);
        const edgeAlpha = Math.max(0.15, 1 - Math.abs(lat) / drumHalfW);
        const stripeCol = i % 2 === 0 ? 0xf59e0b : 0xf8fafc;
        const y0 = drumTop + 6;
        const y1 = drumTop + drumH - 6;
        const twist = 6.5;
        g.lineStyle(3.2, stripeCol, 0.78 * edgeAlpha);
        g.lineBetween(
          Phaser.Math.Clamp(lat - twist * 0.4, -drumHalfW + 2, drumHalfW - 2),
          y0,
          Phaser.Math.Clamp(lat + twist * 0.6, -drumHalfW + 2, drumHalfW - 2),
          y1,
        );
      }

      // Drum steel rim rings & rear funnel collar
      g.lineStyle(1.4, 0x94a3b8, 0.65);
      g.strokeRoundedRect(-drumHalfW, drumTop, drumW, drumH, 9);
      g.lineStyle(1.8, 0xe2e8f0, 0.55);
      g.lineBetween(-drumHalfW + 1, drumCenterY, drumHalfW - 1, drumCenterY);

      // Loading concrete splash into top rear hopper
      if (loading && blend > 0.1) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 14);
        g.fillStyle(0x94a3b8, 0.85 * blend);
        g.fillCircle(0, drumTop + drumH - 5, 5 + 2.5 * pulse);
        g.fillStyle(0xe2e8f0, 0.7 * blend);
        g.fillCircle(Math.sin(t * 19) * 3, drumTop + drumH - 5, 2.4);
      }

      // Unloading / PTO: extend rear discharge chute & pour animated wet concrete stream
      if (unloading && blend > 0.05) {
        const chuteLen = 22 * blend;
        const sway = Math.sin(t * 2.6) * 0.32 * blend;
        const pivotY = hl - 3;
        const endX = Math.sin(sway) * chuteLen;
        const endY = pivotY + Math.cos(sway) * chuteLen;

        // Steel discharge chute
        g.lineStyle(6.5, 0x475569, 0.95);
        g.lineBetween(0, pivotY, endX, endY);
        g.lineStyle(3.4, 0x94a3b8, 0.95);
        g.lineBetween(0, pivotY, endX, endY);

        // Wet concrete stream + spreading puddle at tip
        if (blend > 0.45) {
          const flowAlpha = (blend - 0.45) / 0.55;
          const ripple = 0.65 + 0.35 * Math.sin(t * 12);
          g.lineStyle(2.4, 0xcbd5e1, 0.9 * flowAlpha);
          g.lineBetween(0, pivotY + 2, endX, endY + 2);
          g.fillStyle(0x94a3b8, 0.72 * flowAlpha);
          g.fillCircle(endX, endY + 4, 5.5 + 3.5 * ripple);
          g.fillStyle(0xdbeafe, 0.45 * flowAlpha);
          g.fillCircle(endX + Math.sin(t * 9) * 1.8, endY + 4, 2.8);
        }
      }

      // Rotating amber warning beacon on cab roof when loaded or working
      if (fill > 0.05 || blend > 0.05) {
        const by = -hl + 20;
        g.fillStyle(0xf59e0b, beaconFlash ? 0.95 : 0.3);
        g.fillCircle(0, by, 3.2);
        if (beaconFlash) {
          g.fillStyle(0xfbbf24, 0.32);
          g.fillCircle(0, by, 9.5);
        }
      }
      return;
    }

    // 2. VOLQUETE 6x4 — gravel load mound + hydraulic tipping bed + chrome rams + spilling aggregate
    if (this.truckType === 'tipper_6x4') {
      const bedTop = -hl + l * 0.32;
      const bedH = l * 0.58;
      const bedW = w * 0.78;
      const bedHalfW = bedW / 2;
      const tipShift = unloading ? 10 * blend : 0;

      // Twin chrome hydraulic lift cylinders extending between cab and raised bed
      if (unloading && blend > 0.08) {
        const ramTop = bedTop - 4;
        const ramLen = 8 + tipShift * 1.15;
        g.lineStyle(3.2, 0xe2e8f0, 0.95 * blend);
        g.lineBetween(-6, ramTop, -6, ramTop + ramLen);
        g.lineBetween(6, ramTop, 6, ramTop + ramLen);
        g.lineStyle(1.4, 0x38bdf8, 0.6 * blend);
        g.lineBetween(-6, ramTop + 2, -6, ramTop + ramLen - 2);
        g.lineBetween(6, ramTop + 2, 6, ramTop + ramLen - 2);
      }

      // Dump bed visual frame (shifts backward slightly + brightens rim as it tips upward toward camera)
      const activeBedTop = bedTop + tipShift;
      const activeBedH = bedH - tipShift * 0.35;
      if (unloading && blend > 0.05) {
        g.fillStyle(0x000000, 0.36 * blend);
        g.fillRoundedRect(-bedHalfW + 3, activeBedTop + 5, bedW, activeBedH, 4);
        g.fillStyle(0xd97706, 0.25 * blend);
        g.fillRoundedRect(-bedHalfW, activeBedTop, bedW, activeBedH, 3);
        g.lineStyle(2, 0xfbbf24, 0.9 * blend);
        g.strokeRoundedRect(-bedHalfW, activeBedTop, bedW, activeBedH, 3);
      }

      // Gravel / inert aggregate mound inside dump bed
      const visibleFill = unloading ? Math.max(0, fill * (1 - blend * 0.65)) : fill;
      if (visibleFill > 0.04) {
        const padX = 3;
        const padY = 4;
        const mw = (bedW - padX * 2) * (0.65 + 0.35 * visibleFill);
        const mh = (activeBedH - padY * 2) * (0.35 + 0.65 * visibleFill);
        const my = activeBedTop + activeBedH * 0.5;
        g.fillStyle(0x92785c, 0.92);
        g.fillRoundedRect(-mw / 2, my - mh / 2, mw, mh, 6);
        g.fillStyle(0xb8a082, 0.78);
        g.fillRoundedRect(-mw * 0.36, my - mh * 0.34, mw * 0.72, mh * 0.68, 5);
        // Aggregate stone speckles
        g.fillStyle(0x574837, 0.75);
        g.fillCircle(-mw * 0.2, my - mh * 0.18, 2.2);
        g.fillCircle(mw * 0.18, my + mh * 0.12, 2.5);
        g.fillCircle(-mw * 0.08, my + mh * 0.22, 1.9);
        g.fillCircle(mw * 0.22, my - mh * 0.2, 1.8);
        g.fillStyle(0xe7dec8, 0.55);
        g.fillCircle(0, my - mh * 0.04, 2.0);
        g.fillCircle(-mw * 0.15, my + mh * 0.04, 1.5);
      }

      // Falling pebbles during loading
      if (loading && blend > 0.1) {
        const dropY = activeBedTop + activeBedH * 0.45 + Math.sin(t * 16) * 4;
        g.fillStyle(0xd6c7b2, 0.9 * blend);
        g.fillCircle(-4, dropY, 2.4);
        g.fillCircle(3, dropY - 3, 2.1);
        g.fillCircle(0, dropY + 3, 2.6);
      }

      // Open tailgate + growing spilled gravel mound + dust cloud behind truck during unloading
      if (unloading && blend > 0.35) {
        const spill = (blend - 0.35) / 0.65;
        const gateY = hl + 2;
        g.lineStyle(2.4, 0xf59e0b, 0.95 * spill);
        g.lineBetween(-bedHalfW + 1, gateY, bedHalfW - 1, gateY);
        // Spilling gravel pile
        const pileR = 7 + 9 * spill;
        g.fillStyle(0x92785c, 0.84 * spill);
        g.fillEllipse(0, hl + 9 + 4 * spill, pileR * 1.9, pileR * 1.25);
        g.fillStyle(0xc4b097, 0.65 * spill);
        g.fillEllipse(0, hl + 8 + 3 * spill, pileR * 1.15, pileR * 0.72);
        // Subtle animated dust puffs
        const puff = (t * 2.2) % 1;
        g.fillStyle(0xe5e0d5, 0.32 * (1 - puff) * spill);
        g.fillCircle(-7 - puff * 6, hl + 12 + puff * 8, 3.5 + puff * 4);
        g.fillCircle(7 + puff * 6, hl + 12 + puff * 8, 3.5 + puff * 4);
      }

      // Amber cab work beacon
      if (fill > 0.05 || blend > 0.05) {
        const by = -hl + 18;
        g.fillStyle(0xf59e0b, beaconFlash ? 0.95 : 0.3);
        g.fillCircle(-7, by, 2.4);
        g.fillCircle(7, by, 2.4);
        if (beaconFlash) {
          g.fillStyle(0xfbbf24, 0.28);
          g.fillCircle(-7, by, 7.5);
          g.fillCircle(7, by, 7.5);
        }
      }
      return;
    }

    // 3. PRANCHA COM GRUA 6x2 — hydraulic outriggers + knuckle-boom crane swinging + machinery crate
    if (this.truckType === 'flatbed_crane_6x2') {
      const craneBaseY = -hl + l * 0.34;
      const deckTop = -hl + l * 0.43;
      const deckH = l * 0.48;
      const deckCenterY = deckTop + deckH * 0.5;

      // Hydraulic stabilizer outriggers extending laterally on both sides during work
      if (blend > 0.05) {
        const outLen = 17 * blend;
        const outY = craneBaseY + 3;
        // Outrigger beams
        g.fillStyle(0xf59e0b, 0.95);
        g.fillRect(-hw - outLen, outY - 2.5, outLen + 2, 5);
        g.fillRect(hw - 2, outY - 2.5, outLen + 2, 5);
        // Black/yellow hazard stripes & stabilizer foot pads
        g.fillStyle(0x0f172a, 0.95);
        g.fillRect(-hw - outLen - 3, outY - 4.5, 6, 9);
        g.fillRect(hw + outLen - 3, outY - 4.5, 6, 9);
        g.lineStyle(1.4, 0xfacc15, 0.95);
        g.strokeRect(-hw - outLen - 3, outY - 4.5, 6, 9);
        g.strokeRect(hw + outLen - 3, outY - 4.5, 6, 9);
      }

      // Cargo crate / industrial generator on the flatbed
      const cargoVisibleOnDeck = fill > 0.05 && (!unloading || blend < 0.55);
      if (cargoVisibleOnDeck) {
        const cw = w * 0.64;
        const ch = deckH * 0.62 * (0.55 + 0.45 * fill);
        g.fillStyle(0x1d4ed8, 0.92);
        g.fillRoundedRect(-cw / 2, deckCenterY - ch / 2, cw, ch, 3);
        g.lineStyle(1.8, 0x93c5fd, 0.85);
        g.strokeRoundedRect(-cw / 2, deckCenterY - ch / 2, cw, ch, 3);
        // Tie-down orange straps
        g.lineStyle(1.8, 0xf97316, 0.95);
        g.lineBetween(-cw / 2 - 2, deckCenterY - ch * 0.22, cw / 2 + 2, deckCenterY - ch * 0.22);
        g.lineBetween(-cw / 2 - 2, deckCenterY + ch * 0.22, cw / 2 + 2, deckCenterY + ch * 0.22);
      }

      // Articulated hydraulic knuckle-boom crane (stowed across behind cab, swings out to starboard when working)
      const swingProgress = blend > 0.02
        ? (loading || unloading
            ? Math.sin(t * 2.1) * 0.22 + 0.78
            : 0.85) * blend
        : 0;
      // Slewing angle: 0 = stowed across (-X to +X), +1 = extended out to right (+X) and slightly aft
      const boomAngle = Phaser.Math.Linear(-Math.PI * 0.5, 0.22, swingProgress);
      const boomLen1 = 15 + 11 * swingProgress;
      const boomLen2 = 10 + 14 * swingProgress;
      const elbowX = Math.cos(boomAngle) * boomLen1;
      const elbowY = craneBaseY + Math.sin(boomAngle) * boomLen1;
      const tipX = elbowX + Math.cos(boomAngle + 0.25 * (1 - swingProgress)) * boomLen2;
      const tipY = elbowY + Math.sin(boomAngle + 0.25 * (1 - swingProgress)) * boomLen2;

      // Turret pedestal
      g.fillStyle(0x0f172a, 0.95);
      g.fillCircle(0, craneBaseY, 6);
      g.fillStyle(0xf59e0b, 0.95);
      g.fillCircle(0, craneBaseY, 4);

      if (blend > 0.04) {
        // Boom shadow
        g.lineStyle(5, 0x000000, 0.35 * blend);
        g.lineBetween(2, craneBaseY + 3, elbowX + 2, elbowY + 3);
        g.lineBetween(elbowX + 2, elbowY + 3, tipX + 2, tipY + 3);
        // Main yellow knuckle-boom
        g.lineStyle(5.2, 0xeab308, 0.98);
        g.lineBetween(0, craneBaseY, elbowX, elbowY);
        g.lineStyle(3.6, 0xfacc15, 0.98);
        g.lineBetween(elbowX, elbowY, tipX, tipY);
        // Hydraulic ram + joint pin
        g.fillStyle(0x1e293b, 1);
        g.fillCircle(elbowX, elbowY, 3);
        g.fillStyle(0xe2e8f0, 1);
        g.fillCircle(tipX, tipY, 2.5);

        // Suspended machinery load swinging under crane hook
        if (swingProgress > 0.45) {
          const loadAlpha = (swingProgress - 0.45) / 0.55;
          g.fillStyle(0x000000, 0.35 * loadAlpha);
          g.fillRoundedRect(tipX - 8, tipY - 5, 18, 14, 2);
          g.fillStyle(0x2563eb, 0.94 * loadAlpha);
          g.fillRoundedRect(tipX - 9, tipY - 7, 18, 14, 2);
          g.lineStyle(1.5, 0xbfdbfe, 0.9 * loadAlpha);
          g.strokeRoundedRect(tipX - 9, tipY - 7, 18, 14, 2);
        }
      }

      // Amber cab beacon when outriggers/crane active
      if (blend > 0.05) {
        const by = -hl + 16;
        g.fillStyle(0xf59e0b, beaconFlash ? 0.95 : 0.3);
        g.fillCircle(0, by, 3);
        if (beaconFlash) {
          g.fillStyle(0xfbbf24, 0.3);
          g.fillCircle(0, by, 9);
        }
      }
      return;
    }

    // 4. RÍGIDO DE DISTRIBUIÇÃO / ESCOLA 4x2 — rear hydraulic tail-lift + sliding urban pallets + hazard flashers
    if (this.truckType === 'school_rigid_4x2') {
      if (blend > 0.05) {
        const liftLen = 18 * blend;
        const liftW = w * 0.82;
        const rearY = hl - 1;

        // Rear barn doors swung open to sides
        g.lineStyle(2.5, 0xe2e8f0, 0.92 * blend);
        g.lineBetween(-hw + 2, rearY, -hw - 5 * blend, rearY + 7 * blend);
        g.lineBetween(hw - 2, rearY, hw + 5 * blend, rearY + 7 * blend);

        // Silver hydraulic tail-lift platform extending out the back
        g.fillStyle(0x000000, 0.32 * blend);
        g.fillRoundedRect(-liftW / 2 + 2, rearY + 2, liftW, liftLen, 2);
        g.fillStyle(0xcbd5e1, 0.95 * blend);
        g.fillRoundedRect(-liftW / 2, rearY, liftW, liftLen, 2);
        g.lineStyle(1.4, 0x475569, 0.9 * blend);
        g.strokeRoundedRect(-liftW / 2, rearY, liftW, liftLen, 2);
        // Yellow safety edge on tail-lift
        g.fillStyle(0xfacc15, 0.95 * blend);
        g.fillRect(-liftW / 2 + 1, rearY + liftLen - 2.5, liftW - 2, 2.5);

        // Animated pallet crate moving onto/off the tail-lift
        if (blend > 0.35) {
          const cycle = (t * 0.9) % 1;
          const slide = loading ? 1 - cycle : cycle;
          const py = rearY + 2 + slide * (liftLen - 10);
          g.fillStyle(0xb45309, 0.95);
          g.fillRoundedRect(-7, py, 14, 9, 1.5);
          g.lineStyle(1.2, 0xfde68a, 0.9);
          g.strokeRoundedRect(-7, py, 14, 9, 1.5);
        }

        // Amber hazard flashers on rear corners while loading/unloading
        if (beaconFlash) {
          g.fillStyle(0xf59e0b, 0.95);
          g.fillCircle(-hw + 3, rearY - 2, 3);
          g.fillCircle(hw - 3, rearY - 2, 3);
          g.fillStyle(0xfbbf24, 0.3);
          g.fillCircle(-hw + 3, rearY - 2, 7.5);
          g.fillCircle(hw - 3, rearY - 2, 7.5);
        }
      }
      return;
    }

    // 5. TATRA PHOENIX 8x8 — heavy expedition cargo deck + winch cable + alternating dual roof lightbar
    if (this.truckType === 'tatra_phoenix_8x8') {
      const deckTop = -hl + l * 0.34;
      const deckH = l * 0.54;
      const deckW = w * 0.74;
      const deckCenterY = deckTop + deckH * 0.5;

      // Expedition crates + tied canvas cargo on rear deck when loaded
      if (fill > 0.05) {
        const ch = deckH * (0.35 + 0.55 * fill);
        g.fillStyle(0x065f46, 0.9);
        g.fillRoundedRect(-deckW / 2, deckCenterY - ch / 2, deckW, ch, 3);
        g.lineStyle(1.6, 0x34d399, 0.85);
        g.strokeRoundedRect(-deckW / 2, deckCenterY - ch / 2, deckW, ch, 3);
        // Strapped cross-webbing
        g.lineStyle(1.5, 0xf59e0b, 0.9);
        g.lineBetween(-deckW / 2 + 2, deckCenterY - ch / 2 + 2, deckW / 2 - 2, deckCenterY + ch / 2 - 2);
        g.lineBetween(deckW / 2 - 2, deckCenterY - ch / 2 + 2, -deckW / 2 + 2, deckCenterY + ch / 2 - 2);
      }

      // Rear hydraulic ramp & winch cable hauling expedition crates during work/PTO
      if (blend > 0.05) {
        const rampLen = 19 * blend;
        const rearY = hl - 1;
        g.fillStyle(0x334155, 0.94 * blend);
        g.fillRoundedRect(-deckW * 0.45, rearY, deckW * 0.9, rampLen, 2);
        g.lineStyle(1.6, 0x10b981, 0.9 * blend);
        g.strokeRoundedRect(-deckW * 0.45, rearY, deckW * 0.9, rampLen, 2);
        // Steel winch cable reeling in/out
        const cycle = (t * 0.85) % 1;
        const crateOffset = loading ? (1 - cycle) * (rampLen - 6) : cycle * (rampLen - 6);
        g.lineStyle(1.6, 0xe2e8f0, 0.95 * blend);
        g.lineBetween(0, deckTop + 4, 0, rearY + crateOffset + 4);
        g.fillStyle(0x059669, 0.95 * blend);
        g.fillRoundedRect(-6.5, rearY + crateOffset, 13, 8, 1.5);
        g.lineStyle(1.2, 0xa7f3d0, 0.9 * blend);
        g.strokeRoundedRect(-6.5, rearY + crateOffset, 13, 8, 1.5);
      }

      // Alternating dual amber expedition roof lightbar when loaded or working
      if (fill > 0.05 || blend > 0.05) {
        const by = -hl + 19;
        g.fillStyle(0x0f172a, 0.9);
        g.fillRoundedRect(-11, by - 2.2, 22, 4.4, 2);
        g.fillStyle(0xf59e0b, beaconFlash ? 1 : 0.22);
        g.fillCircle(-6.5, by, 2.5);
        g.fillStyle(0xf59e0b, beaconAlt ? 1 : 0.22);
        g.fillCircle(6.5, by, 2.5);
        if (beaconFlash) {
          g.fillStyle(0xfbbf24, 0.34);
          g.fillCircle(-6.5, by, 8);
        }
        if (beaconAlt) {
          g.fillStyle(0xfbbf24, 0.34);
          g.fillCircle(6.5, by, 8);
        }
      }
    }
  }

  /**
   * Keeps the front-solid proxy glued to the tractor. When Matter resolves a
   * contact against a trailer's nose zone it displaces the proxy; that
   * correction is transferred onto the main body so the cab physically rides
   * against the trailer instead of clipping through it.
   */
  public syncFrontBody() {
    const a = this.body.angle;
    const ox = (this.frontDepth / 2) * Math.sin(a);
    const oy = -(this.frontDepth / 2) * Math.cos(a);

    if (this.frontDesired) {
      const cx = this.frontBody.position.x - this.frontDesired.x;
      const cy = this.frontBody.position.y - this.frontDesired.y;
      const mag = Math.hypot(cx, cy);
      if (mag > 0.05 && mag < 40) {
        // Clamp the transferred correction for smooth contact response
        const k = Math.min(1, 8 / mag);
        this.scene.matter.body.setPosition(this.body, {
          x: this.body.position.x + cx * k,
          y: this.body.position.y + cy * k,
        });
      }
    }

    this.frontDesired = { x: this.body.position.x + ox, y: this.body.position.y + oy };
    this.scene.matter.body.setPosition(this.frontBody, { x: this.frontDesired.x, y: this.frontDesired.y });
    this.scene.matter.body.setAngle(this.frontBody, a);
    this.scene.matter.body.setVelocity(this.frontBody, { x: this.body.velocity.x, y: this.body.velocity.y });
  }

  private drawTruck() {
    const g = this.cabGraphics;
    const dg = this.damageGraphics;
    g.clear();
    dg.clear();

    const spec = TRUCK_CATALOG[this.truckType] ?? TRUCK_CATALOG.iveco_daily_4x2;
    const cabAccent = spec.cabColor;
    const trimAccent = spec.accentColor;

    const w = this.width;
    const l = this.length;
    const hw = w / 2;
    const hl = l / 2;

    const spriteKey = SpriteRegistry.getTruckKey(this.truckType);
    const hasSprite = SpriteRegistry.hasTexture(this.scene, spriteKey);
    this.usingCabSprite = hasSprite;

    if (hasSprite) {
      // Subtle grounded contact shadow beneath the tractor
      g.fillStyle(0x000000, 0.34);
      g.fillRoundedRect(-hw + 2, -hl + 3, w, l, 7);

      if (!this.cabSprite) {
        this.cabSprite = this.scene.add.image(0, 0, spriteKey).setOrigin(0.5, 0.5).setLighting(this.lightingEnabled);
        // Place right after cabGraphics (above ground shadow & steered front wheels, below damage & lights)
        const insertIdx = this.container.getIndex(this.cabGraphics) + 1;
        this.container.addAt(this.cabSprite, insertIdx);
      } else {
        this.cabSprite.setTexture(spriteKey).setVisible(true).setLighting(this.lightingEnabled);
      }
      // Side mirrors extend ~18% beyond the physical cab width while chassis aligns 1:1 with Matter.js
      this.cabSprite.setDisplaySize(w * 1.18, l + 4);
      this.rearWheelsGraphics.clear();
    } else {
      if (this.cabSprite) {
        this.cabSprite.setVisible(false);
      }

      // Procedural vector fallback
      g.fillStyle(0x131a29, 1);
      g.lineStyle(2, cabAccent, 0.92);
      g.fillRoundedRect(-hw, -hl, w, l, 6);
      g.strokeRoundedRect(-hw, -hl, w, l, 6);

      // Heavy-duty bullbar / front bumper (reinforced on 6x4 and 8x4)
      g.fillStyle(0x0a0e17, 1);
      g.fillRect(-hw + 2, -hl, w - 4, spec.axleRank >= 2 ? 12 : 10);
      g.lineStyle(1.4, trimAccent, 0.75);
      g.strokeRect(-hw + 2, -hl, w - 4, spec.axleRank >= 2 ? 12 : 10);

      // Cab roof colored by truck model (scaled to chassis length)
      const cabH = Math.min(spec.axleRank === 3 ? 46 : spec.axleRank === 2 ? 43 : 35, l * 0.48);
      g.fillStyle(cabAccent, 0.38);
      g.fillRoundedRect(-hw + 4, -hl + 8, w - 8, cabH, 4);
      g.lineStyle(2, trimAccent, 0.88);
      g.strokeRoundedRect(-hw + 4, -hl + 8, w - 8, cabH, 4);

      // Roof racing / fleet stripe (differentiates 6x4 / 8x4 heavy tractors)
      g.fillStyle(trimAccent, 0.55);
      if (spec.axleRank >= 2) {
        g.fillRect(-5, -hl + 24, 10, Math.max(8, cabH - 20));
      } else {
        g.fillRect(-3, -hl + 24, 6, Math.max(6, cabH - 20));
      }

      // Heavy air-intake / beacon bar behind cab on 8x4 models
      if (spec.axleRank === 3) {
        g.fillStyle(0x1e293b, 1);
        g.fillRect(-hw + 6, -hl + cabH + 9, w - 12, 7);
        g.fillStyle(0xf59e0b, 0.95);
        g.fillCircle(-hw + 12, -hl + cabH + 12, 2.5);
        g.fillCircle(hw - 12, -hl + cabH + 12, 2.5);
      }

      // Windshield
      g.fillStyle(0x0284c7, 0.85);
      g.fillRoundedRect(-hw + 7, -hl + 11, w - 14, 12, 2);

      // Side Mirrors
      g.fillStyle(trimAccent, 0.95);
      g.fillRect(-hw - 4, -hl + 12, 3.5, 11);
      g.fillRect(hw + 0.5, -hl + 12, 3.5, 11);

      // Fifth Wheel Plate (positioned at dynamic hitchOffsetY)
      const hitchY = this.hitchOffsetY;
      const plateR = Math.min(13, hw - 4);
      g.fillStyle(0x0f172a, 1);
      g.lineStyle(2, 0xfacc15, 0.95);
      g.fillCircle(0, hitchY, plateR);
      g.strokeCircle(0, hitchY, plateR);

      g.lineStyle(3, 0xfacc15, 1);
      g.beginPath();
      g.moveTo(0, hitchY);
      g.lineTo(0, Math.min(hl - 1, hitchY + plateR));
      g.strokePath();
    }

    // Subtle visual wear marks when chassis is damaged (renders cleanly over both sprite and vector cab)
    if (this.damage.chassis < 80) {
      const wearAlpha = this.damage.chassis < 45 ? 0.85 : 0.55;
      dg.lineStyle(1.8, 0xf97316, wearAlpha);
      dg.lineBetween(-hw + 5, -hl + 3, -hw + 14, -hl + 14);
      dg.lineBetween(hw - 6, -hl + 18, hw - 15, -hl + 28);
      if (this.damage.chassis < 45) {
        dg.lineStyle(2, 0xef4444, 0.8);
        dg.lineBetween(-hw + 10, -hl + 12, hw - 10, -hl + 24);
        dg.fillStyle(0x1f2937, 0.85);
        dg.fillRect(-6, -hl - 1, 12, 4); // dented front grille
      }
    }
  }

  private drawWheels() {
    const spec = TRUCK_CATALOG[this.truckType] ?? TRUCK_CATALOG.iveco_daily_4x2;
    const steerQ = Math.round(this.currentSteerAngle * 200);
    const chainsMounted = Boolean(this.upgrades.snowChainsMounted);
    const wheelTexKey = chainsMounted ? 'part_wheel_chains_overlay' : 'part_wheel_tire_topdown';
    const hasWheelSprite = SpriteRegistry.hasTexture(this.scene, wheelTexKey);
    const key = `${spec.axleConfig}|${steerQ}|${this.usingCabSprite ? 1 : 0}|${chainsMounted ? 1 : 0}|${hasWheelSprite ? 1 : 0}`;
    if (key === this.lastWheelsKey) return;
    this.lastWheelsKey = key;

    const g = this.wheelGraphics;
    const gRear = this.rearWheelsGraphics;
    g.clear();
    gRear.clear();

    const hw = this.width / 2;
    const frontY = -this.length / 2 + Math.min(18, this.length * 0.21);
    const rearY = this.length / 2 - Math.min(20, this.length * 0.22);

    const drawTire = (
      ctx: Phaser.GameObjects.Graphics,
      x: number, y: number, angle: number,
      tw: number, th: number, lineColor: number, withHub: boolean, withChains: boolean = false
    ) => {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const toLocal = (lx: number, ly: number) => ({ x: x + lx * c - ly * s, y: y + lx * s + ly * c });
      const corners = [
        toLocal(-tw / 2, -th / 2),
        toLocal(tw / 2, -th / 2),
        toLocal(tw / 2, th / 2),
        toLocal(-tw / 2, th / 2),
      ];

      ctx.fillStyle(0x0f172a, 1);
      ctx.lineStyle(1.5, lineColor, 0.85);
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      ctx.lineTo(corners[1].x, corners[1].y);
      ctx.lineTo(corners[2].x, corners[2].y);
      ctx.lineTo(corners[3].x, corners[3].y);
      ctx.closePath();
      ctx.fillPath();
      ctx.strokePath();

      if (withChains) {
        ctx.lineStyle(1.3, 0xe2e8f0, 0.92);
        const halfW = tw * 0.45;
        for (const frac of [-0.32, 0, 0.32]) {
          const y0 = th * (frac - 0.12);
          const y1 = th * (frac + 0.12);
          const a = toLocal(-halfW, y0);
          const b = toLocal(halfW, y1);
          const d = toLocal(halfW, y0);
          const e = toLocal(-halfW, y1);
          ctx.lineBetween(a.x, a.y, b.x, b.y);
          ctx.lineBetween(d.x, d.y, e.x, e.y);
        }
      }

      if (withHub) {
        ctx.fillStyle(0x475569, 1);
        ctx.fillCircle(x, y, Math.min(tw, th) * 0.22);
      }
    };

    // Steered front axle #1 (and #2 on 8x4 heavy haulers) — tucked cleanly under fenders when sprite is active
    const frontOffsetX = this.usingCabSprite ? hw - 2 : hw + 1;
    const frontRimColor = this.usingCabSprite ? 0x334155 : spec.accentColor;
    const frontWheels: Array<{ x: number; y: number; angle: number; w: number; h: number }> = [
      {
        x: -frontOffsetX,
        y: frontY,
        angle: this.currentSteerAngle,
        w: chainsMounted ? 8 : 7,
        h: chainsMounted ? 18 : 17,
      },
      {
        x: frontOffsetX,
        y: frontY,
        angle: this.currentSteerAngle,
        w: chainsMounted ? 8 : 7,
        h: chainsMounted ? 18 : 17,
      },
    ];
    if (spec.axleConfig === '8x4') {
      frontWheels.push(
        {
          x: -frontOffsetX,
          y: frontY + 20,
          angle: this.currentSteerAngle * 0.72,
          w: chainsMounted ? 8 : 7,
          h: chainsMounted ? 17 : 16,
        },
        {
          x: frontOffsetX,
          y: frontY + 20,
          angle: this.currentSteerAngle * 0.72,
          w: chainsMounted ? 8 : 7,
          h: chainsMounted ? 17 : 16,
        },
      );
    }

    if (hasWheelSprite) {
      while (this.frontWheelSprites.length < frontWheels.length) {
        const img = this.scene.add
          .image(0, 0, wheelTexKey)
          .setOrigin(0.5, 0.5)
          .setLighting(this.lightingEnabled);
        const insertIdx = Math.max(0, this.container.getIndex(this.wheelGraphics) + 1);
        this.container.addAt(img, insertIdx);
        this.frontWheelSprites.push(img);
      }
      for (let i = 0; i < this.frontWheelSprites.length; i++) {
        const img = this.frontWheelSprites[i];
        if (i < frontWheels.length) {
          const fw = frontWheels[i];
          img
            .setTexture(wheelTexKey)
            .setPosition(fw.x, fw.y)
            .setRotation(fw.angle)
            .setDisplaySize(fw.w, fw.h)
            .setLighting(this.lightingEnabled)
            .setVisible(true);
        } else {
          img.setVisible(false);
        }
      }
    } else {
      for (const img of this.frontWheelSprites) {
        img.setVisible(false);
      }
      for (const fw of frontWheels) {
        drawTire(g, fw.x, fw.y, fw.angle, fw.w, fw.h, frontRimColor, false, chainsMounted);
      }
    }

    // Rear mudguards/tires are already rendered in high detail inside 2D truck sprites
    if (this.usingCabSprite) return;

    const drawRearDualAxle = (ay: number, th: number) => {
      drawTire(gRear, -hw - 3, ay, 0, 8, th, 0x64748b, true, chainsMounted);
      drawTire(gRear, hw - 3, ay, 0, 8, th, 0x64748b, true, chainsMounted);
      drawTire(gRear, -hw + 5, ay, 0, 8, th, 0x64748b, true, chainsMounted);
      drawTire(gRear, hw + 5, ay, 0, 8, th, 0x64748b, true, chainsMounted);
    };

    if (spec.axleConfig === '4x2') {
      drawRearDualAxle(rearY, 24);
    } else {
      // Tandem rear drive axles for 6x4 and 8x4
      drawRearDualAxle(rearY - 12, 18);
      drawRearDualAxle(rearY + 8, 18);
    }
  }

  private drawLights() {
    const nowMs = this.scene.time?.now ?? 0;
    const dark = this.ambientDarkness;
    const { left: leftOut, right: rightOut } = getEffectiveHeadlightStates(this.damage, nowMs);
    const rearOut = getTruckEffectiveRearLightStates(this.damage, nowMs);
    const q = (o: { active: boolean; factor: number }) => (o.active ? Math.round(o.factor * 10) : -1);
    const darkQ = dark > 0.05 ? Math.round(dark * 20) : 0;
    const key = `${this.headlightMode}|${this.isBraking ? 1 : 0}|${this.isReversing ? 1 : 0}|${darkQ}|${q(leftOut)}|${q(rightOut)}|${q(rearOut.brakeLeft)}|${q(rearOut.brakeRight)}|${q(rearOut.reverseLeft)}|${q(rearOut.reverseRight)}`;
    if (key === this.lastLightsKey) return;
    this.lastLightsKey = key;

    const g = this.lightsGraphics;
    const bg = this.beamGraphics;
    g.clear();
    bg.clear();

    const hw = this.width / 2;
    const hl = this.length / 2;

    if (this.headlightMode === 'low') {
      // Ultra-subtle near-lens atmospheric bloom (real cone illumination comes from Phaser 4 WebGL ConeLights)
      if (dark > 0.05) {
        if (leftOut.active) {
          bg.fillStyle(0xfff2cf, 0.035 * dark * leftOut.factor);
          bg.fillCircle(-hw + 8, -hl - 16, 22 * (0.65 + 0.35 * leftOut.factor));
        }
        if (rightOut.active) {
          bg.fillStyle(0xfff2cf, 0.035 * dark * rightOut.factor);
          bg.fillCircle(hw - 8, -hl - 16, 22 * (0.65 + 0.35 * rightOut.factor));
        }
      }

      // Emissive warm-white headlamp lenses (dark glass when broken; sleek compact lenses on 2D sprites)
      const lx = this.usingCabSprite ? -hw + 6.5 : -hw + 8;
      const rx = this.usingCabSprite ? hw - 6.5 : hw - 8;
      const ly = this.usingCabSprite ? -hl + 0.5 : -hl + 2;
      const lr = this.usingCabSprite ? 2.5 : 4;
      g.fillStyle(!leftOut.active ? 0x1e293b : leftOut.factor < 0.85 ? 0x94a3b8 : 0xfff6dc, !leftOut.active ? 0.9 : 0.4 + 0.6 * leftOut.factor);
      g.fillCircle(lx, ly, lr);
      g.fillStyle(!rightOut.active ? 0x1e293b : rightOut.factor < 0.85 ? 0x94a3b8 : 0xfff6dc, !rightOut.active ? 0.9 : 0.4 + 0.6 * rightOut.factor);
      g.fillCircle(rx, ly, lr);
    } else if (this.headlightMode === 'high') {
      // Subtle near-lens cool-white bloom (real long-range beam comes from Phaser 4 WebGL ConeLights)
      if (dark > 0.05) {
        if (leftOut.active) {
          bg.fillStyle(0xe8f4ff, 0.055 * dark * leftOut.factor);
          bg.fillCircle(-hw + 8, -hl - 24, 30 * (0.65 + 0.35 * leftOut.factor));
          bg.fillStyle(0xffffff, 0.04 * dark * leftOut.factor);
          bg.fillCircle(-hw + 8, -hl - 8, 14 * (0.65 + 0.35 * leftOut.factor));
        }
        if (rightOut.active) {
          bg.fillStyle(0xe8f4ff, 0.055 * dark * rightOut.factor);
          bg.fillCircle(hw - 8, -hl - 24, 30 * (0.65 + 0.35 * rightOut.factor));
          bg.fillStyle(0xffffff, 0.04 * dark * rightOut.factor);
          bg.fillCircle(hw - 8, -hl - 8, 14 * (0.65 + 0.35 * rightOut.factor));
        }
      }

      // Intense cool-white high-beam lenses (dark glass when broken)
      const lx = this.usingCabSprite ? -hw + 6.5 : -hw + 8;
      const rx = this.usingCabSprite ? hw - 6.5 : hw - 8;
      const ly = this.usingCabSprite ? -hl + 0.5 : -hl + 2;
      const hr = this.usingCabSprite ? 3.0 : 4.5;
      g.fillStyle(!leftOut.active ? 0x1e293b : leftOut.factor < 0.85 ? 0x94a3b8 : 0xffffff, !leftOut.active ? 0.9 : 0.4 + 0.6 * leftOut.factor);
      g.fillCircle(lx, ly, hr);
      g.fillStyle(!rightOut.active ? 0x1e293b : rightOut.factor < 0.85 ? 0x94a3b8 : 0xffffff, !rightOut.active ? 0.9 : 0.4 + 0.6 * rightOut.factor);
      g.fillCircle(rx, ly, hr);
    } else if (!this.usingCabSprite) {
      // Unlit headlamps (only needed on vector fallback; sprite already renders realistic unlit lenses)
      g.fillStyle(0x475569, 0.85);
      g.fillCircle(-hw + 8, -hl + 2, 3.5);
      g.fillCircle(hw - 8, -hl + 2, 3.5);
    }

    const drawRearBrakeLamp = (x: number, out: { active: boolean; factor: number }) => {
      if (!out.active) {
        if (!this.usingCabSprite) {
          g.fillStyle(0x27272a, 0.9);
          g.fillCircle(x, hl - 2, 3);
        }
      } else if (this.isBraking) {
        g.fillStyle(out.factor < 0.85 ? 0xbe123c : 0xff0055, 0.45 + 0.55 * out.factor);
        g.fillCircle(x, hl - 1, 3.2 + 1.4 * out.factor);
      } else if (this.headlightMode !== 'off') {
        g.fillStyle(0xef4444, 0.35 + 0.55 * out.factor);
        g.fillCircle(x, hl - 1, 3);
      } else if (!this.usingCabSprite) {
        g.fillStyle(0x7f1d1d, 0.75);
        g.fillCircle(x, hl - 2, 3);
      }
    };
    drawRearBrakeLamp(-hw + 6, rearOut.brakeLeft);
    drawRearBrakeLamp(hw - 6, rearOut.brakeRight);

    const drawRearReverseLamp = (x: number, out: { active: boolean; factor: number }) => {
      if (!out.active) {
        if (!this.usingCabSprite) {
          g.fillStyle(0x1e293b, 0.9);
          g.fillCircle(x, hl - 2, 3);
        }
      } else if (this.isReversing) {
        g.fillStyle(out.factor < 0.85 ? 0x94a3b8 : 0xffffff, 0.45 + 0.55 * out.factor);
        g.fillCircle(x, hl - 1, 3.2 + 1.4 * out.factor);
      } else if (!this.usingCabSprite) {
        g.fillStyle(0x64748b, 0.75);
        g.fillCircle(x, hl - 2, 3);
      }
    };
    drawRearReverseLamp(-hw + 12, rearOut.reverseLeft);
    drawRearReverseLamp(hw - 12, rearOut.reverseRight);
  }

  public setPosition(x: number, y: number, angle: number = 0) {
    this.vLong = 0;
    this.vLat = 0;
    this.vx = 0;
    this.vy = 0;
    this.omega = 0;
    this.speedKmh = 0;
    this.currentSpeed = 0;
    this.currentSteerAngle = 0;
    this.keyboardSteer = 0;
    this.touchInput.steer = 0;
    this.touchInput.throttle = 0;
    this.touchInput.brake = 0;
    this._lastBodyX = x;
    this._lastBodyY = y;
    this.scene.matter.body.setPosition(this.body, { x, y });
    this.scene.matter.body.setAngle(this.body, angle);
    this.scene.matter.body.setVelocity(this.body, { x: 0, y: 0 });
    this.scene.matter.body.setAngularVelocity(this.body, 0);
    this.container.setPosition(x, y);
    this.container.setRotation(angle);
    // Teleports must not read as a collision correction
    this.frontDesired = null;
    this.syncFrontBody();
  }

  public destroy() {
    if (this.collisionHandler && this.scene.matter && this.scene.matter.world) {
      this.scene.matter.world.off('collisionstart', this.collisionHandler);
      this.collisionHandler = null;
    }
    this.frontWheelSprites = [];
    this.container.destroy();
    if (this.scene.matter && this.scene.matter.world) {
      this.scene.matter.world.remove(this.body);
      this.scene.matter.world.remove(this.frontBody);
    }
  }
}
