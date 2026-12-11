import React, { useEffect, useMemo, useState } from 'react';
import { Wrench, X } from 'lucide-react';
import {
  TRUCK_CATALOG,
  type TruckType,
  type TruckUpgrades,
  type UpgradeSlot,
} from '../systems/TruckCatalog';
import type { GameMode, TruckWearState } from '../systems/ReputationSystem';
import type { TruckDamageState } from '../systems/DamageSystem';
import {
  computeRepairBreakdown,
  formatEur,
  type RepairPartId,
} from '../systems/EconomyMath';
import { WorkshopRepairsTab } from './workshop/WorkshopRepairsTab';
import { WorkshopUpgradesTab } from './workshop/WorkshopUpgradesTab';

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
  isBaseGarage?: boolean;
  speedKmh: number;
  repairDiscountRate?: number;
  onInstallUpgrade: (slot: UpgradeSlot, value: string) => void;
  onRepairParts: (parts: RepairPartId[]) => void;
  onToggleSnowChainsKit?: () => void;
  onToggleDesertCoolingKit?: () => void;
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
  isBaseGarage = false,
  speedKmh,
  repairDiscountRate = 0,
  onInstallUpgrade,
  onRepairParts,
  onToggleSnowChainsKit,
  onToggleDesertCoolingKit,
}) => {
  const [activeTab, setActiveTab] = useState<WorkshopTab>(initialTab);
  const [selectedParts, setSelectedParts] = useState<Set<RepairPartId>>(new Set());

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
        discountRate: isSandbox ? 0 : repairDiscountRate,
      }),
    [
      activeTruckType,
      truckDamage,
      truckWear,
      hasCoupledTrailer,
      trailerHealth,
      pupTrailerHealth,
      isSandbox,
      repairDiscountRate,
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

  if (!open) return null;

  const damagedParts = breakdown.parts.filter((p) => p.needsRepair);

  const togglePart = (id: RepairPartId) => {
    setSelectedParts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
              <h2 className="text-[18px] sm:text-[20px] font-bold text-white tracking-tight leading-snug">
                Oficina · Reparações & Melhorias
              </h2>
              <p className="text-[12px] sm:text-[13px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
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
                className={`flex-1 sm:flex-initial justify-center px-2.5 sm:px-3 py-1.5 rounded-md text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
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
                className={`flex-1 sm:flex-initial justify-center px-2.5 sm:px-3 py-1.5 rounded-md text-[13px] font-semibold transition-colors whitespace-nowrap ${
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
        <div className="px-3.5 sm:px-6 py-2.5 border-b border-slate-800/80 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-[12px] sm:text-[13px] shrink-0">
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
            {!isSandbox && breakdown.discountRate > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  data-testid="workshop-hub-discount-badge"
                  className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold"
                >
                  −{Math.round(breakdown.discountRate * 100)}% {isBaseGarage || breakdown.discountRate >= 0.5 ? 'Garagem da Base' : 'HUB Dominado'}
                </span>
              </>
            )}
          </div>

          {!canModify && (
            <span className="text-amber-300 font-medium">
              {inRepairBay ? 'Pare totalmente na oficina para intervir' : 'Estacione numa oficina para reparar ou instalar'}
            </span>
          )}
        </div>

        {activeTab === 'repairs' ? (
          <WorkshopRepairsTab
            breakdown={breakdown}
            selectedParts={selectedParts}
            isSandbox={isSandbox}
            money={money}
            canModify={canModify}
            onTogglePart={togglePart}
            onSelectAllDamaged={() => setSelectedParts(new Set(damagedParts.map((p) => p.id)))}
            onClearSelection={() => setSelectedParts(new Set())}
            onRepairParts={onRepairParts}
          />
        ) : (
          <WorkshopUpgradesTab
            isSandbox={isSandbox}
            money={money}
            activeTruckId={activeTruckId}
            activeTruckType={activeTruckType}
            installedUpgrades={installedUpgrades}
            truckWear={truckWear}
            truckHealth={truckHealth}
            isStopped={isStopped}
            canModify={canModify}
            onInstallUpgrade={onInstallUpgrade}
            onToggleSnowChainsKit={onToggleSnowChainsKit}
            onToggleDesertCoolingKit={onToggleDesertCoolingKit}
          />
        )}
      </div>
    </div>
  );
};
