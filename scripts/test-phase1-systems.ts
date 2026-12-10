/**
 * Phase 1 pure-system verification for TruckCatalog, ReputationSystem, GarageSystem & MissionSystem.
 * Run with: npx tsx scripts/test-phase1-systems.ts
 */

// In-memory localStorage mock for Node execution
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

import {
  computeEffectiveTruckStats,
  DEALERSHIP_LIST,
  DEFAULT_TRUCK_UPGRADES,
  getTrucksForDealership,
  TRUCK_CATALOG,
  TRUCK_LIST,
} from '../src/systems/TruckCatalog';
import {
  ReputationSystem,
  createCleanTruckWear,
} from '../src/systems/ReputationSystem';
import { createCleanTruckDamage } from '../src/systems/DamageSystem';
import { GarageSystem } from '../src/systems/GarageSystem';
import { LicenseSystem } from '../src/systems/LicenseSystem';
import { MissionSystem, RATING_MULTIPLIERS } from '../src/systems/MissionSystem';
import { TimeOfDaySystem } from '../src/systems/TimeOfDaySystem';
import { CREATE_CATALOG } from '../src/data/editorCatalog';
import rigworldData from '../src/world/rigworld.json';
import { BaseSystem } from '../src/systems/BaseSystem';
import {
  BASE_FACILITY_SPECS,
  BASE_FUEL_DISCOUNT,
  BASE_REPAIR_DISCOUNT,
  BASE_YARD_TIERS,
  computeBaseRecoveryCostEur,
} from '../src/systems/BaseCatalog';
import { computeRepairBreakdown } from '../src/systems/EconomyMath';
import { SAVE_KEYS, SaveManager } from '../src/systems/SaveManager';
import {
  DEFAULT_BASE_GATE_ANCHOR,
  buildPlayerBaseCompoundSpec,
  computeBaseCenterFromGateAnchor,
  extractGateAnchorFromBaseObject,
  isPointInsideWorldZone,
  resolvePlayerBaseWorldGeometry,
} from '../src/world/BaseLayout';

