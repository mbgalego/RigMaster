import React from 'react';
import { Snowflake, Thermometer } from 'lucide-react';
import type { TruckUpgrades } from '../../systems/TruckCatalog';
import {
  DESERT_COOLING_KIT_PRICE_EUR,
  formatEur,
  SNOW_CHAINS_KIT_PRICE_EUR,
} from '../../systems/EconomyMath';

export interface BiomeAccessoriesPanelProps {
  isSandbox: boolean;
  money: number;
  isStopped: boolean;
  canModify: boolean;
  installedUpgrades: TruckUpgrades;
  chainsOwned: boolean;
  coolingOwned: boolean;
  onToggleSnowChainsKit?: () => void;
  onToggleDesertCoolingKit?: () => void;
}

export const BiomeAccessoriesPanel: React.FC<BiomeAccessoriesPanelProps> = ({
  isSandbox,
  money,
  isStopped,
  canModify,
  installedUpgrades,
  chainsOwned,
  coolingOwned,
  onToggleSnowChainsKit,
  onToggleDesertCoolingKit,
}) => {
  const chainsMounted = Boolean(installedUpgrades.snowChainsMounted);
  const chainsPrice = chainsOwned ? 0 : SNOW_CHAINS_KIT_PRICE_EUR;
  const canAffordChains = isSandbox || money >= chainsPrice;
  const canActChains = (chainsOwned ? isStopped : canModify) && canAffordChains;

  const coolingActive = Boolean(installedUpgrades.desertCooling);
  const coolingPrice = coolingOwned ? 0 : DESERT_COOLING_KIT_PRICE_EUR;
  const canAffordCooling = isSandbox || money >= coolingPrice;
  const canActCooling = canModify && canAffordCooling;

  return (
    <div className="pt-2 space-y-2.5 border-t border-slate-800/90">
      <div className="text-[12px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
        Acessórios de Biomas (Neve / Gelo &amp; Deserto)
      </div>

      {/* Snow Chains Kit */}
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
            <span className="text-[15px] font-semibold text-white">Kit Correntes de Neve Portáteis</span>
            <span
              className={`text-[12px] font-mono tabular-nums font-semibold ${
                chainsMounted
                  ? 'text-sky-300'
                  : chainsOwned
                    ? 'text-emerald-400'
                    : canAffordChains
                      ? 'text-slate-200'
                      : 'text-red-400'
              }`}
            >
              {chainsMounted
                ? 'Montadas (N)'
                : chainsOwned
                  ? 'Na cabina · 0 €'
                  : isSandbox
                    ? 'Gratuito (Sandbox)'
                    : formatEur(SNOW_CHAINS_KIT_PRICE_EUR)}
            </span>
          </div>
          <div className="text-[13px] text-emerald-300/90">
            + Tração segura em estradas de gelo (88%) e neve — montar/remover a qualquer hora com tecla N (&lt;10 km/h)
          </div>
          <div className="text-[13px] text-amber-300/85">
            − Em asfalto seco limita velocidade (~50 km/h) e aumenta desgaste dos pneus (remover após sair do gelo)
          </div>
        </div>
        <button
          type="button"
          disabled={!canActChains || !onToggleSnowChainsKit}
          onClick={() => onToggleSnowChainsKit?.()}
          className={`w-full sm:w-auto px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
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

      {/* Desert Cooling Kit */}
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
            <span className="text-[15px] font-semibold text-white">Kit Refrigeração Deserto (Heavy-Duty)</span>
            <span
              className={`text-[12px] font-mono tabular-nums font-semibold ${
                coolingActive
                  ? 'text-amber-300'
                  : coolingOwned
                    ? 'text-emerald-400'
                    : canAffordCooling
                      ? 'text-slate-200'
                      : 'text-red-400'
              }`}
            >
              {coolingActive
                ? 'Instalado'
                : coolingOwned
                  ? 'Adquirido · 0 €'
                  : isSandbox
                    ? 'Gratuito (Sandbox)'
                    : formatEur(DESERT_COOLING_KIT_PRICE_EUR)}
            </span>
          </div>
          <div className="text-[13px] text-emerald-300/90">
            + Radiador tropicalizado &amp; intercooler reforçado: -58% aquecimento e +55% arrefecimento no Deserto
          </div>
          <div className="text-[13px] text-amber-300/85">
            − Essencial para cargas pesadas e subidas longas sob calor extremo (+44°C)
          </div>
        </div>
        <button
          type="button"
          disabled={!canActCooling || !onToggleDesertCoolingKit}
          onClick={() => onToggleDesertCoolingKit?.()}
          className={`w-full sm:w-auto px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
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
    </div>
  );
};
