import React from 'react';
import {
  Mountain,
  Sun,
  Sunrise,
  Sunset,
  Moon,
  CloudRain,
  CloudLightning,
  CloudFog,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  Undo2,
  Flag,
  Navigation,
  X,
  ClipboardList,
  GraduationCap,
  Store,
  Truck,
  Cog,
  Snowflake,
  Thermometer,
  AlertTriangle,
  Wind,
  Power,
  Volume2,
  Ship,
  Building2,
  Droplets,
  ShieldAlert,
} from 'lucide-react';
import type { TimePeriod } from '../systems/TimeOfDaySystem';
import type { ExamStatus } from '../systems/LicenseSystem';
import { CERTIFICATE_CATALOG } from '../systems/ReputationSystem';
import { TRUCK_CATALOG, type DealershipId } from '../systems/TruckCatalog';
import type { FerryTerminalId } from '../systems/FerrySystem';
import { MissionSystem } from '../systems/MissionSystem';
import { GarageSystem } from '../systems/GarageSystem';
import { formatGpsDistance, type GpsManeuverType } from '../systems/GpsSystem';
import { formatEur } from '../systems/EconomyMath';
import { shouldShowWindGustWarning } from '../systems/WeatherSystem';
import type { GameTelemetry } from '../hooks/useGameTelemetry';
import { FerryCrossingOverlay } from './FerryModal';

const PERIOD_ICONS: Record<TimePeriod, React.ComponentType<{ className?: string }>> = {
  dawn: Sunrise,
  day: Sun,
  dusk: Sunset,
  night: Moon,
};

function renderManeuverIcon(maneuver: GpsManeuverType, className: string) {
  switch (maneuver) {
    case 'slight_left':
      return <ArrowUpLeft className={className} />;
    case 'left':
    case 'sharp_left':
      return <CornerUpLeft className={className} />;
    case 'slight_right':
      return <ArrowUpRight className={className} />;
    case 'right':
    case 'sharp_right':
      return <CornerUpRight className={className} />;
    case 'uturn':
      return <Undo2 className={className} />;
    case 'arrive':
      return <Flag className={className} />;
    case 'straight':
    default:
      return <ArrowUp className={className} />;
  }
}

export interface TopDrivingBarProps {
  telemetry: GameTelemetry;
}

/** Compact top-bar telemetry strip shown during Driving Mode. */
export const TopDrivingBar: React.FC<TopDrivingBarProps> = React.memo(({ telemetry }) => {
  const PeriodIcon = PERIOD_ICONS[telemetry.timePeriod] ?? Sun;

  return (
    <div className="flex items-center gap-2 bg-black/60 border border-cyan-500/40 px-2.5 sm:px-3.5 py-1 rounded-full shadow-inner">
      <div className="flex items-baseline gap-1 whitespace-nowrap">
        <span className="font-mono text-xs font-black text-white">{telemetry.speedKmh}</span>
        <span className="text-[9px] text-slate-400 font-bold uppercase whitespace-nowrap">km/h</span>
      </div>
      <div className="w-px h-3 bg-white/20" />
      <span className={`font-mono text-xs font-black ${telemetry.isReversing ? 'text-amber-400' : 'text-cyan-400'}`}>
        {telemetry.isReversing ? 'R' : 'D'}
      </span>
      {telemetry.brakeHeat >= 0.45 && (
        <>
          <div className="w-px h-3 bg-white/20" />
          <span
            className={`whitespace-nowrap font-mono tabular-nums text-xs font-bold ${
              telemetry.brakeHeat >= 0.65 ? 'text-red-400' : 'text-amber-300'
            }`}
            title="Temperatura dos travões (fade térmico acima de 55%)"
          >
            Travões {Math.round(telemetry.brakeHeat * 100)}%
          </span>
        </>
      )}
      {(telemetry.altitudeM >= 25 || Math.abs(telemetry.gradePercent) >= 2.5) && (
        <>
          <div className="w-px h-3 bg-white/20" />
          <span
            data-testid="hud-mountain-altitude"
            className="flex items-center gap-1 whitespace-nowrap font-mono tabular-nums text-xs font-bold text-emerald-300"
            title={`Altitude ${telemetry.altitudeM}m · Inclinação ${telemetry.gradePercent > 0 ? '+' : ''}${telemetry.gradePercent.toFixed(1)}%`}
          >
            <Mountain className="w-3 h-3 text-emerald-400" />
            <span>{telemetry.altitudeM}m</span>
            {Math.abs(telemetry.gradePercent) >= 1.5 && (
              <span className={telemetry.gradePercent > 0 ? 'text-amber-300' : 'text-sky-300'}>
                {telemetry.gradePercent > 0 ? `+${Math.round(telemetry.gradePercent)}%` : `${Math.round(telemetry.gradePercent)}%`}
              </span>
            )}
          </span>
        </>
      )}
      {(telemetry.currentBiome === 'desert' || telemetry.engineHeat >= 0.45) && (
        <>
          <div className="w-px h-3 bg-white/20" />
          <span
            data-testid="hud-engine-temp"
            className={`flex items-center gap-0.5 whitespace-nowrap font-mono tabular-nums text-xs font-bold ${
              telemetry.engineHeat >= 0.78
                ? 'text-red-400 animate-pulse'
                : telemetry.engineHeat >= 0.55
                  ? 'text-amber-300'
                  : 'text-orange-200'
            }`}
            title={`Temperatura do motor: ${telemetry.engineTempC}°C${telemetry.desertCoolingActive ? ' (Kit Refrigeração Deserto ativo)' : ''}`}
          >
            <Thermometer className="w-3 h-3" />
            <span>{telemetry.engineTempC}°C</span>
          </span>
        </>
      )}
      <div className="w-px h-3 bg-white/20" />
      <span className="flex items-center gap-1 whitespace-nowrap" title="Hora do mundo (24h)">
        <PeriodIcon className="w-3 h-3 text-amber-300" />
        <span className="font-mono text-xs font-black text-amber-100 tabular-nums">{telemetry.timeClock}</span>
      </span>
      {(telemetry.stormIntensity >= 0.15 || telemetry.rainIntensity >= 0.15 || telemetry.fogDensity >= 0.18) && (
        <span
          data-testid="hud-weather-indicator"
          className={`flex items-center ${
            telemetry.currentBiome === 'desert'
              ? 'text-amber-300'
              : telemetry.currentBiome === 'snow'
                ? 'text-sky-200'
                : telemetry.stormIntensity >= 0.15
                  ? 'text-indigo-300'
                  : telemetry.rainIntensity >= 0.15
                    ? 'text-sky-300'
                    : 'text-slate-300'
          }`}
          title={
            telemetry.currentBiome === 'desert'
              ? `Tempestade de areia · Vento lateral forte e visibilidade reduzida`
              : telemetry.currentBiome === 'snow'
                ? `Nevão / Queda de neve · Piso escorregadio`
                : telemetry.stormIntensity >= 0.15
                  ? `Trovoada ${telemetry.stormIntensity >= 0.65 ? 'intensa' : 'local'} · Piso muito escorregadio (${Math.round(telemetry.roadWetness * 100)}%)`
                  : telemetry.rainIntensity >= 0.15
                    ? `Chuva ${telemetry.rainIntensity >= 0.65 ? 'forte' : 'local'} · Piso molhado (${Math.round(telemetry.roadWetness * 100)}%)`
                    : `Nevoeiro local (${Math.round(telemetry.fogDensity * 100)}%)`
          }
        >
          {telemetry.currentBiome === 'desert' ? (
            <Wind className="w-3.5 h-3.5 text-amber-300" />
          ) : telemetry.currentBiome === 'snow' ? (
            <Snowflake className="w-3.5 h-3.5 text-sky-200" />
          ) : telemetry.stormIntensity >= 0.15 ? (
            <CloudLightning className="w-3.5 h-3.5 text-amber-300" />
          ) : telemetry.rainIntensity >= 0.15 ? (
            <CloudRain className="w-3.5 h-3.5" />
          ) : (
            <CloudFog className="w-3.5 h-3.5" />
          )}
        </span>
      )}
      {telemetry.speedKmh >= 8 && telemetry.fuelBurnL100Km > 0 && (
        <>
          <div className="hidden sm:block w-px h-3 bg-white/20" />
          <span
            data-testid="hud-fuel-consumption"
            className="hidden sm:inline-flex items-baseline gap-0.5 whitespace-nowrap font-mono tabular-nums text-[11px] font-semibold text-slate-300"
            title={`Consumo instantâneo (${telemetry.fuelUnit}/100 km)`}
          >
            <span>{telemetry.fuelBurnL100Km.toFixed(1)}</span>
            <span className="text-[9px] text-slate-400">{telemetry.fuelUnit}/100</span>
          </span>
        </>
      )}
      {telemetry.driverPoints < telemetry.maxDriverPoints && (
        <>
          <div className="w-px h-3 bg-white/20" />
          <span
            data-testid="hud-driver-points"
            className={`flex items-center gap-1 whitespace-nowrap font-mono tabular-nums text-xs font-bold ${
              telemetry.driverPoints <= 4 ? 'text-rose-400' : 'text-amber-300'
            }`}
            title={`Pontos na Carta: ${telemetry.driverPoints}/${telemetry.maxDriverPoints} · Multiplicador de multa: ${[1, 1.5, 2.25, 3][telemetry.trafficOffenseTier] ?? 1}×`}
          >
            <ShieldAlert className="w-3 h-3 shrink-0" />
            <span>
              {telemetry.driverPoints}/{telemetry.maxDriverPoints} pts
            </span>
          </span>
        </>
      )}
      {telemetry.gameMode === 'sandbox' ? (
        <>
          <div className="w-px h-3 bg-white/20" />
          <span
            data-testid="hud-sandbox-indicator"
            className="font-mono text-[10px] font-bold text-amber-300 tracking-wide whitespace-nowrap"
            title="Modo Sandbox ativo (Carreira preservada)"
          >
            SANDBOX
          </span>
        </>
      ) : (
        <>
          <div className="w-px h-3 bg-white/20" />
          <span
            data-testid="hud-money-balance"
            className="font-mono tabular-nums text-xs font-bold text-emerald-400 whitespace-nowrap"
            title="Saldo da Carreira"
          >
            {formatEur(telemetry.money)}
          </span>
        </>
      )}
    </div>
  );
});

