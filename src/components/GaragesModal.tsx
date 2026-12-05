import React from 'react';
import { Fuel, MapPin, Navigation, Sparkles, TrendingUp, Wrench } from 'lucide-react';
import {
  GarageSystem,
  HUB_DOMINANCE_FREIGHT_BONUS,
  HUB_DOMINANCE_FUEL_DISCOUNT,
  HUB_DOMINANCE_REPAIR_DISCOUNT,
  HUB_DOMINANCE_REP_TARGET,
  type HubData,
  type HubId,
} from '../systems/GarageSystem';
import type { GameMode } from '../systems/ReputationSystem';
import { DEFAULT_HUB_BANNER, SpriteRegistry } from '../systems/SpriteRegistry';

export interface GaragesModalProps {
  open: boolean;
  onClose: () => void;
  hubs: HubData[];
  hubReputation: Record<HubId, number>;
  gameMode: GameMode;
  onTravelToHub: (hubId: HubId) => void;
  onSetGpsToHub: (hub: HubData) => void;
}

export const GaragesModal: React.FC<GaragesModalProps> = ({
  open,
  onClose,
  hubs,
  hubReputation,
  gameMode,
  onTravelToHub,
  onSetGpsToHub,
}) => {
  if (!open) return null;

  const garSys = GarageSystem.getInstance();
  const isSandbox = gameMode === 'sandbox';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Hubs e Garagens"
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[60] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-amber-500/50 max-w-3xl w-full rounded-xl sm:rounded-2xl shadow-2xl p-3.5 sm:p-6 flex flex-col max-h-[92dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start sm:items-center justify-between gap-2.5 border-b border-slate-800 pb-3 sm:pb-4 mb-3 sm:mb-4 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="p-1.5 sm:p-2 bg-amber-500/20 text-amber-400 rounded-lg border border-amber-500/40 shrink-0">
              <MapPin className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-black text-white leading-snug">HUBS &amp; GARAGENS</h2>
              <p className="text-[11px] sm:text-xs text-slate-400">
                Completa missões reais em cada região para dominar o HUB e desbloquear vantagens operacionais.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="text-slate-400 hover:text-white text-sm px-2 py-1 bg-slate-900 rounded shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain flex-1 min-h-0 pr-0.5 sm:pr-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {hubs.map((hub) => {
              const bannerUrl = SpriteRegistry.getHubBanner(hub.id);
              const dominated = garSys.isHubDominated(hub.id);
              const progressPct = dominated ? 100 : hub.progress;
              const rep = hubReputation[hub.id] ?? 0;

              return (
                <div
                  key={hub.id}
                  data-testid={`hub-card-${hub.id}`}
                  className={`rounded-xl border flex flex-col justify-between transition ${
                    dominated
                      ? 'bg-slate-900/80 border-amber-500/50 shadow-lg shadow-amber-500/10'
                      : 'bg-slate-950/80 border-slate-800'
                  }`}
                >
                  <div>
                    <div className="relative h-28 sm:h-32 w-full rounded-t-xl overflow-hidden border-b border-slate-800/80 bg-slate-900">
                      <img
                        src={bannerUrl}
                        alt={hub.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(e) => {
                          if (!e.currentTarget.src.endsWith(DEFAULT_HUB_BANNER)) {
                            e.currentTarget.src = DEFAULT_HUB_BANNER;
                          }
                        }}
                        className="w-full h-full object-cover object-center"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/45 to-slate-950/15" />
                      <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between gap-2">
                        <span
                          className="px-2 py-0.5 rounded font-black text-[11px] font-mono bg-slate-950/92"
                          style={{ color: hub.color, border: `1px solid ${hub.color}88` }}
                        >
                          {hub.badge} • HUB REGIONAL
                        </span>
                        {dominated ? (
                          <span className="px-2 py-0.5 rounded bg-slate-950/85 text-amber-400 text-[11px] font-black flex items-center gap-1 animate-pulse">
                            <Sparkles className="w-3 h-3" /> NÉON 100%
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-950/80 text-slate-200 text-[11px] font-mono">
                            {progressPct}% DOMINADO
                          </span>
                        )}
                      </div>
                      <div className="absolute bottom-2 left-3 right-3">
                        <h3 className="font-bold text-base text-white drop-shadow leading-tight">{hub.name}</h3>
                      </div>
                    </div>

                    <div className="p-4 pt-3 space-y-3">
                      <p className="text-xs text-slate-400">{hub.description}</p>

                      {/* Progress Bar + Real Reputation Telemetry */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                          <span className="text-slate-300">
                            {isSandbox
                              ? 'Modo Sandbox'
                              : `${rep.toLocaleString('pt-PT')} / ${HUB_DOMINANCE_REP_TARGET.toLocaleString('pt-PT')} rep`}
                          </span>
                          <span className="text-slate-400">
                            {hub.missionsCompleted ?? 0} entregas
                          </span>
                        </div>
                        <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden border border-slate-800">
                          <div
                            className="h-full transition-all"
                            style={{
                              width: `${progressPct}%`,
                              backgroundColor: hub.color,
                            }}
                          />
                        </div>
                      </div>

                      {/* Real HUB Dominance Perks */}
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-mono text-slate-300 font-semibold flex items-center justify-between">
                          <span>Benefícios de Domínio:</span>
                          <span className={dominated ? 'text-emerald-400' : 'text-slate-500'}>
                            {dominated ? 'Ativos' : 'Bloqueados (100%)'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                          <div
                            className={`px-2 py-1.5 rounded border flex items-center gap-1.5 ${
                              dominated
                                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                                : 'bg-slate-950/70 border-slate-800 text-slate-500'
                            }`}
                          >
                            <TrendingUp className="w-3 h-3 shrink-0" />
                            <span>Fretes +{Math.round(HUB_DOMINANCE_FREIGHT_BONUS * 100)}%</span>
                          </div>
                          <div
                            className={`px-2 py-1.5 rounded border flex items-center gap-1.5 ${
                              dominated
                                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                                : 'bg-slate-950/70 border-slate-800 text-slate-500'
                            }`}
                          >
                            <Wrench className="w-3 h-3 shrink-0" />
                            <span>Oficina −{Math.round(HUB_DOMINANCE_REPAIR_DISCOUNT * 100)}%</span>
                          </div>
                          <div
                            className={`px-2 py-1.5 rounded border flex items-center gap-1.5 ${
                              dominated
                                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                                : 'bg-slate-950/70 border-slate-800 text-slate-500'
                            }`}
                          >
                            <Fuel className="w-3 h-3 shrink-0" />
                            <span>Gasóleo −{Math.round(HUB_DOMINANCE_FUEL_DISCOUNT * 100)}%</span>
                          </div>
                          <div
                            className={`px-2 py-1.5 rounded border flex items-center gap-1.5 ${
                              dominated
                                ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                                : 'bg-slate-950/70 border-slate-800 text-slate-500'
                            }`}
                          >
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span>Sinais Néon</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="px-4 py-2.5 border-t border-slate-800 text-[11px] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid={`btn-hub-gps-${hub.id}`}
                      onClick={() => onSetGpsToHub(hub)}
                      className="text-slate-200 hover:text-cyan-300 flex items-center gap-1.5 font-medium transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                      Colocar no GPS
                    </button>

                    {isSandbox && (
                      <button
                        type="button"
                        data-testid={`btn-hub-travel-${hub.id}`}
                        onClick={() => onTravelToHub(hub.id)}
                        title={`Viajar para a base operacional de ${hub.name}`}
                        className="px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black border border-amber-500/45"
                      >
                        <MapPin className="w-3 h-3" />
                        Viajar para Base
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
