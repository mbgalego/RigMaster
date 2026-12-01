import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckSquare, Snowflake, Square, Thermometer, Wrench, X } from 'lucide-react';
import {
  BRAKES_UPGRADES,
  computeEffectiveTruckStats,
  ENGINE_UPGRADES,
  pxPerSecToKmh,
  SUSPENSION_UPGRADES,
  TIRES_UPGRADES,
  TRUCK_CATALOG,
  type BrakesUpgradeId,
  type EngineUpgradeId,
  type SuspensionUpgradeId,
  type TiresUpgradeId,
  type TruckType,
  type TruckUpgrades,
  type UpgradeSlot,
} from '../systems/TruckCatalog';
import {
  ReputationSystem,
  type GameMode,
  type TruckWearState,
} from '../systems/ReputationSystem';
import type { TruckDamageState } from '../systems/DamageSystem';
import {
  computeRepairBreakdown,
  DESERT_COOLING_KIT_PRICE_EUR,
  formatEur,
  getUpgradePriceEur,
  SNOW_CHAINS_KIT_PRICE_EUR,
  type RepairPartId,
} from '../systems/EconomyMath';
import { TruckPreviewStage } from './TruckPreviewStage';
import { SpriteRegistry } from '../systems/SpriteRegistry';

export type WorkshopTab = 'repairs' | 'upgrades';

interface WorkshopUpgradesModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: WorkshopTab;
  gameMode: GameMode;
  money: number;
  activeTruckId: string;
  activeTruckType: TruckType;
  installedUpgrades: TruckUpgrades;
  truckDamage: TruckDamageState;
  truckWear: TruckWearState;
  brakeHeat: number;
  truckHealth: number;
  hasCoupledTrailer: boolean;
  trailerHealth: number;
  pupTrailerHealth: number | null;
  inRepairBay: boolean;
  speedKmh: number;
  onInstallUpgrade: (slot: UpgradeSlot, value: string) => void;
  onRepairParts: (parts: RepairPartId[]) => void;
  onToggleSnowChainsKit?: () => void;
  onToggleDesertCoolingKit?: () => void;
}

const SLOT_TABS: Array<{ id: UpgradeSlot; label: string }> = [
  { id: 'engine', label: 'Motor' },
  { id: 'brakes', label: 'Travões' },
  { id: 'suspension', label: 'Suspensão' },
  { id: 'tires', label: 'Pneus' },
];

function getConditionMeta(pct: number): { label: string; textClass: string; barClass: string } {
  if (pct >= 99) {
    return { label: 'Ótimo', textClass: 'text-emerald-400', barClass: 'bg-emerald-400' };
  }
  if (pct >= 75) {
    return { label: 'Desgaste', textClass: 'text-cyan-300', barClass: 'bg-cyan-400' };
  }
  if (pct >= 45) {
    return { label: 'Atenção', textClass: 'text-amber-300', barClass: 'bg-amber-400' };
  }
  return { label: 'Crítico', textClass: 'text-red-400', barClass: 'bg-red-500' };
}