export interface DrivingOverlaysProps {
  isEditorMode: boolean;
  modalOpen: boolean;
  showTouchControls: boolean;
  telemetry: GameTelemetry;
  activeExam: ExamStatus | null;
  toasts: Array<{ id: number; text: string; kind: string }>;
  onDismissToast: (id: number) => void;
  onOpenWorldMap: () => void;
  onCancelMission: () => void;
  onCancelExam: () => void;
  onCancelGps: () => void;
  onResumeAutoGps: () => void;
  onSwapTruck: (truckId: string, teleport: boolean) => void;
  onOpenDrivingSchool: () => void;
  onOpenHubDispatch: (hubId: string) => void;
  onOpenBaseModal: () => void;
  onOpenBaseDispatch: () => void;
  onOpenDealership: (dealershipId: DealershipId) => void;
  onOpenFerry: (terminalId: FerryTerminalId) => void;
  onToggleRigidPto: () => void;
  onToggleSnowChains: () => void;
  onTriggerEmergencyTow: () => void;
  onToggleIgnition: () => void;
  onHornStart: () => void;
  onHornStop: () => void;
}

/**
 * Driving-mode viewport overlays: minimap hotspot, active mission/exam banner,
 * turn-by-turn GPS strip, mission completion summary modal, truck-swap prompt, and toasts.
 */
