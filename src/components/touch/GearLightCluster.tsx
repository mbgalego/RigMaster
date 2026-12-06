import React, { useRef } from 'react';
import { Fuel } from 'lucide-react';
import { getMainScene } from '../../main';
import type { MainScene } from '../../scenes/MainScene';
import type { HeadlightMode } from '../../entities/Truck';

export interface GearLightClusterProps {
  coupling?: MainScene['telemetry']['coupling'];
  fuelPercent?: number;
  fuelLevel?: number;
  truckHealth: number;
  trailerHealth: number;
  cargoHealth: number;
  nearbyRepairBay: { x: number; y: number } | null;
  headlightMode: HeadlightMode;
  currentGear: 'D' | 'R';
  handbrakeActive: boolean;
  onSetGear?: (gear: 'D' | 'R') => void;
  onToggleGear?: () => void;
  onToggleHandbrake: () => void;
  onToggleLowBeam?: () => void;
  onToggleHighBeam?: () => void;
  onDecouple?: () => void;
  onRepair?: () => void;
}

export const GearLightCluster: React.FC<GearLightClusterProps> = ({
  coupling,
  fuelPercent,
  fuelLevel,
  truckHealth,
  trailerHealth,
  cargoHealth,
  nearbyRepairBay,
  headlightMode,
  currentGear,
  handbrakeActive,
  onSetGear,
  onToggleGear,
  onToggleHandbrake,
  onToggleLowBeam,
  onToggleHighBeam,
  onDecouple,
  onRepair,
}) => {
  const lastGearPointerDownAtRef = useRef<number>(0);

  const handleToggleGear = () => {
    if (onToggleGear) {
      onToggleGear();
    } else {
      onSetGear?.(currentGear === 'D' ? 'R' : 'D');
    }
  };

  return (
    <div className="flex items-end gap-2">
      {/* Esquerda do mostrador de combustível & D/R: Luzes (Médios/Máximos) por cima de Desengate + (P) */}
      <div className="flex flex-col items-end gap-1.5">
        {/* Botões de Luzes (Médios e Máximos — Auto sempre ativo ao ligar médios/máximos) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="btn-low-beam"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onToggleLowBeam) onToggleLowBeam();
              else getMainScene()?.truck?.toggleLowBeam();
            }}
            style={{ touchAction: 'none' }}
            className={`w-8 h-7 rounded-lg border transition flex items-center justify-center shadow-md select-none touch-none ${
              headlightMode === 'low'
                ? 'bg-emerald-500/90 text-slate-950 border-emerald-200 shadow-emerald-500/50'
                : 'bg-slate-950/70 text-slate-300 border-white/20 hover:text-white'
            }`}
            title="Médios (Tecla L)"
            aria-label="Médios"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 6c3.8 0 6.5 2.7 6.5 6s-2.7 6-6.5 6H11V6h2Z" fill="currentColor" fillOpacity="0.22" />
              <line x1="8" y1="8.5" x2="3.5" y2="10.5" />
              <line x1="8" y1="12" x2="3.5" y2="14" />
              <line x1="8" y1="15.5" x2="3.5" y2="17.5" />
            </svg>
          </button>

          <button
            type="button"
            data-testid="btn-high-beam"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onToggleHighBeam) onToggleHighBeam();
              else getMainScene()?.truck?.toggleHighBeam();
            }}
            style={{ touchAction: 'none' }}
            className={`w-8 h-7 rounded-lg border transition flex items-center justify-center shadow-md select-none touch-none ${
              headlightMode === 'high'
                ? 'bg-blue-500/95 text-white border-blue-200 shadow-blue-500/60'
                : 'bg-slate-950/70 text-slate-300 border-white/20 hover:text-white'
            }`}
            title="Máximos (Tecla L)"
            aria-label="Máximos"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 6c3.8 0 6.5 2.7 6.5 6s-2.7 6-6.5 6H11V6h2Z" fill="currentColor" fillOpacity="0.22" />
              <line x1="8" y1="8" x2="3" y2="8" />
              <line x1="8" y1="12" x2="3" y2="12" />
              <line x1="8" y1="16" x2="3" y2="16" />
            </svg>
          </button>
        </div>

        {/* Reparar na oficina (E) / Desacoplar (C) / bloqueado + Travão de Mão (P) */}
        <div className="flex items-center gap-2">
          {nearbyRepairBay && (truckHealth < 100 || trailerHealth < 100) && (
            <button
              type="button"
              data-testid="btn-repair"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onRepair) onRepair();
                else getMainScene()?.tryRepair();
              }}
              style={{ touchAction: 'none' }}
              className="w-8 h-8 rounded-full text-sm border bg-emerald-500/90 text-slate-950 border-emerald-200 shadow-md shadow-emerald-500/50 transition flex items-center justify-center select-none touch-none animate-pulse"
              title="Reparar na Oficina (Tecla E)"
            >
              🔧
            </button>
          )}
          {coupling && coupling.decoupleReady && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDecouple?.();
              }}
              style={{ touchAction: 'none' }}
              className="w-8 h-8 rounded-full text-sm border bg-red-600/90 text-white border-red-300 shadow-md shadow-red-500/50 transition flex items-center justify-center select-none touch-none"
              title="Desacoplar Atrelado (C)"
            >
              🔗
            </button>
          )}
          {coupling && coupling.blocked && (
            <div
              className="w-8 h-8 rounded-full text-sm border bg-amber-600/90 text-white border-amber-300 shadow-md shadow-amber-500/50 flex items-center justify-center select-none pointer-events-none"
              title="Acoplamento bloqueado por licença"
            >
              🔗
            </div>
          )}

          {/* Handbrake Button (P) */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleHandbrake();
            }}
            style={{ touchAction: 'none' }}
            className={`w-8 h-8 rounded-full text-xs font-mono font-black border transition flex items-center justify-center shadow-md select-none touch-none ${
              handbrakeActive
                ? 'bg-red-600/90 text-white border-red-300 shadow-red-500/50 animate-pulse'
                : 'bg-slate-950/70 text-slate-300 border-white/20 hover:text-white'
            }`}
            title="Travão de Estacionamento (P)"
          >
            (P)
          </button>
        </div>
      </div>

      {/* Fuel bar stacked directly ABOVE the gear switch (D / R) */}
      <div className="flex flex-col items-center gap-1">
        {(truckHealth < 100 || trailerHealth < 100 || cargoHealth < 100) && (
          <div
            className="flex items-center justify-center gap-1 w-16 text-[9px] font-mono font-black leading-none"
            title={`Camião ${truckHealth}% · Reboque ${trailerHealth}% · Carga ${cargoHealth}%`}
          >
            {(truckHealth < 100 || trailerHealth < 100) && (
              <span
                className={`px-1 py-0.5 rounded border ${
                  Math.min(truckHealth, trailerHealth) <= 35
                    ? 'bg-red-950/90 border-red-400/80 text-red-200'
                    : 'bg-amber-950/85 border-amber-400/60 text-amber-200'
                }`}
              >
                🔧{Math.round(Math.min(truckHealth, trailerHealth))}%
              </span>
            )}
            {cargoHealth < 100 && (
              <span
                className={`px-1 py-0.5 rounded border ${
                  cargoHealth <= 50
                    ? 'bg-red-950/90 border-red-400/80 text-red-200'
                    : 'bg-amber-950/85 border-amber-400/60 text-amber-200'
                }`}
              >
                📦{Math.round(cargoHealth)}%
              </span>
            )}
          </div>
        )}
        {fuelPercent !== undefined && (
          <div
            data-testid="hud-fuel-bar"
            className="relative w-[72px] h-4 bg-slate-700 rounded overflow-hidden border border-white/20 shadow-inner"
            title={fuelLevel !== undefined ? `Combustível: ${Math.round(fuelLevel)} L` : 'Combustível'}
          >
            <div
              className={`absolute left-0 top-0 h-full transition-all duration-100 ${
                fuelPercent <= 20 ? 'bg-red-500 animate-pulse' : fuelPercent < 40 ? 'bg-amber-400' : 'bg-cyan-400'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, fuelPercent))}%` }}
            />
            <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="flex items-center gap-1 text-[9px] font-black font-mono leading-none text-white bg-slate-950/60 rounded px-1 py-[1px]">
                <Fuel className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span>{Math.round(fuelPercent)}%</span>
              </span>
            </span>
          </div>
        )}

        {/* Compact Gear Switch Pill (D / R) — click/touch anywhere toggles between D and R */}
        <button
          type="button"
          data-testid="btn-gear-toggle"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            lastGearPointerDownAtRef.current = performance.now();
            handleToggleGear();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (performance.now() - lastGearPointerDownAtRef.current < 400) return;
            handleToggleGear();
          }}
          style={{ touchAction: 'none' }}
          className="flex items-center bg-slate-950/75 p-1 rounded-full border border-white/20 shadow-lg select-none touch-none cursor-pointer hover:border-white/35 active:scale-95 transition-transform"
          title={currentGear === 'D' ? 'Alternar Marcha (Atual: D → R)' : 'Alternar Marcha (Atual: R → D)'}
          aria-label="Alternar marcha entre Frente (D) e Marcha-Atrás (R)"
          aria-pressed={currentGear === 'R'}
        >
          <span
            className={`px-3 py-1 rounded-full text-xs font-black transition-all select-none ${
              currentGear === 'D'
                ? 'bg-cyan-500 text-black shadow-md shadow-cyan-500/40'
                : 'text-slate-400'
            }`}
          >
            D
          </span>
          <span
            className={`px-3 py-1 rounded-full text-xs font-black transition-all select-none ${
              currentGear === 'R'
                ? 'bg-amber-500 text-black shadow-md shadow-amber-500/40'
                : 'text-slate-400'
            }`}
          >
            R
          </span>
        </button>
      </div>
    </div>
  );
};
