import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle,
  Compass,
  Fuel,
  Gauge,
  Lock,
  ShieldCheck,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { type HubId } from '../systems/GarageSystem';
import { LicenseSystem } from '../systems/LicenseSystem';
import {
  ReputationSystem,
  type GameMode,
} from '../systems/ReputationSystem';
import {
  DEALERSHIP_CATALOG,
  getTrucksForDealership,
  pxPerSecToKmh,
  type DealershipId,
  type TruckType,
} from '../systems/TruckCatalog';
import { BaseSystem } from '../systems/BaseSystem';
import { formatEur, getFuelUnitLabel } from '../systems/EconomyMath';
import { TruckPreviewStage } from './TruckPreviewStage';

interface DealershipModalProps {
  open: boolean;
  dealershipId: DealershipId | null;
  onClose: () => void;
  gameMode: GameMode;
  money: number;
  activeTruckId: string;
  activeTruckPos: { x: number; y: number };
  speedKmh: number;
  hubReputation: Record<HubId, number>;
  onAcquireTruck: (dealershipId: DealershipId, truckType: TruckType, swapNow: boolean) => void;
  onSwapTruck: (truckId: string, remoteSandbox: boolean) => void;
  onOpenFleet: () => void;
  onOpenBase?: () => void;
  onOpenWorldMapStands: () => void;
}

