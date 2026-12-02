import React, { useEffect, useRef, useState } from 'react';

const WHEEL_CENTER_DEADZONE_PX = 12;

export interface SteeringWheelProps {
  visible: boolean;
  onSteerChange: (normSteer: number) => void;
}

export const SteeringWheel: React.FC<SteeringWheelProps> = ({ visible, onSteerChange }) => {
  const wheelRef = useRef<HTMLDivElement>(null);
  const [wheelAngleDeg, setWheelAngleDeg] = useState<number>(0);
  const [isDraggingWheel, setIsDraggingWheel] = useState<boolean>(false);

  const currentAngleRef = useRef<number>(0);
  const wheelCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const wheelPointerIdRef = useRef<number | null>(null);
  const wheelHasValidAngleRef = useRef<boolean>(false);
  const lastPointerAngle = useRef<number>(0);

  // Auto-center wheel smoothly when released
  useEffect(() => {
    let animId: number | undefined;
    if (!isDraggingWheel && Math.abs(currentAngleRef.current) > 0.5) {
      const step = () => {
        currentAngleRef.current *= 0.85;
        if (Math.abs(currentAngleRef.current) < 0.5) {
          currentAngleRef.current = 0;
        }
        setWheelAngleDeg(Math.round(currentAngleRef.current));
        onSteerChange(currentAngleRef.current / 270);

        if (Math.abs(currentAngleRef.current) > 0.5) {
          animId = requestAnimationFrame(step);
        }
      };
      animId = requestAnimationFrame(step);
    }
    return () => {
      if (animId !== undefined) cancelAnimationFrame(animId);
    };
  }, [isDraggingWheel, onSteerChange]);

  // Reset steering whenever controls are hidden or unmounted
  useEffect(() => {
    const releaseWheel = () => {
      wheelPointerIdRef.current = null;
      wheelHasValidAngleRef.current = false;
      currentAngleRef.current = 0;
      setWheelAngleDeg(0);
      setIsDraggingWheel(false);
      onSteerChange(0);
    };
    if (!visible) releaseWheel();
    return releaseWheel;
  }, [visible, onSteerChange]);

  // Suppress native mobile long-press menus without blocking PointerEvents
  useEffect(() => {
    if (!visible) return;
    const el = wheelRef.current;
    if (!el) return;
    const preventNative = (e: Event) => {
      e.preventDefault();
    };
    el.addEventListener('touchstart', preventNative, { passive: false });
    el.addEventListener('contextmenu', preventNative);
    return () => {
      el.removeEventListener('touchstart', preventNative);
      el.removeEventListener('contextmenu', preventNative);
    };
  }, [visible]);

  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!wheelRef.current) return;
    if (wheelPointerIdRef.current !== null && wheelPointerIdRef.current !== e.pointerId) return;

    wheelPointerIdRef.current = e.pointerId;
    try {
      wheelRef.current.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const rect = wheelRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    wheelCenterRef.current = { x: cx, y: cy };

    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    if (Math.hypot(dx, dy) >= WHEEL_CENTER_DEADZONE_PX) {
      lastPointerAngle.current = Math.atan2(dy, dx);
      wheelHasValidAngleRef.current = true;
    } else {
      wheelHasValidAngleRef.current = false;
    }
    setIsDraggingWheel(true);
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();

    const cx = wheelCenterRef.current.x;
    const cy = wheelCenterRef.current.y;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    if (Math.hypot(dx, dy) < WHEEL_CENTER_DEADZONE_PX) return;

    const angle = Math.atan2(dy, dx);
    if (!wheelHasValidAngleRef.current) {
      lastPointerAngle.current = angle;
      wheelHasValidAngleRef.current = true;
      return;
    }

    let diff = angle - lastPointerAngle.current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const deltaDeg = (diff * 180) / Math.PI;
    const nextDeg = Math.max(-270, Math.min(270, currentAngleRef.current + deltaDeg));

    currentAngleRef.current = nextDeg;
    lastPointerAngle.current = angle;

    setWheelAngleDeg(Math.round(nextDeg));
    onSteerChange(nextDeg / 270);
  };

  const handleWheelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    wheelPointerIdRef.current = null;
    wheelHasValidAngleRef.current = false;
    if (wheelRef.current) {
      try {
        if (wheelRef.current.hasPointerCapture(e.pointerId)) {
          wheelRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    setIsDraggingWheel(false);
  };

  return (
    <div
      ref={wheelRef}
      data-testid="touch-steering-wheel"
      onPointerDown={handleWheelPointerDown}
      onPointerMove={handleWheelPointerMove}
      onPointerUp={handleWheelPointerUp}
      onPointerCancel={handleWheelPointerUp}
      onLostPointerCapture={handleWheelPointerUp}
      className="relative p-4 -m-4 rounded-full cursor-grab active:cursor-grabbing touch-none flex items-center justify-center select-none"
      style={{ touchAction: 'none' }}
    >
      <div className="relative w-52 h-52 sm:w-64 sm:h-64 rounded-full flex items-center justify-center shadow-xl pointer-events-none">
        {/* Outer Translucent Halo */}
        <div
          className={`absolute inset-0 rounded-full border-2 bg-slate-950/50 transition-colors ${
            isDraggingWheel
              ? 'border-cyan-300/75 shadow-[0_0_26px_rgba(0,240,255,0.34)]'
              : 'border-cyan-400/30 shadow-[0_0_20px_rgba(0,240,255,0.18)]'
          }`}
        />

        {/* Rotating Wheel Ring and Spokes */}
        <div
          className={`absolute inset-1.5 rounded-full ${isDraggingWheel ? '' : 'transition-transform duration-75'}`}
          style={{
            transform: `rotate(${wheelAngleDeg}deg)`,
          }}
        >
          {/* Steering Wheel Rim */}
          <div className="absolute inset-0 rounded-full border-[12px] sm:border-[15px] border-slate-700/65 flex items-center justify-center">
            {/* Top Center Alignment Strip (Neon Marker) */}
            <div className="absolute top-0 w-3.5 h-3.5 bg-cyan-400 rounded-sm shadow-[0_0_8px_#00f0ff]" />

            {/* 3 Wheel Spokes */}
            <div className="absolute left-2 w-16 sm:w-20 h-3.5 bg-gradient-to-r from-slate-600/75 to-slate-900/60 rounded" />
            <div className="absolute right-2 w-16 sm:w-20 h-3.5 bg-gradient-to-l from-slate-600/75 to-slate-900/60 rounded" />
            <div className="absolute bottom-2 w-3.5 h-16 sm:h-20 bg-gradient-to-t from-slate-600/75 to-slate-900/60 rounded" />
          </div>

          {/* Center Boss & Hub */}
          <div className="absolute inset-0 m-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-slate-950/75 border border-cyan-400/60 shadow-md flex flex-col items-center justify-center">
            <span className="text-[11px] font-black tracking-widest text-cyan-300">RIG</span>
          </div>
        </div>
      </div>
    </div>
  );
};
