import React, { useEffect, useState } from 'react';
import { Power, Volume2 } from 'lucide-react';
import { getMainScene } from '../../main';
import type { EngineIgnitionState } from '../../systems/AudioCatalog';

export interface IgnitionHornBarProps {
  visible: boolean;
  engineState: EngineIgnitionState;
  isOutOfFuel: boolean;
  engineOffThrottlePulse: boolean;
  onToggleIgnition?: () => void;
  onHornStart?: () => void;
  onHornStop?: () => void;
}

export const IgnitionHornBar: React.FC<IgnitionHornBarProps> = ({
  visible,
  engineState,
  isOutOfFuel,
  engineOffThrottlePulse,
  onToggleIgnition,
  onHornStart,
  onHornStop,
}) => {
  const [hornPressed, setHornPressed] = useState<boolean>(false);

  useEffect(() => {
    const releaseHorn = () => {
      setHornPressed(false);
      if (onHornStop) onHornStop();
      else getMainScene()?.stopHorn();
    };
    if (!visible) releaseHorn();
    return releaseHorn;
  }, [visible, onHornStop]);

  const effEngineState: EngineIgnitionState = isOutOfFuel ? 'off' : engineState;
  const ignitionBtnStyles =
    effEngineState === 'on'
      ? 'bg-emerald-950/85 border-emerald-400/75 text-emerald-200 shadow-emerald-500/25'
      : effEngineState === 'starting'
        ? 'bg-amber-950/90 border-amber-400/85 text-amber-200 animate-pulse shadow-amber-500/30'
        : engineOffThrottlePulse
          ? 'bg-red-950/95 border-amber-400 text-amber-100 animate-pulse ring-2 ring-amber-400/75 shadow-red-500/35'
          : 'bg-red-950/85 border-red-500/75 text-red-200 shadow-red-500/25';

  const ignitionLabel =
    effEngineState === 'on' ? 'ON' : effEngineState === 'starting' ? 'A ligar…' : 'OFF';

  const ignitionTitle =
    effEngineState === 'on'
      ? 'Motor ligado — tocar para desligar'
      : effEngineState === 'starting'
        ? 'A ligar motor…'
        : isOutOfFuel
          ? 'Sem combustível'
          : 'Motor desligado — tocar para ligar';

  const stopHorn = () => {
    setHornPressed(false);
    if (onHornStop) onHornStop();
    else getMainScene()?.stopHorn();
  };

  return (
    <div className="flex items-center gap-2 z-10">
      <button
        type="button"
        data-testid="hud-ignition-btn"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (onToggleIgnition) onToggleIgnition();
          else getMainScene()?.toggleIgnition();
        }}
        style={{ touchAction: 'none' }}
        title={ignitionTitle}
        aria-label={ignitionTitle}
        aria-pressed={effEngineState !== 'off'}
        className={`h-9 px-3 rounded-full border text-xs font-black tracking-wide flex items-center gap-1.5 shadow-lg transition active:scale-95 select-none touch-none ${ignitionBtnStyles}`}
      >
        <Power className="w-4 h-4 shrink-0" />
        <span className="font-mono">{ignitionLabel}</span>
      </button>

      <button
        type="button"
        data-testid="hud-horn-btn"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          setHornPressed(true);
          if (onHornStart) onHornStart();
          else getMainScene()?.startHorn();
        }}
        onPointerUp={(e) => {
          e.preventDefault();
          e.stopPropagation();
          stopHorn();
        }}
        onPointerCancel={(e) => {
          e.preventDefault();
          stopHorn();
        }}
        onLostPointerCapture={stopHorn}
        style={{ touchAction: 'none' }}
        title="Buzina de Camião — manter premido"
        aria-label="Buzina de Camião"
        className={`h-9 px-3 rounded-full border text-xs font-black flex items-center gap-1.5 shadow-lg transition select-none touch-none ${
          hornPressed
            ? 'bg-amber-400 text-slate-950 border-amber-200 scale-95 shadow-amber-400/60'
            : 'bg-slate-950/80 text-amber-200 border-amber-500/55 hover:border-amber-400'
        }`}
      >
        <Volume2 className="w-4 h-4 shrink-0" />
      </button>
    </div>
  );
};
