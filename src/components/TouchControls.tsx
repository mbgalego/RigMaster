import React, { useState, useCallback } from 'react';
import { getMainScene } from '../main';
import type { MainScene } from '../scenes/MainScene';
import type { HeadlightMode } from '../entities/Truck';
import type { EngineIgnitionState } from '../systems/AudioCatalog';
import { IgnitionHornBar } from './touch/IgnitionHornBar';
import { SteeringWheel } from './touch/SteeringWheel';
import { SnowChainsButton } from './touch/SnowChainsButton';
import { GearLightCluster } from './touch/GearLightCluster';
import { PedalPair } from './touch/PedalPair';

interface TouchControlsProps {
  visible: boolean;
  coupling?: MainScene['telemetry']['coupling'];
  fuelPercent?: number;
  fuelLevel?: number;
  truckHealth?: number;
  trailerHealth?: number;
  cargoHealth?: number;
  nearbyRepairBay?: { x: number; y: number } | null;
  headlightMode?: HeadlightMode;
  autoHeadlights?: boolean;
  isOnIce?: boolean;
  snowChainsOwned?: boolean;
  snowChainsMounted?: boolean;
  hasStuddedTires?: boolean;
  speedKmh?: number;
  engineState?: EngineIgnitionState;
  isOutOfFuel?: boolean;
  engineOffThrottlePulse?: boolean;
  onToggleAutoLights?: () => void;
  onToggleLowBeam?: () => void;
  onToggleHighBeam?: () => void;
  onDecouple?: () => void;
  onRepair?: () => void;
  onToggleSnowChains?: () => void;
  onToggleIgnition?: () => void;
  onHornStart?: () => void;
  onHornStop?: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  visible,
  coupling,
  fuelPercent,
  fuelLevel,
  truckHealth = 100,
  trailerHealth = 100,
  cargoHealth = 100,
  nearbyRepairBay = null,
  headlightMode = 'off',
  autoHeadlights = true,
  isOnIce = false,
  snowChainsOwned = false,
  snowChainsMounted = false,
  hasStuddedTires = false,
  speedKmh = 0,
  engineState = 'on',
  isOutOfFuel = false,
  engineOffThrottlePulse = false,
  onToggleAutoLights,
  onToggleLowBeam,
  onToggleHighBeam,
  onDecouple,
  onRepair,
  onToggleSnowChains,
  onToggleIgnition,
  onHornStart,
  onHornStop,
}) => {
  const [currentGear, setCurrentGear] = useState<'D' | 'R'>('D');
  const [handbrakeActive, setHandbrakeActive] = useState<boolean>(false);

  const updateSteer = useCallback((normSteer: number) => {
    const scene = getMainScene();
    if (scene && scene.truck) {
      scene.truck.setTouchSteer(normSteer);
    }
  }, []);

  const updateThrottle = useCallback((val: number) => {
    const scene = getMainScene();
    if (scene && scene.truck) {
      scene.truck.setTouchThrottle(val);
    }
  }, []);

  const updateBrake = useCallback((val: number) => {
    const scene = getMainScene();
    if (scene && scene.truck) {
      scene.truck.setTouchBrake(val);
    }
  }, []);

  const setGear = useCallback((gear: 'D' | 'R') => {
    setCurrentGear(gear);
    const scene = getMainScene();
    if (scene && scene.truck) {
      scene.truck.setTouchGear(gear);
    }
  }, []);

  const toggleHandbrake = useCallback(() => {
    setHandbrakeActive((prev) => {
      const next = !prev;
      const scene = getMainScene();
      if (scene && scene.truck) {
        scene.truck.setTouchHandbrake(next);
      }
      return next;
    });
  }, []);

  const suppressContextMenu = useCallback((e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  if (!visible) return null;

  return (
    <div
      onContextMenu={suppressContextMenu}
      onDragStart={suppressContextMenu}
      className="absolute inset-x-0 bottom-0 pointer-events-none z-30 select-none pb-4 px-3 sm:px-6 flex justify-between items-end"
    >
      {/* ESQUERDA: IGNIÇÃO + BUZINA ACIMA DO VOLANTE INTERATIVO */}
      <div className="flex flex-col items-start gap-5 pointer-events-auto">
        <IgnitionHornBar
          visible={visible}
          engineState={engineState}
          isOutOfFuel={isOutOfFuel}
          engineOffThrottlePulse={engineOffThrottlePulse}
          onToggleIgnition={onToggleIgnition}
          onHornStart={onHornStart}
          onHornStop={onHornStop}
        />
        <SteeringWheel visible={visible} onSteerChange={updateSteer} />
      </div>

      {/* DIREITA: CORRENTES (SÓ EM GELO) + MARCHA + PEDAIS LARGOS */}
      <div className="flex flex-col items-end gap-2.5 pointer-events-auto">
        <SnowChainsButton
          isOnIce={isOnIce}
          snowChainsOwned={snowChainsOwned}
          snowChainsMounted={snowChainsMounted}
          hasStuddedTires={hasStuddedTires}
          speedKmh={speedKmh}
          onToggleSnowChains={onToggleSnowChains}
        />

        <GearLightCluster
          coupling={coupling}
          fuelPercent={fuelPercent}
          fuelLevel={fuelLevel}
          truckHealth={truckHealth}
          trailerHealth={trailerHealth}
          cargoHealth={cargoHealth}
          nearbyRepairBay={nearbyRepairBay}
          headlightMode={headlightMode}
          autoHeadlights={autoHeadlights}
          currentGear={currentGear}
          handbrakeActive={handbrakeActive}
          onSetGear={setGear}
          onToggleHandbrake={toggleHandbrake}
          onToggleAutoLights={onToggleAutoLights}
          onToggleLowBeam={onToggleLowBeam}
          onToggleHighBeam={onToggleHighBeam}
          onDecouple={onDecouple}
          onRepair={onRepair}
        />

        <PedalPair
          visible={visible}
          onThrottleChange={updateThrottle}
          onBrakeChange={updateBrake}
          onSuppressContextMenu={suppressContextMenu}
        />
      </div>
    </div>
  );
};
