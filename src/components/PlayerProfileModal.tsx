import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Coins,
  Compass,
  Download,
  Fuel,
  Lock,
  MapPin,
  RotateCcw,
  Route,
  ShieldAlert,
  Ship,
  TrendingDown,
  TrendingUp,
  Trophy,
  Truck,
  Upload,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { GarageSystem, HUB_DOMINANCE_REP_TARGET, type HubData, type HubId } from '../systems/GarageSystem';
import type { LicenseInfo } from '../systems/LicenseSystem';
import {
  CERTIFICATE_CATALOG,
  CERTIFICATE_IDS,
  ReputationSystem,
  computeDriverRank,
  type ExpenseCategory,
  type GameMode,
} from '../systems/ReputationSystem';
import { BaseSystem } from '../systems/BaseSystem';
import { BASE_YARD_TIERS } from '../systems/BaseCatalog';
import { formatEur } from '../systems/EconomyMath';
import {
  CLEAN_KM_FOR_POINT_RECOVERY,
  MAX_DRIVER_POINTS,
  TRAFFIC_OFFENSE_MULTIPLIERS,
} from '../systems/TrafficEnforcementMath';
import { SaveManager } from '../systems/SaveManager';
import { SpriteRegistry } from '../systems/SpriteRegistry';
import { TRUCK_CATALOG, TRUCK_LIST, type TruckType } from '../systems/TruckCatalog';

export interface PlayerProfileModalProps {
  open: boolean;
  onClose: () => void;
  gameMode: GameMode;
  money: number;
  hubs: HubData[];
  hubReputation: Record<HubId, number>;
  licenses: LicenseInfo[];
  activeTruckType: TruckType;
  currentHubId: HubId;
  onResetCareer: () => void;
  onImportBackupDone: () => void;
  onNotify: (message: string, kind?: 'info' | 'blocked' | 'success') => void;
}

