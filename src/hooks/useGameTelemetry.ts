import type { MainScene } from '../scenes/MainScene';
import type { ExamStatus } from '../systems/LicenseSystem';
import { createCleanTruckDamage } from '../systems/DamageSystem';
import { DEFAULT_TRUCK_UPGRADES } from '../systems/TruckCatalog';
import { createCleanTruckWear } from '../systems/ReputationSystem';
import { STARTING_CAREER_MONEY_EUR } from '../systems/EconomyMath';
import { shouldShowWindGustWarning } from '../systems/WeatherSystem';
import { MAX_DRIVER_POINTS } from '../systems/TrafficEnforcementMath';

export type GameTelemetry = MainScene['telemetry'];

/** Initial telemetry state matching MainScene defaults before Phaser boots. */
export function createInitialTelemetry(): GameTelemetry {
  return {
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
    activeTruckId: 'iveco_daily_4x2',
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
    coupling: {
      decoupleReady: false,
      coupledName: null,
      blocked: null,
      notice: null,
      noticeKind: 'info',
      noticeSeq: 0,
      noticeDurationMs: 3500,
    },
  };
}

/**
 * Produces an immutable snapshot of MainScene's mutable telemetry object so React
 * receives clean references and subsequent shallow diffs detect in-place mutations.
 */
export function cloneTelemetrySnapshot(t: GameTelemetry): GameTelemetry {
  return {
    ...t,
    truckDamage: {
      ...t.truckDamage,
      rearLights: { ...t.truckDamage.rearLights },
    },
    nearbyPump: t.nearbyPump ? { ...t.nearbyPump } : null,
    nearbyRepairBay: t.nearbyRepairBay ? { ...t.nearbyRepairBay } : null,
    nearbyDrivingSchool: t.nearbyDrivingSchool ? { ...t.nearbyDrivingSchool } : null,
    drivingSchoolPos: t.drivingSchoolPos ? { ...t.drivingSchoolPos } : null,
    nearbyHubDispatch: t.nearbyHubDispatch ? { ...t.nearbyHubDispatch } : null,
    nearbyDealership: t.nearbyDealership ? { ...t.nearbyDealership } : null,
    nearbyBaseGate: t.nearbyBaseGate ? { ...t.nearbyBaseGate } : null,
    nearbyBaseDispatch: t.nearbyBaseDispatch ? { ...t.nearbyBaseDispatch } : null,
    nearbyFerry: t.nearbyFerry ? { ...t.nearbyFerry } : null,
    activeFerryCrossing: t.activeFerryCrossing ? { ...t.activeFerryCrossing } : null,
    activeTruckUpgrades: { ...t.activeTruckUpgrades },
    truckWear: { ...t.truckWear },
    nearbySwapTruck: t.nearbySwapTruck ? { ...t.nearbySwapTruck } : null,
    hubReputation: { ...t.hubReputation },
    activeMission: t.activeMission ? { ...t.activeMission } : null,
    missionNavTarget: t.missionNavTarget ? { ...t.missionNavTarget } : null,
    examNavTarget: t.examNavTarget ? { ...t.examNavTarget, dockPos: { ...t.examNavTarget.dockPos } } : null,
    gps: t.gps ? { ...t.gps } : null,
    lastTrafficFine: t.lastTrafficFine ? { ...t.lastTrafficFine } : null,
    coupling: { ...t.coupling },
  };
}

function hubReputationEqual(a: Record<string, number>, b: Record<string, number>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (a[k] !== b[k]) return false;
  }
  return true;
}

/**
 * Zero-allocation field-by-field comparator replacing the previous giant template-string
 * `telKey` concatenation on every 100ms polling tick.
 */