export const DealershipModal: React.FC<DealershipModalProps> = ({
  open,
  dealershipId,
  onClose,
  gameMode,
  money,
  activeTruckId,
  activeTruckPos,
  speedKmh,
  hubReputation,
  onAcquireTruck,
  onSwapTruck,
  onOpenFleet,
  onOpenBase,
  onOpenWorldMapStands,
}) => {
  const repSys = ReputationSystem.getInstance();
  const baseSys = BaseSystem.getInstance();
  const licSys = LicenseSystem.getInstance();
  const isSandbox = gameMode === 'sandbox';

  const stand = dealershipId ? DEALERSHIP_CATALOG[dealershipId] : null;
  const models = useMemo(
    () => (open && dealershipId ? getTrucksForDealership(dealershipId) : []),
    [open, dealershipId],
  );
  const [fleetVersion, setFleetVersion] = useState(0);
  useEffect(() => {
    if (!open) return;
    const u1 = repSys.subscribe(() => setFleetVersion((v) => v + 1));
    const u2 = baseSys.subscribe(() => setFleetVersion((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, [open, repSys, baseSys]);

  const fleet = useMemo(
    () => (open ? repSys.getFleet() : []),
    [open, gameMode, activeTruckId, hubReputation, money, fleetVersion, repSys],
  );

  if (!open || !dealershipId || !stand) return null;

  const isStopped = Math.abs(speedKmh) <= 5;
  const acquiredInStand = models.filter((m) => {
    const st = fleet.find((f) => f.type === m.id);
    return isSandbox || Boolean(st?.claimed || st?.isActive);
  }).length;
  const claimedCount = fleet.filter((f) => f.claimed || f.isActive).length;
  const careerBaseGate = isSandbox ? { ok: true } : baseSys.canAcquireNewTruckInCareer(claimedCount);
  const baseSlotCapacity = baseSys.getSlotCapacity();
  const baseUsedSlots = baseSys.getUsedSlotCount();
  const isAtBaseArea = baseSys.isPointInBaseArea(activeTruckPos.x, activeTruckPos.y, 24);

  return (
    <div
      data-testid="dealership-modal"
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[62] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-slate-700/80 max-w-5xl w-full rounded-xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        style={{ borderTopColor: stand.accentColor, borderTopWidth: '3px' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 shrink-0">
          <div className="min-w-0 flex items-start justify-between gap-2 sm:block">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="w-7 h-7 rounded-lg border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: `${stand.accentColor}22`,
                    borderColor: `${stand.accentColor}66`,
                    color: stand.accentColor,
                  }}
                >
                  <Store className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[18px] sm:text-[20px] font-bold text-white tracking-tight leading-snug truncate">
                    {stand.name}
                  </h2>
                  <div className="text-[12px] font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span style={{ color: stand.accentColor }}>{stand.subtitle}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-slate-300 font-mono tabular-nums">
                      {acquiredInStand}/{models.length} na tua frota
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {isSandbox ? (
                        <strong className="text-amber-300">Sandbox (Gratuito)</strong>
                      ) : (
                        <span className="text-slate-400">
                          Saldo: <strong className="text-emerald-400">{formatEur(money)}</strong>
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
              <p className="text-[12px] sm:text-[13px] text-slate-400 mt-1.5 leading-relaxed">
                {stand.description}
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
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWorldMapStands();
              }}
              className="px-3 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5 text-cyan-400" />
              Outros Stands
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFleet();
              }}
              className="px-3 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 transition-colors whitespace-nowrap flex items-center gap-1.5"
            >
              <Truck className="w-3.5 h-3.5" />
              Minha Frota
            </button>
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

        {/* Showroom Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-6 py-4 sm:py-5 space-y-4">
          {!isSandbox && (
            <div
              data-testid="dealership-base-banner"
              className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] ${
                careerBaseGate.ok
                  ? 'border-cyan-500/35 bg-cyan-950/20 text-slate-200'
                  : 'border-amber-500/40 bg-amber-950/30 text-amber-100'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold text-white">
                  Entrega na Base · {baseSys.isOwned() ? `${baseUsedSlots}/${baseSlotCapacity} vagas ocupadas` : 'Sem Pátio Base'}
                </div>
                <div className="text-slate-300">
                  {careerBaseGate.ok
                    ? 'Em Carreira, cada novo camião adquirido no Stand é entregue numa vaga da tua Base.'
                    : careerBaseGate.reason}
                </div>
              </div>
              {onOpenBase && (
                <button
                  type="button"
                  data-testid="btn-dealership-open-base"
                  onClick={() => {
                    onClose();
                    onOpenBase();
                  }}
                  className="min-h-[38px] px-3.5 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Abrir Empresa &amp; Base
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {models.map((spec) => {
              const state = fleet.find((f) => f.type === spec.id);
              const isActive = Boolean(state && (state.id === activeTruckId || state.isActive));
              const isOwned = Boolean(state && (state.claimed || state.isActive));
              const hasLicense = isSandbox || licSys.isUnlocked(spec.requiredLicense);
              const canAfford = isSandbox || isOwned || money >= spec.priceEur;
              const missingEur = Math.max(0, spec.priceEur - money);
              const canAcquire = isSandbox || (hasLicense && canAfford && careerBaseGate.ok);

              const distPx = state
                ? Math.hypot(state.x - activeTruckPos.x, state.y - activeTruckPos.y)
                : Infinity;
              const withinSwapRange = distPx <= 160;
              const canSwapOwned =
                Boolean(state) && !isActive && (isSandbox || (isOwned && isAtBaseArea && withinSwapRange && isStopped));

              const topSpeedKmh = pxPerSecToKmh(spec.maxForwardSpeed);
              const unitLabel = getFuelUnitLabel(spec.id);

              return (
                <div
                  key={spec.id}
                  data-testid={`dealership-card-${spec.id}`}
                  className={`group rounded-xl border overflow-hidden flex flex-col justify-between transition-colors ${
                    isActive
                      ? 'bg-slate-900/80 border-cyan-500/60 shadow-[0_0_24px_rgba(6,182,212,0.08)]'
                      : isOwned
                        ? 'bg-slate-900/50 border-emerald-500/40'
                        : canAcquire
                          ? 'bg-slate-900/45 border-slate-700/80 hover:border-slate-600'
                          : 'bg-slate-950/90 border-slate-800/80'
                  }`}
                >
                  <div>
                    <TruckPreviewStage spec={spec} locked={!hasLicense && !isOwned} active={isActive} />

                    <div className="p-4 space-y-3">
                      {/* Title, Price & Status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/25"
                              style={{
                                backgroundColor: `#${spec.cabColor.toString(16).padStart(6, '0')}`,
                              }}
                            />
                            <h3 className="text-[15px] font-bold text-white truncate tracking-tight">
                              {spec.name}
                            </h3>
                          </div>
                          <div className="text-[12px] text-slate-400 mt-0.5 tabular-nums">
                            {spec.axleConfig}
                            {spec.isRigid ? ' · Rígido' : ' · Trator'} · Carta {spec.requiredLicense}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          {isActive ? (
                            <span className="text-[13px] font-semibold text-cyan-300 flex items-center gap-1 whitespace-nowrap">
                              <Truck className="w-3.5 h-3.5" />
                              Em Condução
                            </span>
                          ) : isOwned ? (
                            <span className="text-[13px] font-semibold text-emerald-400 flex items-center gap-1 whitespace-nowrap">
                              <CheckCircle className="w-3.5 h-3.5" />
                              Na Tua Frota
                            </span>
                          ) : (
                            <div className="font-mono tabular-nums">
                              <div
                                className={`text-[15px] font-bold ${
                                  isSandbox
                                    ? 'text-amber-300'
                                    : canAfford
                                      ? 'text-emerald-400'
                                      : 'text-red-400'
                                }`}
                              >
                                {isSandbox ? '0 € (Sandbox)' : formatEur(spec.priceEur)}
                              </div>
                              <div className="text-[11px] font-sans text-slate-400 flex items-center justify-end gap-1">
                                {canAcquire ? (
                                  <span style={{ color: stand.accentColor }} className="flex items-center gap-0.5 font-semibold">
                                    <ShieldCheck className="w-3 h-3" /> Disponível
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-0.5">
                                    <Lock className="w-3 h-3" /> {!hasLicense ? `Carta ${spec.requiredLicense}` : 'Sem saldo'}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <p className="text-[13px] text-slate-400 leading-relaxed">{spec.description}</p>

                      {/* Technical specs strip */}
                      <div className="grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-2.5 text-[12px] font-mono tabular-nums">
                        <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                          <div className="text-[11px] text-slate-500 flex items-center gap-1">
                            <Gauge className="w-3 h-3 text-cyan-400" />
                            Vel. Máx
                          </div>
                          <div className="text-slate-100 font-bold mt-0.5">{topSpeedKmh} km/h</div>
                        </div>
                        <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                          <div className="text-[11px] text-slate-500 flex items-center gap-1">
                            <Fuel className="w-3 h-3 text-amber-400" />
                            Consumo
                          </div>
                          <div className="text-slate-100 font-bold mt-0.5">
                            {spec.baseFuelL100Km} {unitLabel}/100
                          </div>
                        </div>
                        <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                          <div className="text-[11px] text-slate-500">Depósito</div>
                          <div className="text-slate-100 font-bold mt-0.5">
                            {spec.fuelCapacityL} {unitLabel}
                          </div>
                        </div>
                      </div>

                      {/* Purchase requirements checklist when not yet eligible */}
                      {!isSandbox && !isOwned && (!hasLicense || !canAfford) && (
                        <div className="border-t border-slate-800/80 pt-2.5 space-y-1 text-[12px]">
                          <div className={hasLicense ? 'text-emerald-400' : 'text-amber-300'}>
                            {hasLicense ? '✓ ' : '• '}
                            Carta de Condução Classe {spec.requiredLicense}
                          </div>
                          <div className={`font-mono tabular-nums ${canAfford ? 'text-emerald-400' : 'text-amber-300'}`}>
                            {canAfford
                              ? `✓ Preço: ${formatEur(spec.priceEur)}`
                              : `• Faltam ${formatEur(missingEur)} (preço: ${formatEur(spec.priceEur)})`}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="px-4 py-3 border-t border-slate-800/80 bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
                    {isActive ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenFleet();
                        }}
                        className="w-full py-2 px-4 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-cyan-500/40 transition-colors whitespace-nowrap"
                      >
                        Em Condução · Ver na Frota
                      </button>
                    ) : isOwned && state ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenFleet();
                          }}
                          className="px-3.5 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
                        >
                          Ver na Frota
                        </button>
                        <button
                          type="button"
                          disabled={!canSwapOwned}
                          onClick={() => {
                            onSwapTruck(state.id, isSandbox && !(withinSwapRange && isStopped));
                            onClose();
                          }}
                          className={`flex-1 py-2 px-3.5 rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap ${
                            canSwapOwned
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                              : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          {isSandbox
                            ? 'Conduzir Agora (Sandbox)'
                            : !isAtBaseArea
                              ? 'Troca apenas na Base'
                              : withinSwapRange && !isStopped
                                ? 'Pare para trocar'
                                : withinSwapRange
                                  ? 'Assumir Controlo'
                                  : 'Já na Tua Frota'}
                        </button>
                      </>
                    ) : canAcquire ? (
                      isSandbox ? (
                        <>
                          <button
                            type="button"
                            data-testid={`btn-acquire-park-${spec.id}`}
                            onClick={() => {
                              onAcquireTruck(dealershipId, spec.id, false);
                            }}
                            className="px-3 py-2 rounded-lg text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
                          >
                            Comprar p/ Frota
                          </button>
                          <button
                            type="button"
                            data-testid={`btn-acquire-drive-${spec.id}`}
                            onClick={() => {
                              onAcquireTruck(dealershipId, spec.id, true);
                              onClose();
                            }}
                            className="flex-1 py-2 px-3.5 rounded-lg text-[13px] font-bold transition-colors whitespace-nowrap text-slate-950 hover:opacity-90"
                            style={{ backgroundColor: stand.accentColor }}
                          >
                            Adquirir e Conduzir
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-testid={`btn-acquire-park-${spec.id}`}
                          onClick={() => {
                            onAcquireTruck(dealershipId, spec.id, false);
                          }}
                          className="w-full min-h-[40px] py-2 px-3.5 rounded-lg text-[13px] font-bold transition-colors whitespace-nowrap text-slate-950 hover:opacity-90 font-mono tabular-nums"
                          style={{ backgroundColor: stand.accentColor }}
                        >
                          Comprar · Entregar na Base · {formatEur(spec.priceEur)}
                        </button>
                      )
                    ) : (
                      <div className="w-full py-2 px-3 rounded-lg text-[13px] font-medium text-center bg-slate-900/70 text-slate-400 border border-slate-800">
                        {!hasLicense
                          ? `Requer Carta ${spec.requiredLicense} na Escola de Camionagem`
                          : !canAfford
                            ? `Saldo insuficiente · Faltam ${formatEur(missingEur)}`
                            : (careerBaseGate.reason ?? 'Requer Pátio Base com vaga livre')}
                      </div>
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