let failures = 0;
const check = (name: string, ok: boolean, detail: string = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

// 1. TruckCatalog & Sidegrade stats
const stockStats = computeEffectiveTruckStats('scania_r_4x2', DEFAULT_TRUCK_UPGRADES);
const tunedStats = computeEffectiveTruckStats('scania_r_4x2', {
  engine: 'stage2',
  brakes: 'ceramic',
  suspension: 'heavy_duty',
  tires: 'all_terrain',
});
check(
  'TruckCatalog: 23 camiões conduzíveis (6 originais + 5 escola + 12 novos) distribuídos pelos 5 Stands',
  TRUCK_LIST.length === 23 &&
    DEALERSHIP_LIST.length === 5 &&
    TRUCK_CATALOG.iveco_daily_4x2.brand === 'Iveco' &&
    TRUCK_CATALOG.scania_r_4x2.brand === 'Scania' &&
    TRUCK_CATALOG.man_tgx_6x4.brand === 'MAN' &&
    TRUCK_CATALOG.volvo_fh_6x4.brand === 'Volvo' &&
    TRUCK_CATALOG.scania_r_8x4.brand === 'Scania' &&
    TRUCK_CATALOG.volvo_fh16_8x4.brand === 'Volvo' &&
    TRUCK_CATALOG.school_rigid_4x2.dealershipId === 'dealership_euro' &&
    TRUCK_CATALOG.tipper_6x4.dealershipId === 'dealership_heavy' &&
    TRUCK_CATALOG.flatbed_crane_6x2.dealershipId === 'dealership_heavy' &&
    TRUCK_CATALOG.concrete_mixer_8x4.dealershipId === 'dealership_heavy' &&
    TRUCK_CATALOG.american_longnose_6x4.dealershipId === 'dealership_american' &&
    TRUCK_CATALOG.tatra_phoenix_8x8.dealershipId === 'dealership_custom' &&
    DEALERSHIP_LIST.reduce((acc, d) => acc + getTrucksForDealership(d.id).length, 0) === 23,
  `${TRUCK_LIST.length} modelos em ${DEALERSHIP_LIST.length} stands`,
);
check(
  'Upgrades sidegrades: stage2 + ceramic + heavy_duty + all_terrain aplicam trade-offs reais',
  tunedStats.engineAccel > stockStats.engineAccel &&
    tunedStats.fuelConsumptionScale > stockStats.fuelConsumptionScale &&
    tunedStats.engineWearMult > stockStats.engineWearMult &&
    tunedStats.brakeFadeRateMult < stockStats.brakeFadeRateMult &&
    tunedStats.coldBrakeMult < stockStats.coldBrakeMult &&
    tunedStats.dirtGrip > stockStats.dirtGrip &&
    tunedStats.asphaltGrip < stockStats.asphaltGrip,
  `accel ${stockStats.engineAccel}->${tunedStats.engineAccel}, fade ${stockStats.brakeFadeRateMult}->${tunedStats.brakeFadeRateMult}, dirt ${stockStats.dirtGrip}->${tunedStats.dirtGrip}`,
);

// 2. GarageSystem preserves original 4 hubs + 5th NW mountain hub (Serra dos Ventos)
const garage = GarageSystem.getInstance();
const hubs = garage.getHubs();
check(
  'GarageSystem mantém os 17 hubs continentais + 5 ilhas (22 hubs) com coordenadas reais em RigWorld',
  hubs.length === 22 &&
    garage.getHub('harbor').name === 'Porto Comercial' &&
    garage.getHub('shipyard').name === 'Estaleiro Logístico' &&
    garage.getHub('industrial').name === 'Zona Industrial Sul' &&
    garage.getHub('historic').name === 'Centro Histórico' &&
    garage.getHub('serra').name === 'Serra dos Ventos' &&
    garage.getHub('quarry').name === 'Pedreira Vale da Rocha' &&
    garage.getHub('floresta').name === 'Alto do Pinhal' &&
    garage.getHub('planalto').name === 'Miradouro do Planalto' &&
    garage.getHub('chemical').locationWorld.x > 150000 &&
    garage.getHub('oilfield').locationWorld.x > 190000 &&
    garage.getHub('east_cove').locationWorld.x > 215000 &&
    garage.getHub('ribeira').locationWorld.x > 170000 &&
    garage.getHub('cordilheira').locationWorld.y < -90000 &&
    garage.getHub('savana_rancho').locationWorld.x > 170000 &&
    garage.getHub('savana_rancho').locationWorld.y < -60000 &&
    garage.getHub('savana_reserva').locationWorld.x > 205000 &&
    garage.getHub('savana_reserva').locationWorld.y < -85000 &&
    garage.getHub('arctic').locationWorld.y < -25000 &&
    garage.getHub('desert').locationWorld.y > 25000 &&
    garage.getHub('island_atlantic').locationWorld.y > 13000 &&
    garage.getHub('island_frost').locationWorld.y < -8000 &&
    garage.getHub('island_dunes').locationWorld.y > 19000 &&
    garage.getHub('island_emerald').locationWorld.x < -7000 &&
    garage.getHub('island_south').locationWorld.y > 22000 &&
    garage.getHub('serra').locationWorld.x < 0 &&
    garage.getHub('serra').locationWorld.y < 0 &&
    garage.getHub('shipyard').locationWorld.x > 10000 &&
    garage.getHub('industrial').locationWorld.y > 7000 &&
    garage.findHubForPosition(11350, 1100) === 'shipyard' &&
    garage.findHubForPosition(-2520, -720) === 'serra' &&
    garage.findHubForPosition(-3500, -3050) === 'serra',
  hubs.map((h) => `${h.id}@(${h.locationWorld.x},${h.locationWorld.y})`).join(' | '),
);

// 3. Initial Career mission gating
const rep = ReputationSystem.getInstance();
const lic = LicenseSystem.getInstance();
const missions = MissionSystem.getInstance();
rep.resetCareerProgress();

const tod = TimeOfDaySystem.getInstance();
tod.setHourOfDay(12.0);
const starterMissionsHarbor = missions.getAvailableMissions('harbor');
const starterMissionsShipyard = missions.getAvailableMissions('shipyard');
const starterMissionsHistoricDay = missions.getAvailableMissions('historic');
const starterMissionsHistoricNight = missions.getAvailableMissions('historic', { isNightNow: true });
const starterMissionsSerra = missions.getAvailableMissions('serra');
check(
  'Carreira inicial (Classe C, Iveco 4×2): só mostra missões elegíveis, oculta CE/H/X/6×4 e bloqueia noturnas fora de 22h–06h',
  starterMissionsHarbor.length >= 4 &&
    starterMissionsHarbor.every((m) => m.requiredLicense === 'C' && m.requiredAxleConfig === '4x2') &&
    starterMissionsShipyard.every((m) => m.requiredLicense === 'C') &&
    !starterMissionsShipyard.some((m) => m.id === 'shipyard_fuel_supply') &&
    !starterMissionsHistoricDay.some((m) => m.id === 'historic_night_supply') &&
    starterMissionsHistoricNight.some((m) => m.id === 'historic_night_supply') &&
    !starterMissionsHistoricNight.some((m) => m.id === 'historic_bitrem_tanker_adr') &&
    starterMissionsSerra.some((m) => m.id === 'serra_alpine_supply') &&
    !starterMissionsSerra.some((m) => m.id === 'serra_wind_blade_climb'),
  `harbor=${starterMissionsHarbor.length}, shipyard=${starterMissionsShipyard.length}, historicDay=${starterMissionsHistoricDay.length}, historicNight=${starterMissionsHistoricNight.length}, serra=${starterMissionsSerra.length}`,
);

// 4. Mission rating A at Porto Comercial raises reputation by baseRep * 1.2 * risk
const acceptRes = missions.acceptMission('harbor_container_40', {
  coupledTrailerType: 'container',
  isNightNow: false,
});
check('Aceitar missão elegível com atrelado já acoplado entra em transit', acceptRes.ok && acceptRes.state?.phase === 'transit');
const compA = missions.completeActiveMission(4.0, false, {
  collisions: 1,
  minCargoHealth: 90,
  elapsedSec: 180,
  dockDurationSec: 25,
});
const expectedA = Math.round(
  compA!.baseReputation * RATING_MULTIPLIERS.A * compA!.riskMultiplier,
);
check(
  'Missão rating A sobe reputação do hub de origem com multiplicador ×1.2 × risco',
  compA?.rating === 'A' &&
    compA.ratingMultiplier === 1.2 &&
    compA.reputationAwarded === expectedA &&
    rep.getHubReputation('harbor') === expectedA,
  `rating=${compA?.rating}, rep=+${compA?.reputationAwarded}`,
);

// 5. Unlock CE/H/X licenses to test certificate progression & truck unlocks
lic.unlockAllLicenses();

// 5a. ADR_Basic: 1 repaired run does NOT count, then 3 A+ unrepaired fuel runs unlock ADR_Basic
for (let i = 0; i < 4; i++) {
  const acc = missions.acceptMission('shipyard_fuel_supply', { coupledTrailerType: 'tanker_fuel' });
  if (!acc.ok) throw new Error('Expected shipyard_fuel_supply to be accepted');
  if (i === 0) missions.markRepairedDuringMission();
  missions.completeActiveMission(3.0, false, {
    collisions: 0,
    minCargoHealth: 92,
    elapsedSec: 180,
    dockDurationSec: 20,
  });
}
check(
  'ADR_Basic: ignora viagem com reparação e desbloqueia após 3 cisternas A+ sem reparar',
  rep.hasCertificate('ADR_Basic') && rep.getCertificate('ADR_Basic').current === 3,
  JSON.stringify(rep.getCertificate('ADR_Basic')),
);

// Verify Scania R 4x2 unlocked automatically after shipyard rep >= 1000
check(
  'Scania R 4×2 desbloqueia automaticamente ao atingir ≥1000 rep no Estaleiro Logístico',
  rep.getHubReputation('shipyard') >= 1000 && rep.getTruckByType('scania_r_4x2')?.unlocked === true,
  `shipyardRep=${rep.getHubReputation('shipyard')}`,
);

// 5b. Bitrem Tanker ADR mission STILL hidden on 4x2 even WITH ADR_Basic + H license!
check(
  'Missão Bitrem Tanque ADR oculta sem camião 6×4/8×4 mesmo tendo ADR_Basic + Licença H',
  !missions.getAvailableMissions('historic').some((m) => m.id === 'historic_bitrem_tanker_adr') &&
    !missions.getAvailableMissions('industrial').some((m) => m.id === 'industrial_bitrem_tanker'),
);

// 5c. Earn Heavy_Combo (5 bitrem A+ <= 3°) + >= 2500 industrial rep -> unlocks MAN TGX 6x4
for (let i = 0; i < 5; i++) {
  missions.acceptMission('industrial_bitrem_std', {
    coupledTrailerType: 'bitrem_lead',
    hasPupTrailer: true,
  });
  missions.completeActiveMission(2.2, false, {
    collisions: 0,
    minCargoHealth: 96,
    elapsedSec: 200,
    dockDurationSec: 20,
  });
}
check(
  'Heavy_Combo + 2.500 rep Industrial desbloqueiam MAN TGX 6×4',
  rep.hasCertificate('Heavy_Combo') &&
    rep.getHubReputation('industrial') >= 2500 &&
    rep.getTruckByType('man_tgx_6x4')?.unlocked === true,
  `indRep=${rep.getHubReputation('industrial')}`,
);

// 6. Physical truck swap distance check + state preservation
const man = rep.getTruckByType('man_tgx_6x4')!;
const tooFarSwap = rep.swapActiveTruck(man.id, {
  x: 1000,
  y: 1000,
  angle: 0,
  layer: 0,
  locationHub: 'harbor',
  damage: createCleanTruckDamage(),
  wear: { engine: 80, brakes: 75, tires: 70 },
  fuel: 210,
});
check(
  'Troca física rejeitada quando camião está longe (>160 px)',
  !tooFarSwap.ok,
  tooFarSwap.reason ?? '',
);

// Install upgrade on Iveco before swapping, then drive next to MAN TGX and swap
const ivecoId = rep.getActiveTruck().id;
rep.installUpgrade(ivecoId, 'engine', 'stage1');
const nearSwap = rep.swapActiveTruck(man.id, {
  x: man.x - 95,
  y: man.y,
  angle: 0.4,
  layer: 0,
  locationHub: 'industrial',
  damage: createCleanTruckDamage(),
  wear: { engine: 82, brakes: 76, tires: 71 },
  fuel: 195,
});
const ivecoAfterSwap = rep.getTruckById(ivecoId)!;
check(
  'Troca física perto (<160 px) ativa MAN TGX 6×4 e estaciona Iveco no local com estado preservado',
  nearSwap.ok &&
    rep.getActiveTruck().type === 'man_tgx_6x4' &&
    !ivecoAfterSwap.isActive &&
    ivecoAfterSwap.locationHub === 'industrial' &&
    ivecoAfterSwap.x === man.x - 95 &&
    ivecoAfterSwap.upgrades.engine === 'stage1' &&
    ivecoAfterSwap.wear.tires === 71 &&
    ivecoAfterSwap.fuel === 195,
  `active=${rep.getActiveTruck().type}, ivecoHub=${ivecoAfterSwap.locationHub}, ivecoEng=${ivecoAfterSwap.upgrades.engine}`,
);

// Now Bitrem Tanker ADR mission IS available (historic one is night-only 22h-06h)!
check(
  'Com MAN TGX 6×4 ativo + ADR_Basic, missões Bitrem Tanque ADR ficam disponíveis (noturna só entre 22h–06h)',
  !missions.getAvailableMissions('historic').some((m) => m.id === 'historic_bitrem_tanker_adr') &&
    missions.getAvailableMissions('historic', { isNightNow: true }).some((m) => m.id === 'historic_bitrem_tanker_adr') &&
    missions.getAvailableMissions('industrial').some((m) => m.id === 'industrial_bitrem_tanker'),
);

// 6b. Remaining 4 certificates: Precision_Dock streak reset, Night_Ops, Offroad_Master, Fragile_Expert
// Night_Ops (5 missions between 22h-06h rating A+)
for (let i = 0; i < 5; i++) {
  missions.acceptMission('historic_night_supply', { coupledTrailerType: 'standard', isNightNow: true });
  missions.completeActiveMission(1.2, true, {
    collisions: 0,
    minCargoHealth: 98,
    elapsedSec: 150,
    dockDurationSec: 25,
  });
}
// Offroad_Master: 1 jackknife run ignored, then 3 clean dirt runs A+
for (let i = 0; i < 4; i++) {
  missions.acceptMission('industrial_dirt_timber', { coupledTrailerType: 'timber' });
  missions.completeActiveMission(1.1, false, {
    collisions: 0,
    minCargoHealth: 96,
    elapsedSec: 180,
    dockDurationSec: 30,
    hadJackknife: i === 0,
    dirtDistancePx: 600,
  });
}
// Fragile_Expert: 1 run with cargo 90% (rating A) ignored, then 3 runs rating S with cargo >= 95%
for (let i = 0; i < 4; i++) {
  missions.acceptMission('historic_fragile_optics', { coupledTrailerType: 'fragile_glass' });
  missions.completeActiveMission(1.0, false, {
    collisions: 0,
    minCargoHealth: i === 0 ? 90 : 98,
    elapsedSec: 180,
    dockDurationSec: 22,
  });
}
// Precision_Dock streak check: already unlocked after 10 consecutive <=1.5deg / <=45s above,
// verify streak reset behavior on a fresh progress check too:
check(
  'Certificados Night_Ops, Offroad_Master, Fragile_Expert e Precision_Dock desbloqueiam pelas regras exatas',
  rep.hasCertificate('Night_Ops') &&
    rep.hasCertificate('Offroad_Master') &&
    rep.hasCertificate('Fragile_Expert') &&
    rep.hasCertificate('Precision_Dock'),
  `unlocked=[${rep.getUnlockedCertificateIds().join(', ')}]`,
);

// 7. Sandbox mode unlocks everything without altering Career persistence
const careerRepBeforeSandbox = rep.getAllHubReputation();
const careerActiveBeforeSandbox = rep.getActiveTruck().type;
rep.setGameMode('sandbox');
const sandboxMissionsHistoric = missions.getAvailableMissions('historic');
const sandboxRemoteSwap = rep.swapActiveTruck(
  'truck_volvo_fh16_8x4',
  {
    x: 0,
    y: 0,
    angle: 0,
    layer: 0,
    locationHub: 'harbor',
    damage: createCleanTruckDamage(),
    wear: createCleanTruckWear(),
    fuel: 500,
  },
  { allowRemoteInSandbox: true },
);
rep.addHubReputation('harbor', 9999);
rep.setGameMode('career');
check(
  'Modo Sandbox desbloqueia todas as missões/camiões/troca remota sem contaminar a Carreira',
  sandboxMissionsHistoric.some((m) => m.id === 'historic_extreme_adr_8x4') &&
    sandboxRemoteSwap.ok &&
    rep.getActiveTruck().type === careerActiveBeforeSandbox &&
    rep.getHubReputation('harbor') === careerRepBeforeSandbox.harbor,
  `sandboxHistoric=${sandboxMissionsHistoric.length}, careerActiveRestored=${rep.getActiveTruck().type}`,
);

// 8. Persistence reload check
const snapshotBeforeReload = {
  rep: rep.getAllHubReputation(),
  certs: rep.getUnlockedCertificateIds(),
  activeId: rep.getActiveTruck().id,
  ivecoEng: rep.getTruckById(ivecoId)!.upgrades.engine,
};
ReputationSystem.resetInstanceForTests();
const repReloaded = ReputationSystem.getInstance();
check(
  'Persistência localStorage restaura reputação, certificados, frota, upgrades e camião ativo',
  repReloaded.getHubReputation('industrial') === snapshotBeforeReload.rep.industrial &&
    repReloaded.hasCertificate('ADR_Basic') &&
    repReloaded.hasCertificate('Heavy_Combo') &&
    repReloaded.getActiveTruck().id === snapshotBeforeReload.activeId &&
    repReloaded.getTruckById(ivecoId)?.upgrades.engine === snapshotBeforeReload.ivecoEng,
  `reloadedActive=${repReloaded.getActiveTruck().type}, certs=${repReloaded.getUnlockedCertificateIds().join(',')}`,
);

// 9. Regression H2: Booting in Sandbox mode, switching to Career, saving & reloading NEVER unlocks Career fleet
{
  ReputationSystem.resetInstanceForTests();
  store.clear();
  store.set('rigmaster_gameMode', 'sandbox');
  const repBootSandbox = ReputationSystem.getInstance();
  repBootSandbox.setGameMode('career');
  repBootSandbox.repairTruckWearAndDamage(repBootSandbox.getActiveTruck().id);
  ReputationSystem.resetInstanceForTests();
  const repAfter = ReputationSystem.getInstance();
  const acquiredCount = repAfter.getAcquiredFleet().length;
  check(
    'Regressão H2: arrancar em Sandbox → mudar para Carreira → gravar não desbloqueia nem adquire frota da Carreira',
    acquiredCount === 1 &&
      repAfter.getTruckByType('volvo_fh16_8x4')?.unlocked === false &&
      repAfter.getTruckByType('scania_r_4x2')?.unlocked === false,
    `acquiredCount=${acquiredCount}`,
  );
}

// 10. Regression H6: Accepting a second mission while one is active is rejected
{
  const repH6 = ReputationSystem.getInstance();
  repH6.resetCareerProgress();
  const mSys = MissionSystem.getInstance();
  mSys.cancelActiveMission();
  const firstAcc = mSys.acceptMission('harbor_city_dist', { coupledTrailerType: 'standard' });
  const secondAcc = mSys.acceptMission('harbor_container_40', { coupledTrailerType: 'container' });
  const stillFirst = mSys.getActiveMission()?.mission.id === 'harbor_city_dist';
  mSys.cancelActiveMission();
  check(
    'Regressão H6: aceitar segunda missão enquanto há uma ativa é bloqueado sem substituir progresso',
    firstAcc.ok === true && secondAcc.ok === false && stillFirst,
    secondAcc.reason ?? '',
  );
}

// 11. Regression M1: Precision_Dock apron timer accumulates only <= 520px, resets > 600px, and never uses 30s fallback
{
  const repM1 = ReputationSystem.getInstance();
  repM1.resetCareerProgress();
  const mSys = MissionSystem.getInstance();
  mSys.cancelActiveMission();

  const stepFrames = (totalSec: number, distToTargetDockPx: number) => {
    const steps = Math.round(totalSec / 0.1);
    for (let i = 0; i < steps; i++) {
      mSys.updateActiveMission({
        dt: 0.1,
        coupledTrailerType: 'standard',
        hasPupTrailer: false,
        cargoHealth: 100,
        currentGForce: 0.2,
        isJackknifed: false,
        onDirtOrOffroad: false,
        speedPxS: 50,
        speedKmh: 11,
        inTargetDock: false,
        dockAlignDeg: 1.0,
        distToTargetDockPx,
        newCollisionsDelta: 0,
        isNightNow: false,
      });
    }
  };

  mSys.acceptMission('harbor_city_dist', { coupledTrailerType: 'standard' });
  // Simulate 50s far away (no apron entry): dockDurationSec must remain 0 -> completion without override fails Precision_Dock
  stepFrames(50, 1200);
  const withoutApron = mSys.completeActiveMission(0.5, false);
  const streakAfterNoApron = repM1.getCertificate('Precision_Dock').current;

  // Enter apron for 20s, leave > 600px (must reset to 0), then re-enter for 15s -> dockDurationSec = 15s (<= 45s)
  mSys.acceptMission('harbor_city_dist', { coupledTrailerType: 'standard' });
  stepFrames(20, 300);
  const durBeforeLeave = mSys.getActiveMission()?.dockDurationSec ?? 0;
  stepFrames(1, 750);
  const resetAfterLeave = mSys.getActiveMission()?.dockDurationSec === 0;
  stepFrames(15, 250);
  const withApron = mSys.completeActiveMission(1.0, false);
  const streakAfterApron = repM1.getCertificate('Precision_Dock').current;
  check(
    'Regressão M1: Precision_Dock mede tempo real na zona da doca, reinicia ao sair >600px e não usa fallback 30s',
    withoutApron !== null &&
      streakAfterNoApron === 0 &&
      Math.abs(durBeforeLeave - 20) < 0.2 &&
      resetAfterLeave &&
      withApron !== null &&
      Math.abs(withApron.metrics.dockDurationSec - 15) < 0.2 &&
      streakAfterApron === 1,
    `noApronStreak=${streakAfterNoApron}, beforeLeave=${durBeforeLeave.toFixed(1)}, reset=${resetAfterLeave}, dockSec=${withApron?.metrics.dockDurationSec.toFixed(1)}, streak=${streakAfterApron}`,
  );
}


// 12. Career Owned-Only Fleet vs Sandbox Full Fleet & Dealership Acquisition (requires Base Yard L1)
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repStand = ReputationSystem.getInstance();
  repStand.resetCareerProgress();
  const baseStand = BaseSystem.getInstance();
  baseStand.resetCareerState();

  const initialAcquired = repStand.getAcquiredFleet();
  const initialParked = repStand.getParkedTrucks();
  const actrosInit = repStand.getTruckByType('mercedes_actros_4x2');
  const schoolInit = repStand.getTruckByType('school_rigid_4x2');
  check(
    'Carreira nova: frota adquirida contém apenas o Iveco inicial (1/23) e modelos 0-rep aguardam aquisição no Stand',
    initialAcquired.length === 1 &&
      initialAcquired[0].type === 'iveco_daily_4x2' &&
      initialParked.length === 0 &&
      actrosInit?.unlocked === true &&
      actrosInit?.claimed === false &&
      schoolInit?.unlocked === true &&
      schoolInit?.claimed === false,
    `acquired=${initialAcquired.length}, parked=${initialParked.length}`,
  );

  repStand.setCareerMoneyForTests(180_000);
  const yardBuy = baseStand.purchaseBaseOrExpandYard();
  const acqRes = repStand.acquireTruckFromDealership(
    'mercedes_actros_4x2',
    { x: 2600, y: 3180, angle: 0, layer: 0, locationHub: 'harbor' },
    true,
    {
      x: 2600,
      y: 3260,
      angle: 0,
      layer: 0,
      locationHub: 'harbor',
      damage: createCleanTruckDamage(),
      wear: createCleanTruckWear(),
      fuel: 280,
    },
  );
  const acquiredAfter = repStand.getAcquiredFleet();
  const parkedAfter = repStand.getParkedTrucks();

  // Reload persistence check for acquired trucks
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  const repStandReloaded = ReputationSystem.getInstance();
  const reloadedAcquired = repStandReloaded.getAcquiredFleet();

  // Sandbox check: exposes all 23 trucks without polluting Career
  repStandReloaded.setGameMode('sandbox');
  const sandboxCount = repStandReloaded.getAcquiredFleet().length;
  repStandReloaded.setGameMode('career');
  const careerAfterSandbox = repStandReloaded.getAcquiredFleet().length;

  check(
    'Aquisição no Stand (com Base Nível 1) adiciona à frota, ativa camião, estaciona o anterior e persiste após reload (Sandbox mantém 23)',
    yardBuy.ok &&
      acqRes.ok &&
      acquiredAfter.length === 2 &&
      parkedAfter.length === 1 &&
      parkedAfter[0].type === 'iveco_daily_4x2' &&
      reloadedAcquired.length === 2 &&
      repStandReloaded.getActiveTruck().type === 'mercedes_actros_4x2' &&
      sandboxCount === 23 &&
      careerAfterSandbox === 2,
    `yard=${yardBuy.ok}, acquired=${acquiredAfter.length}, reloaded=${reloadedAcquired.length}, sandbox=${sandboxCount}, careerAfter=${careerAfterSandbox}`,
  );
}

