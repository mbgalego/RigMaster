import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Archive, Award, CheckCircle, ClipboardList, Compass, Ship, Snowflake, Sun, Wrench, X } from 'lucide-react';
import { GarageSystem, type HubId } from '../systems/GarageSystem';
import {
  getMissionBiomeAdvisories,
  getMissionBiomeCoverage,
  isNightMissionTemplate,
  MissionSystem,
  requiresFerryCrossing,
  TRAILER_TYPE_LABELS,
  type ActiveMissionState,
  type MissionOffer,
} from '../systems/MissionSystem';
import {
  CERTIFICATE_CATALOG,
  CERTIFICATE_IDS,
  ReputationSystem,
  type GameMode,
} from '../systems/ReputationSystem';
import { TRUCK_CATALOG, type TruckType } from '../systems/TruckCatalog';
import { LicenseSystem } from '../systems/LicenseSystem';
import { DEFAULT_HUB_BANNER, SpriteRegistry } from '../systems/SpriteRegistry';
import { formatEur } from '../systems/EconomyMath';
import { TimeOfDaySystem } from '../systems/TimeOfDaySystem';

type MissionSortKey = 'none' | 'distance-asc' | 'distance-desc' | 'payout-asc' | 'payout-desc';

interface MissionsModalProps {
  open: boolean;
  onClose: () => void;
  currentHubId: HubId;
  /** When opened physically at a HUB Dispatch HQ building in Career mode, locks accepts to that HUB. */
  dispatchHubId?: HubId | null;
  /** Origin of modal open: 'menu' (browse/plan only in Career), 'hub' (HUB dispatch), or 'base' (player Base dispatch). */
  dispatchSource?: 'menu' | 'hub' | 'base';
  baseHasDispatch?: boolean;
  onOpenBase?: () => void;
  onGpsToBase?: () => void;
  activeTruckType: TruckType;
  gameMode: GameMode;
  money: number;
  activeMission: ActiveMissionState | null;
  hubReputation: Record<HubId, number>;
  onAcceptMission: (missionId: string) => void;
  onCancelMission: () => void;
  onOpenWorldMap: () => void;
  onOpenWorkshop?: () => void;
  onToggleSnowChains?: () => void;
  speedKmh?: number;
}

