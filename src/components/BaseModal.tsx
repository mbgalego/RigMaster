import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ClipboardList,
  Compass,
  Fuel,
  MapPin,
  RotateCcw,
  Store,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import {
  BASE_ACCENT_COLORS,
  BASE_FACILITY_ORDER,
  BASE_FACILITY_SPECS,
  BASE_YARD_TIERS,
  getBaseSlotCapacity,
  getNextYardLevel,
  sanitizeCompanyProfile,
  type BaseFacilityId,
  type CompanyProfileState,
} from '../systems/BaseCatalog';
import { BaseSystem } from '../systems/BaseSystem';
import { formatEur } from '../systems/EconomyMath';
import { ReputationSystem, type GameMode } from '../systems/ReputationSystem';
import { TRUCK_CATALOG } from '../systems/TruckCatalog';

export interface BaseModalProps {
  open: boolean;
  onClose: () => void;
  gameMode: GameMode;
  money: number;
  activeTruckId: string;
  activeTruckPos: { x: number; y: number };
  speedKmh: number;
  isAtBase: boolean;
  hasCoupledTrailer: boolean;
  hasActiveMission: boolean;
  hasActiveExam: boolean;
  onPurchaseOrExpandYard: () => void;
  onPurchaseFacility: (facilityId: BaseFacilityId) => void;
  onUpdateCompanyProfile: (patch: Partial<CompanyProfileState>) => void;
  onRecoverTruckToBase: (truckId: string) => void;
  onSwapTruck: (truckId: string, remoteSandbox: boolean) => void;
  onOpenBaseDispatch: () => void;
  onOpenDealershipsMap: () => void;
  onOpenWorldMap: (focusTruckId?: string) => void;
  onSetGpsToBase: () => void;
}

const FACILITY_ICONS: Record<BaseFacilityId, React.ComponentType<{ className?: string }>> = {
  dispatchOffice: ClipboardList,
  workshopGarage: Wrench,
  fuelPumps: Fuel,
};

