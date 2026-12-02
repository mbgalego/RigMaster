import React from 'react';
import { Snowflake } from 'lucide-react';
import { getMainScene } from '../../main';

export interface SnowChainsButtonProps {
  isOnIce: boolean;
  snowChainsOwned: boolean;
  snowChainsMounted: boolean;
  hasStuddedTires: boolean;
  speedKmh: number;
  onToggleSnowChains?: () => void;
}

export const SnowChainsButton: React.FC<SnowChainsButtonProps> = ({
  isOnIce,
  snowChainsOwned,
  snowChainsMounted,
  hasStuddedTires,
  speedKmh,
  onToggleSnowChains,
}) => {
  if (!isOnIce || (hasStuddedTires && !snowChainsMounted)) return null;

  const tooFast = Math.abs(speedKmh) > 10;

  return (
    <button
      type="button"
      data-testid="btn-touch-snow-chains"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onToggleSnowChains) onToggleSnowChains();
        else getMainScene()?.toggleSnowChains();
      }}
      style={{ touchAction: 'none' }}
      className={`px-3 py-1.5 rounded-lg border text-xs font-black tracking-tight flex items-center gap-1.5 shadow-lg transition select-none touch-none ${
        snowChainsMounted
          ? 'bg-sky-500/90 text-slate-950 border-sky-200 shadow-sky-400/50'
          : snowChainsOwned
            ? 'bg-sky-950/95 text-sky-100 border-sky-300 shadow-sky-500/40 animate-pulse'
            : 'bg-amber-950/90 text-amber-200 border-amber-400/80 shadow-amber-500/30'
      }`}
      title={
        snowChainsOwned
          ? tooFast
            ? 'Abrande abaixo de 10 km/h para ativar ou remover correntes de gelo'
            : snowChainsMounted
              ? 'Remover Correntes de Gelo'
              : 'Ativar Correntes de Gelo'
          : 'Compre o Kit Correntes de Neve na Oficina (1.450 €) ou equipe Pneus de Gelo'
      }
      aria-label="Correntes de Gelo"
      aria-pressed={snowChainsMounted}
    >
      <Snowflake
        className={`w-4 h-4 shrink-0 ${
          snowChainsMounted ? 'text-slate-950' : snowChainsOwned ? 'text-sky-300' : 'text-amber-300'
        }`}
      />
      <span>
        {snowChainsMounted ? 'Correntes ON' : snowChainsOwned ? 'Correntes' : 'Sem Correntes'}
      </span>
      {snowChainsOwned && tooFast && (
        <span className="px-1 py-0.5 rounded bg-slate-950/75 text-[9px] font-mono text-sky-200 border border-sky-400/40">
          &le;10
        </span>
      )}
    </button>
  );
};