// 13. All 5 distinct Stands exist in rigworld.json (v11) AND are placeable in the World Editor
{
  const worldBuildings = ((rigworldData as { objects?: Array<{ type?: string; variant?: string }> }).objects ?? []).filter(
    (o) => o.type === 'building',
  );
  const placedVariants = new Set(worldBuildings.map((o) => o.variant));
  const editorServices = CREATE_CATALOG.find((c) => c.id === 'servicos');
  const editorVariants = new Set((editorServices?.items ?? []).map((item) => item.spec.variant));
  const dealershipIds = DEALERSHIP_LIST.map((d) => d.id);
  const allPlaced = dealershipIds.every((v) => placedVariants.has(v));
  const allInEditor = dealershipIds.every((v) => editorVariants.has(v));
  check(
    '5 Stands com edifícios distintos presentes em rigworld.json (v12+) e disponíveis no Editor de Mundo',
    ((rigworldData as { version?: number }).version ?? 0) >= 12 && allPlaced && allInEditor,
    `version=${(rigworldData as { version?: number }).version}, placed=${allPlaced}, editor=${allInEditor}`,
  );
}

// 14. Vocational Rigid Missions catalog covers all 5 rigid trucks across all 5 hubs
{
  const mSys = MissionSystem.getInstance();
  const rigidTemplates = mSys.getAllTemplates().filter((t) => t.vehicleMode === 'rigid');
  const rigidTruckIds = Object.values(TRUCK_CATALOG)
    .filter((t) => t.isRigid)
    .map((t) => t.id);
  const coveredRigidIds = new Set(rigidTemplates.flatMap((t) => t.allowedRigidTypes ?? []));
  const coveredHubs = new Set(rigidTemplates.map((t) => t.originHub));
  check(
    'Missões vocacionais rígidas: 25 missões cobrem os 5 camiões rígidos e 14 HUBs continentais',
    rigidTemplates.length === 25 &&
      rigidTruckIds.length === 5 &&
      rigidTruckIds.every((id) => coveredRigidIds.has(id)) &&
      coveredHubs.size === 14,
    `rigidMissions=${rigidTemplates.length}, rigidTrucks=${rigidTruckIds.length}, coveredTrucks=${coveredRigidIds.size}, hubs=${coveredHubs.size}`,
  );
}