export function hasTelemetryChanged(prev: GameTelemetry | null, next: GameTelemetry): boolean {
  if (!prev) return true;

  if (
    prev.speedKmh !== next.speedKmh ||
    prev.isReversing !== next.isReversing ||
    prev.truckHealth !== next.truckHealth ||
    prev.trailerHealth !== next.trailerHealth ||
    prev.pupTrailerHealth !== next.pupTrailerHealth ||
    prev.hasCoupledTrailer !== next.hasCoupledTrailer ||
    prev.cargoHealth !== next.cargoHealth ||
    prev.money !== next.money ||
    Math.round(prev.fuelPercent * 10) !== Math.round(next.fuelPercent * 10) ||
    Math.round(prev.fuelLevel * 10) !== Math.round(next.fuelLevel * 10) ||
    Math.round(prev.fuelBurnL100Km * 2) !== Math.round(next.fuelBurnL100Km * 2) ||
    prev.fuelUnit !== next.fuelUnit ||
    prev.isOutOfFuel !== next.isOutOfFuel ||
    prev.engineState !== next.engineState ||
    prev.engineOffThrottlePulse !== next.engineOffThrottlePulse ||
    prev.isRefuelling !== next.isRefuelling ||
    prev.isRepairing !== next.isRepairing ||
    prev.isJackknifed !== next.isJackknifed ||
    prev.isMechanicalLocked !== next.isMechanicalLocked ||
    prev.articulationDeg !== next.articulationDeg ||
    prev.collisions !== next.collisions ||
    prev.weather !== next.weather ||
    prev.weatherDynamic !== next.weatherDynamic ||
    prev.weatherCondition !== next.weatherCondition ||
    Math.round(prev.rainIntensity * 10) !== Math.round(next.rainIntensity * 10) ||
    Math.round(prev.stormIntensity * 10) !== Math.round(next.stormIntensity * 10) ||
    Math.round(prev.fogDensity * 10) !== Math.round(next.fogDensity * 10) ||
    Math.round(prev.windGustIntensity * 20) !== Math.round(next.windGustIntensity * 20) ||
    Math.round(prev.windSpeedKmh / 2) !== Math.round(next.windSpeedKmh / 2) ||
    shouldShowWindGustWarning(prev.windSpeedKmh) !== shouldShowWindGustWarning(next.windSpeedKmh) ||
    Math.round(prev.windDirDeg / 4) !== Math.round(next.windDirDeg / 4) ||
    Math.round(prev.currentGForce * 100) !== Math.round(next.currentGForce * 100) ||
    Math.round(prev.peakGForce * 100) !== Math.round(next.peakGForce * 100) ||
    prev.headlightMode !== next.headlightMode ||
    prev.autoHeadlights !== next.autoHeadlights ||
    prev.timePeriod !== next.timePeriod ||
    prev.timeClock !== next.timeClock ||
    prev.autoTimeCycle !== next.autoTimeCycle ||
    prev.timeRealTime !== next.timeRealTime ||
    prev.gameMode !== next.gameMode ||
    prev.activeTruckId !== next.activeTruckId ||
    prev.isRigidTruck !== next.isRigidTruck ||
    prev.rigidPtoActive !== next.rigidPtoActive ||
    prev.rigidWorkMode !== next.rigidWorkMode ||
    Math.round(prev.rigidPayloadRatio * 20) !== Math.round(next.rigidPayloadRatio * 20) ||
    Math.round(prev.brakeHeat * 20) !== Math.round(next.brakeHeat * 20) ||
    prev.engineTempC !== next.engineTempC ||
    Math.round(prev.engineHeat * 20) !== Math.round(next.engineHeat * 20) ||
    prev.currentBiome !== next.currentBiome ||
    prev.currentRoadSurface !== next.currentRoadSurface ||
    prev.isOnIce !== next.isOnIce ||
    prev.iceSlipWarning !== next.iceSlipWarning ||
    prev.snowChainsOwned !== next.snowChainsOwned ||
    prev.snowChainsMounted !== next.snowChainsMounted ||
    prev.desertCoolingOwned !== next.desertCoolingOwned ||
    prev.desertCoolingActive !== next.desertCoolingActive ||
    Math.round(prev.altitudeM / 5) !== Math.round(next.altitudeM / 5) ||
    Math.round(prev.gradePercent) !== Math.round(next.gradePercent) ||
    prev.driverPoints !== next.driverPoints ||
    prev.trafficOffenseTier !== next.trafficOffenseTier ||
    (prev.lastTrafficFine?.seq ?? 0) !== (next.lastTrafficFine?.seq ?? 0) ||
    prev.waterState !== next.waterState ||
    Math.round(prev.sandSinkRatio * 20) !== Math.round(next.sandSinkRatio * 20) ||
    prev.isBoggedInSand !== next.isBoggedInSand ||
    prev.repairDiscountRate !== next.repairDiscountRate ||
    prev.fuelDiscountRate !== next.fuelDiscountRate ||
    prev.currentHubId !== next.currentHubId ||
    prev.isAtBase !== next.isAtBase ||
    prev.companyName !== next.companyName ||
    prev.companyTag !== next.companyTag ||
    prev.companyAccentColor !== next.companyAccentColor ||
    prev.baseOwned !== next.baseOwned ||
    prev.baseYardLevel !== next.baseYardLevel ||
    prev.baseSlotsUsed !== next.baseSlotsUsed ||
    prev.baseSlotCapacity !== next.baseSlotCapacity ||
    prev.baseHasDispatch !== next.baseHasDispatch ||
    prev.baseHasGarage !== next.baseHasGarage ||
    prev.baseHasFuel !== next.baseHasFuel
  ) {
    return true;
  }

  // Truck damage & lights
  const pd = prev.truckDamage;
  const nd = next.truckDamage;
  if (
    pd.engine !== nd.engine ||
    Math.round(pd.radiator) !== Math.round(nd.radiator) ||
    pd.steering !== nd.steering ||
    pd.chassis !== nd.chassis ||
    pd.lights !== nd.lights ||
    Math.round(pd.leftLight) !== Math.round(nd.leftLight) ||
    Math.round(pd.rightLight) !== Math.round(nd.rightLight) ||
    Math.round(pd.rearLights.brakeLeft) !== Math.round(nd.rearLights.brakeLeft) ||
    Math.round(pd.rearLights.brakeRight) !== Math.round(nd.rearLights.brakeRight) ||
    Math.round(pd.rearLights.reverseLeft) !== Math.round(nd.rearLights.reverseLeft) ||
    Math.round(pd.rearLights.reverseRight) !== Math.round(nd.rearLights.reverseRight)
  ) {
    return true;
  }

  // Upgrades & wear
  const pu = prev.activeTruckUpgrades;
  const nu = next.activeTruckUpgrades;
  if (
    pu.engine !== nu.engine ||
    pu.brakes !== nu.brakes ||
    pu.suspension !== nu.suspension ||
    pu.tires !== nu.tires ||
    Math.round(prev.truckWear.engine) !== Math.round(next.truckWear.engine) ||
    Math.round(prev.truckWear.brakes) !== Math.round(next.truckWear.brakes) ||
    Math.round(prev.truckWear.tires) !== Math.round(next.truckWear.tires)
  ) {
    return true;
  }

  // Nearby interactive stations / parked truck
  if (
    (prev.nearbyPump === null) !== (next.nearbyPump === null) ||
    (prev.nearbyPump &&
      next.nearbyPump &&
      (prev.nearbyPump.x !== next.nearbyPump.x ||
        prev.nearbyPump.y !== next.nearbyPump.y ||
        Boolean(prev.nearbyPump.isBaseFuel) !== Boolean(next.nearbyPump.isBaseFuel)))
  ) {
    return true;
  }
  if (
    (prev.nearbyRepairBay === null) !== (next.nearbyRepairBay === null) ||
    (prev.nearbyRepairBay &&
      next.nearbyRepairBay &&
      (prev.nearbyRepairBay.x !== next.nearbyRepairBay.x ||
        prev.nearbyRepairBay.y !== next.nearbyRepairBay.y ||
        Boolean(prev.nearbyRepairBay.isBaseGarage) !== Boolean(next.nearbyRepairBay.isBaseGarage)))
  ) {
    return true;
  }
  if (
    (prev.nearbyDrivingSchool === null) !== (next.nearbyDrivingSchool === null) ||
    (prev.nearbyDrivingSchool &&
      next.nearbyDrivingSchool &&
      (prev.nearbyDrivingSchool.x !== next.nearbyDrivingSchool.x ||
        prev.nearbyDrivingSchool.y !== next.nearbyDrivingSchool.y))
  ) {
    return true;
  }
  if (
    (prev.drivingSchoolPos === null) !== (next.drivingSchoolPos === null) ||
    (prev.drivingSchoolPos &&
      next.drivingSchoolPos &&
      Math.round(prev.drivingSchoolPos.dist / 50) !== Math.round(next.drivingSchoolPos.dist / 50))
  ) {
    return true;
  }
  if (
    (prev.nearbyHubDispatch === null) !== (next.nearbyHubDispatch === null) ||
    (prev.nearbyHubDispatch &&
      next.nearbyHubDispatch &&
      (prev.nearbyHubDispatch.hubId !== next.nearbyHubDispatch.hubId ||
        prev.nearbyHubDispatch.x !== next.nearbyHubDispatch.x ||
        prev.nearbyHubDispatch.y !== next.nearbyHubDispatch.y))
  ) {
    return true;
  }
  if (
    (prev.nearbyDealership === null) !== (next.nearbyDealership === null) ||
    (prev.nearbyDealership &&
      next.nearbyDealership &&
      (prev.nearbyDealership.dealershipId !== next.nearbyDealership.dealershipId ||
        prev.nearbyDealership.x !== next.nearbyDealership.x ||
        prev.nearbyDealership.y !== next.nearbyDealership.y))
  ) {
    return true;
  }
  if (
    (prev.nearbyBaseGate === null) !== (next.nearbyBaseGate === null) ||
    (prev.nearbyBaseGate &&
      next.nearbyBaseGate &&
      (prev.nearbyBaseGate.owned !== next.nearbyBaseGate.owned ||
        prev.nearbyBaseGate.yardLevel !== next.nearbyBaseGate.yardLevel ||
        prev.nearbyBaseGate.x !== next.nearbyBaseGate.x ||
        prev.nearbyBaseGate.y !== next.nearbyBaseGate.y))
  ) {
    return true;
  }
  if (
    (prev.nearbyBaseDispatch === null) !== (next.nearbyBaseDispatch === null) ||
    (prev.nearbyBaseDispatch &&
      next.nearbyBaseDispatch &&
      (prev.nearbyBaseDispatch.x !== next.nearbyBaseDispatch.x ||
        prev.nearbyBaseDispatch.y !== next.nearbyBaseDispatch.y ||
        prev.nearbyBaseDispatch.companyTag !== next.nearbyBaseDispatch.companyTag))
  ) {
    return true;
  }
  if (
    (prev.nearbyFerry === null) !== (next.nearbyFerry === null) ||
    (prev.nearbyFerry &&
      next.nearbyFerry &&
      (prev.nearbyFerry.terminalId !== next.nearbyFerry.terminalId ||
        prev.nearbyFerry.readyToBoard !== next.nearbyFerry.readyToBoard ||
        prev.nearbyFerry.truckOnDeck !== next.nearbyFerry.truckOnDeck ||
        prev.nearbyFerry.trailerOnDeck !== next.nearbyFerry.trailerOnDeck ||
        prev.nearbyFerry.aligned !== next.nearbyFerry.aligned ||
        prev.nearbyFerry.stopped !== next.nearbyFerry.stopped ||
        prev.nearbyFerry.hint !== next.nearbyFerry.hint))
  ) {
    return true;
  }
  if (
    (prev.activeFerryCrossing === null) !== (next.activeFerryCrossing === null) ||
    (prev.activeFerryCrossing &&
      next.activeFerryCrossing &&
      (prev.activeFerryCrossing.routeId !== next.activeFerryCrossing.routeId ||
        Math.round(prev.activeFerryCrossing.progress * 50) !== Math.round(next.activeFerryCrossing.progress * 50)))
  ) {
    return true;
  }
  if (
    (prev.nearbySwapTruck === null) !== (next.nearbySwapTruck === null) ||
    (prev.nearbySwapTruck &&
      next.nearbySwapTruck &&
      (prev.nearbySwapTruck.id !== next.nearbySwapTruck.id ||
        Math.round(prev.nearbySwapTruck.dist) !== Math.round(next.nearbySwapTruck.dist)))
  ) {
    return true;
  }

  // Coupling feedback
  if (
    prev.coupling.noticeSeq !== next.coupling.noticeSeq ||
    prev.coupling.decoupleReady !== next.coupling.decoupleReady ||
    prev.coupling.coupledName !== next.coupling.coupledName ||
    prev.coupling.blocked !== next.coupling.blocked
  ) {
    return true;
  }

  // Active mission & navigation
  const pam = prev.activeMission;
  const nam = next.activeMission;
  if (
    (pam === null) !== (nam === null) ||
    (pam &&
      nam &&
      (pam.mission.id !== nam.mission.id ||
        pam.phase !== nam.phase ||
        Math.floor(pam.elapsedSec) !== Math.floor(nam.elapsedSec) ||
        pam.collisions !== nam.collisions ||
        Math.round(pam.minCargoHealth) !== Math.round(nam.minCargoHealth) ||
        pam.inTargetDock !== nam.inTargetDock ||
        pam.inPickupDock !== nam.inPickupDock ||
        pam.currentStopIndex !== nam.currentStopIndex ||
        pam.reversedForUnload !== nam.reversedForUnload ||
        Math.round(pam.loadHoldSec * 10) !== Math.round(nam.loadHoldSec * 10) ||
        Math.round(pam.dockHoldSec * 10) !== Math.round(nam.dockHoldSec * 10)))
  ) {
    return true;
  }

  const pnav = prev.missionNavTarget;
  const nnav = next.missionNavTarget;
  if (
    (pnav === null) !== (nnav === null) ||
    (pnav &&
      nnav &&
      (pnav.phase !== nnav.phase ||
        Math.round(pnav.distPx / 100) !== Math.round(nnav.distPx / 100) ||
        pnav.pickupHubName !== nnav.pickupHubName ||
        pnav.hasWrongTrailerCoupled !== nnav.hasWrongTrailerCoupled ||
        pnav.needsPupOnly !== nnav.needsPupOnly ||
        pnav.stopIndex !== nnav.stopIndex))
  ) {
    return true;
  }

  const penav = prev.examNavTarget;
  const nenav = next.examNavTarget;
  if (
    (penav === null) !== (nenav === null) ||
    (penav &&
      nenav &&
      (penav.licenseId !== nenav.licenseId ||
        penav.examTitle !== nenav.examTitle ||
        penav.phase !== nenav.phase ||
        penav.colorHex !== nenav.colorHex ||
        Math.round(penav.distPx / 50) !== Math.round(nenav.distPx / 50) ||
        penav.targetHubName !== nenav.targetHubName ||
        penav.maxCollisions !== nenav.maxCollisions ||
        penav.requireReverse !== nenav.requireReverse ||
        penav.trailerLabel !== nenav.trailerLabel))
  ) {
    return true;
  }

  const pgps = prev.gps;
  const ngps = next.gps;
  if (
    (pgps === null) !== (ngps === null) ||
    (pgps &&
      ngps &&
      (pgps.active !== ngps.active ||
        pgps.mutedAutoAvailable !== ngps.mutedAutoAvailable ||
        pgps.label !== ngps.label ||
        pgps.subtitle !== ngps.subtitle ||
        pgps.kind !== ngps.kind ||
        pgps.colorHex !== ngps.colorHex ||
        pgps.maneuver !== ngps.maneuver ||
        pgps.isAutoMission !== ngps.isAutoMission ||
        pgps.recalculated !== ngps.recalculated ||
        Math.round(pgps.etaSec) !== Math.round(ngps.etaSec) ||
        Math.round(pgps.remainingDistPx / 25) !== Math.round(ngps.remainingDistPx / 25) ||
        Math.round(pgps.distToManeuverPx / 15) !== Math.round(ngps.distToManeuverPx / 15)))
  ) {
    return true;
  }

  if ((prev.lastMissionCompletion?.completedAt ?? null) !== (next.lastMissionCompletion?.completedAt ?? null)) {
    return true;
  }

  if (!hubReputationEqual(prev.hubReputation, next.hubReputation)) {
    return true;
  }

  return false;
}