export const DrivingOverlays: React.FC<DrivingOverlaysProps> = React.memo(
  ({
    isEditorMode,
    modalOpen,
    showTouchControls,
    telemetry,
    activeExam,
    toasts,
    onDismissToast,
    onOpenWorldMap,
    onCancelMission,
    onCancelExam,
    onCancelGps,
    onResumeAutoGps,
    onSwapTruck,
    onOpenDrivingSchool,
    onOpenHubDispatch,
    onOpenBaseModal,
    onOpenBaseDispatch,
    onOpenDealership,
    onOpenFerry,
    onToggleRigidPto,
    onToggleSnowChains,
    onTriggerEmergencyTow,
    onToggleIgnition,
    onHornStart,
    onHornStop,
  }) => {
    const am = telemetry.activeMission;
    const nav = telemetry.missionNavTarget;
    const isPickup = am?.phase === 'pickup';
    const distLabel = nav
      ? nav.distPx < 1000
        ? `${Math.round(nav.distPx)} m`
        : `${(nav.distPx / 1000).toFixed(1)} km`
      : null;

    const examActive = Boolean(activeExam && activeExam.active);
    const examNav = telemetry.examNavTarget;
    const isExamAmber = examNav?.phase === 'recouple' || examNav?.phase === 'align';
    const examDistLabel = examNav
      ? examNav.distPx < 1000
        ? `${Math.round(examNav.distPx)} m`
        : `${(examNav.distPx / 1000).toFixed(1)} km`
      : null;

    const gps = telemetry.gps;
    const gpsActive = Boolean(gps?.active);
    const hasMissionOrExam = Boolean(examActive || am);
    const bannerCount = (hasMissionOrExam ? 1 : 0) + (gpsActive ? 1 : 0);

    // Accent style for GPS strip matches active route colour (amber pickup, emerald delivery, cyan manual/POI)
    const gpsTheme =
      gps?.colorHex === 0xf59e0b
        ? {
            border: 'border-amber-500/60',
            iconBox: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
            accentText: 'text-amber-300',
          }
        : gps?.colorHex === 0x10b981
          ? {
              border: 'border-emerald-500/60',
              iconBox: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
              accentText: 'text-emerald-300',
            }
          : {
              border: 'border-cyan-500/60',
              iconBox: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300',
              accentText: 'text-cyan-300',
            };

    const showTurnDist =
      gpsActive &&
      gps &&
      gps.maneuver !== 'uturn' &&
      gps.maneuver !== 'arrive' &&
      gps.distToManeuverPx > 25;

    return (
      <>
        {/* MINIMAP TAP/CLICK HOTSPOT — opens Strategic World Map directly on mobile & desktop */}
        {!isEditorMode && !modalOpen && (
          <button
            type="button"
            data-testid="minimap-open-map-btn"
            aria-label="Abrir Mapa Estratégico e GPS"
            title="Abrir Mapa Estratégico e Destinos GPS (M)"
            onClick={onOpenWorldMap}
            className="fixed right-[10px] top-[58px] w-[116px] h-[116px] sm:w-[150px] sm:h-[150px] z-20 rounded-sm bg-transparent hover:ring-2 hover:ring-cyan-400/80 active:bg-cyan-500/15 transition cursor-pointer flex items-end justify-end p-1"
          >
            <span className="px-1.5 py-0.5 rounded bg-slate-950/85 border border-cyan-500/40 text-[9px] font-semibold text-cyan-300 leading-none pointer-events-none">
              Mapa / GPS
            </span>
          </button>
        )}

        {/* RIGID TRUCK PTO / HYDRAULIC MECHANISM TOGGLE (V) — parked below minimap */}
        {!isEditorMode && !modalOpen && telemetry.isRigidTruck && (() => {
          const ptoRunning =
            telemetry.rigidPtoActive ||
            telemetry.rigidWorkMode === 'loading' ||
            telemetry.rigidWorkMode === 'unloading';
          const isAutoCycle =
            telemetry.rigidWorkMode === 'loading' || telemetry.rigidWorkMode === 'unloading';
          const isMoving = Math.abs(telemetry.speedKmh) > 5;
          const label =
            telemetry.activeTruckType === 'concrete_mixer_8x4'
              ? 'Calha'
              : telemetry.activeTruckType === 'tipper_6x4'
                ? 'Bascular'
                : telemetry.activeTruckType === 'flatbed_crane_6x2'
                  ? 'Grua'
                  : telemetry.activeTruckType === 'school_rigid_4x2'
                    ? 'Plataforma'
                    : 'Guincho';
          return (
            <button
              type="button"
              data-testid="btn-rigid-pto"
              onClick={onToggleRigidPto}
              title={`Hidráulica / PTO · ${label} (Tecla V — pare para acionar)`}
              className={`fixed right-[10px] top-[180px] sm:top-[214px] w-[116px] sm:w-[150px] z-20 px-2 py-1.5 rounded-lg border text-[10px] sm:text-[11px] font-bold flex items-center justify-between gap-1.5 shadow-lg transition backdrop-blur-sm ${
                ptoRunning
                  ? 'bg-amber-500/20 border-amber-400/80 text-amber-200 shadow-amber-500/20'
                  : isMoving
                    ? 'bg-slate-950/80 border-slate-800 text-slate-500'
                    : 'bg-slate-950/88 border-slate-700/80 text-slate-200 hover:border-amber-400/60 hover:text-amber-200'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Cog className={`w-3.5 h-3.5 shrink-0 ${ptoRunning ? 'text-amber-300 animate-spin' : 'text-slate-400'}`} />
                <span className="truncate">
                  {isAutoCycle
                    ? telemetry.rigidWorkMode === 'loading'
                      ? 'A carregar'
                      : 'A descarregar'
                    : `PTO · ${label}`}
                </span>
              </span>
              <kbd className="hidden sm:inline-flex px-1 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-[9px] font-mono text-slate-300 leading-none shrink-0">
                V
              </kbd>
            </button>
          );
        })()}

        {/* PORTABLE SNOW CHAINS QUICK TOGGLE (N) — desktop/keyboard only; touch uses SnowChainsButton in TouchControls */}
        {!isEditorMode &&
          !modalOpen &&
          !showTouchControls &&
          (telemetry.currentBiome === 'snow' ||
            telemetry.currentRoadSurface === 'snow' ||
            telemetry.currentRoadSurface === 'ice' ||
            telemetry.snowChainsMounted) && (() => {
            const topClass = telemetry.isRigidTruck
              ? 'top-[218px] sm:top-[252px]'
              : 'top-[180px] sm:top-[214px]';
            const mounted = telemetry.snowChainsMounted;
            const owned = telemetry.snowChainsOwned;
            const tooFast = Math.abs(telemetry.speedKmh) > 10;
            return (
              <button
                type="button"
                data-testid="btn-snow-chains"
                onClick={onToggleSnowChains}
                title={
                  owned
                    ? `Correntes de Neve (Tecla N — ${tooFast ? 'abrande abaixo de 10 km/h' : mounted ? 'remover' : 'montar'})`
                    : 'Compre o Kit Correntes de Neve na Oficina (1.450 €) ou equipe Pneus de Gelo'
                }
                className={`fixed right-[10px] ${topClass} w-[116px] sm:w-[150px] z-20 px-2 py-1.5 rounded-lg border text-[10px] sm:text-[11px] font-bold flex items-center justify-between gap-1.5 shadow-lg transition backdrop-blur-sm ${
                  mounted
                    ? 'bg-sky-500/25 border-sky-400/85 text-sky-100 shadow-sky-500/20'
                    : telemetry.iceSlipWarning
                      ? 'bg-red-950/90 border-red-400/85 text-red-200 animate-pulse'
                      : owned && !tooFast
                        ? 'bg-slate-950/88 border-slate-700/80 text-slate-200 hover:border-sky-400/60 hover:text-sky-200'
                        : 'bg-slate-950/80 border-slate-800 text-slate-400'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Snowflake className={`w-3.5 h-3.5 shrink-0 ${mounted ? 'text-sky-300' : telemetry.iceSlipWarning ? 'text-red-300' : 'text-slate-400'}`} />
                  <span className="truncate">
                    {mounted ? 'Correntes ON' : owned ? 'Correntes' : 'Sem Correntes'}
                  </span>
                </span>
                <kbd className="hidden sm:inline-flex px-1 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-[9px] font-mono text-slate-300 leading-none shrink-0">
                  N
                </kbd>
              </button>
            );
          })()}

        {/* BOTTOM-LEFT DESKTOP COCKPIT CONTROLS: Start/Stop Ignition (I) & Air Horn (H) */}
        {!isEditorMode && !modalOpen && !showTouchControls && (() => {
          const engineState = telemetry.isOutOfFuel ? 'off' : telemetry.engineState;
          const ignitionStyles =
            engineState === 'on'
              ? 'bg-emerald-950/90 border-emerald-400/70 text-emerald-200 hover:bg-emerald-900/85 shadow-emerald-500/20'
              : engineState === 'starting'
                ? 'bg-amber-950/90 border-amber-400/80 text-amber-200 animate-pulse shadow-amber-500/25'
                : telemetry.engineOffThrottlePulse
                  ? 'bg-red-950/95 border-amber-400 text-amber-100 animate-pulse ring-2 ring-amber-400/75 shadow-red-500/30'
                  : 'bg-red-950/90 border-red-500/70 text-red-200 hover:bg-red-900/85 shadow-red-500/20';
          const ignitionTitle =
            engineState === 'on'
              ? 'Motor ligado — clicar para desligar (Tecla I)'
              : engineState === 'starting'
                ? 'A ligar motor diesel… (clicar para cancelar)'
                : telemetry.isOutOfFuel
                  ? 'Sem combustível — abasteça antes de ligar o motor'
                  : 'Motor desligado — clicar para ligar ignição (Tecla I)';

          return (
            <div className="fixed left-3 bottom-3 z-20 flex items-center gap-2 pointer-events-auto select-none">
              <button
                type="button"
                data-testid="hud-ignition-btn"
                onClick={(e) => {
                  onToggleIgnition();
                  e.currentTarget.blur();
                }}
                title={ignitionTitle}
                aria-label={ignitionTitle}
                aria-pressed={engineState !== 'off'}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold shadow-lg transition backdrop-blur-sm active:scale-95 ${ignitionStyles}`}
              >
                <Power className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {engineState === 'on' ? 'Motor ON' : engineState === 'starting' ? 'A ligar…' : 'Ligar'}
                </span>
                <kbd className="px-1 py-0.5 rounded bg-black/40 border border-white/15 text-[9px] font-mono leading-none">
                  I
                </kbd>
              </button>

              <button
                type="button"
                data-testid="hud-horn-btn"
                onPointerDown={(e) => {
                  e.preventDefault();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore
                  }
                  onHornStart();
                }}
                onPointerUp={(e) => {
                  onHornStop();
                  e.currentTarget.blur();
                }}
                onPointerCancel={() => onHornStop()}
                onLostPointerCapture={() => onHornStop()}
                title="Buzina pneumática de camião — manter premido (Tecla H)"
                aria-label="Buzina de Camião"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/50 bg-slate-950/90 hover:border-amber-400 text-amber-200 hover:bg-amber-950/60 active:bg-amber-500/30 active:scale-95 text-[11px] font-bold shadow-lg transition backdrop-blur-sm touch-none"
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                <span>Buzina</span>
                <kbd className="px-1 py-0.5 rounded bg-black/40 border border-white/15 text-[9px] font-mono leading-none">
                  H
                </kbd>
              </button>
            </div>
          );
        })()}

        {/* TOP-CENTER STACK BELOW TOP HUD: Traffic/Hazard Alerts + Turn-by-Turn GPS + Active Exam / Mission (kept clear of Minimap) */}
        {!isEditorMode && (hasMissionOrExam || gpsActive || Boolean(telemetry.lastTrafficFine) || telemetry.waterState !== 'none' || telemetry.isBoggedInSand || telemetry.sandSinkRatio >= 0.28 || telemetry.iceSlipWarning || telemetry.engineHeat >= 0.68 || shouldShowWindGustWarning(telemetry.windSpeedKmh)) && (
          <div className="absolute top-[58px] left-2 right-[134px] sm:right-[170px] lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:w-[540px] lg:max-w-[calc(100vw-360px)] z-30 flex flex-col gap-1.5 pointer-events-none">
            {/* RED-LIGHT TRAFFIC ENFORCEMENT ALERT */}
            {telemetry.lastTrafficFine && (
              <div
                data-testid="hud-redlight-warning"
                className={`pointer-events-auto px-3 py-1.5 rounded-lg shadow-xl flex items-center gap-2 border ${
                  telemetry.lastTrafficFine.isSandbox
                    ? 'bg-amber-950/95 border-amber-400/80 text-amber-100'
                    : 'bg-red-950/95 border-red-400/85 text-red-100'
                }`}
              >
                <ShieldAlert className={`w-4 h-4 shrink-0 ${telemetry.lastTrafficFine.isSandbox ? 'text-amber-300' : 'text-rose-300'}`} />
                <div className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug">
                  <span className="font-bold text-white">
                    {telemetry.lastTrafficFine.isSandbox
                      ? 'SINAL VERMELHO (SANDBOX)'
                      : 'INFRAÇÃO: SINAL VERMELHO'}
                  </span>{' '}
                  <span className="font-mono tabular-nums opacity-95">
                    {telemetry.lastTrafficFine.isSandbox
                      ? `Sem multa em Sandbox · em Carreira: −${formatEur(telemetry.lastTrafficFine.fineEur)}`
                      : `Multa −${formatEur(telemetry.lastTrafficFine.fineEur)} (${telemetry.lastTrafficFine.multiplier}×) · −${telemetry.lastTrafficFine.pointsLost} pts carta (${telemetry.lastTrafficFine.pointsAfter}/${telemetry.maxDriverPoints})`}
                  </span>
                </div>
              </div>
            )}

            {/* WATER MARGIN / SUBMERSION WARNING */}
            {telemetry.waterState !== 'none' && (
              <div
                data-testid="hud-water-warning"
                className={`pointer-events-auto px-3 py-1.5 rounded-lg shadow-xl flex items-center gap-2 border ${
                  telemetry.waterState === 'submerged'
                    ? 'bg-red-950/95 border-red-400/85 text-red-100'
                    : 'bg-cyan-950/95 border-cyan-400/80 text-cyan-100'
                }`}
              >
                <Droplets className={`w-4 h-4 shrink-0 ${telemetry.waterState === 'submerged' ? 'text-rose-300' : 'text-cyan-300'}`} />
                <div className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug">
                  <span className="font-bold text-white">
                    {telemetry.waterState === 'submerged'
                      ? 'ÁGUA PROFUNDA — REBOQUE IMINENTE!'
                      : 'MARGEM ALAGADA — VELOCIDADE REDUZIDA'}
                  </span>{' '}
                  <span className="opacity-90">
                    {telemetry.waterState === 'submerged'
                      ? 'Veículo a submergir — reposicionamento automático para estrada segura.'
                      : 'Tração e velocidade muito limitadas na água. Regresse a terra firme.'}
                  </span>
                </div>
              </div>
            )}

            {/* SOFT SAND SINK / BOGGED WARNING WITH TOW ACTION */}
            {(telemetry.isBoggedInSand || telemetry.sandSinkRatio >= 0.28) && (
              <div
                data-testid="hud-sand-warning"
                className={`pointer-events-auto px-3 py-1.5 rounded-lg shadow-xl flex items-center gap-2 border ${
                  telemetry.isBoggedInSand
                    ? 'bg-red-950/95 border-red-400/85 text-red-100'
                    : 'bg-amber-950/95 border-amber-400/80 text-amber-100'
                }`}
              >
                <AlertTriangle className={`w-4 h-4 shrink-0 ${telemetry.isBoggedInSand ? 'text-rose-300' : 'text-amber-300'}`} />
                <div className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug">
                  <span className="font-bold text-white font-mono tabular-nums">
                    {telemetry.isBoggedInSand
                      ? 'ATOLADO NA AREIA FOFA'
                      : `AREIA FOFA — ATOLAMENTO (${Math.round(telemetry.sandSinkRatio * 100)}%)`}
                  </span>{' '}
                  <span className="opacity-90">
                    {telemetry.isBoggedInSand
                      ? 'Pneus sem tração fora de estrada. Chame o reboque ou equipe pneus Off-Road.'
                      : 'Abranda sem pneus Off-Road/Lama.'}
                  </span>
                </div>
                {(telemetry.isBoggedInSand || telemetry.sandSinkRatio >= 0.55) && (
                  <button
                    type="button"
                    data-testid="btn-emergency-tow-sand"
                    onClick={onTriggerEmergencyTow}
                    className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] transition-colors"
                  >
                    Chamar Reboque (R)
                  </button>
                )}
              </div>
            )}

            {/* ICE ROAD TRACTION WARNING */}
            {telemetry.iceSlipWarning && (
              <div
                data-testid="hud-ice-warning"
                className="pointer-events-auto bg-sky-950/95 border border-sky-400/80 px-3 py-1.5 rounded-lg shadow-xl flex items-center gap-2 text-sky-100"
              >
                <Snowflake className="w-4 h-4 text-sky-300 shrink-0 animate-pulse" />
                <div className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug">
                  <span className="font-bold text-white">PISO DE GELO — MUITO ESCORREGADIO!</span>{' '}
                  <span className="text-sky-200">
                    {telemetry.snowChainsOwned
                      ? showTouchControls
                        ? 'Abrande (<10 km/h) e toque em Correntes para montar Correntes de Gelo.'
                        : 'Abrande (<10 km/h) e prima N para montar Correntes de Neve.'
                      : 'Equipe Pneus de Gelo ou compre Correntes de Neve na Oficina.'}
                  </span>
                </div>
              </div>
            )}

            {/* DESERT ENGINE OVERHEAT WARNING */}
            {telemetry.engineHeat >= 0.68 && (
              <div
                data-testid="hud-overheat-warning"
                className={`pointer-events-auto px-3 py-1.5 rounded-lg shadow-xl flex items-center gap-2 border ${
                  telemetry.engineHeat >= 0.85
                    ? 'bg-red-950/95 border-red-400/85 text-red-100'
                    : 'bg-amber-950/95 border-amber-400/80 text-amber-100'
                }`}
              >
                <AlertTriangle className={`w-4 h-4 shrink-0 ${telemetry.engineHeat >= 0.85 ? 'text-red-400 animate-pulse' : 'text-amber-300'}`} />
                <div className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug">
                  <span className="font-bold text-white">
                    {telemetry.engineHeat >= 0.85 ? 'SOBREAQUECIMENTO CRÍTICO' : 'MOTOR A AQUECER'} ({telemetry.engineTempC}°C)
                  </span>{' '}
                  <span className="opacity-90">
                    {telemetry.desertCoolingActive
                      ? 'Reduza a aceleração para arrefecer o motor.'
                      : 'Alivie o acelerador ou instale o Kit Refrigeração Deserto na Oficina.'}
                  </span>
                </div>
              </div>
            )}

            {/* DIRECTIONAL WIND GUST / CROSSWIND INDICATOR */}
            {shouldShowWindGustWarning(telemetry.windSpeedKmh) && (() => {
              const isHighRisk = telemetry.hasCoupledTrailer;
              const isDesertWind = telemetry.currentBiome === 'desert';
              const gustBars = Math.max(1, Math.min(4, Math.ceil(telemetry.windGustIntensity * 4)));
              const bannerColors = isHighRisk
                ? isDesertWind
                  ? 'bg-amber-950/92 border-amber-400/85 text-amber-100'
                  : 'bg-orange-950/92 border-amber-400/80 text-amber-100'
                : isDesertWind
                  ? 'bg-amber-950/85 border-amber-500/60 text-amber-100'
                  : 'bg-slate-950/88 border-sky-400/65 text-sky-100';
              return (
                <div
                  data-testid="hud-wind-gust-warning"
                  className={`pointer-events-auto px-2.5 py-1.5 rounded-lg shadow-xl flex items-center gap-2 border backdrop-blur-sm ${bannerColors}`}
                >
                  <div
                    className={`w-7 h-7 rounded-md border flex items-center justify-center shrink-0 ${
                      isHighRisk
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                        : 'bg-sky-500/15 border-sky-400/45 text-sky-300'
                    }`}
                    title={`Direção do vento (${Math.round(telemetry.windDirDeg)}°)`}
                  >
                    <ArrowUp
                      className="w-4 h-4 stroke-[2.6] transition-transform duration-150"
                      style={{ transform: `rotate(${telemetry.windDirDeg}deg)` }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Wind className={`w-3.5 h-3.5 shrink-0 ${isHighRisk ? 'text-amber-300 animate-pulse' : 'text-sky-300'}`} />
                      <span className="font-bold text-white">
                        {isHighRisk ? 'RAJADAS DE VENTO LATERAL' : 'RAJADAS DE VENTO'}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-amber-200">
                        {telemetry.windSpeedKmh} km/h
                      </span>
                    </div>
                    <div className="text-[10px] sm:text-[11px] opacity-90 truncate">
                      {telemetry.hasCoupledTrailer
                        ? 'Atrelado sujeito a vento lateral — corrija a direção nas rajadas.'
                        : telemetry.isRigidTruck
                          ? 'Vento forte — ligeiro efeito lateral na carroçaria.'
                          : 'Trator sem atrelado — estável face ao vento lateral.'}
                    </div>
                  </div>
                  <div className="flex items-end gap-0.5 h-4 shrink-0 px-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((lvl) => (
                      <span
                        key={lvl}
                        className={`w-1 rounded-sm transition-colors ${
                          lvl <= gustBars
                            ? isHighRisk
                              ? 'bg-amber-400'
                              : 'bg-sky-300'
                            : 'bg-white/20'
                        }`}
                        style={{ height: `${5 + lvl * 3}px` }}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}
            {/* TURN-BY-TURN GPS NAVIGATION BAR */}
            {gpsActive && gps && (
              <div
                data-testid="gps-nav-banner"
                className={`pointer-events-auto bg-slate-950/92 border ${gpsTheme.border} px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg shadow-xl flex items-center gap-2.5`}
              >
                <div
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-md border flex flex-col items-center justify-center shrink-0 ${gpsTheme.iconBox}`}
                  aria-hidden="true"
                >
                  {renderManeuverIcon(gps.maneuver, 'w-5 h-5 sm:w-5 sm:h-5 stroke-[2.5]')}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-xs sm:text-sm font-bold text-white truncate">
                      {gps.maneuverLabel}
                    </span>
                    {showTurnDist && (
                      <span className={`text-[11px] sm:text-xs font-mono font-bold tabular-nums shrink-0 ${gpsTheme.accentText}`}>
                        em {formatGpsDistance(gps.distToManeuverPx)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-300 min-w-0">
                    <Navigation className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate font-medium text-slate-200">{gps.label}</span>
                    <span className="text-slate-500 shrink-0">·</span>
                    <span className="font-mono tabular-nums text-slate-300 shrink-0">
                      {formatGpsDistance(gps.remainingDistPx)}
                    </span>
                    {gps.recalculated ? (
                      <span className="text-amber-300 font-semibold shrink-0">· Rota recalculada</span>
                    ) : (
                      gps.isAutoMission && (
                        <span className="hidden sm:inline text-slate-500 shrink-0">· Auto</span>
                      )
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="btn-cancel-gps-hud"
                  aria-label="Cancelar destino GPS"
                  title="Cancelar destino GPS"
                  onClick={onCancelGps}
                  className="shrink-0 inline-flex items-center gap-1 text-[10px] sm:text-xs px-1.5 py-1 sm:px-2.5 sm:py-1 rounded bg-slate-900 hover:bg-red-950 text-slate-300 hover:text-red-300 border border-slate-700 hover:border-red-800 transition-colors whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Cancelar</span>
                </button>
              </div>
            )}

            {/* ACTIVE LICENSE EXAM COMPACT BANNER */}
            {activeExam && activeExam.active && (
              <div
                data-testid="active-exam-banner"
                className={`pointer-events-auto bg-slate-950/92 border ${
                  isExamAmber ? 'border-amber-500/60' : 'border-emerald-500/60'
                } px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-lg shadow-xl`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                          isExamAmber ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        <span className="sm:hidden">Exame {activeExam.licenseId}</span>
                        <span className="hidden sm:inline">Exame · Classe {activeExam.licenseId}</span>
                      </span>
                      {examNav?.examTitle && (
                        <span className="text-[11px] sm:text-xs font-semibold text-white truncate">
                          {examNav.examTitle}
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[10px] sm:text-[11px] leading-snug truncate ${
                        isExamAmber ? 'text-amber-200/95' : 'text-emerald-200/90'
                      }`}
                    >
                      {examNav?.phase === 'recouple'
                        ? `Reengatar ${examNav.trailerLabel ?? 'atrelado'}${examDistLabel ? ` · ${examDistLabel}` : ''}`
                        : activeExam.inDockZone && activeExam.dockHoldSec > 0
                          ? `Manter alinhado na Doca (${activeExam.dockHoldSec.toFixed(1)}s/1.5s)`
                          : activeExam.inDockZone && examNav?.requireReverse && !activeExam.reversedDuringExam
                            ? 'Engrene marcha-atrás (R) na Doca'
                            : activeExam.inDockZone
                              ? `Alinhar na Doca (${Math.abs(Math.round(activeExam.dockAlignmentDeg))}°)`
                              : `Doca do Exame${examNav?.targetHubName ? ` · ${examNav.targetHubName}` : ''}${examDistLabel ? ` · ${examDistLabel}` : ''}`}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[10px] sm:text-xs font-mono tabular-nums">
                      <span className={activeExam.remainingTime <= 15 ? 'text-red-400 font-bold' : 'text-amber-300 font-semibold'}>
                        {Math.ceil(activeExam.remainingTime)}s
                      </span>
                      <span className={activeExam.collisionCount > 0 ? 'text-red-400 font-semibold' : 'text-slate-300'}>
                        Col {activeExam.collisionCount}
                        {examNav ? `/${examNav.maxCollisions}` : ''}
                      </span>
                      {activeExam.maxGForce !== null && (
                        <span
                          data-testid="exam-g-meter"
                          className={
                            activeExam.currentGForce > activeExam.maxGForce
                              ? 'text-red-400 font-bold'
                              : activeExam.currentGForce > activeExam.maxGForce * 0.75
                                ? 'text-amber-300 font-bold'
                                : 'text-emerald-400 font-semibold'
                          }
                        >
                          G {activeExam.currentGForce.toFixed(2)}/{activeExam.maxGForce.toFixed(1)}g
                        </span>
                      )}
                      {examNav?.requireReverse && !activeExam.reversedDuringExam && (
                        <span className="text-amber-300 font-semibold">Ré obrig.</span>
                      )}
                      {activeExam.inDockZone && activeExam.dockHoldSec > 0 && (
                        <span className="text-emerald-400 font-semibold">
                          Doca {activeExam.dockHoldSec.toFixed(1)}s/1.5s
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!gpsActive && gps?.mutedAutoAvailable && (
                      <button
                        type="button"
                        onClick={onResumeAutoGps}
                        title="Reativar rota GPS do exame"
                        className="text-[10px] sm:text-xs px-1.5 py-0.5 sm:px-2 sm:py-1 rounded bg-slate-900 hover:bg-cyan-950 text-cyan-300 border border-cyan-500/40 transition-colors whitespace-nowrap"
                      >
                        GPS
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Cancelar exame"
                      onClick={onCancelExam}
                      className="text-[10px] sm:text-xs px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded bg-slate-900 hover:bg-red-950 text-red-300 border border-slate-700 hover:border-red-800 transition-colors whitespace-nowrap"
                    >
                      <span className="sm:hidden">✕</span>
                      <span className="hidden sm:inline">Cancelar</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ACTIVE MISSION COMPACT BANNER */}
            {am && !examActive && (
              <div
                data-testid="active-mission-banner"
                className={`pointer-events-auto bg-slate-950/92 border ${
                  isPickup ? 'border-amber-500/60' : 'border-emerald-500/60'
                } px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-lg shadow-xl`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                          isPickup ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {am.isRigidMission ? (
                          isPickup ? (
                            <>
                              <span className="sm:hidden">1/2 Carregar</span>
                              <span className="hidden sm:inline">Passo 1/2 · Carregar</span>
                            </>
                          ) : am.totalStops > 1 ? (
                            <>
                              <span className="sm:hidden">Par. {am.currentStopIndex + 1}/{am.totalStops}</span>
                              <span className="hidden sm:inline">
                                Paragem {am.currentStopIndex + 1}/{am.totalStops} ·{' '}
                                {am.mission.resolvedStops?.[am.currentStopIndex]?.operation === 'load' ? 'Carregar' : 'Entregar'}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="sm:hidden">2/2 Entregar</span>
                              <span className="hidden sm:inline">Passo 2/2 · Entregar</span>
                            </>
                          )
                        ) : !isPickup && am.totalStops > 1 ? (
                          <>
                            <span className="sm:hidden">Etapa {am.currentStopIndex + 1}/{am.totalStops}</span>
                            <span className="hidden sm:inline">
                              Etapa {am.currentStopIndex + 1}/{am.totalStops} ·{' '}
                              {am.mission.resolvedStops?.[am.currentStopIndex]?.operation === 'load' ? 'Carregar' : 'Descarregar'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="sm:hidden">{isPickup ? '1/2 Recolha' : '2/2 Entrega'}</span>
                            <span className="hidden sm:inline">{isPickup ? 'Passo 1/2 · Recolha' : 'Passo 2/2 · Entrega'}</span>
                          </>
                        )}
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold text-white truncate">
                        {am.mission.title}
                      </span>
                    </div>
                    <div className={`text-[10px] sm:text-[11px] leading-snug truncate ${isPickup ? 'text-amber-200/90' : 'text-slate-300'}`}>
                      {am.isRigidMission
                        ? isPickup
                          ? am.inPickupDock && am.loadHoldSec > 0
                            ? `A carregar ${am.mission.rigidCargoLabel ?? 'carga'} (${am.loadHoldSec.toFixed(1)}s/${am.loadRequiredSec.toFixed(1)}s)`
                            : `Carregar ${am.mission.rigidCargoLabel ?? 'carga'} · ${am.mission.pickupDock?.label ?? am.mission.originHubName}${distLabel ? ` · ${distLabel}` : ''}`
                          : am.inTargetDock && am.mission.requireReverseUnload && !am.reversedForUnload
                            ? 'Engrene marcha-atrás (R) na doca para bascular'
                            : am.inTargetDock && am.dockHoldSec > 0
                              ? `A descarregar (${am.dockHoldSec.toFixed(1)}s/${am.unloadRequiredSec.toFixed(1)}s)`
                              : `${am.mission.targetHubName} · ${am.mission.targetDock.label}${distLabel ? ` · ${distLabel}` : ''}`
                        : isPickup
                          ? nav
                            ? `${nav.needsPupOnly ? 'Engatar' : 'Recolher'} ${nav.trailerLabel} · ${nav.pickupHubName}${distLabel ? ` · ${distLabel}` : ''}${nav.hasWrongTrailerCoupled ? ' (C deseng.)' : ''}`
                            : `Recolher em ${am.mission.originHubName}`
                          : `${am.mission.targetHubName} · ${am.mission.targetDock.label}${distLabel ? ` · ${distLabel}` : ''}`}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[10px] sm:text-xs font-mono tabular-nums">
                      <span className="text-slate-300">
                        {Math.floor(am.elapsedSec)}s/{am.mission.targetTimeSec}s
                      </span>
                      <span className={am.minCargoHealth < 90 ? 'text-amber-300' : 'text-emerald-300'}>
                        Carga {Math.round(am.minCargoHealth)}%
                      </span>
                      <span className={am.collisions > 0 ? 'text-red-400' : 'text-slate-300'}>
                        Col {am.collisions}
                      </span>
                      {am.isRigidMission && isPickup && am.inPickupDock && (
                        <span className="text-amber-300 font-semibold">
                          Carga {am.loadHoldSec.toFixed(1)}s/{am.loadRequiredSec.toFixed(1)}s
                        </span>
                      )}
                      {!isPickup && am.inTargetDock && (
                        <span className="text-emerald-400 font-semibold">
                          {am.isRigidMission
                            ? `Descarga ${am.dockHoldSec.toFixed(1)}s/${am.unloadRequiredSec.toFixed(1)}s`
                            : `Doca ${am.dockHoldSec.toFixed(1)}s/1.5s`}
                        </span>
                      )}
                      {am.isRigidMission && !isPickup && am.mission.requireReverseUnload && !am.reversedForUnload && (
                        <span className="text-amber-300 font-semibold">Bascular em R</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!gpsActive && gps?.mutedAutoAvailable && (
                      <button
                        type="button"
                        onClick={onResumeAutoGps}
                        title="Reativar rota GPS da missão"
                        className="text-[10px] sm:text-xs px-1.5 py-0.5 sm:px-2 sm:py-1 rounded bg-slate-900 hover:bg-cyan-950 text-cyan-300 border border-cyan-500/40 transition-colors whitespace-nowrap"
                      >
                        GPS
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Cancelar missão"
                      onClick={onCancelMission}
                      className="text-[10px] sm:text-xs px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded bg-slate-900 hover:bg-red-950 text-red-300 border border-slate-700 hover:border-red-800 transition-colors whitespace-nowrap"
                    >
                      <span className="sm:hidden">✕</span>
                      <span className="hidden sm:inline">Cancelar</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* MISSION COMPLETION SUMMARY MODAL */}
        {telemetry.lastMissionCompletion && (
          <div
            data-testid="mission-completion-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Resumo de conclusão da missão"
            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[65] flex items-center justify-center p-2.5 sm:p-4"
          >
            <div className="bg-slate-950 border border-emerald-500/50 max-w-md w-full max-h-[92dvh] overflow-y-auto overscroll-contain p-4 sm:p-6 rounded-xl shadow-2xl space-y-3.5 sm:space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-emerald-400">Missão Concluída</div>
                  <h3 className="text-base sm:text-lg font-bold text-white mt-0.5 leading-snug">
                    {telemetry.lastMissionCompletion.mission.title}
                  </h3>
                  <div className="text-xs text-slate-400">
                    {telemetry.lastMissionCompletion.mission.originHubName} → {telemetry.lastMissionCompletion.mission.targetHubName}
                  </div>
                </div>
                <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-emerald-300 leading-none px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-slate-900 border border-slate-800 shrink-0">
                  {telemetry.lastMissionCompletion.rating}
                </div>
              </div>

              <div className="border-t border-b border-slate-800 py-3 space-y-1.5 text-xs font-mono tabular-nums">
                <div className="flex justify-between items-baseline">
                  <span className="text-slate-300 font-semibold">Pagamento líquido</span>
                  <span className="text-emerald-400 font-black text-sm">
                    {telemetry.gameMode === 'sandbox'
                      ? 'Sandbox'
                      : `+${formatEur(telemetry.lastMissionCompletion.payoutEur)}`}
                  </span>
                </div>
                {telemetry.gameMode !== 'sandbox' &&
                  (telemetry.lastMissionCompletion.hubBonusEur ?? 0) > 0 && (
                    <div className="flex justify-between text-[11px] text-emerald-300/95">
                      <span>Bónus HUB Dominado (+15%)</span>
                      <span>+{formatEur(telemetry.lastMissionCompletion.hubBonusEur)}</span>
                    </div>
                  )}
                {telemetry.gameMode !== 'sandbox' &&
                  (telemetry.lastMissionCompletion.cargoPenaltyEur > 0 ||
                    telemetry.lastMissionCompletion.collisionPenaltyEur > 0) && (
                    <div className="flex justify-between text-[11px] text-amber-300/90">
                      <span>Deduções (dano carga / colisões)</span>
                      <span>
                        −{formatEur(
                          telemetry.lastMissionCompletion.cargoPenaltyEur +
                            telemetry.lastMissionCompletion.collisionPenaltyEur,
                        )}
                      </span>
                    </div>
                  )}
                {telemetry.gameMode !== 'sandbox' &&
                  (telemetry.lastMissionCompletion.trafficViolations ?? 0) > 0 && (
                    <div className="flex justify-between text-[11px] text-rose-300">
                      <span>
                        Multas semafóricas ({telemetry.lastMissionCompletion.trafficViolations}×)
                      </span>
                      <span>−{formatEur(telemetry.lastMissionCompletion.trafficFineEur ?? 0)}</span>
                    </div>
                  )}
                {telemetry.gameMode !== 'sandbox' &&
                  (telemetry.lastMissionCompletion.cleanBonusForfeitedEur ?? 0) > 0 && (
                    <div className="flex justify-between text-[11px] text-amber-300/90">
                      <span>Bónus HUB perdido (infrações)</span>
                      <span>−{formatEur(telemetry.lastMissionCompletion.cleanBonusForfeitedEur ?? 0)}</span>
                    </div>
                  )}
                {telemetry.gameMode !== 'sandbox' && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Saldo atual</span>
                    <span className="text-slate-100 font-semibold">
                      {formatEur(telemetry.lastMissionCompletion.balanceAfterEur)}
                    </span>
                  </div>
                )}
                <div className="h-px bg-slate-800/80 my-1" />
                <div className="flex justify-between">
                  <span className="text-slate-400">Reputação ({telemetry.lastMissionCompletion.mission.originHubName})</span>
                  <span className="text-cyan-300 font-bold">+{telemetry.lastMissionCompletion.reputationAwarded} rep</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Alinhamento / Colisões / Carga</span>
                  <span className="text-slate-200">
                    {telemetry.lastMissionCompletion.metrics.alignmentDeg.toFixed(1)}° · {telemetry.lastMissionCompletion.metrics.collisions} · {Math.round(telemetry.lastMissionCompletion.metrics.minCargoHealth)}%
                  </span>
                </div>
              </div>

              {(telemetry.lastMissionCompletion.newlyDominatedHubs?.length ?? 0) > 0 && (
                <div
                  data-testid="mission-newly-dominated-hubs"
                  className="text-xs text-emerald-200 bg-emerald-950/35 border border-emerald-500/40 rounded-lg px-3 py-2 space-y-0.5"
                >
                  <div className="font-semibold text-emerald-300">Novo HUB Dominado (Benefícios Ativos):</div>
                  {telemetry.lastMissionCompletion.newlyDominatedHubs.map((hid) => (
                    <div key={hid}>
                      {GarageSystem.getInstance().getHub(hid).name} — +15% frete, −25% oficina, −20% combustível e Sinais Néon
                    </div>
                  ))}
                </div>
              )}

              {telemetry.lastMissionCompletion.newlyUnlockedCertificates.length > 0 && (
                <div className="text-xs text-amber-300 space-y-0.5">
                  <div className="font-semibold">Novo Certificado Desbloqueado:</div>
                  {telemetry.lastMissionCompletion.newlyUnlockedCertificates.map((cid) => (
                    <div key={cid}>{CERTIFICATE_CATALOG[cid]?.name ?? cid}</div>
                  ))}
                </div>
              )}

              {telemetry.lastMissionCompletion.newlyUnlockedTrucks.length > 0 && (
                <div className="text-xs text-cyan-300 space-y-0.5">
                  <div className="font-semibold">Novo Camião Desbloqueado no Mapa:</div>
                  {telemetry.lastMissionCompletion.newlyUnlockedTrucks.map((tid) => (
                    <div key={tid}>
                      {TRUCK_CATALOG[tid]?.name ?? tid} — {TRUCK_CATALOG[tid]?.locationLabel}
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => MissionSystem.getInstance().clearLastCompletion()}
                className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* Shared responsive anchor for contextual proximity cards: stays clear of TouchControls on small screens */}
        {(() => {
          const promptAnchorClass = showTouchControls
            ? 'fixed left-1/2 -translate-x-1/2 z-40 bottom-[228px] sm:bottom-[256px] lg:bottom-6 [@media(max-height:520px)]:bottom-3 w-[min(calc(100vw-1.5rem),25rem)] sm:w-auto sm:min-w-[330px] sm:max-w-[440px]'
            : 'fixed left-1/2 -translate-x-1/2 z-40 bottom-6 w-[min(calc(100vw-1.5rem),25rem)] sm:w-auto sm:min-w-[330px] sm:max-w-[440px]';

          return (
            <>
              {/* PHYSICAL TRUCK SWAP PROMPT (when stopped/approaching an unlocked parked truck <= 160 px) */}
              {!isEditorMode && telemetry.nearbySwapTruck && !modalOpen && (
                <div
                  data-testid="swap-truck-prompt"
                  className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border border-emerald-500/65 rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] overflow-hidden flex items-stretch`}
                >
                  <div className="w-1 shrink-0 bg-emerald-400" />
                  <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-300 leading-none">
                        Trocar Camião · {Math.round(telemetry.nearbySwapTruck.dist)} px
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5 leading-tight">
                        {telemetry.nearbySwapTruck.name}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 leading-tight">
                        {Math.abs(telemetry.speedKmh) <= 5 ? 'Pronto para assumir controlo' : 'Pare totalmente para trocar'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Math.abs(telemetry.speedKmh) > 5}
                      onClick={() => onSwapTruck(telemetry.nearbySwapTruck!.id, false)}
                      className={`shrink-0 min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-extrabold transition active:scale-95 flex items-center gap-1.5 whitespace-nowrap ${
                        Math.abs(telemetry.speedKmh) <= 5
                          ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-md shadow-emerald-500/25'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <span>Assumir</span>
                      <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                        T
                      </kbd>
                    </button>
                  </div>
                </div>
              )}

              {/* DRIVING SCHOOL RECEPTION PROMPT (when in the school reception bay) */}
              {!isEditorMode && !modalOpen && !examActive && telemetry.nearbyDrivingSchool && !telemetry.nearbySwapTruck && (
                <div
                  data-testid="driving-school-prompt"
                  className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border border-amber-400/70 rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] overflow-hidden flex items-stretch`}
                >
                  <div className="w-1 shrink-0 bg-amber-400" />
                  <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300 leading-none">
                        Zona de Receção
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5 leading-tight">
                        Escola de Camionagem
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 leading-tight">
                        Exames práticos de cartas
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenDrivingSchool}
                      className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-extrabold bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-md shadow-amber-500/25 transition active:scale-95 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span>Exames</span>
                      <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                        E
                      </kbd>
                    </button>
                  </div>
                </div>
              )}

              {/* HUB DISPATCH HQ PROMPT (when parked in a regional HUB's dispatch reception bay) */}
              {!isEditorMode &&
                !modalOpen &&
                !examActive &&
                telemetry.nearbyHubDispatch &&
                !telemetry.nearbyDrivingSchool &&
                !telemetry.nearbySwapTruck && (
                  <div
                    data-testid="hub-dispatch-prompt"
                    className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] overflow-hidden flex items-stretch`}
                    style={{ borderColor: `${telemetry.nearbyHubDispatch.hubColor}b3` }}
                  >
                    <div
                      className="w-1 shrink-0"
                      style={{ backgroundColor: telemetry.nearbyHubDispatch.hubColor }}
                    />
                    <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${telemetry.nearbyHubDispatch.hubColor}22`,
                          borderColor: `${telemetry.nearbyHubDispatch.hubColor}66`,
                          color: telemetry.nearbyHubDispatch.hubColor,
                        }}
                      >
                        <ClipboardList className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[10px] font-mono font-bold uppercase tracking-wider leading-none truncate"
                          style={{ color: telemetry.nearbyHubDispatch.hubColor }}
                        >
                          Balcão de Despacho
                        </div>
                        <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5 leading-tight">
                          {telemetry.nearbyHubDispatch.hubName}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5 leading-tight">
                          Atrelados prontos no pátio
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenHubDispatch(telemetry.nearbyHubDispatch!.hubId)}
                        className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-extrabold text-slate-950 shadow-md transition hover:opacity-90 active:scale-95 flex items-center gap-1.5 whitespace-nowrap"
                        style={{ backgroundColor: telemetry.nearbyHubDispatch.hubColor }}
                      >
                        <span>Missões</span>
                        <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                          E
                        </kbd>
                      </button>
                    </div>
                  </div>
                )}

              {/* TRUCK DEALERSHIP / STAND RECEPTION PROMPT */}
              {!isEditorMode &&
                !modalOpen &&
                !examActive &&
                telemetry.nearbyDealership &&
                !telemetry.nearbyHubDispatch &&
                !telemetry.nearbyDrivingSchool &&
                !telemetry.nearbySwapTruck && (
                  <div
                    data-testid="dealership-prompt"
                    className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] overflow-hidden flex items-stretch`}
                    style={{ borderColor: `${telemetry.nearbyDealership.accentColor}b3` }}
                  >
                    <div
                      className="w-1 shrink-0"
                      style={{ backgroundColor: telemetry.nearbyDealership.accentColor }}
                    />
                    <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${telemetry.nearbyDealership.accentColor}22`,
                          borderColor: `${telemetry.nearbyDealership.accentColor}66`,
                          color: telemetry.nearbyDealership.accentColor,
                        }}
                      >
                        <Store className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[10px] font-mono font-bold uppercase tracking-wider leading-none truncate"
                          style={{ color: telemetry.nearbyDealership.accentColor }}
                        >
                          Stand de Camiões
                        </div>
                        <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5 leading-tight">
                          {telemetry.nearbyDealership.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5 leading-tight">
                          {telemetry.nearbyDealership.subtitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDealership(telemetry.nearbyDealership!.dealershipId)}
                        className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-extrabold text-slate-950 shadow-md transition hover:opacity-90 active:scale-95 flex items-center gap-1.5 whitespace-nowrap"
                        style={{ backgroundColor: telemetry.nearbyDealership.accentColor }}
                      >
                        <span>Ver Camiões</span>
                        <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                          E
                        </kbd>
                      </button>
                    </div>
                  </div>
                )}

              {/* PLAYER BASE DISPATCH OFFICE PROMPT */}
              {!isEditorMode &&
                !modalOpen &&
                !examActive &&
                telemetry.nearbyBaseDispatch &&
                !telemetry.nearbyHubDispatch &&
                !telemetry.nearbyDealership &&
                !telemetry.nearbyDrivingSchool &&
                !telemetry.nearbySwapTruck && (
                  <div
                    data-testid="base-dispatch-prompt"
                    className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] px-3 py-2.5 flex items-center gap-3`}
                    style={{ borderColor: `${telemetry.companyAccentColor}b3` }}
                  >
                    <div
                      className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${telemetry.companyAccentColor}22`,
                        borderColor: `${telemetry.companyAccentColor}66`,
                        color: telemetry.companyAccentColor,
                      }}
                    >
                      <ClipboardList className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className="text-[10px] font-mono font-bold uppercase tracking-wider leading-none truncate"
                        style={{ color: telemetry.companyAccentColor }}
                      >
                        Despacho da Sede · {telemetry.companyTag}
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5 leading-tight">
                        {telemetry.companyName}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 leading-tight">
                        Iniciar qualquer missão a partir da Base
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="btn-base-dispatch-prompt"
                      onClick={onOpenBaseDispatch}
                      className="shrink-0 min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-extrabold text-slate-950 shadow-md transition hover:opacity-90 active:scale-95 flex items-center gap-1.5 whitespace-nowrap"
                      style={{ backgroundColor: telemetry.companyAccentColor }}
                    >
                      <span>Missões</span>
                      <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                        E
                      </kbd>
                    </button>
                  </div>
                )}

              {/* PLAYER BASE GATE PROMPT (Terreno Base / Gerir Sede) */}
              {!isEditorMode &&
                !modalOpen &&
                !examActive &&
                telemetry.nearbyBaseGate &&
                !telemetry.nearbyBaseDispatch &&
                !telemetry.nearbyHubDispatch &&
                !telemetry.nearbyDealership &&
                !telemetry.nearbyDrivingSchool &&
                !telemetry.nearbySwapTruck && (
                  <div
                    data-testid="base-gate-prompt"
                    className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] px-3 py-2.5 flex items-center gap-3`}
                    style={{ borderColor: `${telemetry.companyAccentColor}b3` }}
                  >
                    <div
                      className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${telemetry.companyAccentColor}22`,
                        borderColor: `${telemetry.companyAccentColor}66`,
                        color: telemetry.companyAccentColor,
                      }}
                    >
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className="text-[10px] font-mono font-bold uppercase tracking-wider leading-none truncate"
                        style={{ color: telemetry.companyAccentColor }}
                      >
                        {telemetry.nearbyBaseGate.owned
                          ? `Base da Empresa · ${telemetry.companyTag}`
                          : 'Terreno à Venda'}
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5 leading-tight">
                        {telemetry.companyName}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 leading-tight font-mono tabular-nums">
                        {telemetry.nearbyBaseGate.owned
                          ? `Pátio Nível ${telemetry.nearbyBaseGate.yardLevel} · ${telemetry.baseSlotsUsed}/${telemetry.baseSlotCapacity} vagas`
                          : 'Pátio Inicial (3 vagas) · 22.000 €'}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="btn-base-gate-prompt"
                      onClick={onOpenBaseModal}
                      className="shrink-0 min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-extrabold text-slate-950 shadow-md transition hover:opacity-90 active:scale-95 flex items-center gap-1.5 whitespace-nowrap"
                      style={{ backgroundColor: telemetry.companyAccentColor }}
                    >
                      <span>{telemetry.nearbyBaseGate.owned ? 'Gerir Base' : 'Comprar Base'}</span>
                      <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                        E
                      </kbd>
                    </button>
                  </div>
                )}

              {/* RO-RO FERRY BOARDING PROMPT */}
              {!isEditorMode &&
                !modalOpen &&
                !telemetry.activeFerryCrossing &&
                telemetry.nearbyFerry && (
                  <div
                    data-testid="ferry-boarding-prompt"
                    className={`${promptAnchorClass} bg-slate-950/92 backdrop-blur-md border rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.65)] overflow-hidden flex items-stretch`}
                    style={{
                      borderColor: telemetry.nearbyFerry.readyToBoard
                        ? '#10b981cc'
                        : `${telemetry.nearbyFerry.color}b3`,
                    }}
                  >
                    <div
                      className="w-1 shrink-0"
                      style={{
                        backgroundColor: telemetry.nearbyFerry.readyToBoard
                          ? '#10b981'
                          : telemetry.nearbyFerry.color,
                      }}
                    />
                    <div className="flex-1 min-w-0 px-3 py-2.5 flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: telemetry.nearbyFerry.readyToBoard
                            ? 'rgba(16,185,129,0.18)'
                            : `${telemetry.nearbyFerry.color}22`,
                          borderColor: telemetry.nearbyFerry.readyToBoard
                            ? 'rgba(16,185,129,0.55)'
                            : `${telemetry.nearbyFerry.color}66`,
                          color: telemetry.nearbyFerry.readyToBoard
                            ? '#34d399'
                            : telemetry.nearbyFerry.color,
                        }}
                      >
                        <Ship className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="text-[10px] font-mono font-bold uppercase tracking-wider leading-none truncate"
                            style={{
                              color: telemetry.nearbyFerry.readyToBoard
                                ? '#34d399'
                                : telemetry.nearbyFerry.color,
                            }}
                          >
                            Ferry Ro-Ro · {telemetry.nearbyFerry.shortName}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-white truncate mt-0.5 leading-tight">
                          {telemetry.nearbyFerry.hint}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[10px] font-mono">
                          <span className={telemetry.nearbyFerry.truckOnDeck ? 'text-emerald-400' : 'text-slate-500'}>
                            {telemetry.nearbyFerry.truckOnDeck ? '●' : '○'} Convés
                          </span>
                          {telemetry.hasCoupledTrailer && (
                            <span className={telemetry.nearbyFerry.trailerOnDeck ? 'text-emerald-400' : 'text-slate-500'}>
                              {telemetry.nearbyFerry.trailerOnDeck ? '●' : '○'} Atrelado
                            </span>
                          )}
                          <span className={telemetry.nearbyFerry.aligned ? 'text-emerald-400' : 'text-slate-500'}>
                            {telemetry.nearbyFerry.aligned ? '●' : '○'} Alinhado
                          </span>
                          <span className={telemetry.nearbyFerry.stopped ? 'text-emerald-400' : 'text-slate-500'}>
                            {telemetry.nearbyFerry.stopped ? '●' : '○'} Parado
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="btn-open-ferry-modal"
                        onClick={() => onOpenFerry(telemetry.nearbyFerry!.terminalId)}
                        className={`shrink-0 min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-extrabold shadow-md transition active:scale-95 flex items-center gap-1.5 whitespace-nowrap ${
                          telemetry.nearbyFerry.readyToBoard
                            ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                            : 'bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-cyan-500/40'
                        }`}
                      >
                        <span>{telemetry.nearbyFerry.readyToBoard ? 'Embarcar' : 'Rotas'}</span>
                        {telemetry.nearbyFerry.readyToBoard && (
                          <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono font-black leading-none">
                            E
                          </kbd>
                        )}
                      </button>
                    </div>
                  </div>
                )}
            </>
          );
        })()}

        {/* CINEMATIC SEA CROSSING OVERLAY */}
        <FerryCrossingOverlay crossing={telemetry.activeFerryCrossing} />

        {/* TOASTS (coupling/mission feedback + persistent <=20% low-fuel reserve toaster; kept clear of Minimap, GPS & Mission Banners) */}
        {!isEditorMode && (
          <div
            className={`absolute ${
              bannerCount >= 2
                ? 'top-[198px] sm:top-[208px] lg:top-[200px]'
                : bannerCount === 1
                  ? 'top-[128px] sm:top-[136px] lg:top-[128px]'
                  : 'top-[58px]'
            } left-2 right-[134px] sm:right-[170px] lg:inset-x-0 z-40 flex flex-col items-start lg:items-center gap-1.5 pointer-events-none lg:px-4`}
          >
            {telemetry.fuelPercent <= 20 && !telemetry.isOutOfFuel && (
              <div className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg border shadow-lg text-[11px] sm:text-xs font-bold bg-red-950/95 border-amber-400/90 text-amber-100 shadow-amber-500/30 animate-pulse">
                ⛽ Combustível na reserva ({Math.round(telemetry.fuelPercent)}% ≤ 20%) — abasteça numa bomba
              </div>
            )}
            {toasts.map((t) => (
              <div
                key={t.id}
                onClick={() => onDismissToast(t.id)}
                title="Toque para fechar"
                className={`pointer-events-auto cursor-pointer px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg border shadow-lg text-[11px] sm:text-xs font-bold max-w-full lg:max-w-lg ${
                  t.kind === 'fuel'
                    ? 'bg-red-950/95 border-red-400/80 text-red-100 shadow-red-500/30'
                    : t.kind === 'blocked'
                      ? 'bg-amber-950/90 border-amber-500/60 text-amber-200 shadow-amber-500/20'
                      : t.kind === 'success'
                        ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200 shadow-emerald-500/20'
                        : 'bg-slate-900/90 border-cyan-500/50 text-cyan-100 shadow-cyan-500/20'
                }`}
              >
                {t.kind === 'fuel' ? '⛽ ' : t.kind === 'blocked' ? '🔒 ' : t.kind === 'success' ? '✅ ' : 'ℹ️ '}
                {t.text}
              </div>
            ))}
          </div>
        )}
      </>
    );
  },
);