// 15. Career gating separates tractors vs rigid trucks strictly
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repGate = ReputationSystem.getInstance();
  repGate.resetCareerProgress();
  const baseGate = BaseSystem.getInstance();
  baseGate.resetCareerState();
  const mSys = MissionSystem.getInstance();

  // Starter tractor (iveco_daily_4x2) must see zero rigid missions
  const tractorOffers = (['harbor', 'shipyard', 'industrial', 'historic', 'serra'] as const).flatMap((h) =>
    mSys.getAvailableMissions(h),
  );
  const tractorHasRigid = tractorOffers.some((o) => o.vehicleMode === 'rigid');

  // Acquire Base Yard L1 + switch to concrete_mixer_8x4
  repGate.addHubReputation('industrial', 2500);
  repGate.setCareerMoneyForTests(280_000);
  baseGate.purchaseBaseOrExpandYard();
  const snapDummy = {
    x: 0,
    y: 0,
    angle: 0,
    layer: 0 as const,
    locationHub: 'industrial' as const,
    damage: createCleanTruckDamage(),
    wear: createCleanTruckWear(),
    fuel: 300,
  };
  const acqMixer = repGate.acquireTruckFromDealership(
    'concrete_mixer_8x4',
    { x: 0, y: 0, angle: 0, layer: 0, locationHub: 'industrial' },
    true,
    snapDummy,
  );
  const mixerOffers = (['harbor', 'shipyard', 'industrial', 'historic', 'serra'] as const).flatMap((h) =>
    mSys.getAvailableMissions(h),
  );
  const mixerOnlyOwnRigid =
    mixerOffers.length === 2 &&
    mixerOffers.every((o) => o.vehicleMode === 'rigid' && o.allowedRigidTypes?.includes('concrete_mixer_8x4'));

  check(
    'Gating Carreira: tratores não veem missões rígidas e Betoneira 8×4 vê apenas as suas 2 missões vocacionais',
    !tractorHasRigid && acqMixer.ok && mixerOnlyOwnRigid,
    `tractorHasRigid=${tractorHasRigid}, mixerOffers=${mixerOffers.length}, mixerOnlyOwnRigid=${mixerOnlyOwnRigid}`,
  );
}

// 16. Rigid multi-stop urban route lifecycle (load -> stop 1 -> stop 2 -> complete)
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repMulti = ReputationSystem.getInstance();
  repMulti.resetCareerProgress();
  const baseMulti = BaseSystem.getInstance();
  baseMulti.resetCareerState();
  const mSys = MissionSystem.getInstance();
  mSys.cancelActiveMission();

  repMulti.setCareerMoneyForTests(140_000);
  baseMulti.purchaseBaseOrExpandYard();
  repMulti.acquireTruckFromDealership(
    'school_rigid_4x2',
    { x: 0, y: 0, angle: 0, layer: 0, locationHub: 'harbor' },
    true,
    {
      x: 0,
      y: 0,
      angle: 0,
      layer: 0,
      locationHub: 'harbor',
      damage: createCleanTruckDamage(),
      wear: createCleanTruckWear(),
      fuel: 300,
    },
  );
  const acc = mSys.acceptMission('rigid_harbor_urban_multi', {
    coupledTrailerType: null,
    hasPupTrailer: false,
    isNightNow: false,
  });
  const initialStops = acc.state?.totalStops ?? 0;

  // Hold in loading bay for 2.5s (requires 2.2s)
  for (let i = 0; i < 25; i++) {
    mSys.updateActiveMission({
      dt: 0.1,
      coupledTrailerType: null,
      hasPupTrailer: false,
      cargoHealth: 100,
      currentGForce: 0,
      isJackknifed: false,
      onDirtOrOffroad: false,
      speedPxS: 0,
      speedKmh: 0,
      inTargetDock: false,
      dockAlignDeg: 999,
      distToTargetDockPx: 1200,
      newCollisionsDelta: 0,
      isNightNow: false,
      inPickupDock: true,
      pickupAlignDeg: 4,
      isReversing: false,
    });
  }
  const afterLoad = mSys.getActiveMission();
  const enteredTransitStop0 = afterLoad?.phase === 'transit' && afterLoad.currentStopIndex === 0;

  // Unload Stop 1/2 (2.6s > 2.5s) -> should advance to Stop 2/2, not complete yet
  let prematureCompletion: ReturnType<typeof mSys.updateActiveMission> = null;
  for (let i = 0; i < 26; i++) {
    prematureCompletion = mSys.updateActiveMission({
      dt: 0.1,
      coupledTrailerType: null,
      hasPupTrailer: false,
      cargoHealth: 100,
      currentGForce: 0,
      isJackknifed: false,
      onDirtOrOffroad: false,
      speedPxS: 0,
      speedKmh: 0,
      inTargetDock: true,
      dockAlignDeg: 3,
      distToTargetDockPx: 20,
      newCollisionsDelta: 0,
      isNightNow: false,
      inPickupDock: false,
      pickupAlignDeg: 999,
      isReversing: false,
    });
  }
  const afterStop1 = mSys.getActiveMission();
  const advancedToStop1 = prematureCompletion === null && afterStop1?.currentStopIndex === 1;

  // Unload Stop 2/2 (2.6s) -> completes mission and awards reputation
  let finalCompletion: ReturnType<typeof mSys.updateActiveMission> = null;
  for (let i = 0; i < 26 && !finalCompletion; i++) {
    finalCompletion = mSys.updateActiveMission({
      dt: 0.1,
      coupledTrailerType: null,
      hasPupTrailer: false,
      cargoHealth: 100,
      currentGForce: 0,
      isJackknifed: false,
      onDirtOrOffroad: false,
      speedPxS: 0,
      speedKmh: 0,
      inTargetDock: true,
      dockAlignDeg: 2,
      distToTargetDockPx: 15,
      newCollisionsDelta: 0,
      isNightNow: false,
      inPickupDock: false,
      pickupAlignDeg: 999,
      isReversing: false,
    });
  }

  check(
    'Missão rígida multi-paragem (school_rigid_4x2): carrega na baia, avança Paragem 1/2 → 2/2 e conclui com reputação',
    acc.ok &&
      initialStops === 2 &&
      enteredTransitStop0 &&
      advancedToStop1 &&
      finalCompletion !== null &&
      finalCompletion.reputationAwarded > 0,
    `ok=${acc.ok}, stops=${initialStops}, transit=${enteredTransitStop0}, adv=${advancedToStop1}, rep=${finalCompletion?.reputationAwarded ?? 0}`,
  );
}