/**
 * Shallow field comparator for LicenseSystem exam status (replaces template-string `examKey`).
 */
export function hasExamChanged(prev: ExamStatus | null, next: ExamStatus): boolean {
  const prevVisible = Boolean(prev && (prev.active || prev.isPassed || prev.isFailed));
  const nextVisible = Boolean(next.active || next.isPassed || next.isFailed);
  if (!prevVisible && !nextVisible) return false;
  if (prevVisible !== nextVisible || !prev) return true;

  return (
    prev.active !== next.active ||
    prev.isPassed !== next.isPassed ||
    prev.isFailed !== next.isFailed ||
    Math.ceil(prev.remainingTime) !== Math.ceil(next.remainingTime) ||
    prev.collisionCount !== next.collisionCount ||
    prev.inDockZone !== next.inDockZone ||
    Math.round(prev.dockAlignmentDeg) !== Math.round(next.dockAlignmentDeg) ||
    Math.round(prev.dockHoldSec * 10) !== Math.round(next.dockHoldSec * 10) ||
    Math.round(prev.jackknifeSec * 10) !== Math.round(next.jackknifeSec * 10) ||
    Math.round(prev.currentGForce * 100) !== Math.round(next.currentGForce * 100) ||
    Math.round(prev.peakGForce * 100) !== Math.round(next.peakGForce * 100) ||
    prev.reversedDuringExam !== next.reversedDuringExam
  );
}