export const BaseModal: React.FC<BaseModalProps> = ({
  open,
  onClose,
  gameMode,
  money,
  activeTruckId,
  activeTruckPos,
  speedKmh,
  isAtBase,
  hasCoupledTrailer,
  hasActiveMission,
  hasActiveExam,
  onPurchaseOrExpandYard,
  onPurchaseFacility,
  onUpdateCompanyProfile,
  onRecoverTruckToBase,
  onSwapTruck,
  onOpenBaseDispatch,
  onOpenDealershipsMap,
  onOpenWorldMap,
  onSetGpsToBase,
}) => {
  const baseSys = BaseSystem.getInstance();
  const repSys = ReputationSystem.getInstance();
  const isSandbox = gameMode === 'sandbox';

  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!open) return;
    const u1 = baseSys.subscribe(() => setRev((v) => v + 1));
    const u2 = repSys.subscribe(() => setRev((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, [open, baseSys, repSys]);

  const company = useMemo(
    () => (open ? baseSys.getCompanyProfile() : baseSys.getCompanyProfile()),
    [open, rev, gameMode, baseSys],
  );
  const baseState = useMemo(() => baseSys.getBaseState(), [open, rev, gameMode, baseSys]);
  const baseGeom = useMemo(() => baseSys.getWorldGeometry(), [open, rev, gameMode, baseSys]);

  const [draftName, setDraftName] = useState(company.name);
  const [draftTag, setDraftTag] = useState(company.tag);
  const [draftColor, setDraftColor] = useState(company.accentColor);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!open) {
      setSavedNotice(false);
      return;
    }
    setDraftName(company.name);
    setDraftTag(company.tag);
    setDraftColor(company.accentColor);
  }, [open, company.name, company.tag, company.accentColor]);

  const fleet = useMemo(
    () => (open ? (isSandbox ? repSys.getFleet() : repSys.getAcquiredFleet()) : []),
    [open, rev, gameMode, activeTruckId, repSys, isSandbox],
  );

  if (!open) return null;

  const isStopped = Math.abs(speedKmh) <= 5;
  const yardLevel = baseSys.getYardLevel();
  const baseOwned = baseSys.isOwned();
  const slotCapacity = getBaseSlotCapacity(yardLevel);
  const usedSlots = baseSys.getUsedSlotCount();
  const nextYardLevel = getNextYardLevel(yardLevel);
  const nextTier = nextYardLevel ? BASE_YARD_TIERS[nextYardLevel] : null;
  const currentTier = BASE_YARD_TIERS[yardLevel];
  const distToBasePx = Math.hypot(
    activeTruckPos.x - baseGeom.gateZone.x,
    activeTruckPos.y - baseGeom.gateZone.y,
  );
  const distToBaseKm = (distToBasePx / 1000).toFixed(1);

  const sanitizedDraft = sanitizeCompanyProfile({
    name: draftName,
    tag: draftTag,
    accentColor: draftColor,
  });
  const profileDirty =
    sanitizedDraft.name !== company.name ||
    sanitizedDraft.tag !== company.tag ||
    sanitizedDraft.accentColor !== company.accentColor;

  const canAffordNextYard = Boolean(nextTier && !isSandbox && money >= nextTier.upgradeCostEur);
  const missingYardEur = nextTier ? Math.max(0, nextTier.upgradeCostEur - money) : 0;

  const slotEntries = Array.from({ length: slotCapacity }, (_, idx) => {
    const truck =
      fleet.find((f) => baseState.assignedSlots[f.id] === idx) ??
      (isSandbox ? fleet[idx] ?? null : null);
    return { slotIndex: idx, truck };
  });

  const handleSaveCompany = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateCompanyProfile({
      name: draftName,
      tag: draftTag,
      accentColor: draftColor,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div
      data-testid="base-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Empresa e Base Operacional"
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[61] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-slate-700/80 max-w-5xl w-full rounded-xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        style={{ borderTopColor: company.accentColor, borderTopWidth: '3px' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 shrink-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-lg border flex flex-col items-center justify-center shrink-0 font-mono font-black tracking-wider text-[13px]"
                style={{
                  backgroundColor: `${company.accentColor}20`,
                  borderColor: `${company.accentColor}70`,
                  color: company.accentColor,
                }}
              >
                {company.tag}
              </div>
              <div className="min-w-0">
                <h2 className="text-[18px] sm:text-[20px] font-bold text-white tracking-tight leading-snug truncate">
                  {company.name}
                </h2>
                <div className="text-[13px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="text-slate-200 font-medium">{currentTier.label}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {usedSlots}/{slotCapacity} vagas
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {isSandbox ? (
                      <strong className="text-amber-300">Sandbox (Tudo Ativo)</strong>
                    ) : (
                      <span>
                        Saldo: <strong className="text-emerald-400">{formatEur(money)}</strong>
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              data-testid="btn-base-gps"
              onClick={() => {
                onSetGpsToBase();
                onClose();
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{isAtBase ? 'Na Base' : `GPS · ${distToBaseKm} km`}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDealershipsMap();
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Store className="w-3.5 h-3.5 text-amber-400" />
              <span>Stands</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="hidden sm:inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-6">
          {hasActiveExam && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-4 py-2.5 text-[13px] text-amber-200">
              Exame prático em curso — investimentos, recolha de frota e trocas permanecem bloqueados até concluíres ou cancelares o exame.
            </div>
          )}

          {/* Top Grid: Company Identity + Yard Progression */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Company Identity */}
            <form
              onSubmit={handleSaveCompany}
              className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/45 p-4 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-white flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-cyan-400 shrink-0" />
                    Identidade da Empresa
                  </h3>
                  <span className="text-[13px] text-slate-400 font-mono">0 € custo</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="sm:col-span-2 flex flex-col gap-1">
                    <span className="text-[13px] text-slate-400">Nome da transportadora</span>
                    <input
                      type="text"
                      data-testid="input-company-name"
                      value={draftName}
                      maxLength={32}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="min-h-[40px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-[13px] font-medium text-white focus:outline-none focus:border-cyan-400"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] text-slate-400">Sigla (2–4)</span>
                    <input
                      type="text"
                      data-testid="input-company-tag"
                      value={draftTag}
                      maxLength={4}
                      onChange={(e) => setDraftTag(e.target.value.toUpperCase())}
                      className="min-h-[40px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-[13px] font-mono font-bold uppercase text-white focus:outline-none focus:border-cyan-400"
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[13px] text-slate-400 block">Cor corporativa (Sede, Placas &amp; Mapa)</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {BASE_ACCENT_COLORS.map((c) => {
                      const active = draftColor.toLowerCase() === c.hex.toLowerCase();
                      return (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setDraftColor(c.hex)}
                          aria-label={c.label}
                          title={c.label}
                          className={`w-9 h-9 rounded-lg border transition flex items-center justify-center ${
                            active
                              ? 'border-white ring-2 ring-white/50 scale-105'
                              : 'border-slate-700 opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {active && <Check className="w-4 h-4 text-slate-950 stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
                <span className="text-[13px] text-emerald-400 font-medium">
                  {savedNotice ? 'Identidade atualizada no mapa.' : ''}
                </span>
                <button
                  type="submit"
                  data-testid="btn-save-company-profile"
                  disabled={!profileDirty}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    profileDirty
                      ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                      : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                  }`}
                >
                  Guardar Identidade
                </button>
              </div>
            </form>

            {/* Yard Tier Progression */}
            <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900/45 p-4 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-semibold text-white">
                      Pátio Operacional e Vagas de Estacionamento
                    </h3>
                    <p className="text-[13px] text-slate-400 mt-0.5">
                      {currentTier.description}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums text-[13px] shrink-0">
                    <div className="text-white font-bold">
                      {currentTier.footprintLabel}
                    </div>
                    <div className="text-slate-400">Sem custos fixos mensais</div>
                  </div>
                </div>

                {/* 4 Progression Stages Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {([1, 2, 3, 4] as const).map((lv) => {
                    const tier = BASE_YARD_TIERS[lv];
                    const unlocked = yardLevel >= lv;
                    const isCurrent = yardLevel === lv;
                    return (
                      <div
                        key={lv}
                        className={`rounded-lg border px-3 py-2 font-mono tabular-nums ${
                          isCurrent
                            ? 'bg-slate-900 border-cyan-400/70 text-white'
                            : unlocked
                              ? 'bg-slate-900/60 border-emerald-500/35 text-slate-200'
                              : 'bg-slate-950/60 border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="text-[13px] font-bold">Nível {lv}</div>
                        <div className="text-[13px] text-slate-300 mt-0.5">{tier.slots} vagas</div>
                        <div className="text-[12px] text-slate-400 mt-0.5">
                          {unlocked ? 'Ativo' : formatEur(tier.upgradeCostEur)}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Slot Usage Bar */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[13px] font-mono tabular-nums">
                    <span className="text-slate-300">Ocupação do Pátio</span>
                    <span className="text-white font-bold">
                      {usedSlots} / {slotCapacity} vagas ocupadas
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${slotCapacity > 0 ? Math.min(100, Math.round((usedSlots / slotCapacity) * 100)) : 0}%`,
                        backgroundColor: company.accentColor,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Yard Action Footer */}
              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                {isSandbox ? (
                  <div className="text-[13px] text-amber-300">
                    Modo Sandbox: complexo logístico Nível 4 (24 vagas) e todas as instalações ativos sem custo.
                  </div>
                ) : nextTier ? (
                  <>
                    <div className="text-[13px] text-slate-300 min-w-0">
                      <span className="font-semibold text-white">
                        {yardLevel === 0 ? 'Fundar Sede:' : 'Próxima Expansão:'} {nextTier.label}
                      </span>
                      <span className="text-slate-400">
                        {' '}
                        · {nextTier.slots} vagas ({nextTier.footprintLabel})
                      </span>
                      {!canAffordNextYard && (
                        <div className="text-amber-300 font-mono tabular-nums mt-0.5">
                          Faltam {formatEur(missingYardEur)} para este investimento
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="btn-base-yard-upgrade"
                      disabled={!canAffordNextYard || hasActiveExam}
                      onClick={onPurchaseOrExpandYard}
                      className={`min-h-[42px] px-4 py-2 rounded-lg text-[13px] font-bold transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums ${
                        canAffordNextYard && !hasActiveExam
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                      }`}
                    >
                      {yardLevel === 0
                        ? `Comprar Terreno Base · ${formatEur(nextTier.upgradeCostEur)}`
                        : `Expandir Pátio · ${formatEur(nextTier.upgradeCostEur)}`}
                    </button>
                  </>
                ) : (
                  <div className="text-[13px] font-semibold text-emerald-400">
                    Capacidade máxima atingida — Mega Parque Nível 4 com 24 vagas operacionais.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Facilities Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-white">
                Instalações da Sede
              </h3>
              <span className="text-[13px] text-slate-400">
                Ordem livre após compra do Pátio Base (Nível 1) · Investimento único
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-stretch">
              {BASE_FACILITY_ORDER.map((fid) => {
                const spec = BASE_FACILITY_SPECS[fid];
                const Icon = FACILITY_ICONS[fid];
                const built = baseState.facilities[fid];
                const canAfford = !isSandbox && money >= spec.costEur;
                const canBuild = !isSandbox && baseOwned && !built && canAfford && !hasActiveExam;

                return (
                  <div
                    key={fid}
                    data-testid={`base-facility-${fid}`}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                      built
                        ? 'bg-slate-900/65 border-emerald-500/45'
                        : 'bg-slate-900/35 border-slate-800'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                              built
                                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                                : 'bg-slate-950 border-slate-800 text-slate-300'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[15px] font-semibold text-white truncate">
                              {spec.name}
                            </div>
                            <div className="text-[13px] text-slate-400">{spec.perkLabel}</div>
                          </div>
                        </div>
                        <span
                          className={`text-[13px] font-mono tabular-nums font-bold shrink-0 ${
                            built ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          {built ? 'Ativo' : formatEur(spec.costEur)}
                        </span>
                      </div>

                      <p className="text-[13px] text-slate-400 leading-relaxed">{spec.summary}</p>
                    </div>

                    <div className="pt-2 border-t border-slate-800/80">
                      {built ? (
                        fid === 'dispatchOffice' ? (
                          <button
                            type="button"
                            data-testid="btn-open-base-dispatch"
                            onClick={() => {
                              onClose();
                              onOpenBaseDispatch();
                            }}
                            className="w-full min-h-[40px] px-3.5 py-2 rounded-lg text-[13px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap"
                          >
                            Abrir Despacho de Missões
                          </button>
                        ) : (
                          <div className="min-h-[40px] px-3 py-2 rounded-lg text-[13px] font-medium text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-center">
                            Operacional na Base
                          </div>
                        )
                      ) : (
                        <button
                          type="button"
                          data-testid={`btn-buy-facility-${fid}`}
                          disabled={!canBuild}
                          onClick={() => onPurchaseFacility(fid)}
                          className={`w-full min-h-[40px] px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap font-mono tabular-nums ${
                            canBuild
                              ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                              : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          {!baseOwned
                            ? 'Requer Pátio Nível 1'
                            : !canAfford
                              ? `Faltam ${formatEur(spec.costEur - money)}`
                              : `Construir · ${formatEur(spec.costEur)}`}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Parking Slots & Fleet Recovery */}
          <section className="space-y-3 border-t border-slate-800 pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-white flex items-center gap-2">
                <Truck className="w-4 h-4 text-cyan-400 shrink-0" />
                Vagas do Pátio &amp; Frota Estacionada
              </h3>
              <span className="text-[13px] text-slate-400">
                Em Carreira, novas compras são entregues aqui e trocas de camião decorrem dentro da Base
              </span>
            </div>

            {slotCapacity === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/35 px-4 py-5 text-[13px] text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  Ainda não tens terreno próprio. Começas com 1 camião ativo; ao adquirir o Pátio Inicial (Nível 1 · 3 vagas) desbloqueias vagas para expandir a frota nos Stands.
                </div>
                {!isSandbox && nextTier && (
                  <button
                    type="button"
                    disabled={!canAffordNextYard || hasActiveExam}
                    onClick={onPurchaseOrExpandYard}
                    className={`min-h-[40px] px-4 py-2 rounded-lg text-[13px] font-bold transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums ${
                      canAffordNextYard && !hasActiveExam
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                    }`}
                  >
                    Comprar Pátio · {formatEur(nextTier.upgradeCostEur)}
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/35 overflow-hidden">
                {slotEntries.map(({ slotIndex, truck }) => {
                  if (!truck) {
                    return (
                      <div
                        key={`slot-empty-${slotIndex}`}
                        data-testid={`base-slot-${slotIndex}`}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px] text-slate-500"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono tabular-nums font-semibold text-slate-400 shrink-0">
                            Vaga #{slotIndex + 1}
                          </span>
                          <span className="min-w-0">Lugar livre — pronto para receber novo camião de um Stand</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenDealershipsMap();
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-[13px] font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          Ver Stands
                        </button>
                      </div>
                    );
                  }

                  const spec = TRUCK_CATALOG[truck.type];
                  const isActive = truck.id === activeTruckId || truck.isActive;
                  const truckX = isActive ? activeTruckPos.x : truck.x;
                  const truckY = isActive ? activeTruckPos.y : truck.y;
                  const inBaseArea = baseSys.isPointInBaseArea(truckX, truckY, 24);
                  const slotPose = baseGeom.parkingSlots[slotIndex];
                  const alignedInOwnSlot =
                    inBaseArea &&
                    Boolean(slotPose && Math.hypot(truckX - slotPose.x, truckY - slotPose.y) <= 95);
                  const quote = inBaseArea
                    ? { distPx: 0, costEur: 0 }
                    : baseSys.computeRecoveryQuote(truckX, truckY);
                  const distFromBaseKm = (
                    Math.hypot(truckX - baseGeom.centerX, truckY - baseGeom.centerY) / 1000
                  ).toFixed(1);

                  const fuelPct = Math.max(
                    0,
                    Math.min(100, Math.round((truck.fuel / Math.max(1, spec.fuelCapacityL)) * 100)),
                  );
                  const minWear = Math.max(
                    0,
                    Math.min(
                      100,
                      Math.round(Math.min(truck.wear.engine, truck.wear.brakes, truck.wear.tires)),
                    ),
                  );

                  const activeSwapBlockedByRoad = !isSandbox && (!isAtBase || !isStopped);
                  const activeTowBlocked = isActive && (hasCoupledTrailer || hasActiveMission);
                  const canAffordTow = isSandbox || money >= quote.costEur;
                  const canRecover = !hasActiveExam && !activeTowBlocked && !alignedInOwnSlot && canAffordTow;

                  return (
                    <div
                      key={truck.id}
                      data-testid={`base-slot-${slotIndex}`}
                      className="px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono tabular-nums text-[13px] font-bold text-slate-400">
                            Vaga #{slotIndex + 1}
                          </span>
                          <span
                            className="w-2.5 h-2.5 rounded-sm border border-white/25 shrink-0"
                            style={{
                              backgroundColor: `#${spec.cabColor.toString(16).padStart(6, '0')}`,
                            }}
                          />
                          <span className="text-[15px] font-semibold text-white truncate">
                            {spec.name}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span
                            className={`text-[13px] font-medium ${
                              isActive
                                ? 'text-cyan-300'
                                : inBaseArea
                                  ? 'text-emerald-400'
                                  : 'text-amber-300'
                            }`}
                          >
                            {isActive
                              ? inBaseArea
                                ? 'Em condução (na Base)'
                                : `Em condução (${distFromBaseKm} km da Base)`
                              : inBaseArea
                                ? 'Estacionado na Base'
                                : `Fora da Base (${distFromBaseKm} km)`}
                          </span>
                        </div>
                        <div className="text-[13px] text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{spec.axleConfig}</span>
                          <span aria-hidden="true">·</span>
                          <span>Combustível {fuelPct}%</span>
                          <span aria-hidden="true">·</span>
                          <span>Estado mín. {minWear}%</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenWorldMap(truck.id);
                          }}
                          className="min-h-[40px] px-3 py-2 rounded-lg text-[13px] font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors whitespace-nowrap flex items-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          Mapa
                        </button>

                        {!isActive && (
                          <button
                            type="button"
                            data-testid={`btn-base-swap-${truck.id}`}
                            disabled={hasActiveExam || activeSwapBlockedByRoad}
                            title={
                              activeSwapBlockedByRoad
                                ? 'Em Carreira, conduz até à Base e para o camião para trocar'
                                : undefined
                            }
                            onClick={() => {
                              onSwapTruck(truck.id, isSandbox);
                              onClose();
                            }}
                            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap ${
                              !hasActiveExam && !activeSwapBlockedByRoad
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                            }`}
                          >
                            {isSandbox
                              ? 'Trocar (Sandbox)'
                              : !isAtBase
                                ? 'Ir à Base p/ Trocar'
                                : !isStopped
                                  ? 'Para p/ Trocar'
                                  : 'Assumir Controlo'}
                          </button>
                        )}

                        <button
                          type="button"
                          data-testid={`btn-base-recover-${truck.id}`}
                          disabled={!canRecover}
                          title={
                            activeTowBlocked
                              ? 'Desacopla o atrelado e conclui/cancela a missão ativa antes de rebocar'
                              : alignedInOwnSlot
                                ? 'Já está alinhado na vaga atribuída'
                                : undefined
                          }
                          onClick={() => onRecoverTruckToBase(truck.id)}
                          className={`min-h-[40px] px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 font-mono tabular-nums ${
                            canRecover
                              ? 'bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/40'
                              : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            {alignedInOwnSlot
                              ? 'Na Vaga'
                              : activeTowBlocked
                                ? 'Em Serviço'
                                : inBaseArea
                                  ? 'Alinhar · 0 €'
                                  : isSandbox
                                    ? 'Recolher · 0 €'
                                    : `Recolher · ${formatEur(quote.costEur)}`}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