// 17. Rigid tipper reverse-unload requirement (blocks forward dump, completes after R)
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repTip = ReputationSystem.getInstance();
  repTip.resetCareerProgress();
  const baseTip = BaseSystem.getInstance();
  baseTip.resetCareerState();
  repTip.addHubReputation('industrial', 600);
  repTip.setCareerMoneyForTests(180_000);
  baseTip.purchaseBaseOrExpandYard();
  const mSys = MissionSystem.getInstance();
  mSys.cancelActiveMission();

  repTip.acquireTruckFromDealership(
    'tipper_6x4',
    { x: 0, y: 0, angle: 0, layer: 0, locationHub: 'industrial' },
    true,
    {
      x: 0,
      y: 0,
      angle: 0,
      layer: 0,
      locationHub: 'industrial',
      damage: createCleanTruckDamage(),
      wear: createCleanTruckWear(),
      fuel: 300,
    },
  );
  const acc = mSys.acceptMission('rigid_industrial_tipper_fill', {
    coupledTrailerType: null,
    hasPupTrailer: false,
    isNightNow: false,
  });

  // Load gravel (2.4s)
  for (let i = 0; i < 24; i++) {
    mSys.updateActiveMission({
      dt: 0.1,
      coupledTrailerType: null,
      hasPupTrailer: false,
      cargoHealth: 100,
      currentGForce: 0,
      isJackknifed: false,
      onDirtOrOffroad: false,
      speedPxS: 0,
      speedKmh: 0,
      inTargetDock: false,
      dockAlignDeg: 999,
      distToTargetDockPx: 1000,
      newCollisionsDelta: 0,
      isNightNow: false,
      inPickupDock: true,
      pickupAlignDeg: 2,
      isReversing: false,
    });
  }

  // Sit in target dock WITHOUT reversing -> must NOT accumulate dockHoldSec or complete
  let blockedRes: ReturnType<typeof mSys.updateActiveMission> = null;
  for (let i = 0; i < 30; i++) {
    blockedRes = mSys.updateActiveMission({
      dt: 0.1,
      coupledTrailerType: null,
      hasPupTrailer: false,
      cargoHealth: 100,
      currentGForce: 0,
      isJackknifed: false,
      onDirtOrOffroad: false,
      speedPxS: 0,
      speedKmh: 0,
      inTargetDock: true,
      dockAlignDeg: 2,
      distToTargetDockPx: 20,
      newCollisionsDelta: 0,
      isNightNow: false,
      inPickupDock: false,
      pickupAlignDeg: 999,
      isReversing: false,
    });
  }
  const heldWithoutReverse = mSys.getActiveMission()?.dockHoldSec ?? -1;

  // Engage reverse near/in dock, then hold 2.6s -> completes
  let dumpCompleted: ReturnType<typeof mSys.updateActiveMission> = null;
  for (let i = 0; i < 27 && !dumpCompleted; i++) {
    dumpCompleted = mSys.updateActiveMission({
      dt: 0.1,
      coupledTrailerType: null,
      hasPupTrailer: false,
      cargoHealth: 100,
      currentGForce: 0,
      isJackknifed: false,
      onDirtOrOffroad: false,
      speedPxS: 0,
      speedKmh: 0,
      inTargetDock: true,
      dockAlignDeg: 2,
      distToTargetDockPx: 20,
      newCollisionsDelta: 0,
      isNightNow: false,
      inPickupDock: false,
      pickupAlignDeg: 999,
      isReversing: i === 0,
    });
  }

  check(
    'Missão basculante (tipper_6x4): exige marcha-atrás (R) na doca antes de bascular e conclui após engrenar R',
    acc.ok && blockedRes === null && heldWithoutReverse === 0 && dumpCompleted !== null,
    `ok=${acc.ok}, heldNoRev=${heldWithoutReverse}, completed=${dumpCompleted !== null}`,
  );
}

// 18. Sandbox enforces physical vehicle-type compatibility (no impossible missions)
{
  ReputationSystem.resetInstanceForTests();
  store.clear();
  const repSb = ReputationSystem.getInstance();
  repSb.resetCareerProgress();
  repSb.setGameMode('sandbox');
  const mSys = MissionSystem.getInstance();
  mSys.cancelActiveMission();

  // In Sandbox with a tractor (iveco_daily_4x2): can see all tractor missions, ZERO rigid missions, cannot accept rigid
  const allHubs = ['harbor', 'shipyard', 'industrial', 'historic', 'serra'] as const;
  const tractorOffersSb = allHubs.flatMap((h) => mSys.getAvailableMissions(h));
  const tractorSeesRigidSb = tractorOffersSb.some((o) => o.vehicleMode === 'rigid');
  const tractorAcceptMixerSb = mSys.acceptMission('rigid_industrial_concrete_rush');

  // Switch in Sandbox to concrete_mixer_8x4: sees ONLY its 2 concrete mixer missions, rejects trailer & tipper missions
  const mixerRec = repSb.getTruckByType('concrete_mixer_8x4')!;
  repSb.swapActiveTruck(
    mixerRec.id,
    {
      x: 0,
      y: 0,
      angle: 0,
      layer: 0,
      locationHub: 'industrial',
      damage: createCleanTruckDamage(),
      wear: createCleanTruckWear(),
      fuel: 300,
    },
    { allowRemoteInSandbox: true },
  );
  const mixerOffersSb = allHubs.flatMap((h) => mSys.getAvailableMissions(h));
  const mixerAcceptTrailerSb = mSys.acceptMission('harbor_container_shipyard');
  const mixerAcceptTipperSb = mSys.acceptMission('rigid_industrial_tipper_fill');
  const mixerAcceptOwnSb = mSys.acceptMission('rigid_industrial_concrete_rush');
  mSys.cancelActiveMission();
  repSb.setGameMode('career');

  check(
    'Modo Sandbox bloqueia missões fisicamente impossíveis (trator ≠ rígido; betoneira só aceita missões de betoneira)',
    !tractorSeesRigidSb &&
      !tractorAcceptMixerSb.ok &&
      mixerOffersSb.length === 2 &&
      mixerOffersSb.every((o) => o.allowedRigidTypes?.includes('concrete_mixer_8x4')) &&
      !mixerAcceptTrailerSb.ok &&
      !mixerAcceptTipperSb.ok &&
      mixerAcceptOwnSb.ok,
    `tractorSeesRigid=${tractorSeesRigidSb}, tractorAccMixer=${tractorAcceptMixerSb.ok}, mixerOffers=${mixerOffersSb.length}, mixerAccTrailer=${mixerAcceptTrailerSb.ok}, mixerAccTipper=${mixerAcceptTipperSb.ok}, mixerAccOwn=${mixerAcceptOwnSb.ok}`,
  );
}

