import React from 'react';
import { Anchor, ArrowRight, CheckCircle2, Clock, Compass, Ship, Waves, X } from 'lucide-react';
import {
  FERRY_BOARDING_CONFIG,
  formatCrossingDuration,
  type FerryRouteOption,
  type FerryTerminalId,
} from '../systems/FerrySystem';
import { formatEur } from '../systems/EconomyMath';

export interface FerryModalInfo {
  terminalId: FerryTerminalId;
  terminalName: string;
  subtitle: string;
  routes: FerryRouteOption[];
  hasTrailer: boolean;
  hasPupTrailer: boolean;
  moneyEur: number;
  isSandbox: boolean;
  readyToBoard: boolean;
  hint: string;
}

interface FerryModalProps {
  open: boolean;
  info: FerryModalInfo | null;
  onClose: () => void;
  onBoardRoute: (routeId: string) => void;
}

export const FerryModal: React.FC<FerryModalProps> = ({
  open,
  info,
  onClose,
  onBoardRoute,
}) => {
  if (!open || !info) return null;

  const { leadTrailer, pupTrailer } = FERRY_BOARDING_CONFIG.fareSurchargesEur;
  const bitremSurcharge = leadTrailer + pupTrailer;
  const rigLabel = info.hasPupTrailer
    ? info.isSandbox
      ? 'Bitrem B-Double (convés longo)'
      : `Bitrem B-Double (+${bitremSurcharge} € convés longo)`
    : info.hasTrailer
      ? info.isSandbox
        ? 'Camião + Semirreboque'
        : `Camião + Semirreboque (+${leadTrailer} €)`
      : info.isSandbox
        ? 'Trator / Rígido Solo'
        : 'Trator / Rígido Solo (tarifa base)';

  return (
    <div
      data-testid="ferry-modal"
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[65] flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-cyan-500/45 max-w-2xl w-full rounded-xl shadow-2xl flex flex-col max-h-[88dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-800 bg-gradient-to-r from-cyan-950/60 via-slate-950 to-slate-950 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
              <Ship className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 font-bold">
                Transporte Marítimo Ro-Ro
              </div>
              <h2 className="text-[18px] sm:text-[20px] font-bold text-white leading-snug truncate">
                {info.terminalName}
              </h2>
              <p className="text-[13px] text-slate-400 leading-snug mt-0.5">{info.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Bar */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-slate-800/80 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-[13px] shrink-0">
          <div className="flex items-center gap-2 text-slate-300">
            <Anchor className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>{rigLabel}</span>
          </div>
          <div className="font-mono font-bold">
            {info.isSandbox ? (
              <span className="text-emerald-300">Sandbox · Travessia Gratuita</span>
            ) : (
              <span className="text-amber-300">Saldo: {formatEur(info.moneyEur)}</span>
            )}
          </div>
        </div>

        {!info.readyToBoard && (
          <div className="mx-4 sm:mx-6 mt-3 px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-950/35 text-[13px] text-amber-200 flex items-center gap-2 shrink-0">
            <Compass className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{info.hint}</span>
          </div>
        )}

        {/* Available Sea Routes */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-3">
          {info.routes.length === 0 ? (
            <div className="text-center py-8 text-[15px] text-slate-400">
              Sem ligações marítimas ativas a partir deste cais.
            </div>
          ) : (
            info.routes.map((opt) => {
              const disabled = !info.readyToBoard || !opt.canAfford;
              return (
                <div
                  key={opt.route.id}
                  data-testid={`ferry-route-${opt.route.id}`}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 hover:border-cyan-500/40 transition-colors p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: opt.destination.color }}
                      />
                      <span className="text-[15px] font-bold text-white">
                        {opt.destination.shortName}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono text-cyan-300">
                        {opt.destination.biomeLabel}
                      </span>
                      {opt.destination.isOffshoreIsland && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-[11px] font-mono text-emerald-300 font-semibold">
                          Ilha Exclusiva Ferry
                        </span>
                      )}
                    </div>
                    <div className="text-[13px] text-slate-300 font-medium">{opt.route.name}</div>
                    <p className="text-[12px] text-slate-400 leading-snug">{opt.route.scenicNote}</p>
                    <div className="flex items-center gap-3 pt-0.5 text-[12px] font-mono text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Waves className="w-3.5 h-3.5 text-cyan-400" />
                        {opt.route.distanceNm} NM
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-sky-400" />
                        {formatCrossingDuration(opt.route.crossingMinutes)}
                      </span>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800/80">
                    <div className="text-right">
                      <div
                        className={`text-[15px] sm:text-[18px] font-mono font-extrabold ${
                          opt.isSandbox
                            ? 'text-emerald-300'
                            : opt.canAfford
                              ? 'text-white'
                              : 'text-red-400'
                        }`}
                      >
                        {opt.isSandbox ? 'Grátis' : formatEur(opt.fareEur)}
                      </div>
                      {!opt.isSandbox && !opt.canAfford && (
                        <div className="text-[11px] text-red-400 font-semibold">Saldo insuficiente</div>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid={`btn-board-ferry-${opt.route.id}`}
                      disabled={disabled}
                      onClick={() => onBoardRoute(opt.route.id)}
                      className={`px-3.5 py-2 rounded-lg text-[13px] font-extrabold transition flex items-center gap-1.5 whitespace-nowrap ${
                        disabled
                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950 shadow-md shadow-cyan-500/20 active:scale-95'
                      }`}
                    >
                      <span>Embarcar &amp; Zarpar</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer tip */}
        <div className="px-4 sm:px-6 py-2.5 border-t border-slate-800 bg-slate-950 text-[12px] text-slate-400 flex items-center justify-between gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            Na chegada o conjunto já fica voltado para a rampa — basta acelerar em frente.
          </span>
        </div>
      </div>
    </div>
  );
};

interface FerryCrossingOverlayProps {
  crossing: {
    routeId: string;
    fromName: string;
    toName: string;
    toBiomeLabel: string;
    distanceNm: number;
    crossingMinutes: number;
    fareEur: number;
    progress: number;
  } | null;
}

export const FerryCrossingOverlay: React.FC<FerryCrossingOverlayProps> = ({ crossing }) => {
  if (!crossing) return null;

  const pct = Math.max(0, Math.min(100, Math.round(crossing.progress * 100)));
  // Smooth cinematic backdrop opacity: fades in cleanly, peaks mid-voyage during teleport, fades out on arrival
  const veilAlpha =
    crossing.progress < 0.25
      ? (crossing.progress / 0.25) * 0.92
      : crossing.progress > 0.78
        ? ((1 - crossing.progress) / 0.22) * 0.92
        : 0.92;

  return (
    <div
      data-testid="ferry-crossing-overlay"
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 pointer-events-auto select-none"
      style={{ backgroundColor: `rgba(6, 15, 28, ${veilAlpha.toFixed(3)})` }}
    >
      <div className="max-w-md w-full rounded-2xl border border-cyan-500/40 bg-slate-950/95 shadow-[0_24px_64px_rgba(0,0,0,0.75)] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Ship className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 font-bold">
                Travessia Marítima em Curso
              </div>
              <div className="text-[15px] sm:text-[18px] font-bold text-white leading-tight">
                {crossing.fromName} → {crossing.toName}
              </div>
            </div>
          </div>
          <span className="text-[13px] font-mono font-bold text-cyan-300 tabular-nums">{pct}%</span>
        </div>

        {/* Animated Maritime Route Track */}
        <div className="relative pt-3 pb-1">
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700/80">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 via-sky-400 to-emerald-400 transition-[width] duration-100"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div
            className="absolute top-0 -translate-x-1/2 text-cyan-300 transition-[left] duration-100"
            style={{ left: `${Math.max(4, Math.min(96, pct))}%` }}
          >
            <Ship className="w-4 h-4" />
          </div>
        </div>

        <div className="flex items-center justify-between text-[12px] font-mono text-slate-400">
          <span>{crossing.distanceNm} NM · {formatCrossingDuration(crossing.crossingMinutes)}</span>
          <span className="text-sky-300">{crossing.toBiomeLabel}</span>
        </div>
      </div>
    </div>
  );
};
