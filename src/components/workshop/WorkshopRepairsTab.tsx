import React from 'react';
import { CheckSquare, Square } from 'lucide-react';
import {
  formatEur,
  type RepairBreakdown,
  type RepairPartId,
} from '../../systems/EconomyMath';
import { SpriteRegistry } from '../../systems/SpriteRegistry';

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

export interface WorkshopRepairsTabProps {
  breakdown: RepairBreakdown;
  selectedParts: Set<RepairPartId>;
  isSandbox: boolean;
  money: number;
  canModify: boolean;
  onTogglePart: (id: RepairPartId) => void;
  onSelectAllDamaged: () => void;
  onClearSelection: () => void;
  onRepairParts: (parts: RepairPartId[]) => void;
}

export const WorkshopRepairsTab: React.FC<WorkshopRepairsTabProps> = ({
  breakdown,
  selectedParts,
  isSandbox,
  money,
  canModify,
  onTogglePart,
  onSelectAllDamaged,
  onClearSelection,
  onRepairParts,
}) => {
  const damagedParts = breakdown.parts.filter((p) => p.needsRepair);
  const selectedDamagedParts = damagedParts.filter((p) => selectedParts.has(p.id));
  const selectedCostEur = isSandbox
    ? 0
    : selectedDamagedParts.reduce((sum, p) => sum + p.costEur, 0);
  const allCostEur = isSandbox ? 0 : breakdown.totalCostEur;
  const canAffordSelected = isSandbox || money >= selectedCostEur;
  const canAffordAll = isSandbox || money >= allCostEur;

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-6 py-3.5 sm:py-4">
        {damagedParts.length === 0 && (
          <div className="mb-3 px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[13px] text-emerald-300 flex items-center justify-between gap-2">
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
                  if (part.needsRepair) onTogglePart(part.id);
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
                      if (part.needsRepair) onTogglePart(part.id);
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
                      <div className="text-[15px] font-semibold text-white">{part.label}</div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-[13px]">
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

                    <p className="text-[12px] text-slate-400 leading-snug">{part.description}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-7 sm:pl-0">
                  <div className="text-right font-mono tabular-nums min-w-[78px]">
                    <div
                      className={`text-[15px] font-bold ${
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
                      <div className="text-[11px] text-slate-500">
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
                    className={`px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap ${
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
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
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
            {!isSandbox && breakdown.discountRate > 0 && breakdown.discountEur > 0 && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-400 font-semibold">
                  Desconto HUB (−{Math.round(breakdown.discountRate * 100)}%): −{formatEur(breakdown.discountEur)}
                </span>
              </>
            )}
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
            <div className="flex items-center gap-3 text-[12px]">
              <button
                type="button"
                onClick={onSelectAllDamaged}
                className="text-cyan-400 hover:text-cyan-300 font-medium"
              >
                Selecionar todas danificadas
              </button>
              <button
                type="button"
                onClick={onClearSelection}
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
            className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-[13px] font-bold transition-colors whitespace-nowrap ${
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
              className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap ${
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
  );
};