// 19. Economic System: Starting Balance, Mission EUR Payout, Stand Purchase Budget, Paid Upgrades & Sandbox Isolation
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repEco = ReputationSystem.getInstance();
  repEco.resetCareerProgress();
  const baseEco = BaseSystem.getInstance();
  baseEco.resetCareerState();
  const mSys = MissionSystem.getInstance();
  mSys.cancelActiveMission();

  const startBalance = repEco.getMoney();

  // Completing a mission credits EUR payout to Career balance
  mSys.acceptMission('harbor_city_dist', { coupledTrailerType: 'standard' });
  const comp = mSys.completeActiveMission(1.2, false);
  const balanceAfterMission = repEco.getMoney();

  // Trying to buy Mercedes Actros (€86,000) without Base/funds fails and preserves balance
  const snapEco = {
    x: 0,
    y: 0,
    angle: 0,
    layer: 0 as const,
    locationHub: 'harbor' as const,
    damage: createCleanTruckDamage(),
    wear: createCleanTruckWear(),
    fuel: 300,
  };
  const blockedBuy = repEco.acquireTruckFromDealership(
    'mercedes_actros_4x2',
    { x: 100, y: 100, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
    snapEco,
  );
  const balanceAfterBlocked = repEco.getMoney();

  // Purchasing an upgrade charges once, switching back & re-equipping costs 0 €
  const ivecoId = repEco.getActiveTruck().id;
  const upBuy = repEco.purchaseAndInstallUpgrade(ivecoId, 'engine', 'stage1');
  const balanceAfterUp = repEco.getMoney();
  const upBackStock = repEco.purchaseAndInstallUpgrade(ivecoId, 'engine', 'stock');
  const upReequip = repEco.purchaseAndInstallUpgrade(ivecoId, 'engine', 'stage1');
  const balanceAfterReequip = repEco.getMoney();

  // Crediting funds + owning Base Yard L1 allows Stand truck purchase and deducts exact priceEur
  repEco.addMoney(130_000);
  const baseBuyEco = baseEco.purchaseBaseOrExpandYard();
  const beforeStandBuy = repEco.getMoney();
  const okBuy = repEco.acquireTruckFromDealership(
    'mercedes_actros_4x2',
    { x: 100, y: 100, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
    snapEco,
  );
  const afterStandBuy = repEco.getMoney();

  // Persistence across reload + Sandbox zero-pollution check
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  const repEcoReloaded = ReputationSystem.getInstance();
  const reloadedBalance = repEcoReloaded.getMoney();
  const reloadedOwnsStage1 = repEcoReloaded.isUpgradeOwned(ivecoId, 'engine', 'stage1');

  repEcoReloaded.setGameMode('sandbox');
  const sbBalance = repEcoReloaded.getMoney();
  repEcoReloaded.spendMoney(50_000);
  repEcoReloaded.setGameMode('career');
  const careerAfterSb = repEcoReloaded.getMoney();

  check(
    'Sistema Económico: saldo inicial 18k€, missões pagam €, Stands exigem Base+saldo, upgrades cobram 1× e Sandbox preserva Carreira',
    startBalance === 18_000 &&
      comp !== null &&
      comp.payoutEur > 0 &&
      balanceAfterMission === startBalance + comp.payoutEur &&
      !blockedBuy.ok &&
      balanceAfterBlocked === balanceAfterMission &&
      upBuy.ok &&
      upBuy.spentEur === 4800 &&
      balanceAfterUp === balanceAfterMission - 4800 &&
      upBackStock.ok &&
      upBackStock.spentEur === 0 &&
      upReequip.ok &&
      upReequip.spentEur === 0 &&
      balanceAfterReequip === balanceAfterUp &&
      baseBuyEco.ok &&
      okBuy.ok &&
      okBuy.spentEur === TRUCK_CATALOG.mercedes_actros_4x2.priceEur &&
      afterStandBuy === beforeStandBuy - TRUCK_CATALOG.mercedes_actros_4x2.priceEur &&
      reloadedBalance === afterStandBuy &&
      reloadedOwnsStage1 &&
      sbBalance > 1_000_000 &&
      careerAfterSb === afterStandBuy,
    `start=${startBalance}€, payout=+${comp?.payoutEur ?? 0}€, up=${upBuy.spentEur}€, stand=${okBuy.spentEur}€, final=${careerAfterSb}€`,
  );
}

// 22. Night mission strict schedule window (22:00–06:00) enforced in BOTH Career and Sandbox
{
  ReputationSystem.resetInstanceForTests();
  MissionSystem.resetInstanceForTests();
  const repNight = ReputationSystem.getInstance();
  const misNight = MissionSystem.getInstance();
  const todNight = TimeOfDaySystem.getInstance();
  repNight.resetCareerProgress();

  // Career at 21:55 -> locked & rejected
  todNight.setHourOfDay(21 + 55 / 60);
  const avail2155 = misNight.getAvailableMissions('historic').some((m) => m.id === 'historic_night_supply');
  const acc2155 = misNight.acceptMission('historic_night_supply', { coupledTrailerType: 'standard' });

  // Career at 06:05 -> locked & rejected
  todNight.setHourOfDay(6 + 5 / 60);
  const avail0605 = misNight.getAvailableMissions('historic').some((m) => m.id === 'historic_night_supply');
  const acc0605 = misNight.acceptMission('historic_night_supply', { coupledTrailerType: 'standard' });

  // Sandbox at 12:00 -> STILL locked & rejected (time schedule applies even in Sandbox)
  repNight.setGameMode('sandbox');
  todNight.setHourOfDay(12.0);
  const sbAvailDay = misNight.getAvailableMissions('historic').some((m) => m.id === 'historic_night_supply');
  const sbAccDay = misNight.acceptMission('historic_night_supply', { coupledTrailerType: 'standard' });

  // Sandbox at 22:00 -> unlocked & accepted
  todNight.setHourOfDay(22.0);
  const sbAvail22 = misNight.getAvailableMissions('historic').some((m) => m.id === 'historic_night_supply');
  const sbAcc22 = misNight.acceptMission('historic_night_supply', { coupledTrailerType: 'standard' });
  misNight.cancelActiveMission();

  // Career at 05:55 -> unlocked & accepted
  repNight.setGameMode('career');
  todNight.setHourOfDay(5 + 55 / 60);
  const careerAvail0555 = misNight.getAvailableMissions('historic').some((m) => m.id === 'historic_night_supply');
  const careerAcc0555 = misNight.acceptMission('historic_night_supply', { coupledTrailerType: 'standard' });
  misNight.cancelActiveMission();

  // Restore daytime default
  todNight.setHourOfDay(12.0);

  check(
    'Missões noturnas bloqueadas fora de 22:00–06:00 (21:55, 06:05, 12:00 em Carreira e Sandbox) e abertas às 22:00 / 05:55',
    !avail2155 &&
      !acc2155.ok &&
      !avail0605 &&
      !acc0605.ok &&
      !sbAvailDay &&
      !sbAccDay.ok &&
      sbAvail22 &&
      sbAcc22.ok &&
      careerAvail0555 &&
      careerAcc0555.ok,
    `21:55=${acc2155.ok}, 06:05=${acc0605.ok}, sb12h=${sbAccDay.ok}, sb22h=${sbAcc22.ok}, c05:55=${careerAcc0555.ok}`,
  );
}

// 26. M1: Rigid vocational missions match TRUCK_CATALOG requiredLicense and unlock with ONLY 'H' (without 'CE')
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const licM1 = LicenseSystem.getInstance();
  licM1.resetLicensesForTests(['C', 'H']); // Explicitly keep 'CE' & 'X' LOCKED
  const repM1 = ReputationSystem.getInstance();
  repM1.resetCareerProgress();
  const baseM1 = BaseSystem.getInstance();
  baseM1.resetCareerState();
  const mM1 = MissionSystem.getInstance();
  mM1.cancelActiveMission();

  const rigidMissions = mM1.getAllTemplates().filter((t) => t.vehicleMode === 'rigid');
  const allRigidLicensesMatchCatalog =
    rigidMissions.length > 0 &&
    rigidMissions.every((t) =>
      (t.allowedRigidTypes ?? []).every((rid) => TRUCK_CATALOG[rid]?.requiredLicense === t.requiredLicense),
    );

  // Concrete Mixer 8x4 (requires H) with ONLY C + H unlocked (no CE!)
  repM1.addHubReputation('industrial', 3000);
  repM1.addHubReputation('harbor', 3000);
  repM1.addHubReputation('serra', 3000);
  repM1.addHubReputation('historic', 3000);
  repM1.setCareerMoneyForTests(650_000);
  baseM1.purchaseBaseOrExpandYard(); // Yard L1 (3 slots: iveco + mixer + tatra)

  const dummySnap = {
    x: 0,
    y: 0,
    angle: 0,
    layer: 0 as const,
    locationHub: 'industrial' as const,
    damage: createCleanTruckDamage(),
    wear: createCleanTruckWear(),
    fuel: 300,
  };

  const mixerAcq = repM1.acquireTruckFromDealership(
    'concrete_mixer_8x4',
    { x: 0, y: 0, angle: 0, layer: 0, locationHub: 'industrial' },
    true,
    dummySnap,
  );
  const mixerAvail = (['harbor', 'shipyard', 'industrial', 'historic', 'serra'] as const).flatMap((h) =>
    mM1.getAvailableMissions(h),
  );
  const mixerSeesBoth =
    mixerAvail.some((m) => m.id === 'rigid_industrial_concrete_rush') &&
    mixerAvail.some((m) => m.id === 'rigid_harbor_concrete_pier');
  const mixerAcc = mM1.acceptMission('rigid_industrial_concrete_rush', { coupledTrailerType: null });
  mM1.cancelActiveMission();

  const tatraAcq = repM1.acquireTruckFromDealership(
    'tatra_phoenix_8x8',
    { x: 0, y: 0, angle: 0, layer: 0, locationHub: 'serra' },
    true,
    { ...dummySnap, locationHub: 'serra' },
  );
  const tatraAvail = (['harbor', 'shipyard', 'industrial', 'historic', 'serra'] as const).flatMap((h) =>
    mM1.getAvailableMissions(h),
  );
  const tatraSeesBoth =
    tatraAvail.some((m) => m.id === 'rigid_serra_tatra_storm') &&
    tatraAvail.some((m) => m.id === 'rigid_historic_tatra_rescue');
  const tatraAcc = mM1.acceptMission('rigid_serra_tatra_storm', { coupledTrailerType: null });
  mM1.cancelActiveMission();

  check(
    'M1: Missões rígidas alinham requiredLicense com TruckCatalog e desbloqueiam com apenas C+H (sem CE)',
    !licM1.isUnlocked('CE') &&
      allRigidLicensesMatchCatalog &&
      mixerAcq.ok &&
      mixerSeesBoth &&
      mixerAcc.ok &&
      tatraAcq.ok &&
      tatraSeesBoth &&
      tatraAcc.ok,
    `ceUnlocked=${licM1.isUnlocked('CE')}, matchCatalog=${allRigidLicensesMatchCatalog}, mixer=${mixerAcq.ok}/${mixerSeesBoth}/${mixerAcc.ok}, tatra=${tatraAcq.ok}/${tatraSeesBoth}/${tatraAcc.ok}`,
  );
}