export const MissionsModal: React.FC<MissionsModalProps> = ({
  open,
  onClose,
  currentHubId,
  dispatchHubId = null,
  dispatchSource,
  baseHasDispatch = false,
  onOpenBase,
  onGpsToBase,
  activeTruckType,
  gameMode,
  money,
  activeMission,
  hubReputation,
  onAcceptMission,
  onCancelMission,
  onOpenWorldMap,
  onOpenWorkshop,
  onToggleSnowChains,
  speedKmh = 0,
}) => {
  const effectiveDispatchSource: 'menu' | 'hub' | 'base' =
    dispatchSource ?? (dispatchHubId ? 'hub' : 'menu');
  const [section, setSection] = useState<'missions' | 'certificates'>('missions');
  const [viewMode, setViewMode] = useState<'active' | 'archive'>('active');
  const [showLocked, setShowLocked] = useState<boolean>(false);
  const [routeScope, setRouteScope] = useState<'all' | 'mainland' | 'ferry'>('all');
  const [missionSort, setMissionSort] = useState<MissionSortKey>('none');

  const [hubsVersion, setHubsVersion] = useState(0);
  const [missionsVersion, setMissionsVersion] = useState(0);
  const [timeVersion, setTimeVersion] = useState(0);
  const [repVersion, setRepVersion] = useState(0);
  useEffect(() => GarageSystem.getInstance().subscribe(() => setHubsVersion((v) => v + 1)), []);
  useEffect(() => MissionSystem.getInstance().subscribe(() => setMissionsVersion((v) => v + 1)), []);
  useEffect(() => TimeOfDaySystem.getInstance().subscribe(() => setTimeVersion((v) => v + 1)), []);
  useEffect(() => ReputationSystem.getInstance().subscribe(() => setRepVersion((v) => v + 1)), []);

  const hubs = useMemo(() => GarageSystem.getInstance().getHubs(), [open, hubsVersion]);
  const repSys = ReputationSystem.getInstance();
  const misSys = MissionSystem.getInstance();
  const licSys = LicenseSystem.getInstance();
  const todSys = TimeOfDaySystem.getInstance();

  const activeFleetTruck = useMemo(
    () => repSys.getActiveTruck(),
    [open, activeTruckType, gameMode, repVersion],
  );
  const hasSnowChainsKit = useMemo(
    () => repSys.hasSnowChainsKit(activeFleetTruck.id),
    [open, activeFleetTruck, gameMode, repVersion],
  );
  const hasDesertCoolingKit = useMemo(
    () => repSys.hasDesertCoolingKit(activeFleetTruck.id),
    [open, activeFleetTruck, gameMode, repVersion],
  );

  const activeSpec = TRUCK_CATALOG[activeTruckType];
  const isSandbox = gameMode === 'sandbox';
  const forceNightMod = GarageSystem.getInstance().getActiveModifier() === 'night';
  const timeSnap = useMemo(
    () => todSys.getSnapshot(forceNightMod),
    [open, timeVersion, hubsVersion, forceNightMod],
  );
  const isNightWindow = timeSnap.isNightWindow;

  // All missions across every HUB (no per-HUB filter)
  const availableMissions = useMemo(
    () => (open ? misSys.getAvailableMissions() : []),
    [open, activeTruckType, gameMode, hubReputation, activeMission, hubsVersion, missionsVersion, timeVersion],
  );

  const allHubMissions = useMemo(
    () => (open ? misSys.getAllTemplates().map((t) => misSys.buildOffer(t)) : []),
    [open, activeTruckType, gameMode, hubReputation, hubsVersion, missionsVersion],
  );

  const certificates = useMemo(
    () => (open ? repSys.getCertificates() : []),
    [open, gameMode, hubReputation, activeMission],
  );

  if (!open) return null;

  const selectedHubObj = hubs.find((h) => h.id === currentHubId) ?? hubs[0];
  const availableIds = new Set(availableMissions.map((m) => m.id));
  const archivedCount = misSys.getCompletedArchiveCount();

  const baseDisplayedMissions: MissionOffer[] = useMemo(() => {
    if (viewMode === 'archive') {
      return allHubMissions.filter((m) => misSys.isMissionCompleted(m.id));
    }
    const pool = showLocked ? allHubMissions : availableMissions;
    return pool.filter(
      (m) => !misSys.isMissionCompleted(m.id) || activeMission?.mission.id === m.id,
    );
  }, [viewMode, showLocked, allHubMissions, availableMissions, missionsVersion, activeMission, misSys]);

  const ferryMissionCount = baseDisplayedMissions.filter((m) => requiresFerryCrossing(m)).length;
  const mainlandMissionCount = baseDisplayedMissions.length - ferryMissionCount;
  const routeFilteredMissions: MissionOffer[] =
    routeScope === 'ferry'
      ? baseDisplayedMissions.filter((m) => requiresFerryCrossing(m))
      : routeScope === 'mainland'
        ? baseDisplayedMissions.filter((m) => !requiresFerryCrossing(m))
        : baseDisplayedMissions;

  const displayedMissions: MissionOffer[] = useMemo(() => {
    const sorted = [...routeFilteredMissions];
    switch (missionSort) {
      case 'distance-asc':
        sorted.sort((a, b) => a.distancePx - b.distancePx);
        break;
      case 'distance-desc':
        sorted.sort((a, b) => b.distancePx - a.distancePx);
        break;
      case 'payout-asc':
        sorted.sort((a, b) => a.estimatedPayoutByRating.S - b.estimatedPayoutByRating.S);
        break;
      case 'payout-desc':
        sorted.sort((a, b) => b.estimatedPayoutByRating.S - a.estimatedPayoutByRating.S);
        break;
      case 'none':
      default:
        if (!isSandbox && effectiveDispatchSource === 'hub' && dispatchHubId) {
          sorted.sort((a, b) => {
            const aMatch = a.originHub === dispatchHubId ? 0 : 1;
            const bMatch = b.originHub === dispatchHubId ? 0 : 1;
            return aMatch - bMatch;
          });
        }
        break;
    }
    return sorted;
  }, [routeFilteredMissions, missionSort, isSandbox, effectiveDispatchSource, dispatchHubId]);

  const dispatchHubName = dispatchHubId
    ? (hubs.find((h) => h.id === dispatchHubId)?.name ?? dispatchHubId)
    : null;

  const lockedCount = useMemo(() => {
    const unarchivedAll = allHubMissions.filter((m) => !misSys.isMissionCompleted(m.id));
    const unarchivedAvail = availableMissions.filter((m) => !misSys.isMissionCompleted(m.id));
    return Math.max(0, unarchivedAll.length - unarchivedAvail.length);
  }, [allHubMissions, availableMissions, missionsVersion, misSys]);

  const getLockReasons = (offer: MissionOffer): string[] => {
    const reasons: string[] = [];
    if (offer.vehicleMode === 'rigid') {
      const allowed = offer.allowedRigidTypes ?? [];
      if (!activeSpec.isRigid || (allowed.length > 0 && !allowed.includes(activeSpec.id))) {
        const names =
          allowed.length > 0
            ? allowed.map((id) => TRUCK_CATALOG[id]?.name ?? id).join(' / ')
            : 'Camião Rígido';
        reasons.push(names);
      }
    } else if (activeSpec.isRigid) {
      reasons.push('Trator c/ Quinta-Roda');
    }

    if (isNightMissionTemplate(offer) && !isNightWindow) {
      reasons.push(`Horário noturno 22:00–06:00 (agora ${timeSnap.clockText})`);
    }

    if (isSandbox) return reasons;

    if (!licSys.isUnlocked(offer.requiredLicense)) {
      reasons.push(`Carta ${offer.requiredLicense}`);
    }
    if (offer.vehicleMode !== 'rigid' && !activeSpec.isRigid) {
      const reqRank = offer.requiredAxleConfig === '8x4' ? 3 : offer.requiredAxleConfig === '6x4' ? 2 : 1;
      if (activeSpec.axleRank < reqRank) {
        reasons.push(`Trator ${offer.requiredAxleConfig}`);
      }
    }
    for (const c of offer.requiredCertificates) {
      if (!repSys.hasCertificate(c)) {
        reasons.push(CERTIFICATE_CATALOG[c]?.name ?? c);
      }
    }
    if (offer.minOriginHubRep && (hubReputation[offer.originHub] ?? 0) < offer.minOriginHubRep) {
      reasons.push(`${offer.minOriginHubRep.toLocaleString('pt-PT')} rep`);
    }
    return reasons;
  };

  return (
    <div
      data-testid="missions-modal"
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[60] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-slate-700/80 max-w-4xl w-full rounded-xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-3.5 sm:px-6 py-3 sm:py-4 border-b border-slate-800 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 shrink-0">
          <div className="min-w-0 flex items-start justify-between gap-2 sm:block">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight leading-snug">
                Missões Regionais e Certificados
              </h2>
              <p className="text-[12px] sm:text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="whitespace-nowrap">
                  <strong className="text-slate-200">{activeSpec.name}</strong> ({activeSpec.isRigid ? 'Rígido · Carga Própria' : `Trator ${activeSpec.axleConfig}`})
                </span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  <strong className={isSandbox ? 'text-amber-300' : 'text-cyan-300'}>
                    {isSandbox ? 'Sandbox' : 'Carreira'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {isSandbox ? (
                    <strong className="text-amber-300">Fundos Ilimitados</strong>
                  ) : (
                    <>
                      Saldo: <strong className="text-emerald-400">{formatEur(money)}</strong>
                    </>
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {repSys.getTotalReputation().toLocaleString('pt-PT')} rep
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-mono tabular-nums whitespace-nowrap ${isNightWindow ? 'text-indigo-300' : 'text-slate-400'}`}>
                  {timeSnap.clockText}{isNightWindow ? ' · Noturno aberto' : ''}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="sm:hidden p-1.5 -mr-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setSection('missions')}
                className={`flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  section === 'missions'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                Missões
              </button>
              <button
                type="button"
                onClick={() => setSection('certificates')}
                className={`flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  section === 'certificates'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
                Certificados ({certificates.filter((c) => c.unlocked).length}/{CERTIFICATE_IDS.length})
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="hidden sm:inline-flex p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {section === 'missions' ? (
          <div className="flex flex-col flex-1 min-h-0">
            {/* Mission Sort — by distance or reward */}
            <div className="px-3.5 sm:px-6 py-2 sm:py-3 border-b border-slate-800/80 bg-slate-900/40 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 shrink-0">
              <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <span className="text-[12px] text-slate-500 shrink-0 whitespace-nowrap">Ordenar por:</span>
                <button
                  type="button"
                  onClick={() => {
                    if (missionSort === 'none') setMissionSort('distance-asc');
                    else if (missionSort === 'distance-asc') setMissionSort('distance-desc');
                    else if (missionSort === 'distance-desc') setMissionSort('none');
                    else setMissionSort('distance-asc');
                  }}
                  className={`px-2 sm:px-2.5 py-1.5 rounded-lg text-[12px] sm:text-xs font-semibold transition-colors shrink-0 whitespace-nowrap flex items-center gap-1 ${
                    missionSort === 'distance-asc' || missionSort === 'distance-desc'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-white border border-slate-800'
                  }`}
                >
                  Distância
                  <span className={`font-mono text-[11px] ${missionSort === 'distance-asc' ? 'text-white' : missionSort === 'distance-desc' ? 'text-white' : 'text-slate-500'}`}>
                    {missionSort === 'distance-asc' ? '(cresc)' : missionSort === 'distance-desc' ? '(decres)' : '(–)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (missionSort === 'none') setMissionSort('payout-asc');
                    else if (missionSort === 'payout-asc') setMissionSort('payout-desc');
                    else if (missionSort === 'payout-desc') setMissionSort('none');
                    else setMissionSort('payout-asc');
                  }}
                  className={`px-2 sm:px-2.5 py-1.5 rounded-lg text-[12px] sm:text-xs font-semibold transition-colors shrink-0 whitespace-nowrap flex items-center gap-1 ${
                    missionSort === 'payout-asc' || missionSort === 'payout-desc'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-white border border-slate-800'
                  }`}
                >
                  Recompensa
                  <span className={`font-mono text-[11px] ${missionSort === 'payout-asc' ? 'text-white' : missionSort === 'payout-desc' ? 'text-white' : 'text-slate-500'}`}>
                    {missionSort === 'payout-asc' ? '(cresc)' : missionSort === 'payout-desc' ? '(decres)' : '(–)'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <div className="flex items-center gap-1 p-0.5 bg-slate-950 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    data-testid="btn-missions-view-active"
                    onClick={() => setViewMode('active')}
                    className={`px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors whitespace-nowrap ${
                      viewMode === 'active'
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Por Fazer
                  </button>
                  <button
                    type="button"
                    data-testid="btn-missions-view-archive"
                    onClick={() => setViewMode('archive')}
                    className={`px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                      viewMode === 'archive'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Arquivo ({archivedCount})
                  </button>
                </div>

                {viewMode === 'active' && lockedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowLocked((v) => !v)}
                    className="hidden sm:inline-block text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
                  >
                    {showLocked
                      ? isSandbox
                        ? 'Ocultar indisponíveis'
                        : 'Ocultar bloqueadas'
                      : isSandbox
                        ? `Ver +${lockedCount} indisponíve${lockedCount > 1 ? 'is' : 'l'}`
                        : `Ver +${lockedCount} bloqueada${lockedCount > 1 ? 's' : ''}`}
                  </button>
                )}
              </div>
            </div>

            {/* Hub Context Strip (with panoramic postcard banner when available) */}
            {selectedHubObj && (() => {
              const bannerUrl = SpriteRegistry.getHubBanner(selectedHubObj.id);
              return bannerUrl ? (
                <div className="relative h-24 sm:h-28 border-b border-slate-800/80 overflow-hidden shrink-0">
                  <img
                    src={bannerUrl}
                    alt={selectedHubObj.name}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover object-center"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/70 to-slate-950/55" />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-slate-950/20" />
                  <div className="relative h-full px-3.5 sm:px-6 py-2.5 flex items-end justify-between gap-3">
                    <div className="min-w-0 max-w-xl">
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[11px] font-mono uppercase tracking-wider font-bold px-1.5 py-0.5 rounded bg-slate-950/80 border"
                          style={{ color: selectedHubObj.color, borderColor: `${selectedHubObj.color}66` }}
                        >
                          {selectedHubObj.badge}
                        </span>
                        <span className="text-sm sm:text-base font-bold text-white truncate drop-shadow">
                          {selectedHubObj.specialization}
                        </span>
                      </div>
                      <p className="hidden sm:block text-[12px] text-slate-300 truncate mt-1 drop-shadow">
                        {selectedHubObj.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {lockedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowLocked((v) => !v)}
                          className="sm:hidden px-2 py-1 rounded bg-slate-950/80 border border-slate-700/80 text-[12px] text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                        >
                          {showLocked ? 'Ocultar' : `+${lockedCount} ${isSandbox ? 'outros' : 'bloq.'}`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenWorldMap();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-950/80 hover:bg-slate-900 border border-cyan-500/40 text-cyan-300 hover:text-cyan-200 text-sm font-medium whitespace-nowrap flex items-center gap-1.5 backdrop-blur-sm transition-colors"
                      >
                        <Compass className="w-4 h-4" />
                        <span className="hidden sm:inline">Ver rotas no mapa</span>
                        <span className="sm:hidden">Mapa</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="px-3.5 sm:px-6 py-2 border-b border-slate-800/60 flex items-center justify-between gap-2 sm:gap-4 text-[12px] sm:text-xs text-slate-400 shrink-0">
                  <div className="truncate min-w-0">
                    <span className="text-slate-200 font-medium">{selectedHubObj.specialization}</span>
                    <span className="hidden sm:inline">
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span>{selectedHubObj.description}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {lockedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowLocked((v) => !v)}
                        className="sm:hidden text-[12px] text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
                      >
                        {showLocked ? 'Ocultar' : `+${lockedCount} ${isSandbox ? 'outros' : 'bloq.'}`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenWorldMap();
                      }}
                      className="text-cyan-400 hover:text-cyan-300 font-medium whitespace-nowrap flex items-center gap-1"
                    >
                      <Compass className="w-4 h-4" />
                      <span className="hidden sm:inline">Ver rotas no mapa</span>
                      <span className="sm:hidden">Mapa</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Career Dispatch Mode Strip (Menu browse vs HUB Dispatch vs Base Dispatch) */}
            {!isSandbox && (
              <div
                data-testid="missions-dispatch-banner"
                className={`px-3.5 sm:px-6 py-2.5 border-b text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0 ${
                  effectiveDispatchSource === 'menu'
                    ? 'bg-amber-950/25 border-amber-500/35 text-amber-100'
                    : effectiveDispatchSource === 'base'
                      ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-100'
                      : 'bg-cyan-950/25 border-cyan-500/35 text-cyan-100'
                }`}
              >
                <div className="min-w-0">
                  {effectiveDispatchSource === 'menu' ? (
                    <>
                      <span className="font-semibold text-amber-300">Consulta &amp; Planeamento</span>
                      <span className="text-slate-300">
                        {' '}
                        · No modo Carreira, conduz até ao Despacho de um HUB ou ao Escritório de Despacho da tua Base para aceitar missões.
                      </span>
                    </>
                  ) : effectiveDispatchSource === 'base' ? (
                    <>
                      <span className="font-semibold text-emerald-300">Despacho da Sede Ativo</span>
                      <span className="text-slate-300">
                        {' '}
                        · Podes aceitar qualquer missão elegível diretamente a partir da tua Base.
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-cyan-300">Balcão de Despacho · {dispatchHubName}</span>
                      <span className="text-slate-300">
                        {' '}
                        · Podes iniciar contratos com origem em {dispatchHubName}. Missões de outros HUBs requerem deslocação ou Despacho na Base.
                      </span>
                    </>
                  )}
                </div>
                {effectiveDispatchSource === 'menu' && (
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {baseHasDispatch && onGpsToBase && (
                      <button
                        type="button"
                        data-testid="btn-missions-gps-base"
                        onClick={() => {
                          onGpsToBase();
                          onClose();
                        }}
                        className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap"
                      >
                        GPS p/ Base
                      </button>
                    )}
                    {onOpenBase && (
                      <button
                        type="button"
                        data-testid="btn-missions-open-base"
                        onClick={() => {
                          onClose();
                          onOpenBase();
                        }}
                        className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-amber-200 border border-amber-500/40 transition-colors whitespace-nowrap"
                      >
                        {baseHasDispatch ? 'Abrir Base' : 'Despacho na Base'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Route Scope Filter (All / Mainland / Ferry Islands) */}
            {baseDisplayedMissions.length > 0 && ferryMissionCount > 0 && (
              <div className="px-3.5 sm:px-6 py-2 border-b border-slate-800/70 bg-slate-950/90 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRouteScope('all')}
                    className={`px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors ${
                      routeScope === 'all'
                        ? 'bg-slate-200 text-slate-950'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    Todas ({baseDisplayedMissions.length})
                  </button>
                  {mainlandMissionCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setRouteScope('mainland')}
                      className={`px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors ${
                        routeScope === 'mainland'
                          ? 'bg-slate-200 text-slate-950'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                      }`}
                    >
                      Continente ({mainlandMissionCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRouteScope('ferry')}
                    className={`px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors inline-flex items-center gap-1.5 ${
                      routeScope === 'ferry'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-slate-900 text-cyan-300 hover:bg-slate-800 border border-cyan-500/30'
                    }`}
                  >
                    <Ship className="w-4 h-4" />
                    Ilhas · Ferry ({ferryMissionCount})
                  </button>
                </div>
              </div>
            )}

            {/* Mission List */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-6 py-3 sm:py-4 divide-y divide-slate-800/80">
              {displayedMissions.length === 0 ? (
                <div className="py-10 text-center text-base text-slate-400">
                  {viewMode === 'archive' ? (
                    <>
                      Ainda não concluíste nenhuma missão nesta carreira.
                      <div className="mt-1.5 text-[12px] text-slate-500">
                        As missões concluídas passam automaticamente para o Arquivo e podem ser repetidas quando quiseres.
                      </div>
                    </>
                  ) : allHubMissions.length === 0 ? (
                    <>
                      Este HUB ainda não tem missões configuradas.
                      <div className="mt-1.5 text-[12px] text-slate-500">
                        {selectedHubObj?.docks?.length
                          ? `${selectedHubObj.docks.length} doca${selectedHubObj.docks.length > 1 ? 's' : ''} detetada${selectedHubObj.docks.length > 1 ? 's' : ''} no raio do HUB — cria rotas no Editor (botão Missões).`
                          : 'Adicione pelo menos 1 Doca no Editor e crie rotas no botão Missões.'}
                      </div>
                    </>
                  ) : (
                    <>
                      {isSandbox
                        ? `Nenhuma missão por fazer disponível neste HUB agora para ${activeSpec.name} (${timeSnap.clockText}).`
                        : 'Nenhuma missão por fazer disponível para o camião, horário e licenças atuais.'}
                      {lockedCount > 0 && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => setShowLocked(true)}
                            className="text-cyan-400 hover:underline text-[12px] font-semibold"
                          >
                            {isSandbox
                              ? `Mostrar ${lockedCount} missões indisponíveis (outro veículo / horário)`
                              : `Mostrar requisitos das ${lockedCount} missões bloqueadas`}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                displayedMissions.map((offer) => {
                  const isAvailable = availableIds.has(offer.id);
                  const isCurrent = activeMission?.mission.id === offer.id;
                  const archiveRecord = misSys.getCompletedMissionRecord(offer.id);
                  const lockReasons = isAvailable ? [] : getLockReasons(offer);
                  const distKm = (offer.distancePx / 1000).toFixed(1);

                  const isRigidOffer = offer.vehicleMode === 'rigid';
                  const rigidModelId = offer.allowedRigidTypes?.[0] ?? 'school_rigid_4x2';
                  const previewUrl = isRigidOffer
                    ? SpriteRegistry.getTruckMenuPreview(rigidModelId).url
                    : SpriteRegistry.getTrailerMenuPreview(offer.trailerType);
                  const previewAlt = isRigidOffer
                    ? (offer.rigidCargoLabel ?? TRUCK_CATALOG[rigidModelId]?.name ?? 'Camião Rígido')
                    : (TRAILER_TYPE_LABELS[offer.trailerType] ?? offer.trailerType);
                  const targetBannerUrl = SpriteRegistry.getHubBanner(offer.targetHub);
                  const stopsCount = offer.resolvedStops?.length ?? 1;
                  const biomeCoverage = getMissionBiomeCoverage(offer);
                  const biomeAdvisories = getMissionBiomeAdvisories(
                    offer,
                    activeFleetTruck.upgrades,
                    hasSnowChainsKit,
                    hasDesertCoolingKit,
                  );
                  const hasBiomeWarning = biomeAdvisories.some((a) => a.status !== 'ready');
                  const needsWorkshopPrep = biomeAdvisories.some((a) => a.action === 'workshop');
                  const needsMountChains = biomeAdvisories.some((a) => a.action === 'mount_chains');

                  return (
                    <div
                      key={offer.id}
                      data-testid={`mission-row-${offer.id}`}
                      className={`py-3.5 sm:py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 ${
                        !isAvailable ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-col items-center gap-2.5 sm:flex-row sm:items-center sm:gap-4">
                          <div
                            data-testid={`mission-preview-${offer.id}`}
                            className="relative w-full max-w-[340px] sm:max-w-none sm:w-60 md:w-64 h-32 sm:h-32 md:h-36 rounded-xl overflow-hidden bg-slate-950 border border-slate-700/80 p-2 sm:p-2.5 flex items-center justify-center shrink-0 shadow-md"
                          >
                            <img
                              src={targetBannerUrl}
                              alt=""
                              aria-hidden="true"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              onError={(e) => {
                                if (!e.currentTarget.src.endsWith(DEFAULT_HUB_BANNER)) {
                                  e.currentTarget.src = DEFAULT_HUB_BANNER;
                                }
                              }}
                              className="absolute inset-0 w-full h-full object-cover object-center opacity-80"
                            />
                            <div
                              aria-hidden="true"
                              className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/45"
                            />
                            <img
                              src={previewUrl}
                              alt={previewAlt}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="relative z-10 w-[92%] h-[86%] object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.85)]"
                            />
                          </div>
                          <div className="min-w-0 flex-1 w-full space-y-1">
                            <div className="flex items-baseline gap-x-2 gap-y-0.5 flex-wrap">
                              <h3 className="text-lg font-semibold text-white">
                                {offer.title}
                              </h3>
                              {requiresFerryCrossing(offer) && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[12px] font-mono uppercase tracking-wider text-cyan-300 font-semibold">
                                  <Ship className="w-3 h-3" />
                                  Ferry
                                </span>
                              )}
                              {isRigidOffer && (
                                <span className="text-[12px] font-mono uppercase tracking-wider text-amber-300 font-semibold">
                                  Rígido
                                </span>
                              )}
                              {offer.isCustom && (
                                <span className="text-[12px] font-mono uppercase tracking-wider text-cyan-300 font-semibold">
                                  Personalizada
                                </span>
                              )}
                              <span className="text-[13px] text-slate-400 font-mono tabular-nums">
                                {offer.originHubName} → {offer.targetHubName} ({distKm} km)
                              </span>
                            </div>

                            <p className="text-base text-slate-400 leading-relaxed">
                              {offer.description}
                            </p>

                            {/* Clean unboxed metadata row */}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-400 pt-0.5">
                              <span className="text-slate-300 font-medium">
                                {isRigidOffer
                                  ? (offer.rigidCargoLabel ?? 'Carga Própria')
                                  : (TRAILER_TYPE_LABELS[offer.trailerType] ?? offer.trailerType)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Carta {offer.requiredLicense}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {isRigidOffer
                                  ? (TRUCK_CATALOG[rigidModelId]?.name ?? 'Camião Rígido')
                                  : `Trator ${offer.requiredAxleConfig}+`}
                              </span>
                              {stopsCount > 1 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-cyan-300">
                                    {stopsCount} {isRigidOffer ? 'paragens' : 'etapas'}
                                  </span>
                                </>
                              )}
                              {archiveRecord && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-emerald-400 font-semibold font-mono tabular-nums">
                                    Melhor {archiveRecord.bestRating} ({archiveRecord.completions}×)
                                  </span>
                                </>
                              )}
                              {isRigidOffer && offer.requireReverseUnload && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300">Bascular em R</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-amber-300/90">
                                Risco ×{offer.riskMultiplier.toFixed(2)}
                              </span>
                              {isNightMissionTemplate(offer) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={isNightWindow ? 'text-indigo-300' : 'text-amber-300'}>
                                    {isNightWindow ? 'Noturna (22h–06h · Aberta)' : 'Noturna (22h–06h)'}
                                  </span>
                                </>
                              )}
                              {biomeCoverage.includesArctic && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-sky-300 font-medium">Neve & Gelo</span>
                                </>
                              )}
                              {biomeCoverage.includesDesert && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300 font-medium">Deserto & Areia</span>
                                </>
                              )}
                              {offer.isOffroadRoute && !biomeCoverage.includesArctic && !biomeCoverage.includesDesert && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300">Rota Terra</span>
                                </>
                              )}
                              {offer.weatherHazard === 'storm' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-indigo-300">⚡ Trovoada</span>
                                </>
                              )}
                              {offer.weatherHazard === 'rain' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-sky-300">Chuva</span>
                                </>
                              )}
                              {offer.weatherHazard === 'fog' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-slate-200">Nevoeiro</span>
                                </>
                              )}
                            </div>

                            {/* Estimated EUR Payout & Reputation Breakdown */}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-mono tabular-nums text-slate-300 pt-0.5">
                              <span>
                                Pagamento:{' '}
                                <span className="text-emerald-400 font-bold">
                                  S +{formatEur(offer.estimatedPayoutByRating.S)}
                                </span>
                                {' / '}
                                <span className="text-emerald-300/90">
                                  A +{formatEur(offer.estimatedPayoutByRating.A)}
                                </span>
                                {' / '}
                                <span className="text-slate-300">
                                  B +{formatEur(offer.estimatedPayoutByRating.B)}
                                </span>
                                {' / '}
                                <span className="text-slate-500">
                                  C +{formatEur(offer.estimatedPayoutByRating.C)}
                                </span>
                              </span>
                              {!isSandbox && offer.hubDominatedBonusActive && (
                                <span className="text-[12px] font-sans font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                                  +15% HUB Dominado
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] font-mono tabular-nums text-slate-500">
                              Reputação: S +{offer.estimatedRepByRating.S} / A +{offer.estimatedRepByRating.A} / B +{offer.estimatedRepByRating.B} / C +{offer.estimatedRepByRating.C}
                            </div>

                            {/* Biome Equipment Advisory for Snow/Ice & Desert routes */}
                            {biomeAdvisories.length > 0 && (
                              <div
                                data-testid={`mission-biome-advisory-${offer.id}`}
                                className={`mt-1.5 rounded-lg border px-2.5 py-2 space-y-1.5 ${
                                  hasBiomeWarning
                                    ? 'bg-amber-950/35 border-amber-500/40'
                                    : 'bg-emerald-950/25 border-emerald-500/35'
                                }`}
                              >
                                {biomeAdvisories.map((adv) => {
                                  const isReady = adv.status === 'ready';
                                  const isAction = adv.status === 'action_needed';
                                  const Icon = isReady
                                    ? CheckCircle
                                    : adv.biome === 'arctic'
                                      ? Snowflake
                                      : adv.status === 'warning'
                                        ? AlertTriangle
                                        : Sun;
                                  return (
                                    <div key={adv.id} className="flex items-start gap-1.5 text-[12px] leading-snug">
                                      <Icon
                                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                                          isReady
                                            ? 'text-emerald-400'
                                            : isAction
                                              ? 'text-sky-300'
                                              : 'text-amber-300'
                                        }`}
                                      />
                                      <div className="min-w-0">
                                        <span
                                          className={`font-semibold ${
                                            isReady
                                              ? 'text-emerald-300'
                                              : isAction
                                                ? 'text-sky-200'
                                                : 'text-amber-200'
                                          }`}
                                        >
                                          {adv.label}:{' '}
                                        </span>
                                        <span className="text-slate-200">{adv.message}</span>
                                      </div>
                                    </div>
                                  );
                                })}
                                {(needsMountChains || needsWorkshopPrep) && (
                                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                    {needsMountChains && onToggleSnowChains && (
                                      <button
                                        type="button"
                                        disabled={Math.abs(speedKmh) > 10}
                                        title={
                                          Math.abs(speedKmh) > 10
                                            ? 'Abrande abaixo de 10 km/h para montar as correntes'
                                            : 'Montar Correntes de Neve agora (tecla N)'
                                        }
                                        onClick={() => onToggleSnowChains()}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-semibold transition-colors ${
                                          Math.abs(speedKmh) > 10
                                            ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                            : 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40'
                                        }`}
                                      >
                                        <Snowflake className="w-4 h-4" />
                                        Ativar Correntes (N)
                                      </button>
                                    )}
                                    {needsWorkshopPrep && onOpenWorkshop && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onClose();
                                          onOpenWorkshop();
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 transition-colors"
                                      >
                                        <Wrench className="w-4 h-4" />
                                        Preparar na Oficina
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {!isAvailable && lockReasons.length > 0 && (
                          <div className="text-[12px] text-amber-400 font-medium pt-0.5">
                            Requer: {lockReasons.join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isCurrent ? (
                          <button
                            type="button"
                            onClick={onCancelMission}
                            className="w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-semibold bg-red-950/90 text-red-200 border border-red-800 hover:bg-red-900 transition-colors whitespace-nowrap"
                          >
                            Cancelar Missão
                          </button>
                        ) : (() => {
                          const canDispatchHere =
                            isSandbox ||
                            effectiveDispatchSource === 'base' ||
                            (effectiveDispatchSource === 'hub' && offer.originHub === dispatchHubId);
                          const canAccept = isAvailable && canDispatchHere && !activeMission;
                          const dispatchBlockedLabel =
                            effectiveDispatchSource === 'hub'
                              ? `Despacho em ${offer.originHubName}`
                              : 'Ir ao Despacho';
                          return (
                            <button
                              type="button"
                              data-testid={`btn-accept-mission-${offer.id}`}
                              disabled={!canAccept}
                              title={
                                activeMission
                                  ? 'Cancele a missão ativa antes de aceitar outra'
                                  : !canDispatchHere
                                    ? `Em Carreira, aceita em ${offer.originHubName} ou no Despacho da Base`
                                    : undefined
                              }
                              onClick={() => {
                                if (!canAccept) return;
                                onAcceptMission(offer.id);
                                onClose();
                              }}
                              className={`w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                canAccept
                                  ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                                  : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                              }`}
                            >
                              {!isAvailable
                                ? lockReasons.length === 1 && isNightMissionTemplate(offer) && !isNightWindow
                                  ? 'Abre às 22h'
                                  : 'Bloqueada'
                                : activeMission
                                  ? 'Missão ativa'
                                  : !canDispatchHere
                                    ? dispatchBlockedLabel
                                    : archiveRecord
                                      ? 'Repetir Missão'
                                      : 'Aceitar Missão'}
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          /* Certificates Tab */
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-6 py-4 sm:py-5">
            <p className="text-[12px] text-slate-400 mb-3.5 sm:mb-4">
              Conquistas baseadas em mestria real durante missões. Cada certificado desbloqueia camiões e contratos especializados sem qualquer custo monetário.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {CERTIFICATE_IDS.map((id) => {
                const def = CERTIFICATE_CATALOG[id];
                const st = certificates.find((c) => c.id === id) ?? {
                  id,
                  unlocked: false,
                  current: 0,
                  target: def.target,
                  unlockedAt: null,
                };
                const pct = Math.min(100, Math.round((st.current / Math.max(1, st.target)) * 100));

                const badgeUrl = SpriteRegistry.getCertificateBadgeSprite(id);

                return (
                  <div
                    key={id}
                    data-testid={`cert-card-${id}`}
                    className={`p-4 rounded-xl border transition-colors ${
                      st.unlocked
                        ? 'bg-slate-900/70 border-emerald-500/40'
                        : 'bg-slate-900/35 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-3 mb-2">
                      <div className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 flex items-center justify-center">
                        <img
                          src={badgeUrl}
                          alt={def.name}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className={`w-full h-full object-contain transition-all ${
                            st.unlocked
                              ? 'drop-shadow-[0_0_10px_rgba(16,185,129,0.35)]'
                              : 'opacity-70 grayscale-[35%]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-white truncate">{def.name}</h3>
                            <div className="text-[12px] text-slate-400">
                              {def.consecutive ? 'Série consecutiva' : 'Progresso cumulativo'}
                            </div>
                          </div>
                          {st.unlocked ? (
                            <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1 whitespace-nowrap shrink-0">
                              <CheckCircle className="w-3.5 h-3.5" />
                              Conquistado
                            </span>
                          ) : (
                            <span className="text-xs font-mono tabular-nums text-slate-300 whitespace-nowrap shrink-0">
                              {st.current} / {st.target}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-300 leading-relaxed">
                          {def.description}
                        </p>
                      </div>
                    </div>

                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mb-2.5">
                      <div
                        className={`h-full transition-all ${st.unlocked ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                        style={{ width: `${st.unlocked ? 100 : pct}%` }}
                      />
                    </div>

                    <div className="text-[12px] text-slate-400">
                      Desbloqueia: <span className="text-slate-300">{def.unlocksSummary}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
