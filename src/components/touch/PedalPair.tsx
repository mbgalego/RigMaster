import React, { useEffect, useRef, useState } from 'react';

export interface PedalPairProps {
  visible: boolean;
  onThrottleChange: (val: number) => void;
  onBrakeChange: (val: number) => void;
  onSuppressContextMenu: (e: React.SyntheticEvent) => void;
}

export const PedalPair: React.FC<PedalPairProps> = ({
  visible,
  onThrottleChange,
  onBrakeChange,
  onSuppressContextMenu,
}) => {
  const brakeRef = useRef<HTMLButtonElement>(null);
  const throttleRef = useRef<HTMLButtonElement>(null);
  const [throttlePressed, setThrottlePressed] = useState<boolean>(false);
  const [brakePressed, setBrakePressed] = useState<boolean>(false);
  const throttlePointerIdRef = useRef<number | null>(null);
  const brakePointerIdRef = useRef<number | null>(null);

  // Release stuck pedals whenever controls are hidden or unmounted
  useEffect(() => {
    const releasePedals = () => {
      throttlePointerIdRef.current = null;
      brakePointerIdRef.current = null;
      setThrottlePressed(false);
      setBrakePressed(false);
      onThrottleChange(0);
      onBrakeChange(0);
    };
    if (!visible) releasePedals();
    return releasePedals;
  }, [visible, onThrottleChange, onBrakeChange]);

  // Suppress native mobile browser long-press context menus & text callouts
  useEffect(() => {
    if (!visible) return;
    const targets: HTMLButtonElement[] = [brakeRef.current, throttleRef.current].filter(
      (el): el is HTMLButtonElement => el !== null,
    );
    const preventNative = (e: Event) => {
      e.preventDefault();
    };
    for (const el of targets) {
      el.addEventListener('touchstart', preventNative, { passive: false });
      el.addEventListener('contextmenu', preventNative);
    }
    return () => {
      for (const el of targets) {
        el.removeEventListener('touchstart', preventNative);
        el.removeEventListener('contextmenu', preventNative);
      }
    };
  }, [visible]);

  const handleThrottleDown = (e: React.PointerEvent) => {
    e.preventDefault();
    if (throttlePointerIdRef.current !== null && throttlePointerIdRef.current !== e.pointerId) return;
    throttlePointerIdRef.current = e.pointerId;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    setThrottlePressed(true);
    onThrottleChange(1.0);
  };

  const handleThrottleUp = (e: React.PointerEvent) => {
    if (throttlePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    throttlePointerIdRef.current = null;
    try {
      const el = e.currentTarget as HTMLElement;
      if (el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    setThrottlePressed(false);
    onThrottleChange(0);
  };

  const handleBrakeDown = (e: React.PointerEvent) => {
    e.preventDefault();
    if (brakePointerIdRef.current !== null && brakePointerIdRef.current !== e.pointerId) return;
    brakePointerIdRef.current = e.pointerId;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    setBrakePressed(true);
    onBrakeChange(1.0);
  };

  const handleBrakeUp = (e: React.PointerEvent) => {
    if (brakePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    brakePointerIdRef.current = null;
    try {
      const el = e.currentTarget as HTMLElement;
      if (el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    setBrakePressed(false);
    onBrakeChange(0);
  };

  return (
    <div className="flex items-end gap-2.5 sm:gap-3" onContextMenu={onSuppressContextMenu}>
      {/* ================== TRAVÃO (BRAKE) ================== */}
      <button
        ref={brakeRef}
        type="button"
        data-testid="pedal-brake"
        onPointerDown={handleBrakeDown}
        onPointerUp={handleBrakeUp}
        onPointerCancel={handleBrakeUp}
        onLostPointerCapture={handleBrakeUp}
        onContextMenu={onSuppressContextMenu}
        onDragStart={onSuppressContextMenu}
        className={`relative w-[72px] sm:w-24 h-[72px] sm:h-24 rounded-lg border flex flex-col items-center justify-between p-2 select-none touch-none transition-all ${
          brakePressed
            ? 'bg-red-600/85 border-red-200 scale-95 shadow-[0_0_20px_rgba(239,68,68,0.8)] translate-y-1'
            : 'bg-red-950/60 border-red-500/45 shadow-lg hover:border-red-400'
        }`}
        style={{ touchAction: 'none' }}
      >
        <div className="w-full flex flex-col gap-1 pointer-events-none">
          <div className="h-1 w-full bg-red-400/40 rounded-full" />
          <div className="h-1 w-full bg-red-400/40 rounded-full" />
        </div>

        <div className="text-center pointer-events-none select-none">
          <span className="block text-xs font-black tracking-wider text-red-200 select-none">TRAVÃO</span>
        </div>

        <div className="w-full h-1 bg-red-500/40 rounded-full pointer-events-none" />
      </button>

      {/* =============== ACELERADOR (GAS) =============== */}
      <button
        ref={throttleRef}
        type="button"
        data-testid="pedal-throttle"
        onPointerDown={handleThrottleDown}
        onPointerUp={handleThrottleUp}
        onPointerCancel={handleThrottleUp}
        onLostPointerCapture={handleThrottleUp}
        onContextMenu={onSuppressContextMenu}
        onDragStart={onSuppressContextMenu}
        className={`relative w-[72px] sm:w-24 h-[86px] sm:h-28 rounded-lg border flex flex-col items-center justify-between p-2 select-none touch-none transition-all ${
          throttlePressed
            ? 'bg-emerald-500/85 border-emerald-200 scale-95 shadow-[0_0_25px_rgba(16,185,129,0.8)] translate-y-1.5'
            : 'bg-emerald-950/60 border-emerald-500/45 shadow-lg hover:border-emerald-400'
        }`}
        style={{ touchAction: 'none' }}
      >
        <div className="w-full flex flex-col gap-1.5 pointer-events-none">
          <div className="h-1 w-full bg-emerald-400/40 rounded-full" />
          <div className="h-1 w-full bg-emerald-400/40 rounded-full" />
          <div className="h-1 w-full bg-emerald-400/40 rounded-full" />
        </div>

        <div className="text-center pointer-events-none select-none">
          <span className="block text-xs font-black tracking-wider text-emerald-200 select-none">ACEL.</span>
        </div>

        <div className="w-full h-1 bg-emerald-400/50 rounded-full pointer-events-none" />
      </button>
    </div>
  );
};