// 27. Base & Empresa: Yard progression Phase 0 -> L1..L4, 'base' expense category & zero recurring costs
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repBase = ReputationSystem.getInstance();
  repBase.resetCareerProgress();
  const baseSys = BaseSystem.getInstance();
  baseSys.resetCareerState();

  const initOwned = baseSys.isOwned();
  const initLv = baseSys.getYardLevel();
  const initCap = baseSys.getSlotCapacity();
  const preFacilityBlocked = baseSys.purchaseFacility('dispatchOffice');
  const poorYardBlocked = baseSys.purchaseBaseOrExpandYard(); // needs 22.000 €, has 18.000 €

  repBase.setCareerMoneyForTests(250_000);
  const l1 = baseSys.purchaseBaseOrExpandYard();
  const l2 = baseSys.purchaseBaseOrExpandYard();
  const l3 = baseSys.purchaseBaseOrExpandYard();
  const l4 = baseSys.purchaseBaseOrExpandYard();
  const l5 = baseSys.purchaseBaseOrExpandYard();

  const expectedSpent =
    BASE_YARD_TIERS[1].upgradeCostEur +
    BASE_YARD_TIERS[2].upgradeCostEur +
    BASE_YARD_TIERS[3].upgradeCostEur +
    BASE_YARD_TIERS[4].upgradeCostEur;
  const stats = repBase.getCareerStats();

  check(
    'Base & Empresa: evolução progressiva Fase 0 → Nível 1..4 (0→3→6→12→24 vagas), bloqueios e categoria "base"',
    !initOwned &&
      initLv === 0 &&
      initCap === 0 &&
      !preFacilityBlocked.ok &&
      !poorYardBlocked.ok &&
      l1.ok &&
      l1.newLevel === 1 &&
      l2.ok &&
      l2.newLevel === 2 &&
      l3.ok &&
      l3.newLevel === 3 &&
      l4.ok &&
      l4.newLevel === 4 &&
      !l5.ok &&
      baseSys.getSlotCapacity() === 24 &&
      stats.expensesByCategory.base === expectedSpent &&
      repBase.getMoney() === 250_000 - expectedSpent,
    `cap=${baseSys.getSlotCapacity()}, spent=${stats.expensesByCategory.base}/${expectedSpent}, bal=${repBase.getMoney()}`,
  );
}

// 28. Base & Empresa: Free-order facilities & -55% private Garage/Fuel discounts
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repFac = ReputationSystem.getInstance();
  repFac.resetCareerProgress();
  const baseFac = BaseSystem.getInstance();
  baseFac.resetCareerState();

  repFac.setCareerMoneyForTests(200_000);
  baseFac.purchaseBaseOrExpandYard(); // L1

  // Build in reverse order: fuelPumps -> workshopGarage -> dispatchOffice
  const fFuel = baseFac.purchaseFacility('fuelPumps');
  const dupFuel = baseFac.purchaseFacility('fuelPumps');
  const fGarage = baseFac.purchaseFacility('workshopGarage');
  const fDispatch = baseFac.purchaseFacility('dispatchOffice');

  const repairInput = {
    truckType: 'scania_r_4x2' as const,
    damage: { ...createCleanTruckDamage(), chassis: 40, engine: 50 },
    wear: { ...createCleanTruckWear(), brakes: 45, tires: 55 },
  };
  const normalQuote = computeRepairBreakdown({ ...repairInput, discountRate: 0 });
  const baseQuote = computeRepairBreakdown({
    ...repairInput,
    discountRate: baseFac.getRepairDiscountRate(),
  });

  const expectedFacCost =
    BASE_YARD_TIERS[1].upgradeCostEur +
    BASE_FACILITY_SPECS.fuelPumps.costEur +
    BASE_FACILITY_SPECS.workshopGarage.costEur +
    BASE_FACILITY_SPECS.dispatchOffice.costEur;

  check(
    'Base & Empresa: instalações em ordem livre, despacho habilitado e descontos privados de -55% na oficina e combustível',
    fFuel.ok &&
      !dupFuel.ok &&
      fGarage.ok &&
      fDispatch.ok &&
      baseFac.canStartMissionsFromBase() &&
      baseFac.hasWorkshopGarage() &&
      baseFac.hasFuelPumps() &&
      Math.abs(baseFac.getRepairDiscountRate() - BASE_REPAIR_DISCOUNT) < 0.001 &&
      Math.abs(baseFac.getFuelDiscountRate() - BASE_FUEL_DISCOUNT) < 0.001 &&
      baseQuote.totalCostEur > 0 &&
      baseQuote.totalCostEur < normalQuote.totalCostEur * 0.5 &&
      repFac.getCareerStats().expensesByCategory.base === expectedFacCost,
    `normal=${normalQuote.totalCostEur}€, base=${baseQuote.totalCostEur}€, discount=${baseQuote.discountEur}€`,
  );
}