const EXPENSE_META: Array<{
  key: ExpenseCategory;
  label: string;
  barClass: string;
}> = [
  { key: 'fuel', label: 'Combustível & Energia', barClass: 'bg-cyan-400' },
  { key: 'repair', label: 'Oficina & Reparações', barClass: 'bg-amber-400' },
  { key: 'upgrade', label: 'Melhorias Mecânicas', barClass: 'bg-indigo-400' },
  { key: 'truck', label: 'Compra de Frota', barClass: 'bg-emerald-400' },
  { key: 'base', label: 'Base & Instalações', barClass: 'bg-violet-400' },
  { key: 'ferry', label: 'Travessias de Ferry', barClass: 'bg-sky-400' },
  { key: 'other', label: 'Outras Despesas', barClass: 'bg-slate-400' },
];

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  open,
  onClose,
  gameMode,
  money,
  hubs,
  hubReputation,
  licenses,
  activeTruckType,
  currentHubId,
  onResetCareer,
  onImportBackupDone,
  onNotify,
}) => {
  const [repVersion, setRepVersion] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      return;
    }
    const u1 = ReputationSystem.getInstance().subscribe(() => setRepVersion((v) => v + 1));
    const u2 = BaseSystem.getInstance().subscribe(() => setRepVersion((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, [open]);

  const repSys = ReputationSystem.getInstance();
  const garSys = GarageSystem.getInstance();
  const baseSys = BaseSystem.getInstance();

  const snapshot = useMemo(() => {
    const economy = repSys.getEconomyTotals();
    const stats = repSys.getCareerStats();
    const certificates = repSys.getCertificates();
    const acquiredFleet = repSys.getAcquiredFleet();
    const totalRep = repSys.getTotalReputation();
    const rank = computeDriverRank(totalRep);
    const unlockedCerts = certificates.filter((c) => c.unlocked).length;
    const unlockedLicensesList = licenses.filter((l) => l.unlocked);
    const unlockedLicenses = unlockedLicensesList.length;
    const highestLicense =
      unlockedLicensesList.length > 0
        ? unlockedLicensesList[unlockedLicensesList.length - 1]
        : (licenses[0] ?? null);
    const dominatedHubsCount = hubs.filter((h) => garSys.isHubDominated(h.id)).length;
    const company = baseSys.getCompanyProfile();
    const baseState = baseSys.getBaseState();
    const yardLevel = baseSys.getYardLevel();
    const slotCapacity = baseSys.getSlotCapacity();
    const usedSlots = baseSys.getUsedSlotCount();
    return {
      economy,
      stats,
      certificates,
      totalRep,
      rank,
      unlockedCerts,
      totalCerts: CERTIFICATE_IDS.length,
      unlockedLicenses,
      unlockedLicensesList,
      highestLicense,
      totalLicenses: licenses.length,
      acquiredTrucks: acquiredFleet.length,
      totalTrucks: TRUCK_LIST.length,
      dominatedHubsCount,
      company,
      baseState,
      yardLevel,
      slotCapacity,
      usedSlots,
    };
  }, [open, repVersion, hubs, licenses, hubReputation, gameMode, money, repSys, garSys, baseSys]);

  if (!open) return null;

  const isSandbox = gameMode === 'sandbox';
  const { economy, stats, totalRep, rank } = snapshot;
  const netProfitEur = economy.totalEarnedEur - economy.totalSpentEur;
  const activeTruckName = TRUCK_CATALOG[activeTruckType]?.name ?? activeTruckType;
  const currentHubName = hubs.find((h) => h.id === currentHubId)?.name ?? 'Porto Comercial';
  const totalCategorizedSpent = EXPENSE_META.reduce(
    (sum, item) => sum + (stats.expensesByCategory[item.key] ?? 0),
    0,
  );
  const expenseDenominator = Math.max(1, totalCategorizedSpent, economy.totalSpentEur);

  const handleExportBackup = () => {
    try {
      const json = SaveManager.exportProgressJSON();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rigmaster_perfil_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Backup do perfil exportado em JSON.', 'success');
    } catch {
      onNotify('Não foi possível exportar o backup.', 'blocked');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = SaveManager.importProgressJSON(text);
      if (!res.ok) {
        onNotify(res.error ?? 'Backup inválido.', 'blocked');
        return;
      }
      BaseSystem.getInstance().reloadFromStorage();
      onImportBackupDone();
      onNotify(`Backup restaurado (${res.restoredKeys} registos).`, 'success');
    } catch {
      onNotify('Erro ao ler ficheiro de backup.', 'blocked');
    }
  };

  return (
    <div
      data-testid="player-profile-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Perfil do Jogador"
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[60] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-cyan-500/40 max-w-4xl w-full rounded-xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 sm:p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 shrink-0">
              <User className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[18px] sm:text-[22px] font-black text-white tracking-tight">
                  Perfil do Jogador
                </h2>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold uppercase ${
                    isSandbox
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                      : 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                  }`}
                >
                  {isSandbox ? 'Sandbox (Estatísticas de Carreira)' : 'Modo Carreira'}
                </span>
              </div>
              <p className="text-[12px] sm:text-[13px] text-slate-400 mt-0.5 truncate">
                Patente Nível {rank.level}: <strong className="text-amber-300">{rank.title}</strong>
                {snapshot.highestLicense ? (
                  <>
                    {' '}
                    · <strong className="text-cyan-300">{snapshot.highestLicense.name} ({snapshot.highestLicense.level})</strong>
                  </>
                ) : null}
                {' '}·{' '}
                <span style={{ color: snapshot.company.accentColor }} className="font-semibold">
                  [{snapshot.company.tag}] {snapshot.company.name}
                </span>{' '}
                · {BASE_YARD_TIERS[snapshot.yardLevel].label}
                {snapshot.slotCapacity > 0 ? ` (${snapshot.usedSlots}/${snapshot.slotCapacity})` : ''} ·{' '}
                {activeTruckName} · {currentHubName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors shrink-0"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto overscroll-contain flex-1 min-h-0 p-4 sm:p-6 space-y-5">
          {/* Rank Progress Strip */}
          <div className="rounded-xl bg-slate-900/65 border border-slate-800 p-3.5 sm:p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-bold text-white">
                  {rank.title} <span className="text-slate-400 font-mono">(Nível {rank.level})</span>
                </span>
              </div>
              <div className="font-mono tabular-nums text-cyan-300 font-bold">
                {totalRep.toLocaleString('pt-PT')} rep total
                {rank.nextThresholdRep !== null && rank.nextTitle && (
                  <span className="text-slate-400 font-normal">
                    {' '}
                    · Próxima: {rank.nextTitle} ({rank.nextThresholdRep.toLocaleString('pt-PT')} rep)
                  </span>
                )}
              </div>
            </div>
            <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 to-amber-400 transition-all"
                style={{ width: `${rank.progressPct}%` }}
              />
            </div>
          </div>

          {/* 4 Main Financial & Career KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[12px] text-slate-400">
                <span>Saldo Atual</span>
                <Coins className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div
                data-testid="profile-balance"
                className="text-[19px] sm:text-[22px] font-black font-mono tabular-nums text-emerald-400 mt-1 truncate"
              >
                {isSandbox ? 'Ilimitado' : formatEur(economy.balanceEur)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                Balanço Carreira: {netProfitEur >= 0 ? `+${formatEur(netProfitEur)}` : formatEur(netProfitEur)}
              </div>
            </div>

            <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[12px] text-slate-400">
                <span>Dinheiro Ganho</span>
                <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div
                data-testid="profile-total-earned"
                className="text-[19px] sm:text-[22px] font-black font-mono tabular-nums text-white mt-1 truncate"
              >
                {formatEur(economy.totalEarnedEur)}
              </div>
              <div className="text-[11px] text-emerald-400/90 mt-0.5 font-mono tabular-nums">
                Bónus HUBs Dominados: +{formatEur(stats.totalMissionBonusEur)}
              </div>
            </div>

            <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[12px] text-slate-400">
                <span>Total Despesas</span>
                <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
              </div>
              <div
                data-testid="profile-total-spent"
                className="text-[19px] sm:text-[22px] font-black font-mono tabular-nums text-rose-300 mt-1 truncate"
              >
                {formatEur(economy.totalSpentEur)}
              </div>
              <div className="text-[11px] text-amber-300/80 mt-0.5 font-mono tabular-nums">
                Deduções/Sinistros: −{formatEur(stats.totalPenaltiesEur)}
              </div>
            </div>

            <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-3.5 min-w-0">
              <div className="flex items-center justify-between text-[12px] text-slate-400">
                <span>Missões Completadas</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div
                data-testid="profile-missions-completed"
                className="text-[19px] sm:text-[22px] font-black font-mono tabular-nums text-white mt-1 truncate"
              >
                {stats.missionsCompleted}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                Entregas perfeitas (S): {stats.perfectDeliveries}
              </div>
            </div>
          </div>

          {/* Two-column middle grid: Expenses Breakdown + Operational Stats */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Expenses Breakdown */}
            <div className="rounded-xl bg-slate-900/40 border border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-mono uppercase tracking-wider font-bold text-slate-200 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-amber-400" />
                  Desagregação de Despesas
                </h3>
                <span className="text-[12px] font-mono tabular-nums text-slate-400">
                  {formatEur(economy.totalSpentEur)}
                </span>
              </div>
              <div className="space-y-2.5">
                {EXPENSE_META.map((cat) => {
                  const amount = stats.expensesByCategory[cat.key] ?? 0;
                  const pct =
                    economy.totalSpentEur > 0 ? Math.round((amount / expenseDenominator) * 100) : 0;
                  return (
                    <div key={cat.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-slate-300">{cat.label}</span>
                        <span className="font-mono tabular-nums text-slate-200 font-semibold">
                          {formatEur(amount)}{' '}
                          <span className="text-[11px] text-slate-500">({pct}%)</span>
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800/80">
                        <div
                          className={`h-full ${cat.barClass} transition-all`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Operational Telemetry & Ratings */}
            <div className="rounded-xl bg-slate-900/40 border border-slate-800 p-4 space-y-4">
              <h3 className="text-[13px] font-mono uppercase tracking-wider font-bold text-slate-200 flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-cyan-400" />
                Estatísticas Operacionais
              </h3>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Compass className="w-3 h-3 text-cyan-400" /> Distância
                  </div>
                  <div className="text-[15px] font-black font-mono tabular-nums text-white mt-1">
                    {stats.totalDistanceKm.toFixed(1)} km
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Fuel className="w-3 h-3 text-amber-400" /> Abastecido
                  </div>
                  <div className="text-[15px] font-black font-mono tabular-nums text-white mt-1">
                    {Math.round(stats.totalFuelLiters)} L
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Ship className="w-3 h-3 text-sky-400" /> Ferries
                  </div>
                  <div className="text-[15px] font-black font-mono tabular-nums text-white mt-1">
                    {stats.ferryCrossings}
                  </div>
                </div>
              </div>

              {/* Ratings Distribution */}
              <div className="space-y-1.5">
                <div className="text-[12px] text-slate-400 font-medium">Classificação das Entregas</div>
                <div className="grid grid-cols-4 gap-2">
                  {([
                    { r: 'S' as const, cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10' },
                    { r: 'A' as const, cls: 'text-cyan-300 border-cyan-500/35 bg-cyan-500/10' },
                    { r: 'B' as const, cls: 'text-slate-200 border-slate-700 bg-slate-900/70' },
                    { r: 'C' as const, cls: 'text-amber-300 border-amber-500/35 bg-amber-500/10' },
                  ]).map((item) => (
                    <div
                      key={item.r}
                      className={`rounded-lg border px-2 py-2 text-center font-mono tabular-nums ${item.cls}`}
                    >
                      <div className="text-[11px] opacity-80">Rating {item.r}</div>
                      <div className="text-[18px] font-black">{stats.missionsByRating[item.r] ?? 0}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Global Progression Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 px-2.5 py-2">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Award className="w-3 h-3 text-cyan-400" /> Cartas
                  </div>
                  <div className="text-[13px] font-bold font-mono tabular-nums text-white mt-0.5">
                    {snapshot.unlockedLicenses}/{snapshot.totalLicenses}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 px-2.5 py-2">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-400" /> Certificados
                  </div>
                  <div className="text-[13px] font-bold font-mono tabular-nums text-white mt-0.5">
                    {snapshot.unlockedCerts}/{snapshot.totalCerts}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 px-2.5 py-2">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Truck className="w-3 h-3 text-emerald-400" /> Frota
                  </div>
                  <div className="text-[13px] font-bold font-mono tabular-nums text-white mt-0.5">
                    {snapshot.acquiredTrucks}/{snapshot.totalTrucks}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 px-2.5 py-2">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-amber-400" /> HUBs
                  </div>
                  <div className="text-[13px] font-bold font-mono tabular-nums text-white mt-0.5">
                    {snapshot.dominatedHubsCount}/{hubs.length}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Driver License Points & Traffic Discipline */}
          {(() => {
            const driverPoints = stats.driverPoints ?? MAX_DRIVER_POINTS;
            const offenseTier = stats.trafficOffenseTier ?? 0;
            const mult = TRAFFIC_OFFENSE_MULTIPLIERS[offenseTier] ?? 1;
            const pointsPct = Math.round((driverPoints / MAX_DRIVER_POINTS) * 100);
            const kmLeft = Math.max(0, CLEAN_KM_FOR_POINT_RECOVERY - (stats.cleanDistanceAccumKm ?? 0));
            return (
              <div
                data-testid="profile-license-points"
                className="rounded-xl bg-slate-900/40 border border-slate-800 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-mono uppercase tracking-wider font-bold text-slate-200 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                    Carta de Condução &amp; Pontuação
                  </h3>
                  <span
                    className={`text-[13px] font-mono font-bold tabular-nums ${
                      driverPoints <= 4
                        ? 'text-rose-400'
                        : driverPoints < MAX_DRIVER_POINTS
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    {driverPoints}/{MAX_DRIVER_POINTS} pontos · Reincidência {mult}×
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className={`h-full transition-all ${
                      driverPoints <= 4
                        ? 'bg-rose-500'
                        : driverPoints < MAX_DRIVER_POINTS
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${pointsPct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-400 font-mono tabular-nums">
                  <span>
                    Cartas ativas:{' '}
                    <strong className="text-cyan-300">
                      {snapshot.unlockedLicensesList.length > 0
                        ? snapshot.unlockedLicensesList.map((l) => l.name).join(', ')
                        : 'Nenhuma'}
                    </strong>
                  </span>
                  <span>
                    Semáforos vermelhos: <strong className="text-slate-200">{stats.redLightViolations ?? 0}</strong> · Coimas pagas:{' '}
                    <strong className="text-rose-300">{formatEur(stats.totalTrafficFinesEur ?? 0)}</strong>
                  </span>
                  <span>
                    {driverPoints < MAX_DRIVER_POINTS || offenseTier > 0
                      ? `Recupera +1 pt em ${kmLeft.toFixed(1)} km ou numa entrega limpa`
                      : 'Registo limpo — multiplicador base (1×)'}
                  </span>
                </div>
              </div>
            );
          })()}

          {/* Licenses Details: Types, Levels & Authorized Perks */}
          <div
            data-testid="profile-licenses-section"
            className="rounded-xl bg-slate-900/40 border border-slate-800 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-mono uppercase tracking-wider font-bold text-slate-200 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-cyan-400" />
                Cartas de Condução Conquistadas
              </h3>
              <span className="text-[12px] font-mono tabular-nums text-cyan-300 font-semibold">
                {snapshot.unlockedLicenses}/{snapshot.totalLicenses} categorias desbloqueadas
                {snapshot.highestLicense ? ` · Máxima: ${snapshot.highestLicense.name}` : ''}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {licenses.map((lic) => {
                const badgeUrl = SpriteRegistry.getLicenseBadgeSprite(lic.id);
                return (
                  <div
                    key={lic.id}
                    data-testid={`profile-license-${lic.id}`}
                    className={`rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                      lic.unlocked
                        ? 'bg-slate-900/75 border-cyan-500/40'
                        : 'bg-slate-950/70 border-slate-800/80 opacity-80'
                    }`}
                  >
                    <div className="w-11 h-11 shrink-0 flex items-center justify-center">
                      <img
                        src={badgeUrl}
                        alt={`Emblema ${lic.name}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className={`w-full h-full object-contain ${
                          lic.unlocked
                            ? 'drop-shadow-[0_0_8px_rgba(34,211,238,0.28)]'
                            : 'grayscale opacity-55'
                        }`}
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="px-1.5 py-0.5 rounded font-black text-[11px] font-mono shrink-0"
                            style={{
                              backgroundColor: `${lic.color}22`,
                              color: lic.color,
                              border: `1px solid ${lic.color}55`,
                            }}
                          >
                            {lic.badge}
                          </span>
                          <span className="text-[13px] font-bold text-white truncate">
                            {lic.name} · {lic.level}
                          </span>
                        </div>
                        {lic.unlocked ? (
                          <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1 shrink-0">
                            <CheckCircle2 className="w-3 h-3" /> Conquistada
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1 shrink-0">
                            <Lock className="w-3 h-3" /> Por realizar
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-slate-400 leading-snug">{lic.title}</p>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {lic.unlockedPerks.map((perk, idx) => (
                          <span
                            key={idx}
                            className={`text-[11px] px-1.5 py-0.5 rounded border ${
                              lic.unlocked
                                ? 'bg-slate-950/90 border-slate-700 text-slate-200'
                                : 'bg-slate-950/50 border-slate-800/80 text-slate-500'
                            }`}
                          >
                            {perk}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Certificates Earned & In-Progress */}
          {(() => {
            const certEntries = CERTIFICATE_IDS.map((id) => {
              const def = CERTIFICATE_CATALOG[id];
              const state = snapshot.certificates.find((c) => c.id === id) ?? {
                id,
                unlocked: false,
                current: 0,
                target: def.target,
                unlockedAt: null,
              };
              return { def, state };
            }).sort((a, b) => Number(b.state.unlocked) - Number(a.state.unlocked));

            return (
              <div
                data-testid="profile-certificates-section"
                className="rounded-xl bg-slate-900/40 border border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-mono uppercase tracking-wider font-bold text-slate-200 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    Certificados Profissionais Conquistados
                  </h3>
                  <span className="text-[12px] font-mono tabular-nums text-amber-300 font-semibold">
                    {snapshot.unlockedCerts}/{snapshot.totalCerts} conquistados
                  </span>
                </div>

                {snapshot.unlockedCerts === 0 && (
                  <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 px-3 py-2 text-[12px] text-slate-400">
                    Ainda não conquistou certificados de especialização. Conclua missões especializadas com avaliação elevada para os desbloquear abaixo.
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {certEntries.map(({ def, state }) => {
                    const badgeUrl = SpriteRegistry.getCertificateBadgeSprite(def.id);
                    const pct = Math.min(100, Math.round((state.current / Math.max(1, state.target)) * 100));
                    const unlockedDate =
                      state.unlocked && state.unlockedAt
                        ? new Date(state.unlockedAt).toLocaleDateString('pt-PT')
                        : null;

                    return (
                      <div
                        key={def.id}
                        data-testid={`profile-cert-${def.id}`}
                        className={`rounded-xl border p-3 flex items-start gap-3 transition-colors ${
                          state.unlocked
                            ? 'bg-slate-900/75 border-emerald-500/45'
                            : 'bg-slate-950/70 border-slate-800/80 opacity-85'
                        }`}
                      >
                        <div className="w-11 h-11 shrink-0 flex items-center justify-center">
                          <img
                            src={badgeUrl}
                            alt={def.name}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className={`w-full h-full object-contain ${
                              state.unlocked
                                ? 'drop-shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                                : 'grayscale opacity-55'
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-white truncate">{def.name}</div>
                              <div className="text-[11px] text-slate-400">
                                {def.consecutive ? 'Série consecutiva' : 'Progresso cumulativo'}
                              </div>
                            </div>
                            {state.unlocked ? (
                              <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1 shrink-0">
                                <CheckCircle2 className="w-3 h-3" />
                                {unlockedDate ? `Conquistado (${unlockedDate})` : 'Conquistado'}
                              </span>
                            ) : (
                              <span className="text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
                                {state.current}/{state.target}
                              </span>
                            )}
                          </div>

                          {state.unlocked ? (
                            <p className="text-[12px] text-emerald-200/90 leading-snug">
                              Desbloqueia: {def.unlocksSummary}
                            </p>
                          ) : (
                            <>
                              <p className="text-[12px] text-slate-400 leading-snug">{def.description}</p>
                              <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-slate-800/80">
                                <div
                                  className="h-full bg-amber-400/80 transition-all"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Hub Reputation & Dominance Overview */}
          <div className="rounded-xl bg-slate-900/40 border border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-mono uppercase tracking-wider font-bold text-slate-200 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
                Reputação & Domínio por HUB
              </h3>
              <span className="text-[12px] text-slate-400">
                Meta de domínio: {HUB_DOMINANCE_REP_TARGET.toLocaleString('pt-PT')} rep ou 100% missões regionais
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {hubs.map((hub) => {
                const rep = hubReputation[hub.id] ?? 0;
                const dominated = garSys.isHubDominated(hub.id);
                return (
                  <div
                    key={hub.id}
                    className={`rounded-lg border px-3 py-2.5 space-y-1.5 ${
                      dominated
                        ? 'bg-slate-900/80 border-amber-500/40'
                        : 'bg-slate-950/70 border-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-bold text-white truncate">{hub.name}</span>
                      <span
                        className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          dominated
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {dominated ? 'DOMINADO' : `${hub.progress}%`}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                      <div
                        className="h-full transition-all"
                        style={{
                          width: `${dominated ? 100 : hub.progress}%`,
                          backgroundColor: hub.color,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                      <span>{rep.toLocaleString('pt-PT')} rep</span>
                      <span>{hub.missionsCompleted ?? 0} entregas</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Save Backup & Career Management */}
          <div className="rounded-xl bg-slate-900/35 border border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-bold text-white">Gestão de Progresso & Backup</div>
              <div className="text-[12px] text-slate-400">
                Exporte ou restaure todo o seu progresso de Carreira em ficheiro JSON.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                data-testid="btn-profile-export-save"
                onClick={handleExportBackup}
                className="px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                Exportar Backup
              </button>
              <button
                type="button"
                data-testid="btn-profile-import-save"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 flex items-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                Importar Backup
              </button>

              {!confirmReset ? (
                <button
                  type="button"
                  data-testid="btn-profile-reset-career"
                  onClick={() => setConfirmReset(true)}
                  className="px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 border border-rose-500/40 flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reiniciar Carreira
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-profile-confirm-reset"
                    onClick={() => {
                      setConfirmReset(false);
                      onResetCareer();
                    }}
                    className="px-3 py-1.5 rounded-lg text-[13px] font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors"
                  >
                    Confirmar Reinício
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1.5 rounded-lg text-[13px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