export const WorkshopUpgradesModal: React.FC<WorkshopUpgradesModalProps> = ({
  open,
  onClose,
  initialTab = 'repairs',
  gameMode,
  money,
  activeTruckId,
  activeTruckType,
  installedUpgrades,
  truckDamage,
  truckWear,
  brakeHeat,
  truckHealth,
  hasCoupledTrailer,
  trailerHealth,
  pupTrailerHealth,
  inRepairBay,
  speedKmh,
  onInstallUpgrade,
  onRepairParts,
  onToggleSnowChainsKit,
  onToggleDesertCoolingKit,
}) => {
  const [activeTab, setActiveTab] = useState<WorkshopTab>(initialTab);
  const [activeSlot, setActiveSlot] = useState<UpgradeSlot>('engine');
  const [previewValue, setPreviewValue] = useState<string | null>(null);
  const [selectedParts, setSelectedParts] = useState<Set<RepairPartId>>(new Set());

  const repSys = ReputationSystem.getInstance();
  const isSandbox = gameMode === 'sandbox';
  const isStopped = Math.abs(speedKmh) <= 5;
  const canModify = isSandbox || (inRepairBay && isStopped);
  const spec = TRUCK_CATALOG[activeTruckType];

  const breakdown = useMemo(
    () =>
      computeRepairBreakdown({
        truckType: activeTruckType,
        damage: truckDamage,
        wear: truckWear,
        hasCoupledTrailer,
        trailerHealth,
        pupTrailerHealth,
      }),
    [
      activeTruckType,
      truckDamage,
      truckWear,
      hasCoupledTrailer,
      trailerHealth,
      pupTrailerHealth,
    ],
  );

  // Sync tab & default selection to all damaged parts whenever the modal opens
  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setSelectedParts(new Set(breakdown.parts.filter((p) => p.needsRepair).map((p) => p.id)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  // Drop parts from selection as soon as they reach 100% after a partial repair
  useEffect(() => {
    if (!open) return;
    setSelectedParts((prev) => {
      let changed = false;
      const next = new Set<RepairPartId>();
      for (const p of breakdown.parts) {
        if (prev.has(p.id) && p.needsRepair) {
          next.add(p.id);
        } else if (prev.has(p.id) && !p.needsRepair) {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [open, breakdown]);

  const currentStats = useMemo(
    () => computeEffectiveTruckStats(activeTruckType, installedUpgrades),
    [activeTruckType, installedUpgrades],
  );

  const previewUpgrades: TruckUpgrades = useMemo(() => {
    if (!previewValue) return installedUpgrades;
    return {
      ...installedUpgrades,
      [activeSlot]: previewValue,
    } as TruckUpgrades;
  }, [installedUpgrades, activeSlot, previewValue]);

  const previewStats = useMemo(
    () => computeEffectiveTruckStats(activeTruckType, previewUpgrades),
    [activeTruckType, previewUpgrades],
  );

  if (!open) return null;

  const damagedParts = breakdown.parts.filter((p) => p.needsRepair);
  const selectedDamagedParts = damagedParts.filter((p) => selectedParts.has(p.id));
  const selectedCostEur = isSandbox
    ? 0
    : selectedDamagedParts.reduce((sum, p) => sum + p.costEur, 0);
  const allCostEur = isSandbox ? 0 : breakdown.totalCostEur;
  const canAffordSelected = isSandbox || money >= selectedCostEur;
  const canAffordAll = isSandbox || money >= allCostEur;

  const togglePart = (id: RepairPartId) => {
    setSelectedParts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const options =
    activeSlot === 'engine'
      ? (Object.values(ENGINE_UPGRADES) as Array<{ id: EngineUpgradeId; name: string; pros: string; cons: string }>)
      : activeSlot === 'brakes'
        ? (Object.values(BRAKES_UPGRADES) as Array<{ id: BrakesUpgradeId; name: string; pros: string; cons: string }>)
        : activeSlot === 'suspension'
          ? (Object.values(SUSPENSION_UPGRADES) as Array<{ id: SuspensionUpgradeId; name: string; pros: string; cons: string }>)
          : (Object.values(TIRES_UPGRADES) as Array<{ id: TiresUpgradeId; name: string; pros: string; cons: string }>);

  const installedForSlot = installedUpgrades[activeSlot];

  const formatDelta = (curr: number, next: number, unit: string, higherIsBetter: boolean) => {
    const diff = next - curr;
    if (Math.abs(diff) < 0.005) return null;
    const good = higherIsBetter ? diff > 0 : diff < 0;
    const sign = diff > 0 ? '+' : '';
    const formatted = Math.abs(diff) >= 10 ? Math.round(diff) : Number(diff.toFixed(2));
    return (
      <span className={`ml-1.5 font-mono tabular-nums text-[11px] font-semibold ${good ? 'text-emerald-400' : 'text-amber-300'}`}>
        ({sign}{formatted}{unit})
      </span>
    );
  };

  return (
    <div
      data-testid="workshop-modal"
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
                Oficina · Reparações & Melhorias
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="text-slate-200 font-medium">{spec.name}</span>
                <span aria-hidden="true">·</span>
                <span>{spec.axleConfig}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {isSandbox ? (
                    <strong className="text-amber-300">Sandbox (Gratuito)</strong>
                  ) : (
                    <>
                      Saldo: <strong className="text-emerald-400">{formatEur(money)}</strong>
                    </>
                  )}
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
                data-testid="workshop-tab-repairs"
                onClick={() => setActiveTab('repairs')}
                className={`flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  activeTab === 'repairs'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>
                  Reparações{damagedParts.length > 0 ? ` (${damagedParts.length})` : ''}
                </span>
              </button>
              <button
                type="button"
                data-testid="workshop-tab-upgrades"
                onClick={() => setActiveTab('upgrades')}
                className={`flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'upgrades'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Melhorias Mecânicas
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

        {/* Status / Bay Gate Strip */}
        <div className="px-3.5 sm:px-6 py-2.5 border-b border-slate-800/80 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-400">
            <span>
              Integridade:{' '}
              <strong className={truckHealth < 70 ? 'text-amber-300' : 'text-emerald-400'}>
                {truckHealth}%
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Radiador:{' '}
              <strong className={truckDamage.radiator < 60 ? 'text-red-400' : truckDamage.radiator < 85 ? 'text-amber-300' : 'text-slate-200'}>
                {Math.round(truckDamage.radiator)}%
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Temp. Travões:{' '}
              <strong className={brakeHeat > 0.55 ? 'text-red-400' : brakeHeat > 0.3 ? 'text-amber-300' : 'text-slate-200'}>
                {Math.round(brakeHeat * 100)}%
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Tarifa classe: <strong className="text-slate-200">×{breakdown.truckTierMultiplier.toFixed(2)}</strong>
            </span>
          </div>

          {!canModify && (
            <span className="text-amber-300 font-medium">
              {inRepairBay ? 'Pare totalmente na oficina para intervir' : 'Estacione numa oficina para reparar ou instalar'}
            </span>
          )}
        </div>

        {activeTab === 'repairs' ? (
          /* TAB 1: ITEMIZED PER-PART REPAIR MENU */
          <>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-6 py-3.5 sm:py-4">
              {damagedParts.length === 0 && (
                <div className="mb-3 px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between gap-2">
                  <span>Todos os sistemas do veículo estão a 100% — sem reparações pendentes.</span>
                  <span className="font-mono tabular-nums font-semibold">0 €</span>
                </div>
              )}

              <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-xl bg-slate-900/30 overflow-hidden">
                {breakdown.parts.map((part) => {
                  const meta = getConditionMeta(part.healthPct);
                  const isSelected = selectedParts.has(part.id);
                  const displayCost = isSandbox ? 0 : part.costEur;
                  const canAffordSingle = isSandbox || money >= part.costEur;
                  const canRepairSingle = part.needsRepair && canModify && canAffordSingle;

                  return (
                    <div
                      key={part.id}
                      data-testid={`repair-part-row-${part.id}`}
                      onClick={() => {
                        if (part.needsRepair) togglePart(part.id);
                      }}
                      className={`px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        part.needsRepair ? 'cursor-pointer hover:bg-slate-900/60' : 'opacity-70'
                      } ${isSelected && part.needsRepair ? 'bg-slate-900/65' : ''}`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          disabled={!part.needsRepair}
                          aria-label={`Selecionar ${part.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (part.needsRepair) togglePart(part.id);
                          }}
                          className={`shrink-0 ${
                            part.needsRepair
                              ? isSelected
                                ? 'text-emerald-400'
                                : 'text-slate-500 hover:text-slate-300'
                              : 'text-slate-700 cursor-default'
                          }`}
                        >
                          {isSelected && part.needsRepair ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>

                        <div
                          className={`w-14 h-14 sm:w-16 sm:h-16 rounded-lg bg-slate-950/90 border p-1.5 flex items-center justify-center shrink-0 transition-colors ${
                            part.healthPct < 45
                              ? 'border-red-500/45'
                              : part.healthPct < 75
                                ? 'border-amber-400/40'
                                : isSelected && part.needsRepair
                                  ? 'border-emerald-500/40'
                                  : 'border-slate-800'
                          }`}
                        >
                          <img
                            src={SpriteRegistry.getRepairPartSprite(part.id)}
                            alt={part.label}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]"
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2 flex-wrap">
                            <div className="text-sm font-semibold text-white">{part.label}</div>
                            <div className="flex items-center gap-2 font-mono tabular-nums text-xs">
                              <span className={`font-semibold ${meta.textClass}`}>
                                {Math.round(part.healthPct)}% · {meta.label}
                              </span>
                            </div>
                          </div>

                          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${meta.barClass}`}
                              style={{ width: `${Math.max(0, Math.min(100, part.healthPct))}%` }}
                            />
                          </div>

                          <p className="text-[11px] text-slate-400 leading-snug">{part.description}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-7 sm:pl-0">
                        <div className="text-right font-mono tabular-nums min-w-[78px]">
                          <div
                            className={`text-sm font-bold ${
                              !part.needsRepair
                                ? 'text-slate-500'
                                : canAffordSingle
                                  ? 'text-white'
                                  : 'text-red-400'
                            }`}
                          >
                            {part.needsRepair ? formatEur(displayCost) : '0 €'}
                          </div>
                          {part.needsRepair && (
                            <div className="text-[10px] text-slate-500">
                              −{Math.round(part.damagePct)}% dano
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          data-testid={`btn-repair-part-${part.id}`}
                          disabled={!canRepairSingle}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRepairParts([part.id]);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            !part.needsRepair
                              ? 'bg-slate-900 text-slate-600 border border-slate-800 cursor-default'
                              : canRepairSingle
                                ? 'bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 text-emerald-300 border border-emerald-500/40'
                                : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          {!part.needsRepair
                            ? '100%'
                            : !canAffordSingle
                              ? 'Sem saldo'
                              : 'Reparar'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sticky Repair Order Summary Footer */}
            <div className="px-3.5 sm:px-6 py-3 border-t border-slate-800 bg-slate-900/75 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="text-slate-300 font-medium">
                    Selecionadas:{' '}
                    <strong className="font-mono tabular-nums text-white">
                      {selectedDamagedParts.length}/{damagedParts.length}
                    </strong>
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    Orçamento:{' '}
                    <strong className={canAffordSelected ? 'text-emerald-400' : 'text-red-400'}>
                      {formatEur(selectedCostEur)}
                    </strong>
                  </span>
                  {!isSandbox && selectedDamagedParts.length > 0 && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-400">
                        Saldo após:{' '}
                        <strong className={money - selectedCostEur >= 0 ? 'text-slate-200' : 'text-red-400'}>
                          {formatEur(money - selectedCostEur)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
                {damagedParts.length > 0 && (
                  <div className="flex items-center gap-3 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedParts(new Set(damagedParts.map((p) => p.id)))}
                      className="text-cyan-400 hover:text-cyan-300 font-medium"
                    >
                      Selecionar todas danificadas
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedParts(new Set())}
                      className="text-slate-400 hover:text-slate-200 font-medium"
                    >
                      Limpar seleção
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="btn-repair-selected"
                  disabled={!canModify || selectedDamagedParts.length === 0 || !canAffordSelected}
                  onClick={() => onRepairParts(selectedDamagedParts.map((p) => p.id))}
                  className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    canModify && selectedDamagedParts.length > 0 && canAffordSelected
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                  }`}
                >
                  {selectedDamagedParts.length === 0
                    ? 'Selecione peças'
                    : !canAffordSelected
                      ? `Saldo insuficiente (${formatEur(selectedCostEur)})`
                      : `Reparar Selecionadas · ${formatEur(selectedCostEur)}`}
                </button>

                {damagedParts.length > selectedDamagedParts.length && (
                  <button
                    type="button"
                    data-testid="btn-repair-all"
                    disabled={!canModify || !canAffordAll}
                    onClick={() => onRepairParts(damagedParts.map((p) => p.id))}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      canModify && canAffordAll
                        ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-600'
                        : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                    }`}
                  >
                    Reparar Tudo · {formatEur(allCostEur)}
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          /* TAB 2: MECHANICAL UPGRADES & SIDEGRADES */
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-6 py-3.5 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
            {/* Left: Slot Selector & Options */}
            <div className="lg:col-span-7 space-y-3 sm:space-y-4">
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
                {SLOT_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveSlot(tab.id);
                      setPreviewValue(null);
                    }}
                    className={`px-1.5 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 ${
                      activeSlot === tab.id
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                    }`}
                  >
                    <img
                      src={SpriteRegistry.getUpgradeSlotSprite(tab.id)}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 sm:w-6 sm:h-6 object-contain shrink-0 drop-shadow-sm"
                    />
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>

              {/* Active Mechanical Component Technical Preview */}
              {(() => {
                const activeSlotTab = SLOT_TABS.find((t) => t.id === activeSlot)!;
                const installedOpt = options.find((o) => o.id === installedForSlot);
                const slotWearPct =
                  activeSlot === 'engine'
                    ? Math.round(truckWear.engine)
                    : activeSlot === 'brakes'
                      ? Math.round(truckWear.brakes)
                      : activeSlot === 'tires'
                        ? Math.round(truckWear.tires)
                        : truckHealth;
                return (
                  <div className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-slate-900/90 via-slate-900/60 to-slate-950 border border-slate-800/90 flex items-center gap-3.5">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg bg-slate-950/90 border border-slate-800 p-1.5 flex items-center justify-center shrink-0">
                      <img
                        src={SpriteRegistry.getUpgradeSlotSprite(activeSlot)}
                        alt={activeSlotTab.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-400 font-semibold">
                        Subsistemas · {activeSlotTab.label}
                      </div>
                      <div className="text-sm font-bold text-white truncate mt-0.5">
                        Atual: {installedOpt?.name ?? installedForSlot}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        Condição mecânica:{' '}
                        <span className={slotWearPct < 70 ? 'text-amber-300 font-semibold' : 'text-emerald-400 font-semibold'}>
                          {slotWearPct}%
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-2.5">
                {options.map((opt) => {
                  const isInstalled = installedForSlot === opt.id;
                  const isPreviewed = previewValue === opt.id;
                  const priceEur = getUpgradePriceEur(activeSlot, opt.id);
                  const isOwned = isSandbox || priceEur === 0 || repSys.isUpgradeOwned(activeTruckId, activeSlot, opt.id);
                  const effectivePrice = isOwned ? 0 : priceEur;
                  const canAfford = isSandbox || money >= effectivePrice;
                  const canAction = !isInstalled && canModify && canAfford;

                  return (
                    <div
                      key={opt.id}
                      data-testid={`upgrade-opt-${activeSlot}-${opt.id}`}
                      onMouseEnter={() => setPreviewValue(opt.id)}
                      onMouseLeave={() => setPreviewValue((cur) => (cur === opt.id ? null : cur))}
                      onClick={() => setPreviewValue((cur) => (cur === opt.id ? null : opt.id))}
                      className={`p-3 sm:p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 transition-colors cursor-pointer ${
                        isInstalled
                          ? 'bg-slate-900/80 border-cyan-500/50'
                          : isPreviewed
                            ? 'bg-slate-900/70 border-amber-400/50'
                            : 'bg-slate-900/35 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-white">{opt.name}</span>
                          {isInstalled ? (
                            <span className="text-[11px] font-semibold text-cyan-300 flex items-center gap-0.5">
                              <Check className="w-3.5 h-3.5" /> Instalado
                            </span>
                          ) : (
                            <span
                              className={`text-[11px] font-mono tabular-nums font-semibold ${
                                isOwned
                                  ? 'text-emerald-400'
                                  : canAfford
                                    ? 'text-slate-200'
                                    : 'text-red-400'
                              }`}
                            >
                              {isSandbox
                                ? 'Gratuito (Sandbox)'
                                : priceEur === 0
                                  ? 'De série · 0 €'
                                  : isOwned
                                    ? 'Já adquirido · 0 €'
                                    : formatEur(priceEur)}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-emerald-300/90">+ {opt.pros}</div>
                        <div className="text-xs text-amber-300/85">− {opt.cons}</div>
                      </div>

                      <button
                        type="button"
                        disabled={!canAction}
                        onClick={(e) => {
                          e.stopPropagation();
                          onInstallUpgrade(activeSlot, opt.id);
                        }}
                        className={`w-full sm:w-auto px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          isInstalled
                            ? 'bg-slate-800 text-slate-400 cursor-default'
                            : canAction
                              ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                              : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                        }`}
                      >
                        {isInstalled
                          ? 'Ativo'
                          : !canAfford
                            ? 'Sem saldo'
                            : effectivePrice > 0
                              ? `Comprar · ${formatEur(effectivePrice)}`
                              : 'Instalar'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Biome-Specific Expedition Accessories (Snow Chains & Desert Cooling) */}
              <div className="pt-2 space-y-2.5 border-t border-slate-800/90">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
                  Acessórios de Biomas (Neve / Gelo &amp; Deserto)
                </div>

                {(() => {
                  const chainsOwned = isSandbox || repSys.hasSnowChainsKit(activeTruckId);
                  const chainsMounted = Boolean(installedUpgrades.snowChainsMounted);
                  const chainsPrice = chainsOwned ? 0 : SNOW_CHAINS_KIT_PRICE_EUR;
                  const canAffordChains = isSandbox || money >= chainsPrice;
                  const canActChains = (chainsOwned ? isStopped : canModify) && canAffordChains;
                  return (
                    <div
                      data-testid="accessory-snow-chains"
                      className={`p-3 sm:p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                        chainsMounted
                          ? 'bg-sky-950/35 border-sky-400/60'
                          : 'bg-slate-900/40 border-slate-800'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Snowflake className="w-4 h-4 text-sky-300 shrink-0" />
                          <span className="text-sm font-semibold text-white">Kit Correntes de Neve Portáteis</span>
                          <span className={`text-[11px] font-mono tabular-nums font-semibold ${
                            chainsMounted
                              ? 'text-sky-300'
                              : chainsOwned
                                ? 'text-emerald-400'
                                : canAffordChains
                                  ? 'text-slate-200'
                                  : 'text-red-400'
                          }`}>
                            {chainsMounted
                              ? 'Montadas (N)'
                              : chainsOwned
                                ? 'Na cabina · 0 €'
                                : isSandbox
                                  ? 'Gratuito (Sandbox)'
                                  : formatEur(SNOW_CHAINS_KIT_PRICE_EUR)}
                          </span>
                        </div>
                        <div className="text-xs text-emerald-300/90">
                          + Tração segura em estradas de gelo (88%) e neve — montar/remover a qualquer hora com tecla N (&lt;10 km/h)
                        </div>
                        <div className="text-xs text-amber-300/85">
                          − Em asfalto seco limita velocidade (~50 km/h) e aumenta desgaste dos pneus (remover após sair do gelo)
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canActChains || !onToggleSnowChainsKit}
                        onClick={() => onToggleSnowChainsKit?.()}
                        className={`w-full sm:w-auto px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          canActChains && onToggleSnowChainsKit
                            ? chainsMounted
                              ? 'bg-slate-800 hover:bg-slate-700 text-sky-200 border border-sky-400/50'
                              : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                            : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                        }`}
                      >
                        {!chainsOwned
                          ? !canAffordChains
                            ? 'Sem saldo'
                            : `Comprar · ${formatEur(SNOW_CHAINS_KIT_PRICE_EUR)}`
                          : chainsMounted
                            ? 'Remover'
                            : 'Montar'}
                      </button>
                    </div>
                  );
                })()}

                {(() => {
                  const coolingOwned = isSandbox || repSys.hasDesertCoolingKit(activeTruckId);
                  const coolingActive = Boolean(installedUpgrades.desertCooling);
                  const coolingPrice = coolingOwned ? 0 : DESERT_COOLING_KIT_PRICE_EUR;
                  const canAffordCooling = isSandbox || money >= coolingPrice;
                  const canActCooling = canModify && canAffordCooling;
                  return (
                    <div
                      data-testid="accessory-desert-cooling"
                      className={`p-3 sm:p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                        coolingActive
                          ? 'bg-amber-950/35 border-amber-400/60'
                          : 'bg-slate-900/40 border-slate-800'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Thermometer className="w-4 h-4 text-amber-400 shrink-0" />
                          <span className="text-sm font-semibold text-white">Kit Refrigeração Deserto (Heavy-Duty)</span>
                          <span className={`text-[11px] font-mono tabular-nums font-semibold ${
                            coolingActive
                              ? 'text-amber-300'
                              : coolingOwned
                                ? 'text-emerald-400'
                                : canAffordCooling
                                  ? 'text-slate-200'
                                  : 'text-red-400'
                          }`}>
                            {coolingActive
                              ? 'Instalado'
                              : coolingOwned
                                ? 'Adquirido · 0 €'
                                : isSandbox
                                  ? 'Gratuito (Sandbox)'
                                  : formatEur(DESERT_COOLING_KIT_PRICE_EUR)}
                          </span>
                        </div>
                        <div className="text-xs text-emerald-300/90">
                          + Radiador tropicalizado &amp; intercooler reforçado: -58% aquecimento e +55% arrefecimento no Deserto
                        </div>
                        <div className="text-xs text-amber-300/85">
                          − Essencial para cargas pesadas e subidas longas sob calor extremo (+44°C)
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canActCooling || !onToggleDesertCoolingKit}
                        onClick={() => onToggleDesertCoolingKit?.()}
                        className={`w-full sm:w-auto px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          canActCooling && onToggleDesertCoolingKit
                            ? coolingActive
                              ? 'bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-400/50'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                            : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                        }`}
                      >
                        {!coolingOwned
                          ? !canAffordCooling
                            ? 'Sem saldo'
                            : `Comprar · ${formatEur(DESERT_COOLING_KIT_PRICE_EUR)}`
                          : coolingActive
                            ? 'Desativar'
                            : 'Ativar'}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Right: Live Physics Trade-off Comparator */}
            <div className="lg:col-span-5 bg-slate-900/45 border border-slate-800 rounded-xl overflow-hidden h-fit">
              <TruckPreviewStage spec={spec} active compact />
              <div className="p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Comparador Físico Efetivo</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Toque ou passe o rato numa opção à esquerda para pré-visualizar o impacto real na física.
                  </p>
                </div>

                <div className="divide-y divide-slate-800/80 text-xs">
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Binário / Aceleração</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      {previewStats.engineAccel.toFixed(1)} px/s²
                      {formatDelta(currentStats.engineAccel, previewStats.engineAccel, '', true)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Vel. Máx. Base</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      {pxPerSecToKmh(previewStats.maxForwardSpeed)} km/h
                      {formatDelta(
                        pxPerSecToKmh(currentStats.maxForwardSpeed),
                        pxPerSecToKmh(previewStats.maxForwardSpeed),
                        ' km/h',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Consumo Relativo</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      ×{previewStats.fuelConsumptionScale.toFixed(2)}
                      {formatDelta(currentStats.fuelConsumptionScale, previewStats.fuelConsumptionScale, '×', false)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Fade Térmico Travões</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      ×{previewStats.brakeFadeRateMult.toFixed(2)}
                      {formatDelta(currentStats.brakeFadeRateMult, previewStats.brakeFadeRateMult, '×', false)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Travagem a Frio</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      {Math.round(previewStats.coldBrakeMult * 100)}%
                      {formatDelta(
                        Math.round(currentStats.coldBrakeMult * 100),
                        Math.round(previewStats.coldBrakeMult * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Aderência Asfalto</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      {Math.round(previewStats.asphaltGrip * 100)}%
                      {formatDelta(
                        Math.round(currentStats.asphaltGrip * 100),
                        Math.round(previewStats.asphaltGrip * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Aderência Terra</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      {Math.round(previewStats.dirtGrip * 100)}%
                      {formatDelta(
                        Math.round(currentStats.dirtGrip * 100),
                        Math.round(previewStats.dirtGrip * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Aderência Chuva</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      {Math.round(previewStats.wetWinterGrip * 100)}%
                      {formatDelta(
                        Math.round(currentStats.wetWinterGrip * 100),
                        Math.round(previewStats.wetWinterGrip * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Aderência Neve</span>
                    <span className="font-mono tabular-nums text-sky-200">
                      {Math.round(previewStats.snowGrip * 100)}%
                      {formatDelta(
                        Math.round(currentStats.snowGrip * 100),
                        Math.round(previewStats.snowGrip * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Aderência Gelo</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        previewStats.iceGrip >= 0.75
                          ? 'text-emerald-400'
                          : previewStats.iceGrip >= 0.5
                            ? 'text-amber-300'
                            : 'text-red-400'
                      }`}
                    >
                      {Math.round(previewStats.iceGrip * 100)}%
                      {formatDelta(
                        Math.round(currentStats.iceGrip * 100),
                        Math.round(previewStats.iceGrip * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Aderência Areia</span>
                    <span className="font-mono tabular-nums text-amber-200">
                      {Math.round(previewStats.sandGrip * 100)}%
                      {formatDelta(
                        Math.round(currentStats.sandGrip * 100),
                        Math.round(previewStats.sandGrip * 100),
                        '%',
                        true,
                      )}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Arrasto Carga Pesada</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      ×{previewStats.heavyLoadDragScale.toFixed(2)}
                      {formatDelta(currentStats.heavyLoadDragScale, previewStats.heavyLoadDragScale, '×', false)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-400">Desgaste Motor / Pneus</span>
                    <span className="font-mono tabular-nums text-slate-100">
                      ×{previewStats.engineWearMult.toFixed(2)} / ×{previewStats.tireWearMult.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