// 29. Base & Empresa: Career fleet slots & Stand delivery pose pinned to assigned Base slot
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repSlot = ReputationSystem.getInstance();
  repSlot.resetCareerProgress();
  const baseSlot = BaseSystem.getInstance();
  baseSlot.resetCareerState();

  repSlot.setCareerMoneyForTests(400_000);
  // Buying 2nd truck without Base fails in Career
  const noBaseBuy = repSlot.acquireTruckFromDealership(
    'mercedes_actros_4x2',
    { x: 999, y: 999, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
  );
  baseSlot.purchaseBaseOrExpandYard(); // 3 slots (Iveco already occupies slot 0)
  const slotIveco = baseSlot.getAssignedSlotIndex(repSlot.getActiveTruck().id);

  const buy2 = repSlot.acquireTruckFromDealership(
    'mercedes_actros_4x2',
    { x: 999, y: 999, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
  );
  const buy3 = repSlot.acquireTruckFromDealership(
    'school_rigid_4x2',
    { x: 999, y: 999, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
  );
  // 4th truck blocked because L1 capacity is 3/3
  const buy4Blocked = repSlot.acquireTruckFromDealership(
    'scania_r_4x2',
    { x: 999, y: 999, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
  );

  // Expand to L2 (6 slots) -> 4th truck succeeds and lands on Base slot #3
  const expandL2 = baseSlot.purchaseBaseOrExpandYard();
  const buy4Ok = repSlot.acquireTruckFromDealership(
    'scania_r_4x2',
    { x: 999, y: 999, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
  );
  const slot4 = buy4Ok.truck ? baseSlot.getAssignedSlotIndex(buy4Ok.truck.id) : null;
  const slot4Pose = slot4 !== null ? baseSlot.getSlotWorldPose(slot4) : null;

  check(
    'Base & Empresa: capacidade de vagas limita compras nos Stands e entrega sempre na vaga atribuída da Base',
    !noBaseBuy.ok &&
      slotIveco === 0 &&
      buy2.ok &&
      buy3.ok &&
      !buy4Blocked.ok &&
      expandL2.ok &&
      buy4Ok.ok &&
      slot4 === 3 &&
      slot4Pose !== null &&
      buy4Ok.truck!.x === slot4Pose.x &&
      buy4Ok.truck!.y === slot4Pose.y,
    `slotIveco=${slotIveco}, blocked4=${!buy4Blocked.ok}, slot4=${slot4}, pose=(${slot4Pose?.x},${slot4Pose?.y})`,
  );
}

// 30. Base & Empresa: Tow recovery fee calculation, guards & parked truck relocation
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repTow = ReputationSystem.getInstance();
  repTow.resetCareerProgress();
  const baseTow = BaseSystem.getInstance();
  baseTow.resetCareerState();

  repTow.setCareerMoneyForTests(200_000);
  baseTow.purchaseBaseOrExpandYard();
  const acq2 = repTow.acquireTruckFromDealership(
    'mercedes_actros_4x2',
    { x: 1000, y: 1000, angle: 0, layer: 0, locationHub: 'harbor' },
    false,
  );
  const activeId = repTow.getActiveTruck().id;
  const parkedId = acq2.truck!.id;
  const targetSlotPose = baseTow.getSlotWorldPose(1)!;

  // Guard blocks active truck recovery while trailer/mission active
  const blockedActiveTow = repTow.recoverTruckToBase(
    activeId,
    { x: targetSlotPose.x, y: targetSlotPose.y, angle: targetSlotPose.angle, layer: 0, locationHub: 'harbor' },
    1500,
    { hasCoupledTrailer: true, hasActiveMission: false },
  );

  // Compute quote at 50 km -> max(1200, 500 + 50*25) = 1750 €
  const feeNear = computeBaseRecoveryCostEur(500, 'career');
  const feeFar = computeBaseRecoveryCostEur(50_000, 'career');
  const feeSb = computeBaseRecoveryCostEur(50_000, 'sandbox');

  const balBeforeTow = repTow.getMoney();
  const towParked = repTow.recoverTruckToBase(
    parkedId,
    { x: targetSlotPose.x, y: targetSlotPose.y, angle: targetSlotPose.angle, layer: 0, locationHub: 'harbor' },
    feeFar,
  );
  const parkedReloaded = repTow.getTruckById(parkedId)!;

  check(
    'Base & Empresa: reboque para a Base calcula tarifa, bloqueia reboque ativo com atrelado/missão e recoloca camião estacionado',
    !blockedActiveTow.ok &&
      feeNear === 1200 &&
      feeFar === 1750 &&
      feeSb === 0 &&
      towParked.ok &&
      towParked.spentEur === 1750 &&
      repTow.getMoney() === balBeforeTow - 1750 &&
      parkedReloaded.x === targetSlotPose.x &&
      parkedReloaded.y === targetSlotPose.y,
    `feeNear=${feeNear}, feeFar=${feeFar}, feeSb=${feeSb}, balDelta=${balBeforeTow - repTow.getMoney()}`,
  );
}

// 31. Base & Empresa: Sandbox L4 isolation, company profile branding, SaveManager roundtrip & Career reset
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();
  const repIso = ReputationSystem.getInstance();
  repIso.resetCareerProgress();
  const baseIso = BaseSystem.getInstance();
  baseIso.resetCareerState();

  repIso.setCareerMoneyForTests(80_000);
  baseIso.purchaseBaseOrExpandYard(); // L1 in Career
  baseIso.updateCompanyProfile({ name: 'Lusitânia Cargo', tag: 'lcg', accentColor: '#f59e0b' });

  // Sandbox unlocks L4 + 24 slots + all 3 facilities at 0 € without touching Career persistence
  // AND parks all 23 Sandbox fleet trucks inside their assigned Base parking slots
  repIso.setGameMode('sandbox');
  const sbLv = baseIso.getYardLevel();
  const sbCap = baseIso.getSlotCapacity();
  const sbHasAll = baseIso.canStartMissionsFromBase() && baseIso.hasWorkshopGarage() && baseIso.hasFuelPumps();
  const sbBlockedUpgrade = baseIso.purchaseBaseOrExpandYard();
  const sbFleetAll = repIso.getFleet();
  const sbAllInBaseSlots =
    sbFleetAll.length === 23 &&
    sbFleetAll.every((t) => {
      const slotIdx = baseIso.getAssignedSlotIndex(t.id);
      const pose = slotIdx !== null ? baseIso.getSlotWorldPose(slotIdx) : null;
      return (
        pose !== null &&
        t.x === pose.x &&
        t.y === pose.y &&
        t.layer === 0 &&
        baseIso.isPointInBaseArea(t.x, t.y)
      );
    });
  repIso.setGameMode('career');
  const careerLvAfterSb = baseIso.getYardLevel();
  const careerProfile = baseIso.getCompanyProfile();

  // SaveManager export / clear / import roundtrip
  const exportedJson = SaveManager.exportProgressJSON();
  store.clear();
  SaveManager.resetForTests();
  const importRes = SaveManager.importProgressJSON(exportedJson);
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  const restoredBase = BaseSystem.getInstance();
  const restoredYardLv = restoredBase.getYardLevel();
  const restoredCompany = restoredBase.getCompanyProfile();

  // Reset career wipes companyBase
  restoredBase.resetCareerState();
  const afterResetYardLv = restoredBase.getYardLevel();
  const afterResetRaw = store.get(SAVE_KEYS.companyBase);

  check(
    'Base & Empresa: Sandbox Nível 4 isolado (23 camiões nas vagas da Base), branding sanitizado, SaveManager export/import e reset limpo',
    sbLv === 4 &&
      sbCap === 24 &&
      sbHasAll &&
      sbAllInBaseSlots &&
      !sbBlockedUpgrade.ok &&
      careerLvAfterSb === 1 &&
      careerProfile.name === 'Lusitânia Cargo' &&
      careerProfile.tag === 'LCG' &&
      careerProfile.accentColor === '#f59e0b' &&
      importRes.ok &&
      restoredYardLv === 1 &&
      restoredCompany.tag === 'LCG' &&
      afterResetYardLv === 0 &&
      afterResetRaw === undefined,
    `sb=${sbLv}/${sbCap}, sbInBase=${sbAllInBaseSlots}, careerAfter=${careerLvAfterSb}, restoredLv=${restoredYardLv}, restoredTag=${restoredCompany.tag}, import=${importRes.restoredKeys}`,
  );
}

// 32. Base & Empresa: Legacy >1-truck Career save migrates seamlessly to sized Base Yard
{
  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  store.clear();

  // Seed legacy Career save with 4 claimed trucks and NO companyBase key
  const repLeg = ReputationSystem.getInstance();
  repLeg.resetCareerProgress();
  repLeg.saveToStorage();
  const rawFleet = JSON.parse(store.get(SAVE_KEYS.truckFleet) || '[]') as Array<{ claimed?: boolean; unlocked?: boolean }>;
  for (let i = 0; i < 4 && i < rawFleet.length; i++) {
    rawFleet[i].claimed = true;
    rawFleet[i].unlocked = true;
  }
  store.set(SAVE_KEYS.truckFleet, JSON.stringify(rawFleet));
  store.delete(SAVE_KEYS.companyBase);

  ReputationSystem.resetInstanceForTests();
  BaseSystem.resetInstanceForTests();
  const baseMigrated = BaseSystem.getInstance();

  check(
    'Base & Empresa: migração automática de saves antigos com >1 camião atribui Pátio compatível (4 camiões → Nível 2 / 6 vagas)',
    baseMigrated.isOwned() &&
      baseMigrated.getYardLevel() === 2 &&
      baseMigrated.getSlotCapacity() === 6 &&
      baseMigrated.getUsedSlotCount() === 4,
    `owned=${baseMigrated.isOwned()}, lv=${baseMigrated.getYardLevel()}, used=${baseMigrated.getUsedSlotCount()}/${baseMigrated.getSlotCapacity()}`,
  );
}

// 33. BaseLayout: Progressive compound geometry preserves north gate anchor & separates Base parking pads
{
  const baseStateL0 = {
    owned: false,
    yardLevel: 0 as const,
    facilities: { dispatchOffice: false, workshopGarage: false, fuelPumps: false },
    assignedSlots: {},
  };
  const baseStateL4 = {
    owned: true,
    yardLevel: 4 as const,
    facilities: { dispatchOffice: true, workshopGarage: true, fuelPumps: true },
    assignedSlots: {},
  };
  const company = { name: 'Frota Norte', tag: 'FNT', accentColor: '#10b981' };

  const spec0 = buildPlayerBaseCompoundSpec(baseStateL0, company);
  const c0 = computeBaseCenterFromGateAnchor(DEFAULT_BASE_GATE_ANCHOR.x, DEFAULT_BASE_GATE_ANCHOR.y, 0, spec0.h);
  const extracted0 = extractGateAnchorFromBaseObject({ x: c0.x, y: c0.y, h: spec0.h, angle: 0 });

  const spec4 = buildPlayerBaseCompoundSpec(baseStateL4, company);
  const c4 = computeBaseCenterFromGateAnchor(extracted0.x, extracted0.y, extracted0.angle, spec4.h);
  const extracted4 = extractGateAnchorFromBaseObject({ x: c4.x, y: c4.y, h: spec4.h, angle: extracted0.angle });
  const worldGeom4 = resolvePlayerBaseWorldGeometry(baseStateL4, company, extracted4);

  const slotParts = spec4.parts.filter((p) => p.type === 'parking_pad' && p.params?.isBaseSlot === true);
  const baseFuelParts = spec4.parts.filter((p) => p.type === 'gas_pump' && p.params?.isBaseFuel === true);
  const baseGarageParts = spec4.parts.filter((p) => p.type === 'building' && p.params?.isBaseGarage === true);
  const insideGate = worldGeom4.gateZone ? isPointInsideWorldZone(worldGeom4.gateZone.x, worldGeom4.gateZone.y, worldGeom4.gateZone, 4) : false;

  check(
    'BaseLayout: troca progressiva preserva âncora norte e marca 24 vagas, bomba e garagem privadas da Base',
    Math.abs(extracted0.y - DEFAULT_BASE_GATE_ANCHOR.y) <= 1 &&
      Math.abs(extracted4.x - DEFAULT_BASE_GATE_ANCHOR.x) <= 1 &&
      Math.abs(extracted4.y - DEFAULT_BASE_GATE_ANCHOR.y) <= 1 &&
      spec4.parkingSlotsLocal.length === 24 &&
      worldGeom4.parkingSlots.length === 24 &&
      slotParts.length === 25 && // 24 bay pads + 1 fuel apron pad tagged isBaseSlot
      baseFuelParts.length === 1 &&
      baseGarageParts.length === 1 &&
      insideGate,
    `gate0=(${extracted0.x},${extracted0.y}), gate4=(${extracted4.x},${extracted4.y}), slotParts=${slotParts.length}, pumps=${baseFuelParts.length}, garages=${baseGarageParts.length}`,
  );
}

if (failures > 0) {
  console.error(`\n❌ ${failures} falha(s) na Fase 1`);
  process.exit(1);
}
console.log('\n🏁 TODOS OS TESTES DA FASE 1 PASSARAM');
